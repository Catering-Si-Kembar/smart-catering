# 13 — Repo baseline snapshot (`origin/dev`, 14 Des 2026)

> Ditambahkan setelah paket v2.1. Isinya dibaca langsung dari git (`git ls-tree` / `git show` pada `origin/dev`) dan daftar PR GitHub. **Test tidak dijalankan** untuk snapshot ini. Snapshot ini mengisi sebagian bagian "Baseline indikatif" di `00-project-context.md`, tetapi bukan pengganti audit M0. Commit di `dev` terus bergerak, jadi cek ulang SHA sebelum mulai.

- Repository: `Catering-Si-Kembar/smart-catering`
- Branch: `dev`
- Commit: `25bd692ba655453935d4a29d7ecd2bd206a75b50` (14 Des 2026, merge PR #82)
- Cara verifikasi ulang: `git fetch && git log origin/dev -1` dan `git ls-tree -r --name-only origin/dev apps/ai-service`

## 1. Struktur `apps/ai-service/app/` saat ini

| Folder / file                                                                          | Isi yang terverifikasi                                                                                                   | Relevansi V2                                           |
| -------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------ |
| `main.py`, `routers.py`                                                                | App FastAPI, router `/api/v1`, `/health`, `/openapi.json`, `/docs`                                                       | Titik tambah endpoint V2                               |
| `config.py`, `context.py`, `contracts.py`, `http_pool.py`, `errors.py`, `responses.py` | Konfigurasi, konteks request, kontrak, pool HTTP async (PR #77), error RFC 9457, envelope                                | Dipakai ulang oleh harness                             |
| `ml/relevance/`                                                                        | `train.py`, `inference.py`, `preprocess.py`, artifact JSON                                                               | **AI-02 V1**, disimpan untuk rollback                  |
| `ml/sentiment/`                                                                        | `train.py`, `inference.py`, `preprocess.py`, artifact JSON                                                               | **AI-03**, kandidat adapter `predict_sentiment`        |
| `ml/forecasting/`                                                                      | Hanya `README.md`                                                                                                        | Forecast dari tim DS (lihat PR #88 yang masih terbuka) |
| `rag/`                                                                                 | `graph.py`, `tools.py`, `adapters.py`, `service.py`, `guardrails.py`, `prompts.py`, `ports.py`, `schemas.py`             | **AI-05**, sumber ekstraksi shared harness             |
| `chroma/`                                                                              | `client.py`, `embedding.py`, `ingest.py`, `chunker.py`, `paraphrase_eval.py`, `schemas.py`                               | **AI-04/AI-08**, KB untuk Knowledge Agent              |
| `insight/`                                                                             | `service.py`, `guardrails.py`, `fallback.py`, `modal_client.py`, `prompts.py`, `evaluation.py`, `ports.py`, `schemas.py` | **AI-06**, adapter `generate_business_insight`         |

**Belum ada:** `ml/intent/`, `agents/`, `skills/`, registry skill, maupun endpoint `predict-intent` atau `agents/chat`. Semua komponen V2 di bagian ini masih berstatus _new_.

## 2. Endpoint yang ada (prefix `/api/v1`)

| Method | Path                                                   | Modul          |
| ------ | ------------------------------------------------------ | -------------- |
| GET    | `/health`, `/readiness`                                | Status layanan |
| POST   | `/ml/predict-relevance`                                | AI-02 V1       |
| GET    | `/ml/relevance/metadata`                               | AI-02 V1       |
| POST   | `/ml/predict-sentiment`, `/ml/predict-sentiment/batch` | AI-03          |
| POST   | `/rag/chat`                                            | AI-05          |
| POST   | `/insight/generate`                                    | AI-06          |
| POST   | `/chroma/query`, `/chroma/ingest`                      | AI-04          |

Di luar prefix ada `/health` (GET/HEAD), `/openapi.json`, dan `/docs`. Endpoint V2 yang diusulkan (`/ml/predict-intent`, `/ml/intent/metadata`, `/agents/chat`) **belum ada**. Rute V1 di atas harus dipertahankan selama migrasi.

## 3. Graph LangGraph V1 (`rag/graph.py`)

```text
START → guardrail_check
guardrail_check  ─ blocked       → finalize
                 ─ continue      → relevance_gate
relevance_gate   ─ out_of_domain → finalize
                 ─ continue      → agent_reason
agent_reason     ─ call_tools    → execute_tools
                 ─ done          → finalize
execute_tools    ─ continue      → agent_reason
                 ─ done          → finalize
finalize → END
```

- Batas loop tool: `max_tool_iterations = 3` (nilai default konstruktor).
- Di V2, node `relevance_gate` digantikan `classify_intent → authorize_and_route`. Node `agent_reason ⇄ execute_tools` menjadi subgraph per agen di shared harness.

## 4. Tool yang sudah ada (`rag/tools.py`)

| Tool                                                                                                                                                                                                                                                              | Status di paket (dok. 06) | Terverifikasi di kode          |
| ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------- | ------------------------------ |
| `search_catering_knowledge`                                                                                                                                                                                                                                       | E                         | ✅                             |
| `get_order_details`                                                                                                                                                                                                                                               | E                         | ✅                             |
| `get_production_schedule`                                                                                                                                                                                                                                         | E                         | ✅                             |
| `get_invoice_and_payment_status`                                                                                                                                                                                                                                  | E                         | ✅                             |
| `get_menu_catalog`, `calculate_order_estimate`, `predict_sentiment` (sebagai tool), `create_complaint_ticket`, `notify_owner`, `get_complaint_status`, `get_business_kpi`, `get_sales_summary`, `get_demand_forecast`, `generate_business_insight` (sebagai tool) | P                         | ❌ belum ada sebagai tool agen |

Keempat tool E memang ada. Tool yang lain bergantung pada kontrak backend/DS. Modul API Express yang sudah di-merge dan mungkin bisa dipakai: FS-05 pesanan & jadwal (#64), FS-06 invoice (#63), FS-08 analytics overview + AI insight (#95), dan FS-09 reminders (#69, #93). FS-04 menu & kalkulator (#83) **masih terbuka**. Kontrak tiket keluhan belum ditemukan dalam snapshot ini; perlu diaudit di `apps/api`.

## 5. Model relevansi V1 (artifact `relevance_metadata.json`)

| Field                  | Nilai                                                 |
| ---------------------- | ----------------------------------------------------- |
| `modelVersion`         | `relevance_lr_v1.0`                                   |
| Algoritma              | LogisticRegression (tuned), `class_weight='balanced'` |
| Kelas                  | `relevant`, `out_of_domain`                           |
| `confidenceThreshold`  | 0,6                                                   |
| Dataset                | 481 sampel, `isSynthetic: true`                       |
| F1 pada threshold 0,60 | 1,0000 (confusion `[[62,0],[0,35]]`)                  |
| F1 pada threshold 0,50 | 0,9764                                                |

Skor sempurna berasal dari test set sintetis yang kecil. Skor ini tidak bisa dipindahkan ke model 6 kelas, dan threshold 0,6 harus dipilih ulang (lihat dok. 02 dan 04).

## 6. Test yang ada (`apps/ai-service/tests/`)

Ada 20 file test, antara lain:

- `test_agentic_rag.py`
- `test_r5_relevance_rag_integration.py`
- `test_relevance_*`
- `test_sentiment_*`
- `test_business_insight.py`
- `test_ai04_chroma_knowledge.py`
- `test_ai08_embedding_benchmark.py`
- `test_ae_hardening.py` (PR #77)
- `test_v1_contracts.py`
- `test_openapi_routes.py`

`test_v1_contracts.py` dan `test_openapi_routes.py` menjadi penjaga paritas V1 selama migrasi. Jalankan test baseline dengan `uv run pytest --cov=app` di `apps/ai-service/` (hasilnya belum direkam di snapshot ini).

## 7. PR terbaru yang relevan untuk V2

| PR        | Tanggal merge | Isi                                                                                 | Dampak ke V2                           |
| --------- | ------------- | ----------------------------------------------------------------------------------- | -------------------------------------- |
| #65       | 7 Des         | AI-06 live eval 10 laporan + hardening klien OpenAI-compatible                      | Dasar adapter insight                  |
| #66       | 8 Des         | AI insight via llama.cpp LAN (Qwen3.5) + Express lewat Cloudflare Tunnel            | Jalur LLM lokal                        |
| #77       | 11 Des        | Hardening FastAPI auth, observability/budget RAG, reset/prune Chroma, async pooling | Wajib dibaca sebelum ekstraksi harness |
| #80       | 11 Des        | FS-13: X-API-Key antara BFF dan Express                                             | Model service auth                     |
| #81       | 12 Des        | FS-12A: halaman `/chat` & `/notifikasi` live via BFF                                | UI chat internal sudah tersambung      |
| #87       | 12 Des        | AI-06: sinkronisasi hosting llama.cpp di Jetson + status dataset sintetis final     | Konfirmasi target Jetson               |
| #84       | 14 Des        | Seed 9 dataset CSV sintetis DS (idempotent)                                         | Data uji backend                       |
| #95 / #96 | 14 Des        | FS-08 analytics overview, AI insight, PDF + UI `/analitik` live                     | Calon sumber `get_business_kpi`        |

**PR terbuka (14 Des):**

- #83 FS-04 menu & kalkulator bahan: calon sumber `get_menu_catalog` dan `calculate_order_estimate`
- #88 DS-01..06 pipeline + forecasting API: calon sumber `get_demand_forecast`
- #90 FS-04 konfirmasi resep PIC
- #85, #86 EDA tim DS

## 8. Ringkasan gap V1 → V2

| Kebutuhan V2                          | Status di `dev` | Gap                                                                                      |
| ------------------------------------- | --------------- | ---------------------------------------------------------------------------------------- |
| Classifier intent 6 kelas             | ❌              | Dataset v1 sudah ada di `assets/`; training, artifact, dan endpoint belum                |
| Router role-aware                     | ❌              | Identitas/audience dari Express ke FastAPI perlu kontrak                                 |
| 4 agen + shared harness               | ⚠️ sebagian     | Graph single-agent dan 4 tool sudah ada; perlu ekstraksi menjadi `AgentConfig` + factory |
| Skill registry `SKILL.md`             | ❌              | Belum ada folder atau loader                                                             |
| Workflow keluhan (tiket + notifikasi) | ❌ di AI        | Kontrak backend tiket belum ditemukan                                                    |
| Operations: KPI/forecast/insight      | ⚠️              | Insight ada (AI-06); KPI dan forecast menunggu #88 dan kontrak analytics (#95)           |
| Dua profil WA + web                   | ⚠️              | WAHA, `/chat` UI, dan X-API-Key ada; identity linking internal/eksternal belum           |
| LLM lokal Jetson                      | ✅ jalur ada    | Ukur p50/p95 dan kapasitas di Jetson (M7)                                                |
