"""Inference service for weekly menu demand forecasting (DS-04 -> DS-05)."""

from __future__ import annotations

import importlib
import json
import math
from collections.abc import Mapping, Sequence
from datetime import date, timedelta
from pathlib import Path
from typing import Any, Literal, cast

from app.contracts import (
    ForecastDemandData,
    ForecastMenuTotal,
    ForecastMetadataData,
    ForecastModelEvaluationItem,
    ForecastOrderItemRequest,
    ForecastWeeklyItem,
)

MIN_UNIQUE_WEEKS = 4
MAX_HORIZON_WEEKS = 4
DEFAULT_MODEL_VERSION = "1.0.0"
DEFAULT_DISCLAIMER = (
    "Estimasi mingguan berbasis data historis terbatas untuk dukungan perencanaan "
    "bahan baku, bukan jaminan akurasi operasional."
)
CAL_FEATS = ["month", "week_of_month", "week_of_year", "quarter", "menu_idx", "tier_idx"]
LAG_FEATS = [
    "lag_1w",
    "lag_2w",
    "lag_4w",
    "rolling_mean_4w",
    "rolling_std_4w",
    "rolling_mean_8w",
]
ALL_FEATS = CAL_FEATS + LAG_FEATS


class ForecastArtifactMissingError(RuntimeError):
    """Raised when required forecasting model or metadata artifacts are unavailable."""


class InsufficientForecastHistoryError(ValueError):
    """Raised when aggregated historical orders span fewer than 4 unique weeks."""


def _week_monday(day: date) -> date:
    """Map a calendar date to the Monday of its W-MON week."""
    return day - timedelta(days=day.weekday())


def _normalize_strategy(raw_strategy: str) -> Literal["top_down", "direct_weekly"]:
    if raw_strategy.startswith("top_down"):
        return "top_down"
    return "direct_weekly"


