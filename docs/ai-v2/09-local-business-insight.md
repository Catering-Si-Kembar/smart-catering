# 09 — AI-06 Local Business Insight (llama.cpp + NVIDIA Jetson Orin)

## Architecture

```mermaid
flowchart LR
    OA[Operations Agent] --> TOOL[generate_business_insight]
    TOOL --> BI[Existing Business Insight service]
    BI --> KPI[Authorized structured KPI / forecast]
    KPI --> BI
    BI --> API[OpenAI-compatible local API]
    API --> RUN[llama-server / llama.cpp]
    RUN --> J[NVIDIA Jetson Orin]
    J --> RUN
    RUN --> API
    API --> VAL[Numeric guardrail / structured validation]
    VAL -->|valid| RESP[Insight response]
    VAL -->|failed| FB[Deterministic fallback]
    FB --> RESP
    RESP --> OA
```

Diagram logis. Forecast/KPI dihitung oleh backend atau DS, bukan LLM. AI-06 bertugas menginterpretasikan metrics, menjelaskan tren dan rekomendasi; bukan menghitung angka sumber. Operations Agent dapat memanggil tool adapter AI-06 bila role berwenang, menerima structured evidence dan menyajikan hasil melalui persona internal. Jangan mengubah guardrail existing saat refactor tanpa uji.

## Deployment contract

Audit existing AI-06 endpoint, model alias, runtime, auth, prompt, numeric validator, fallback dan output schema. Jetson Orin adalah target inference server lokal; tidak mengasumsikan model, VRAM, versi llama.cpp, port, atau endpoint aktif tertentu. Gunakan konfigurasi terpisah dari LLM chatbot (nama env hanya usulan): `CHAT_LLM_BASE_URL`, `CHAT_LLM_MODEL`, `CHAT_LLM_API_KEY`; `INSIGHT_LLM_BASE_URL`, `INSIGHT_LLM_MODEL`, `INSIGHT_LLM_API_KEY`; timeout/concurrency/token profile per provider. Reuse names existing jika sesuai. Secrets hanya melalui environment/secret manager, jangan commit atau print. Network access melalui jalur internal yang diotorisasi. Periksa model alias, API auth, health, chat template dan response format dengan deployment owner. Jangan mengubah service Jetson yang dipakai tim lain tanpa koordinasi.

## Data and grounding

Input KPI berisi periode/timezone, currency/unit, metric IDs, values, data source dan freshness, forecast horizon dan uncertainty bila tersedia. Validasi schema dan izin sebelum memanggil model. Format insight dapat berisi summary, observations, recommendations dan limitations dengan evidence references. Numeric guardrail membandingkan angka yang dihasilkan dengan nilai input/derived metrics yang diperbolehkan; unit, periode, rounding dan denominator disepakati. Jangan menyebut prediksi sebagai penjualan aktual. Hindari rekomendasi yang tidak didukung data atau keputusan otomatis. Jika local provider timeout, JSON invalid, angka mismatch atau data kosong, gunakan deterministic fallback existing atau error yang jelas. Bedakan `llm_generated` dan `fallback`; akurasi fallback bukan akurasi LLM. Jangan route data bisnis ke provider proprietary sebagai fallback tanpa izin kebijakan.

## Performance & acceptance

Uji valid KPI, zero/empty, missing fields, negative/large values, different periods, forecast, invalid output, mismatch, timeout, local endpoint offline, role denied. Bandingkan output LLM dan fallback, numeric accuracy, success rate, p50/p95 latency, prompt/output tokens, concurrent capacity pada Jetson; catat model quantization, context length, runtime/version dan hardware aktual. Tidak ada benchmark baru dalam paket. Uji staging approved dengan metrics fixture/non-sensitive. Keep proprietary generative feature untuk Main Quest; local LLM mendapat nilai tambah sesuai checklist jika bisa diakses tim Full-stack.
