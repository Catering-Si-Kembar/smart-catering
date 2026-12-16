# Modul AI Business Insight (`apps/ai-service/app/insight`) — Issue #21 (`AI-06`)

Modul ini mengimplementasikan fitur **AI Business Insight (`AI-06`)** berbasis **SLM/LLM open-source yang di-host mandiri melalui API OpenAI-compatible** untuk menghasilkan ringkasan eksekutif, sorotan KPI utama, dan rekomendasi operasional terstruktur bagi `ADMIN` Catering Si Kembar. Pada lingkungan staging, SLM dijalankan di server GPU **NVIDIA Jetson AGX Orin** (`llama.cpp` `llama-server`, model **Qwen3.5 9B**) yang diakses `ai-service` melalui LAN (lihat [Hosting SLM Staging](#hosting-slm-staging-nvidia-jetson-agx-orin-llamacpp)).

> **Batas Tanggung Jawab Arsitektur (Project Plan A26-CS105):**
>
> - `apps/ai-service` (`AI-06`) **hanya** menghasilkan narasi insight berformat JSON (`POST /api/v1/insight/generate`).
> - Rendering fisik berkas **PDF Laporan Analitik** adalah tanggung jawab backend Express pada modul analitik **`FS-08`** (bukan `FS-06` yang khusus untuk PDF Invoice Pesanan).
> - SLM Business Insight di modul ini (Jetson `llama.cpp` maupun Modal GPU) **tidak pernah digunakan** untuk menggantikan API LLM proprietary pada chatbot Agentic RAG (`AI-05`).

---

## 1. Arsitektur Clean Architecture & Dependency Injection

```
POST /api/v1/insight/generate (X-Internal-Token + X-Actor-Role: ADMIN)
        │
        ▼
BusinessInsightService (app/insight/service.py)
  ├─ 1. compute_derived_kpi_facts()   -> Hitung KPI deterministik (DS-02)
  ├─ 2. build_insight_messages()      -> Structured prompt + delimiter <VERIFIED_KPI_DATA>
  ├─ 3. ModalVLLMClient               -> HTTP POST /chat/completions ke endpoint SLM OpenAI-compatible (Jetson llama.cpp / Modal vLLM) + Bearer Token
  ├─ 4. parse_slm_insight_payload()   -> Validasi Pydantic strict (SLMInsightPayload)
  ├─ 5. validate_insight_numbers()    -> Post-generation numeric sanity check + anti-secret-leak
  └─ 6. Fallback Berjenjang           -> Optional fallback SLM -> Deterministic Template Fallback
```

### Pemetaan File

| File              | Tanggung Jawab                                                                                                                                                                                                                                                                                                                                                    |
| :---------------- | :---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `ports.py`        | Abstraksi `SLMClientPort`, `ModalSLMCompletion`, dan hierarki exception terstruktur (`InsightTimeoutError`, `InsightRateLimitError`, `InsightValidationError`, dll.).                                                                                                                                                                                             |
| `schemas.py`      | Skema Pydantic strict untuk output SLM (`SLMInsightPayload`), fakta KPI deterministik (`DerivedKPIFacts`), hasil pemeriksaan angka (`NumericValidationResult`), dan laporan evaluasi 10 sampel.                                                                                                                                                                   |
| `modal_client.py` | Klien HTTP OpenAI-compatible ke `llama-server` Jetson (staging) atau vLLM Modal GPU (`Authorization: Bearer <MODAL_API_KEY>`), opsi `MODAL_DISABLE_THINKING` untuk model Qwen3.5, mendukung `httpx` (extra `insight`) dengan fallback `urllib`, deteksi `cold_start`, pencatatan `latency_ms`, dan retry terbatas untuk error transien (`500`/`502`/`503`/`504`). |
| `prompts.py`      | Perhitungan fakta KPI deterministik (`format_idr`, rasio penyelesaian, rata-rata nilai pesanan, porsi menu unggulan) + penyusunan prompt anti-halusinasi dengan sanitasi delimiter input.                                                                                                                                                                         |
| `guardrails.py`   | Parsing JSON strict + **Post-Generation Numeric Sanity Check** yang mengekstrak seluruh token angka/Rupiah/persentase dan menolak output jika ditemukan angka baru di luar data input/KPI terverifikasi atau jika metrik inti (`total_orders`, `total_revenue`) hilang.                                                                                           |
| `fallback.py`     | Generator narasi deterministik berbahasa Indonesia yang 100% cocok dengan angka input sehingga alur PDF Laporan Analitik `FS-08` tidak pernah terblokir saat endpoint SLM mati/timeout/kredit habis.                                                                                                                                                              |
| `service.py`      | Orkestrasi `BusinessInsightService`, factory DI `build_default_insight_service(settings)`, serta pencatatan structured JSON log (`event: "insight_generation"` mencakup `latencyMs`, `coldStart`, `modelUsed`, `isFallback`, `numericCheckPassed`).                                                                                                               |
| `evaluation.py`   | Harness evaluasi 10 laporan uji sintetis (`is_synthetic = True`, non-PII) untuk memverifikasi akurasi angka 100% dan mencatat latensi per laporan.                                                                                                                                                                                                                |

---

## 2. Konfigurasi Environment & Keamanan

Variabel environment yang dikonsumsi `apps/ai-service` (terdaftar di allowlist `scripts/service-environment.mjs` dan `app/config.py`):

| Variabel                   | Default | Keterangan                                                                                                                                                                                 |
| :------------------------- | :------ | :----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `INTERNAL_SERVICE_SECRET`  | `""`    | Secret internal wajib untuk header `X-Internal-Token` antar-layanan Express ↔ FastAPI.                                                                                                     |
| `MODAL_SLM_BASE_URL`       | `""`    | Base URL endpoint SLM OpenAI-compatible. Staging: `http://<ip-jetson>:8081/v1` (`llama-server` Jetson). Alternatif Modal vLLM (`OPS-04`): `https://<ws>--smart-catering-slm.modal.run/v1`. |
| `MODAL_API_KEY`            | `""`    | Bearer token endpoint SLM (`--api-key` pada `llama-server` atau token Modal), disensor `[REDACTED]` di `AppSettings.__repr__` dan tidak pernah masuk log/response.                         |
| `MODAL_SLM_MODEL`          | `""`    | Nama model sesuai `GET /v1/models` pada endpoint SLM (staging: Qwen3.5 9B di Jetson; Modal: misal `Qwen/Qwen2.5-7B-Instruct`).                                                             |
| `MODAL_SLM_FALLBACK_MODEL` | `""`    | Opsional: nama model lebih kecil/terkuantisasi (misal `Qwen/Qwen2.5-3B-Instruct-AWQ`) sebelum jatuh ke template deterministik.                                                             |
| `MODAL_TIMEOUT_SECONDS`    | `18`    | Batas timeout HTTP client ke endpoint SLM (rentang `1..60` detik) untuk mengakomodasi cold start.                                                                                          |
| `MODAL_DISABLE_THINKING`   | `false` | Bila `true`, menambahkan `chat_template_kwargs.enable_thinking=false` agar model bertipe _thinking_ (Qwen3.5 di `llama.cpp`) langsung mengeluarkan JSON.                                   |

### Penegakan Otorisasi `ADMIN`

- Endpoint `POST /api/v1/insight/generate` menerapkan `verify_internal_token` (`401 Unauthorized`) dan `verify_admin_actor` (`403 Forbidden`).
- Header `X-Actor-Role` selain `ADMIN` (misal `STAFF`) **selalu ditolak `403 Forbidden`** (RFC 9457).
- Saat `INTERNAL_SERVICE_SECRET` aktif atau `APP_ENV=production`, ketiadaan header `X-Actor-Role: ADMIN` otomatis ditolak `403 Forbidden`.

---

## 3. Kontrak Integrasi dengan `FS-08` (PDF Laporan Analitik)

Backend Express (`FS-08`) mengirimkan payload metrik KPI teragregasi (mengacu pada formula terkunci `DS-02`) beserta header `X-Internal-Token`, `X-Actor-Role: ADMIN`, dan `X-Request-Id`:

```json
{
  "period": "November 2026",
  "metrics": {
    "total_orders": 38,
    "total_revenue": 24500000,
    "completed_orders": 34,
    "unpaid_invoices": 4,
    "top_menus": [
      { "name": "Nasi Box Ayam Lengkuas", "portions": 620 },
      { "name": "Nasi Box Rendang Daging", "portions": 310 }
    ],
    "forecast_next_week_portions": 450
  }
}
```

Respons `200 OK` selalu stabil dengan struktur `data.{period, executive_summary, key_highlights, operational_recommendations, model_used, latency_ms, is_fallback}` dan `meta.requestId`—baik saat inferensi SLM aktif maupun saat fallback deterministik aktif (`is_fallback: true`)—sehingga rendering PDF di `FS-08` tetap berjalan mulus.

---

## 4. Evaluasi 10 Laporan Uji (Akurasi Angka & Latensi)

Harness evaluasi (`app/insight/evaluation.py`) menguji **10 skenario laporan katering sintetis non-PII** (`RPT-01` s.d. `RPT-10`, `is_synthetic = True`), mencakup periode normal, puncak acara/pernikahan, backlog invoice tinggi, laporan mingguan tanpa forecast (`null`), hingga kasus tepi `0 pesanan`.

### Hasil Evaluasi Live 10 Laporan (`qwen/qwen3.8-27b` Open-Weights via Groq OpenAI-Compatible API — 7 Des 2026)

Karena akun Modal GPU tim mengalami penolakan verifikasi metode pembayaran kartu internasional Stripe (`Please add a payment method to use L4/T4 GPU functions`), pengujian live 10 laporan dan endpoint Staging/Demo `AI-06` diarahkan menggunakan kontrak OpenAI-compatible identik ke **Groq Free Tier** (`https://api.groq.com/openai/v1`, model open-weights `qwen/qwen3.8-27b` dari Alibaba Cloud — **tetap terpisah penuh dari API proprietary RAG `AI-05`**), dilengkapi bukti uji self-hosted GPU mandiri di **Kaggle Tesla T4**.

| ID       | Periode Uji               | Total Pesanan |  Total Omzet | Model Aktual                       | Fallback | Latensi Live | Akurasi Angka | Checked Tokens |
| :------- | :------------------------ | :-----------: | -----------: | :--------------------------------- | :------: | -----------: | :-----------: | :------------: |
| `RPT-01` | November 2026             |      38       | Rp24.500.000 | `qwen/qwen3.8-27b`                 | `false`  |    `2109 ms` |  **100% OK**  |       17       |
| `RPT-02` | Oktober 2026              |      52       | Rp41.250.000 | `qwen/qwen3.8-27b`                 | `false`  |    `1595 ms` |  **100% OK**  |       16       |
| `RPT-03` | September 2026            |      25       | Rp14.750.000 | `qwen/qwen3.8-27b`                 | `false`  |    `1736 ms` |  **100% OK**  |       15       |
| `RPT-04` | Agustus 2026              |      64       | Rp58.900.000 | `deterministic-template-fallback`* |  `true`  |    `1880 ms` |  **100% OK**  |       20       |
| `RPT-05` | Minggu 1 Desember 2026    |      12       |  Rp7.800.000 | `qwen/qwen3.8-27b`                 | `false`  |    `1648 ms` |  **100% OK**  |       21       |
| `RPT-06` | Juli 2026 _(edge case 0)_ |       0       |          Rp0 | `qwen/qwen3.8-27b`                 | `false`  |    `1335 ms` |  **100% OK**  |       7        |
| `RPT-07` | Juni 2026                 |      45       | Rp33.600.000 | `qwen/qwen3.8-27b`                 | `false`  |    `1553 ms` |  **100% OK**  |       19       |
| `RPT-08` | Mei 2026                  |      80       | Rp76.400.000 | `qwen/qwen3.8-27b`                 | `false`  |    `1906 ms` |  **100% OK**  |       19       |
| `RPT-09` | April 2026                |      19       | Rp11.400.000 | `qwen/qwen3.8-27b`                 | `false`  |    `1882 ms` |  **100% OK**  |       21       |
| `RPT-10` | Q4 2026                   |      115      | Rp98.500.000 | `qwen/qwen3.8-27b`                 | `false`  |    `1762 ms` |  **100% OK**  |       22       |

_\*Pada `RPT-04`, guardrail anti-halusinasi (`validate_insight_numbers`) mendeteksi 1 angka tambahan di luar KPI terverifikasi (`unexpectedNumbersCount: 1`), menolak keluaran mentah SLM, dan otomatis beralih ke `deterministic-template-fallback` sehingga konsistensi angka akhir tetap **10/10 (100%)**._

- **Ringkasan Live Groq (`qwen/qwen3.8-27b`):** **`10/10` (`100%`)** akurasi angka, **`9/10` (`90%`)** live SLM (`is_fallback=false`) + **`1/10`** fallback guardrail aktif, latensi **min `1335 ms` / avg `1740.6 ms` / max `2109 ms`**.
- **Verifikasi Endpoint FastAPI (`POST /api/v1/insight/generate`, `X-Actor-Role: ADMIN`):** `HTTP 200`, `model_used: "qwen/qwen3.8-27b"`, `is_fallback: false`, `latency_ms: 3249`.

### Perbandingan Konfigurasi Model Open-Source (10 Laporan Uji `AI-06`)

| Konfigurasi Model & Runtime                                         | Mode Hosting             | Live SLM (`is_fallback=false`) | Akurasi Angka |     Avg Latensi | Catatan Evaluasi                                                                                                           |
| :------------------------------------------------------------------ | :----------------------- | :----------------------------: | :-----------: | --------------: | :------------------------------------------------------------------------------------------------------------------------- |
| **`qwen/qwen3.8-27b`** (Groq LPU Free Tier, OpenAI-compatible)      | Managed Open-Source      |          **`9 / 10`**          | **`10 / 10`** | **`1740.6 ms`** | Terpilih untuk evaluasi live 10 laporan: tercepat (10× vs T4 non-vLLM), nalar bisnis akurat termasuk edge case `0 pesanan` |
| **`Qwen/Qwen2.5-3B-Instruct`** (Kaggle Tesla T4 16 GB, FP16)        | Self-Hosted GPU (batch)  |            `5 / 10`            |   `10 / 10`   |    `18559.8 ms` | Bukti eksekusi mandiri GPU T4; 5/10 melewati batas `18s` dan sempat salah nalar pada kasus `0 pesanan` (`RPT-06`)          |
| **`Qwen2.5-7B`** (Kaggle Tesla T4 16 GB, Ollama / 4-bit tanpa vLLM) | Self-Hosted GPU (batch)  |            `0 / 10`            |   `10 / 10`   |    `> 18000 ms` | 10/10 melewati timeout `18s` di T4 non-vLLM; fallback deterministik menjaga 100% konsistensi angka tanpa crash             |
| **Pytest Harness (Simulasi Modal vLLM & Mode Fallback)**            | Offline CI Deterministik |           `10 / 10`            |   `10 / 10`   |     `2143.5 ms` | Menjamin regresi kontrak, RBAC `ADMIN`, dan guardrail numerik lulus 100% di CI tanpa ketergantungan jaringan               |

### Hosting SLM Staging: NVIDIA Jetson AGX Orin (`llama.cpp`)

Sejak 11 Desember 2026, hosting SLM `AI-06` untuk staging dipindahkan dari Modal GPU ke server inferensi mandiri **NVIDIA Jetson AGX Orin** yang menjalankan `llama.cpp` (`llama-server`, model **Qwen3.5 9B**) dan terhubung ke `ai-service` di Proxmox CT 103 melalui LAN. Alasannya, akun Modal GPU tertahan verifikasi metode pembayaran, sedangkan Jetson sudah tersedia di jaringan staging.

- **Tanpa perubahan kode atau kontrak:** `llama-server` menyediakan API OpenAI-compatible (`/v1/chat/completions`) yang identik, sehingga `ModalVLLMClient`, guardrail numerik, dan fallback deterministik tetap sama. Perpindahan cukup lewat environment: `MODAL_SLM_BASE_URL=http://<ip-jetson>:8081/v1`, `MODAL_SLM_MODEL=<id-model-dari-/v1/models>`, `MODAL_API_KEY=<secret-lan>`, dan `MODAL_DISABLE_THINKING=true`.
- **Skrip Modal GPU** (`infra/modal/`, `OPS-04`) tetap disimpan sebagai alternatif deployment dan referensi.
- **Pemisahan provider tetap berlaku:** jalur ini hanya untuk Business Insight. Chatbot Agentic RAG (`AI-05`) tetap memakai konfigurasi `LLM_*` tersendiri.
- **Verifikasi live:** langkah `[5/5] Business Insight` pada `infra/docker/smoke-ai-staging.sh` (dengan `REQUIRE_LIVE_INSIGHT=true`) memeriksa respons `is_fallback=false` dari Jetson. Panduan topologi lengkap ada di [`docs/deployment-vps.md`](../../../../docs/deployment-vps.md#topologi-staging-alternatif-proxmox-ct--cloudflare-tunnel--jetson-llamacpp-ops-06). Hasil evaluasi 10 laporan di atas berasal dari Groq dan Kaggle T4. Hasil live dari Jetson dicatat terpisah setelah smoke test staging (`#50`) dijalankan.

- **Uji live M7 di Jetson: `not run`.** Server Jetson hanya terjangkau dari jaringan staging, sedangkan pengujian M7 dikerjakan di luar jaringan itu. Yang belum diukur: kasus KPI valid, 0 pesanan, field kosong, forecast, selisih angka, timeout, endpoint offline, dan peran ditolak, beserta latensi, token, kuantisasi, panjang konteks, dan versi `llama.cpp`. Penolakan angka yang tidak cocok menjadi fallback berlabel (`E19`) sudah lulus uji otomatis dengan SLM tiruan, yang bukan pengganti hasil Jetson.

- **Eksekusi Live Ulang:** Setelah variabel `MODAL_SLM_BASE_URL`, `MODAL_API_KEY`, dan `MODAL_SLM_MODEL` diisi di `.env` (ke `llama-server` Jetson, endpoint Modal GPU vLLM, maupun endpoint OpenAI-compatible open-source seperti `https://api.groq.com/openai/v1`), jalankan perintah berikut dari `apps/ai-service/`:

```bash
uv sync --extra insight --frozen
uv run --no-sync python -m app.insight.evaluation
```
