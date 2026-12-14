# 12 — Copy-ready coding agent kickoff

## Master prompt

> Bertindak sebagai Senior AI Engineer, ML Engineer, dan Software Architect untuk Smart Catering. Repository: https://github.com/Catering-Si-Kembar/smart-catering, target base branch `dev`. Baca `README.md`, `AGENTS.md` dan semua dokumen konteks yang sesuai di paket `docs/ai-v2/`. Tujuan: incremental migration single-agent RAG menjadi Intent-Routed, Skill-Augmented, Tool-Calling Multi-Agent RAG dengan dua chatbot (internal/eksternal, masing-masing WhatsApp dan web). Model ML yang dilatih sendiri memiliki enam intent dan benar-benar memilih route. Empat agent (Knowledge, Transaction, Complaint, Operations) mempunyai reasoning, SKILL.md, tool allowlist dan shared LangGraph harness. Pertahankan RAG, sentiment, backend API, chat history, Business Insight lokal melalui llama.cpp di Jetson Orin, numeric guardrail, serta proprietary Gen AI untuk Main Quest. Terapkan persona dan response optimization yang natural tanpa mengarang fakta atau mengaku manusia. Gunakan dataset v1 sintetis sebagai baseline, tambahkan sumber valid sesuai strategi dataset, dan lakukan evaluasi independen.
>
> Mulai **Phase 0 / M0: audit only**. Periksa commit SHA terbaru yang tersedia, source code, issue/PR, test baseline, schema/kontrak dan integrasi deployment. Jangan melakukan implementasi atau perubahan branch dulu. Catat apa yang sudah ada versus usulan, dependency, kesenjangan terhadap checklist Asah dan target V2. Jangan menebak status yang tidak dapat diverifikasi. Keluarkan gap analysis, refined plan, daftar file aktual, kontrak yang harus dikonfirmasi, urutan PR, dan acceptance criteria. Setelah review scope, implementasi bertahap mulai dataset/model, bukan rewrite seluruh sistem. Ikuti `AGENTS.md` dan kebijakan repository. Tunjukkan hasil test aktual, jangan klaim keberhasilan yang tidak diuji.

## Format laporan audit awal

```markdown
# AI V2 — Dev baseline audit

- Repository / branch / commit SHA:
- Audit date:
- Access limitations:
- Existing tests / command / actual result:

## Existing component inventory

| Component | Actual path / issue / PR | Current status | Evidence | V2 impact |

## Gap analysis

| Requirement | Already supported? | Gap | Dependency | Acceptance evidence |

## Architecture decisions

- Reuse / refactor / new modules:
- API and RBAC contract:
- Dataset sources, availability and license:
- Complaint persistence / notification:
- WA identity linking and internal/external separation:
- LLM provider profiles and Jetson connectivity:

## Milestone plan and proposed PRs

| ID | Scope | Actual impacted files | Dependencies | Test gate | Rollback |

## Blockers and decisions requiring team input

- ...
```

## Prompt tahap berikutnya

> Lanjutkan milestone [ID] saja berdasarkan hasil audit dan plan yang telah disetujui. Baca dokumen scope terkait. Jelaskan perubahan yang diperlukan, pertahankan kompatibilitas, implementasikan, jalankan test yang relevan, perbarui dokumentasi, dan laporkan hasil aktual serta blocker. Jangan memperluas scope ke milestone lain tanpa alasan dan persetujuan. Jangan mengarang data, metrik, status tools atau hasil deployment. Jika dependency belum tersedia, dokumentasikan kontrak dan test stub secara eksplisit, jangan menyatakan fitur selesai.
