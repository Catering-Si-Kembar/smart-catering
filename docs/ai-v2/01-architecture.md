# 01 — Target architecture & runtime design

**Nama desain:** Intent-Routed, Skill-Augmented, Tool-Calling Multi-Agent RAG (single AI microservice). Multi-agent di sini berarti agen spesialis dengan konteks instruksi dan kemampuan tool yang berbeda; bukan empat server/model yang harus berjalan terpisah, bukan autonomous multi-agent collaboration tanpa batas.

## High-level diagram

```mermaid
flowchart TD
    EW[External WhatsApp] --> W[WAHA Gateway]
    IW[Internal WhatsApp] --> W
    EP[External Web Next.js] --> B[Express API]
    IP[Internal Dashboard Next.js] --> B
    W --> B
    B --> ID[Trusted identity / RBAC / session]
    ID --> G[FastAPI: Guardrail and Context Resolver]
    G --> M[Trained ML Intent Classifier]
    M --> R{Role-aware Router}
    R -->|product_inquiry| K[Knowledge Agent]
    R -->|transaction| T[Transaction Agent]
    R -->|complaint| C[Complaint Agent]
    R -->|business_operations| O[Operations Agent]
    R -->|other| GH[General Handler]
    R -->|out_of_domain| RH[Rejection Handler]
    R -->|uncertain| CL[Clarification]
    R -->|unauthorized| AD[Access Denied]
    K --> H[Shared LangGraph Harness]
    T --> H
    C --> H
    O --> H
    H <-->|reason and tool results| L[Chat LLM / proprietary API]
    H --> S[Skill Registry and Loader]
    H --> X[Scoped Tool Executor]
    X --> V[(ChromaDB: public / internal KB)]
    X --> A[Authorized Express Tools API]
    A --> P[(PostgreSQL)]
    A --> N[Complaint ticket / notify owner]
    X --> SM[Sentiment model]
    X --> DS[DS Forecast / KPI]
    X --> BI[Business Insight Service]
    BI --> J[llama.cpp on NVIDIA Jetson Orin]
    J --> NG[Numeric Guardrail / Fallback]
    NG --> BI
    H --> F[Persona-aware final response and grounding validation]
    GH --> F
    RH --> F
    CL --> F
    AD --> F
    F --> B2[Express: persist status / chat history]
    B2 --> OUT[Reply to original web or WA channel]
```

Diagram ini adalah peta hubungan logis, bukan urutan jaringan literal seluruh tools. Business Insight mengambil structured metrics melalui kontrak yang terverifikasi; loop dan hasil tools kembali ke agent. Koneksi PostgreSQL melalui backend, bukan query bebas oleh LLM. Referensi gambar ada di `assets/architecture-v2.png`.

## Lapisan dan kontrak

| Layer        | Tanggung jawab                                                                               |
| ------------ | -------------------------------------------------------------------------------------------- |
| Channel      | Web atau WhatsApp untuk kedua profile; tidak menetapkan role sendiri                         |
| Backend      | Autentikasi, identity resolution, tenant/ownership bila berlaku, RBAC, history, business API |
| AI entry     | Validasi input, guardrail, context resolution dan trusted context                            |
| Router       | Prediksi model ML, keputusan deterministik, fallback dan authorized agent selection          |
| Sub-agent    | Prompt, skills, reasoning, scoped tool calling, state tugas                                  |
| Harness      | Registry/loader, client LLM, executor, timeouts, bounded loop, observability, memory         |
| Data/ML      | ChromaDB, backend API, sentiment, forecasting, local Business Insight                        |
| Finalization | Natural response, validasi klaim, status aktual, persist ke backend                          |

## State konseptual

Field berikut adalah usulan domain contract, bukan nama kelas aktual.

```python
# Pseudocode; adapt to audited Pydantic / LangGraph state.
AgentState = {
    "request_id": "...", "session_id": "...", "channel": "whatsapp|web",
    "trusted_identity": "server-resolved reference", "audience": "internal|external",
    "permissions": [], "message": "...", "history": [],
    "active_workflow": None, "verified_entities": {},
    "intent_prediction": None, "route": None, "agent_id": None,
    "selected_skills": [], "allowed_tools": [], "tool_results": [],
    "iteration_count": 0, "pending_confirmation": None,
    "status": "pending", "response": None, "trace_id": "..."
}
```

Trusted identity/permissions bukan data yang ditulis LLM. Simpan state seperlunya, scoped ke identity/audience/channel/session; verifikasi ulang izin tiap request/tool. History dan retrieved content adalah data, bukan instruksi otoritatif. Jangan memasukkan seluruh chat history bila ringkasan state yang terbatas sudah cukup. Sertakan sumber dan waktu data jika diperlukan.

## Graph dan lifecycle

`guard → resolve_context → classify_intent → authorize_and_route → run_specialized_subgraph → finalize → persist/return`. Di subgraph: `select_skill → load_skill → reason → execute_authorized_tools → reason (bounded) → compose`. Handler penolakan/clarification dapat deterministik. Jika skill/tool gagal, kembalikan status typed yang akurat; jangan pura-pura sukses. Gunakan batas loop existing sebagai starting point (sebelumnya dilaporkan 3 putaran tool call; audit dahulu), timeout dan jumlah call maksimum per request. Side effects wajib dipisahkan dari retry generasi. Untuk workflow pending, state dapat dilanjutkan pada turn berikutnya, bukan menunggu manusia di satu request.

## Usulan struktur kode

```text
apps/ai-service/app/
  agents/          # graph, state, router, registry, harness, agent configs
  skills/          # per-agent directories + shared SKILL.md
  prompts/         # base, persona, few-shot, prompt version
  ml/intent/       # inference, metadata, artifact loader
  rag/             # reusable existing retrieval, adapters, tools
  insight/         # existing local/business insight pipeline
  api/             # extend compatible endpoints
```

Ikuti struktur repo setelah audit; jangan membuat folder duplikat bila sudah ada package yang lebih tepat. Agent config dapat berupa data/config dan factory subgraph; tidak perlu empat implementasi runner berbeda. Keep feature flag dan V1 compatibility selama migrasi. Multi-agent handoff / multi-label dapat ditambahkan jika ada kebutuhan setelah MVP; model intent masih single-label.
