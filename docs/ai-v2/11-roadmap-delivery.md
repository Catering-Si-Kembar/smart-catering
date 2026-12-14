# 11 — Incremental delivery, issue/PR plan & rollback

## Work breakdown (names/IDs proposed, not created)

| Milestone | Scope                                   | Depends on                             | Exit gate                                                    | Owner collaboration |
| --------- | --------------------------------------- | -------------------------------------- | ------------------------------------------------------------ | ------------------- |
| M0        | Audit dev + V1 baseline                 | Repo access                            | SHA, inventory, tests/status, contract gaps, refined plan    | AI/FS/DS            |
| M1        | Taxonomy + dataset engineering          | M0, DS                                 | Review, source manifest, locked splits, challenge plan       | AI/DS               |
| M2        | ML classifier train + serve             | M1                                     | ≥2 models compared, artifact + metrics, API tests            | AI/DS               |
| M3        | Shared harness + agent configs + router | M0/M2                                  | 6 classes routes, permission tests, V1 parity                | AI/FS               |
| M4        | Skills + Knowledge/Transaction          | M3, retrieval/transaction API          | Scoped skill/tool selection, actual dual-source tests        | AI/FS               |
| M5        | Complaint workflow + Operations         | M3, complaint/DS/AI-06 contracts       | Ticket/escalation, sentiment, operational tools, role checks | AI/FS/DS            |
| M6        | Dual chatbot access & integration       | M3 + identity contract                 | WA and web both profiles; history isolation                  | FS/AI               |
| M7        | Natural response tuning + local insight | M4/M5, prompt/data eval, Jetson access | Profile comparisons, numeric guardrail/local verification    | AI/DS/infra         |
| M8        | Staging E2E + docs                      | M2–M7                                  | Test evidence, checklist mapping, rollback ready             | All                 |

Parallelizable: dataset/annotation and baseline harness audit; FS complaint contract/WA identity; conversation dataset development; AI-06 endpoint audit. Merge dependent changes only when contract agreed. Do not assign fixed issue numbers or assume capacity; inspect live issue board and priorities first. Prioritize 4 in-domain specialist routes, 6-class classifier, product RAG, complaint escalation, both channels, RBAC. Start one core skill each; remaining specialized skills follow dependencies. Optional order draft, multi-label, inter-agent handoff, and LoRA are not MVP blockers. Local Business Insight is retained as existing target, not optional removal.

## PR sequence

Suggested feature branches `feat/ai-v2-intent-data`, `feat/ai-v2-intent-model`, `refactor/ai-v2-harness`, `feat/ai-v2-agents-skills`, `feat/ai-v2-complaint`, `feat/ai-v2-dual-chat`, `feat/ai-v2-response-insight`, `test/ai-v2-e2e`. Adapt to repository naming and team workflow. Do not open/update issues, push, merge or deploy unless instructed. Keep PRs independently testable and avoid destructive migrations. Link actual issue when created. PR description: why, scope, contract changes, before/after architecture, tests/results, migrations, feature flags, rollback, remaining dependencies.

## Release strategy

- Keep V1 endpoint and binary artifact until V2 verified. Feature flag `AI_V2_ENABLED` is a proposed name only. Start with test accounts and limited authorized profile; no blind production traffic duplication or side effects. If shadow prediction is used, record labels only, no tool calls/write actions.
- Separate read-only agent execution from complaint write workflow. Disable writes safely when backend contract unavailable. Retry/idempotency and reconciliation must survive rollback. Pending tickets remain persisted and owner handles resolution.
- Keep DB changes additive, preserve old chat history formats/compatibility as feasible. Backups/migration dry run according to existing process. Rollback code/model/prompt/skill version and flags, not destructive data deletion. Revalidate identity and permissions regardless version.
- Staging success includes actual integration with test backend, ChromaDB, WAHA, proprietary chat generation and local Jetson AI-06. If staging or Jetson unavailable, report blocker; do not replace evidence with mocked results.

## Definition of done

- Trained intent model six classes (≥4 in-domain per side quest), actual model prediction drives routes; sources and model comparisons documented.
- Four agents have dedicated reasoning, skills and scoped tools, reusable shared harness, bounded loops, typed failures.
- Product route performs grounded RAG; complaint creates authorized ticket and escalates to owner/PIC with verified status; Operations includes role-aware KPI/forecast/AI-06.
- Internal and external both available via WA + web; identity verification, backend per-tool permissions, separated context/history.
- Skills loaded from registry and logged by version, mandatory workflow enforced in code; no broad filesystem/SQL tools.
- Natural persona, few-shot/context/inference tuning evaluated against baseline; factual correctness maintained. Proprietary API feature and local llama.cpp Business Insight on Jetson preserved.
- ≥10 OOD tests documented; ML + skill/tool + E2E tests, evidence, known limitations, OpenAPI, README, deployment notes and diagrams updated.
- No claim of checklist completion until actual evaluation and verified workflows. Report unmet acceptance criteria explicitly.
