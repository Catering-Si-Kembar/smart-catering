# Smart Catering — AI V2 Coding Agent Context Pack

**Versi:** 2.1 · **Tanggal:** 12 Desember 2026 · **Status:** rancangan implementasi, bukan bukti fitur sudah berjalan.

Paket pengetahuan modular untuk AI coding agent (Codex, Claude Code, OpenCode, dan sejenisnya). Targetnya adalah mengembangkan AI service Smart Catering dari relevance-gated single-agent RAG menuju **Intent-Routed, Skill-Augmented, Tool-Calling Multi-Agent RAG** tanpa rewrite monorepo.

## Cara menggunakan

1. Ekstrak ZIP, tempatkan folder ini misalnya di `docs/ai-v2/` pada working copy repository. Jangan menimpa instruksi `AGENTS.md` existing di root.
2. Beri coding agent akses repository dan minta baca `AGENTS.md`, lalu `00-project-context.md` dan `01-architecture.md`.
3. Mulai dengan audit branch `dev` dan isi baseline yang masih belum terverifikasi. Baca dokumen lain berdasarkan pekerjaan yang sedang dilakukan.
4. Implementasikan per milestone, bukan seluruh paket dalam satu PR. Gunakan [prompt kickoff](12-agent-kickoff.md).
5. Dataset v1 dan diagram terbaru disertakan di `assets/`. Dataset ini adalah baseline sintetis, bukan data final. Diagram ilustratif; bila berbeda, kontrak tertulis dan hasil audit lebih diutamakan.

## Peta pengetahuan

| File                             | Fokus                                                                                                         |
| -------------------------------- | ------------------------------------------------------------------------------------------------------------- |
| `AGENTS.md`                      | Instruksi kerja dan batasan coding agent                                                                      |
| `00-project-context.md`          | Kebutuhan bisnis, Asah, kondisi awal dan audit dev                                                            |
| `01-architecture.md`             | Target arsitektur, state, shared harness, data flow                                                           |
| `02-intent-taxonomy-router.md`   | Enam kelas intent, annotation, context-aware routing                                                          |
| `03-dataset-engineering.md`      | Dataset baseline, publik, primer, sintetis, split dan quality gate                                            |
| `04-model-training-serving.md`   | Eksperimen ML, kalibrasi confidence, metrics, artifacts, serving                                              |
| `05-subagents-skills.md`         | Empat sub-agent, 19 skill, SKILL.md, registry, progressive disclosure                                         |
| `06-tool-calling-workflows.md`   | Tool contracts, dual-source retrieval, complaint escalation                                                   |
| `07-dual-chatbot-integration.md` | Internal/eksternal, WhatsApp/web, identity dan RBAC                                                           |
| `08-conversation-llm-tuning.md`  | Persona, few-shot, context, inference tuning dan eval dataset                                                 |
| `09-local-business-insight.md`   | AI-06, llama.cpp, Jetson Orin, numeric guardrail                                                              |
| `10-testing-evaluation.md`       | Pengujian ML, skills, tools, respons, integrasi dan bukti                                                     |
| `11-roadmap-delivery.md`         | Tahapan, issue/PR, dependensi, acceptance criteria, rollback                                                  |
| `12-agent-kickoff.md`            | Prompt siap kirim dan template laporan audit                                                                  |
| `13-repo-baseline-snapshot.md`   | Baseline `origin/dev` terverifikasi (14 Des 2026): struktur ai-service, endpoint, graph V1, tool, gap V1 → V2 |
| `references/SOURCES.md`          | Sumber, status verifikasi dan batasan                                                                         |

## Aset yang disertakan

- `assets/architecture-v2.png`: diagram rancangan terbaru yang menampilkan reasoning, skills dan tool calling di setiap agent. Diagram bukan bukti implementasi; jalur `other`, akses API, validasi dan eskalasi dijelaskan lengkap dalam Markdown.
- `assets/smart_catering_intent_dataset_v1.zip`: dataset awal 3.000 baris, generator, README, dan statistik.
- `assets/asah-tech-stack-checklist.pdf`: checklist Asah 2026 yang diberikan pengguna.

**Urutan otoritas:** instruksi repository dan kebutuhan yang dikonfirmasi pengguna > kontrak serta kebijakan akses yang berlaku > rancangan paket ini > diagram ilustratif. Jika terjadi konflik, dokumentasikan dan selesaikan sebelum implementasi. Jangan mengklaim hasil benchmark, status deployment, atau side quest terpenuhi tanpa bukti.

## Tambahan paket lengkap (14 Desember 2026)

Ditambahkan setelah v2.1. Dokumen 00–12, `assets/`, dan `references/` tidak diubah.

| Path                                                       | Isi                                                                                                                                                                                                                 |
| ---------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `13-repo-baseline-snapshot.md`                             | Snapshot `origin/dev` `25bd692`: struktur `apps/ai-service`, endpoint V1, graph LangGraph, 4 tool yang sudah ada, artifact relevansi V1, PR terkait, dan tabel gap V1 → V2. Dibaca dari git; test tidak dijalankan. |
| `explainer/PENJELASAN-AI-V2.md`                            | Penjelasan V2 untuk manusia (tim, penilai): alasan, perbandingan V1 vs V2, perjalanan satu pesan, komponen, akses, keamanan, data, roadmap, skenario uji, istilah, ringkasan 30 detik.                              |
| `diagrams/ae-v2-architecture.png` / `.svg`                 | Diagram arsitektur ringkas 16:9 (cocok untuk slide).                                                                                                                                                                |
| `diagrams/ae-v2-architecture-detail.png` / `.svg`          | Poster detail: skill & tool per agen, cek router/executor, konfigurasi provider, panel intent, workflow keluhan, akses, dataset.                                                                                    |
| `diagrams/interactive/ae-v2-architecture-interactive.html` | Diagram interaktif (klik node untuk penjelasan). Buka langsung di browser.                                                                                                                                          |
| `diagrams/source/`                                         | Generator diagram (`node build.mjs`, `node build-detail.mjs` → SVG) dan kandidat JSON diagram interaktif.                                                                                                           |
| `share-page/index.html`                                    | Halaman penjelasan versi web, bisa dibuka offline di browser.                                                                                                                                                       |

Semua tambahan ini **menggambarkan rancangan**, bukan bukti implementasi. Status tool E/P di diagram mengikuti dok. 06, dan sudah dicek ulang terhadap kode di dok. 13.
