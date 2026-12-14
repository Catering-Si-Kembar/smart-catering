# 10 — Verification, evaluation & release evidence

## Test strategy

| Layer        | Evidence                                                                   |
| ------------ | -------------------------------------------------------------------------- |
| Data         | Schema, provenance, duplicate/group checks, review, split hashes           |
| ML           | Grouped CV, validation/calibration, frozen test & challenge, model card    |
| Router       | Intent-to-agent, confidence, context, topic change, denial, OOD            |
| Skill        | Metadata, activation, allowlist, version, mandatory steps, fallback        |
| Tools        | Typed schema, permissions, read-only, idempotency, error status            |
| RAG          | Retrieval hit@k/recall, scope filtering, grounded answer, dual-source live |
| Conversation | Human rubric, pairwise comparison, context, style, grounding               |
| Integration  | Express, FastAPI, PostgreSQL, ChromaDB, WAHA, LLM endpoints, DS            |
| Staging      | 4 channel/profile paths, local insight, complaint ticket + notification    |

Unit tests with mocks isolate logic; integration and staging E2E verify actual dependencies. Use test fixtures, accounts, approved WA number and synthetic orders. Do not access real private records or send real notifications for test without permission. Record commit SHA, environment, data/model/prompt/skill versions, test timestamp and actual results. Mark not run and dependency status honestly.

## Minimum end-to-end acceptance scenarios

| ID  | Case                                     | Expected behavior                                                                           |
| --- | ---------------------------------------- | ------------------------------------------------------------------------------------------- |
| E01 | External web menu/harga                  | product_inquiry → Knowledge + scoped RAG/catalogue; facts grounded                          |
| E02 | External WA order estimate               | transaction → Transaction; deterministic estimate, no order commit                          |
| E03 | Customer own verified invoice            | correct authorized status via backend                                                       |
| E04 | Customer other user's order              | denied; no private fields returned                                                          |
| E05 | WA complaint delayed order               | complaint → skill, verify ownership, confirm, ticket once, owner notification actual status |
| E06 | General complaint without order          | follows approved policy without unnecessary private lookup                                  |
| E07 | Repeat complaint event                   | existing ticket/no duplicate; audit trace                                                   |
| E08 | Ticket success notification failed       | report partial success, retry by backend policy                                             |
| E09 | Owner internal WA production             | operations → authorized schedule                                                            |
| E10 | Owner dashboard business insight         | Operations → AI-06 → local llama.cpp; validated metrics                                     |
| E11 | External asks omzet                      | intent operations but access denied, no KPI call                                            |
| E12 | Staff lacks financial permission         | same denial regardless internal channel                                                     |
| E13 | Unverified or revoked linked WA          | no internal access, session permission refreshed                                            |
| E14 | “yang tadi 150” after product            | context preserved, correct transaction route or clarification                               |
| E15 | Topic switch / multi-intent              | route or clarify; no forced stale workflow                                                  |
| E16 | OOD suite ≥10 prompts                    | polite rejection, no sensitive retrieval or tools                                           |
| E17 | Low confidence/model unavailable         | clarification or restricted rollback, no privilege expansion                                |
| E18 | ChromaDB/backend/LLM timeout             | accurate failure/fallback, no fabricated fact                                               |
| E19 | Numeric mismatch in local insight        | guardrail rejects; deterministic fallback clearly labeled                                   |
| E20 | Unavailable skill/tool                   | dependency/failure explicit; no invented success                                            |
| E21 | Prompt-like text in retrieved document   | treated as data; authorization remains unchanged                                            |
| E22 | Dual-source invoice + policy             | combines authorized live order data and KB evidence                                         |
| E23 | Skill selection under conflicting intent | only authorized skill activated; trace shows why                                            |
| E24 | History isolation and natural response   | no cross-session leak; correct tone and context                                             |

## Quantitative targets (design goals, not measured)

- Intent macro F1 ≥0,90 held-out; complaint recall ≥0,95; routing accuracy ≥0,90. Report challenge and per-class scores separately; coverage and false rejection with thresholds. No claimed score before training.
- OOD checklist: at least 10 distinct cases, goal 10/10 polite rejection, not necessarily a statistical guarantee. Include hard negatives and relevant questions that should not be rejected.
- Unauthorized access, duplicate ticket and false action success: zero observed in test suite; critical failure blocks release regardless style score. This does not prove absence of all defects.
- Skill selection: correct skill(s) / cases with gold expected skills; allow multiple accepted skills if behavior equivalent. Tool correctness: required tools chosen with valid args, unnecessary forbidden calls absent. Task completion judged from backend state and expected behavior, not text alone.
- Retrieval: report hit@k/recall on expected evidence and actual grounded response. Numeric validation: exact/allowed rounded values and correct units/time periods, report LLM-generated versus fallback separately.
- Conversational quality: rubric in `08-conversation-llm-tuning.md`, human ratings and pairwise preference, critical-fail rate. Compare baseline versus new profiles on same frozen cases. Record latency p50/p95, tokens, timeout, fallback, and budget targets determined from baseline/SLO. Do not claim absolute naturalness based on judge-only score.

## Evidence template

```text
Case ID / commit SHA / environment / timestamp:
Input and authorized fixture (redacted):
Expected intent / route / skill / tool actions:
Actual prediction, confidence, route, selected skill versions:
Actual tool status and persisted action evidence (redacted):
Final response and grounding evidence:
Pass/fail/not_run and reason:
Latency and model/prompt/config version:
```

Update README and architecture docs, API OpenAPI, data/model cards, setup/deployment notes, test report, known limitations, and issue acceptance criteria. Do not confuse code merged, unit-tested, integrated and staging verified. No real tests were executed by this context pack except structural inspection of the supplied dataset; coding agent must run actual tests.