def _build_weekly_features(
    pivot: Any,
    menu_idx_map: Mapping[str, int] | None = None,
    tier_idx_map: Mapping[str, int] | None = None,
) -> Any:
    """Build strictly causal weekly lag/rolling/calendar features matching DS-04."""
    np = importlib.import_module("numpy")
    pd = importlib.import_module("pandas")
    m_map = menu_idx_map or {}
    t_map = tier_idx_map or {}
    idx = cast(Any, pivot.index)
    month = idx.month.to_numpy()
    wom = ((idx.day - 1) // 7 + 1).to_numpy()
    woy = idx.isocalendar().week.to_numpy().astype(int)
    quarter = idx.quarter.to_numpy()

    frames: list[Any] = []
    for col in pivot.columns:
        series = pivot[col].astype(float)
        shifted = series.shift(1)
        frames.append(
            pd.DataFrame(
                {
                    "week_start": idx,
                    "menu": str(col),
                    "y": series.to_numpy(),
                    "lag_1w": shifted.to_numpy(),
                    "lag_2w": series.shift(2).to_numpy(),
                    "lag_4w": series.shift(4).to_numpy(),
                    "rolling_mean_4w": shifted.rolling(4, min_periods=1).mean().to_numpy(),
                    "rolling_std_4w": shifted.rolling(4, min_periods=2).std().to_numpy(),
                    "rolling_mean_8w": shifted.rolling(8, min_periods=1).mean().to_numpy(),
                    "month": month,
                    "week_of_month": wom,
                    "week_of_year": woy,
                    "quarter": quarter,
                    "menu_idx": m_map.get(str(col), 0),
                    "tier_idx": t_map.get(str(col), 0),
                }
            )
        )

    out = pd.concat(frames, ignore_index=True)
    out[LAG_FEATS] = out[LAG_FEATS].replace([np.inf, -np.inf], np.nan).fillna(0.0)
    return out


def _safe_non_negative_int(value: float) -> int:
    if not math.isfinite(value) or value <= 0.0:
        return 0
    return int(round(value))


def _ewma_1d(series: Sequence[float], alpha: float) -> float:
    if not series:
        return 0.0
    level = float(series[0])
    for val in series[1:]:
        level = alpha * float(val) + (1.0 - alpha) * level
    return max(0.0, level)


def _croston_1d(series: Sequence[float], alpha: float, *, sba: bool) -> float:
    nonzero = [i for i, v in enumerate(series) if v > 0.0]
    if not nonzero:
        return 0.0
    first_idx = nonzero[0]
    z = float(series[first_idx])
    p = max(1.0, float(first_idx + 1))
    q = 1
    for val in series[first_idx + 1 :]:
        if val > 0.0:
            z = alpha * float(val) + (1.0 - alpha) * z
            p = alpha * float(q) + (1.0 - alpha) * p
            q = 1
        else:
            q += 1
    if p <= 0.0:
        return 0.0
    factor = (1.0 - alpha / 2.0) if sba else 1.0
    return max(0.0, factor * (z / p))


def _tsb_1d(series: Sequence[float], alpha_d: float, alpha_p: float) -> float:
    nonzero = [i for i, v in enumerate(series) if v > 0.0]
    if not nonzero:
        return 0.0
    first_idx = nonzero[0]
    z = float(series[first_idx])
    prob = 1.0 / max(1.0, float(first_idx + 1))
    for val in series[first_idx + 1 :]:
        if val > 0.0:
            z = alpha_d * float(val) + (1.0 - alpha_d) * z
            prob = alpha_p * 1.0 + (1.0 - alpha_p) * prob
        else:
            prob = (1.0 - alpha_p) * prob
    return max(0.0, prob * z)


_PORTABLE_DIRECT_KINDS: frozenset[str] = frozenset(
    {"ma", "ewma", "croston", "sba", "tsb", "seasonal_naive"}
)
_PORTABLE_TOPDOWN_TOTAL_KINDS: frozenset[str] = frozenset({"ma", "ewma", "croston", "sba", "tsb"})


class DemandForecastingService:
    """Service loading DS-04 weekly forecasting artifacts and running inference."""

    def __init__(self, *, artifacts_dir: Path | None = None) -> None:
        self.artifacts_dir = (
            artifacts_dir
            if artifacts_dir is not None
            else Path(__file__).resolve().parent / "artifacts"
        )
        self.model_path = self.artifacts_dir / "forecast_model.joblib"
        self.spec_path = self.artifacts_dir / "forecast_spec.json"
        self.metadata_path = self.artifacts_dir / "metrics.json"
        self._bundle: dict[str, Any] | None = None
        self._metadata: dict[str, Any] | None = None
        self._load_artifacts()

    def _load_artifacts(self) -> None:
        if self.metadata_path.is_file():
            try:
                loaded_meta = json.loads(self.metadata_path.read_text(encoding="utf-8"))
                if isinstance(loaded_meta, dict):
                    self._metadata = loaded_meta
            except Exception:  # pragma: no cover
                self._metadata = None

        if self.model_path.is_file():
            try:
                joblib_mod = importlib.import_module("joblib")
                loaded_bundle = joblib_mod.load(self.model_path)
                if isinstance(loaded_bundle, dict) and "spec" in loaded_bundle:
                    self._bundle = loaded_bundle
                    return
            except Exception:  # pragma: no cover
                self._bundle = None

        if self.spec_path.is_file():
            try:
                loaded_spec = json.loads(self.spec_path.read_text(encoding="utf-8"))
                if isinstance(loaded_spec, dict) and "spec" in loaded_spec:
                    self._bundle = loaded_spec
            except Exception:  # pragma: no cover
                self._bundle = None

    def _require_metadata(self) -> dict[str, Any]:
        if self._metadata is None:
            raise ForecastArtifactMissingError(
                f"Forecasting metadata artifact not found at {self.metadata_path}"
            )
        return self._metadata

    def _require_bundle(self) -> dict[str, Any]:
        if self._bundle is None:
            raise ForecastArtifactMissingError(
                f"Forecasting model artifact not found at {self.model_path}"
            )
        return self._bundle

    def get_metadata(self) -> ForecastMetadataData:
        """Return DS-04 evaluation metadata and model disclaimer."""
        meta = self._require_metadata()
        raw_metrics = meta.get("metrics", [])
        evaluations: list[ForecastModelEvaluationItem] = []
        if isinstance(raw_metrics, list):
            for item in raw_metrics:
                if not isinstance(item, Mapping):
                    continue
                by_horizon_raw = item.get("WAPE_by_horizon", item.get("wapeByHorizon", {}))
                by_horizon = (
                    {str(k): float(v) for k, v in by_horizon_raw.items()}
                    if isinstance(by_horizon_raw, Mapping)
                    else {}
                )
                evaluations.append(
                    ForecastModelEvaluationItem(
                        model=str(item.get("model", "unknown")),
                        strategy=str(item.get("strategy", "direct_weekly")),
                        artifactCandidate=bool(
                            item.get("artifact_candidate", item.get("artifactCandidate", True))
                        ),
                        mae=float(item.get("MAE", item.get("mae", 0.0))),
                        rmse=float(item.get("RMSE", item.get("rmse", 0.0))),
                        wape=float(item.get("WAPE", item.get("wape", 0.0))),
                        wapeByHorizon=by_horizon,
                    )
                )

        raw_anomalies = meta.get("mitigated_anomalies", [])
        anomalies = [str(x) for x in raw_anomalies] if isinstance(raw_anomalies, list) else []
        raw_limits = meta.get("data_limitations", [])
        limitations = [str(x) for x in raw_limits] if isinstance(raw_limits, list) else []

        return ForecastMetadataData(
            modelName=str(meta.get("selected_model", "MA-4 (direct)")),
            modelVersion=str(meta.get("model_version", DEFAULT_MODEL_VERSION)),
            granularity="weekly",
            strategy=_normalize_strategy(str(meta.get("strategy", "direct_weekly"))),
            metrics=evaluations,
            isSyntheticTrained=bool(meta.get("isSyntheticTrained", True)),
            mitigatedAnomalies=anomalies,
            dataLimitations=limitations,
            dataDisclaimer=str(meta.get("disclaimer", DEFAULT_DISCLAIMER)),
        )

    def _aggregate_weekly_rows(
        self,
        recent_orders: Sequence[ForecastOrderItemRequest],
    ) -> tuple[list[date], list[str], list[list[float]]]:
        """Aggregate orders into gapless W-MON weekly rows without external ML dependencies."""
        if not recent_orders:
            raise InsufficientForecastHistoryError("recentMenuOrders must not be empty.")

        weekly_totals: dict[tuple[date, str], float] = {}
        unique_weeks: set[date] = set()
        menu_order: list[str] = []
        seen_menus: set[str] = set()

        for item in recent_orders:
            order_day = date.fromisoformat(item.date)
            wk_start = _week_monday(order_day)
            unique_weeks.add(wk_start)
            key = (wk_start, item.menuId)
            weekly_totals[key] = weekly_totals.get(key, 0.0) + float(int(item.portions))
            if item.menuId not in seen_menus:
                seen_menus.add(item.menuId)
                menu_order.append(item.menuId)

        if len(unique_weeks) < MIN_UNIQUE_WEEKS:
            raise InsufficientForecastHistoryError(
                f"Historical data spans only {len(unique_weeks)} unique week(s); "
                f"at least {MIN_UNIQUE_WEEKS} unique weeks are required to compute weekly lags."
            )

        min_week = min(unique_weeks)
        max_week = max(unique_weeks)
        all_weeks: list[date] = []
        cursor = min_week
        while cursor <= max_week:
            all_weeks.append(cursor)
            cursor += timedelta(days=7)

        matrix = [
            [weekly_totals.get((wk, menu_id), 0.0) for menu_id in menu_order] for wk in all_weeks
        ]
        return all_weeks, menu_order, matrix

    def aggregate_weekly_orders(
        self,
        recent_orders: Sequence[ForecastOrderItemRequest],
    ) -> Any:
        """Aggregate order records into a gapless W-MON weekly pivot."""
        pd = importlib.import_module("pandas")
        all_weeks, menu_order, matrix = self._aggregate_weekly_rows(recent_orders)
        index = pd.DatetimeIndex([pd.Timestamp(wk) for wk in all_weeks], name="week_start")
        return pd.DataFrame(matrix, index=index, columns=menu_order, dtype=float)

    def _predict_next_week(
        self,
        ext: Any,
        next_week: Any,
        spec: Mapping[str, Any],
        menu_idx_map: Mapping[str, int],
        tier_idx_map: Mapping[str, int],
    ) -> Any:
        kind = str(spec.get("kind", "ma"))
        if kind == "ma":
            k = int(spec.get("k", 4))
            return ext.iloc[-k:].mean()

        if kind == "rf":
            pd = importlib.import_module("pandas")
            model = spec["model"]
            feats = list(spec.get("feats", ALL_FEATS))
            tmp = ext.copy()
            tmp.loc[next_week] = 0.0
            feat_df = _build_weekly_features(tmp, menu_idx_map, tier_idx_map)
            row = feat_df[feat_df["week_start"] == next_week].set_index("menu").loc[ext.columns]
            preds = model.predict(row[feats])
            return pd.Series(preds, index=ext.columns, dtype=float)

        if kind == "topdown":
            pd = importlib.import_module("pandas")
            total_kind = str(spec.get("total_kind", "ma"))
            k = int(spec.get("k", 4))
            prop_window = int(spec.get("prop_window", 8))
            if total_kind == "ma":
                total_pred = float(ext.sum(axis=1).iloc[-k:].mean())
            else:
                total_model = spec["total_model"]
                tot_df = ext.sum(axis=1).to_frame("TOTAL")
                tot_df.loc[next_week] = 0.0
                feat_tot = _build_weekly_features(tot_df)
                row_tot = feat_tot[feat_tot["week_start"] == next_week][ALL_FEATS]
                total_pred = max(float(total_model.predict(row_tot)[0]), 0.0)

            weights = ext.iloc[-prop_window:].sum()
            weight_sum = float(weights.sum())
            if weight_sum > 0.0:
                proportions = weights / weight_sum
            else:
                proportions = pd.Series(1.0 / ext.shape[1], index=ext.columns)
            return proportions * max(total_pred, 0.0)

        raise ForecastArtifactMissingError(f"Unsupported forecast model kind: {kind}")

    def _predict_portable_step(
        self,
        matrix: list[list[float]],
        spec: Mapping[str, Any],
    ) -> list[float]:
        kind = str(spec.get("kind", "ma"))
        num_menus = len(matrix[0]) if matrix else 0
        if kind == "ma":
            k = max(1, int(spec.get("k", 4)))
            window = matrix[-k:]
            return [
                sum(row[col_idx] for row in window) / len(window) for col_idx in range(num_menus)
            ]

        if kind == "seasonal_naive":
            lag = max(1, int(spec.get("lag", 4)))
            if len(matrix) >= lag:
                return [float(val) for val in matrix[-lag]]
            return [
                sum(row[col_idx] for row in matrix) / max(1, len(matrix))
                for col_idx in range(num_menus)
            ]

        if kind == "ewma":
            alpha = float(spec.get("alpha", 0.30))
            return [
                _ewma_1d([row[col_idx] for row in matrix], alpha) for col_idx in range(num_menus)
            ]

        if kind in {"croston", "sba"}:
            alpha = float(spec.get("alpha", 0.20))
            use_sba = kind == "sba"
            return [
                _croston_1d([row[col_idx] for row in matrix], alpha, sba=use_sba)
                for col_idx in range(num_menus)
            ]

        if kind == "tsb":
            alpha_d = float(spec.get("alpha_d", 0.20))
            alpha_p = float(spec.get("alpha_p", 0.20))
            return [
                _tsb_1d([row[col_idx] for row in matrix], alpha_d, alpha_p)
                for col_idx in range(num_menus)
            ]

        if kind == "topdown":
            total_kind = str(spec.get("total_kind", "ma"))
            prop_window = max(1, int(spec.get("prop_window", 8)))
            totals = [sum(row) for row in matrix]
            if total_kind == "ma":
                k = max(1, int(spec.get("k", 4)))
                recent = totals[-k:]
                total_pred = max(sum(recent) / max(1, len(recent)), 0.0)
            elif total_kind == "ewma":
                alpha = float(spec.get("alpha", 0.30))
                total_pred = _ewma_1d(totals, alpha)
            elif total_kind in {"croston", "sba"}:
                alpha = float(spec.get("alpha", 0.25))
                total_pred = _croston_1d(totals, alpha, sba=(total_kind == "sba"))
            elif total_kind == "tsb":
                alpha_d = float(spec.get("alpha_d", 0.25))
                alpha_p = float(spec.get("alpha_p", 0.25))
                total_pred = _tsb_1d(totals, alpha_d, alpha_p)
            else:
                raise ForecastArtifactMissingError(
                    f"Unsupported portable top-down total_kind: {total_kind}"
                )

            prop_rows = matrix[-prop_window:]
            weights = [sum(row[col_idx] for row in prop_rows) for col_idx in range(num_menus)]
            weight_sum = sum(weights)
            if weight_sum > 0.0:
                return [total_pred * (w / weight_sum) for w in weights]
            share = 1.0 / num_menus if num_menus > 0 else 0.0
            return [total_pred * share for _ in range(num_menus)]

        raise ForecastArtifactMissingError(f"Unsupported forecast model kind: {kind}")

    def predict(
        self,
        *,
        horizon_days: int,
        recent_orders: Sequence[ForecastOrderItemRequest],
    ) -> ForecastDemandData:
        """Forecast weekly menu demand for horizonWeeks = min(4, ceil(horizonDays / 7))."""
        bundle = self._require_bundle()
        meta = self._metadata or {}

        spec = cast(Mapping[str, Any], bundle["spec"])
        kind = str(spec.get("kind", "ma"))
        uses_portable_stat = kind in _PORTABLE_DIRECT_KINDS or (
            kind == "topdown" and str(spec.get("total_kind", "ma")) in _PORTABLE_TOPDOWN_TOTAL_KINDS
        )
        horizon_weeks = min(MAX_HORIZON_WEEKS, math.ceil(horizon_days / 7))

        weekly_items: list[ForecastWeeklyItem] = []
        totals_by_menu: dict[str, int] = {}

        if uses_portable_stat:
            all_weeks, menu_order, matrix = self._aggregate_weekly_rows(recent_orders)
            totals_by_menu = {menu_id: 0 for menu_id in menu_order}
            last_week = all_weeks[-1]
            for step_idx in range(1, horizon_weeks + 1):
                raw_row = self._predict_portable_step(matrix, spec)
                clipped_row = [
                    0.0 if not math.isfinite(val) or val < 0.0 else float(val) for val in raw_row
                ]
                matrix.append(clipped_row)
                week_start_date = last_week + timedelta(days=7 * step_idx)
                week_end_date = week_start_date + timedelta(days=6)
                week_start_str = week_start_date.isoformat()
                week_end_str = week_end_date.isoformat()
                for col_idx, menu_id in enumerate(menu_order):
                    portions_int = _safe_non_negative_int(clipped_row[col_idx])
                    totals_by_menu[menu_id] += portions_int
                    weekly_items.append(
                        ForecastWeeklyItem(
                            weekStart=week_start_str,
                            weekEnd=week_end_str,
                            menuId=menu_id,
                            predictedPortions=portions_int,
                        )
                    )
        else:
            pd = importlib.import_module("pandas")
            pivot = self.aggregate_weekly_orders(recent_orders)
            menu_idx_raw = bundle.get("menu_idx", {})
            tier_idx_raw = bundle.get("tier_idx", {})
            menu_idx_map = (
                {str(k): int(v) for k, v in menu_idx_raw.items()}
                if isinstance(menu_idx_raw, Mapping)
                else {}
            )
            tier_idx_map = (
                {str(k): int(v) for k, v in tier_idx_raw.items()}
                if isinstance(tier_idx_raw, Mapping)
                else {}
            )

            ext = pivot.copy()
            totals_by_menu = {str(m): 0 for m in pivot.columns}

            for _ in range(horizon_weeks):
                last_dt = cast(Any, ext.index[-1]).to_pydatetime()
                next_ts = pd.Timestamp(last_dt + timedelta(days=7))
                raw_pred = self._predict_next_week(
                    ext=ext,
                    next_week=next_ts,
                    spec=spec,
                    menu_idx_map=menu_idx_map,
                    tier_idx_map=tier_idx_map,
                )
                clipped = raw_pred.clip(lower=0.0).fillna(0.0)
                ext.loc[next_ts] = clipped.to_numpy()

                week_start_date = next_ts.date()
                week_end_date = week_start_date + timedelta(days=6)
                week_start_str = week_start_date.isoformat()
                week_end_str = week_end_date.isoformat()

                for menu_col in pivot.columns:
                    menu_id = str(menu_col)
                    portions_int = _safe_non_negative_int(float(clipped[menu_col]))
                    totals_by_menu[menu_id] += portions_int
                    weekly_items.append(
                        ForecastWeeklyItem(
                            weekStart=week_start_str,
                            weekEnd=week_end_str,
                            menuId=menu_id,
                            predictedPortions=portions_int,
                        )
                    )

        menu_totals = sorted(
            (
                ForecastMenuTotal(menuId=menu_id, totalPredictedPortions=total)
                for menu_id, total in totals_by_menu.items()
            ),
            key=lambda item: (-item.totalPredictedPortions, item.menuId),
        )

        model_name = str(bundle.get("selected_model", meta.get("selected_model", "MA-4 (direct)")))
        raw_strategy = str(bundle.get("strategy", meta.get("strategy", "direct_weekly")))
        is_synthetic_trained = bool(
            bundle.get("isSyntheticTrained", meta.get("isSyntheticTrained", True))
        )
        disclaimer = str(meta.get("disclaimer", DEFAULT_DISCLAIMER))

        return ForecastDemandData(
            modelName=model_name,
            modelVersion=str(meta.get("model_version", DEFAULT_MODEL_VERSION)),
            granularity="weekly",
            strategy=_normalize_strategy(raw_strategy),
            horizonDays=horizon_days,
            horizonWeeks=horizon_weeks,
            isSyntheticTrained=is_synthetic_trained,
            dataDisclaimer=disclaimer,
            menuTotals=menu_totals,
            weeklyForecast=weekly_items,
        )
