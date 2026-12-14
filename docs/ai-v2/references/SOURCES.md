# References & verification status

## User-provided basis

- `../assets/asah-tech-stack-checklist.pdf`: Asah 2026 Tech Stack Checklist, pp. 1–2, Main Quest and Side Quest Gen AI; source for requirements, not an implementation report.
- `../assets/architecture-v2.png`: latest illustrative architecture from conversation, including four agents with reasoning/skills/tools, both WhatsApp channels, local Business Insight. Not verified source code. Some routing details are simplified; written contracts prevail.
- `../assets/smart_catering_intent_dataset_v1.zip`: supplied synthetic baseline with generator, stats and dataset README. CSV structural counts rechecked for this pack; model and labels not independently validated by humans.
- Advisor mentoring screenshots and user's description in conversation: skill-augmented agents, ML intent routing, internal/external chatbots, natural conversational responses. Exact verbal advisor instruction beyond user's account not independently known.

## Project repository pointers (audit on actual dev required)

- https://github.com/Catering-Si-Kembar/smart-catering/tree/dev
- https://github.com/Catering-Si-Kembar/smart-catering/blob/dev/apps/ai-service/README.md
- https://github.com/Catering-Si-Kembar/smart-catering/blob/dev/apps/ai-service/app/rag/graph.py
- https://github.com/Catering-Si-Kembar/smart-catering/blob/dev/apps/ai-service/app/rag/tools.py
- https://github.com/Catering-Si-Kembar/smart-catering/issues/16
- https://github.com/Catering-Si-Kembar/smart-catering/issues/17
- https://github.com/Catering-Si-Kembar/smart-catering/issues/18
- https://github.com/Catering-Si-Kembar/smart-catering/issues/19
- https://github.com/Catering-Si-Kembar/smart-catering/issues/20
- https://github.com/Catering-Si-Kembar/smart-catering/issues/21
- https://github.com/Catering-Si-Kembar/smart-catering/issues/22
- https://github.com/Catering-Si-Kembar/smart-catering/pull/33
- https://github.com/Catering-Si-Kembar/smart-catering/pull/36
- https://github.com/Catering-Si-Kembar/smart-catering/pull/39
- https://github.com/Catering-Si-Kembar/smart-catering/pull/43
- https://github.com/Catering-Si-Kembar/smart-catering/pull/55
- https://github.com/Catering-Si-Kembar/smart-catering/pull/59

Pointers come from earlier project discussion. No fresh repository audit, commit SHA, issue/PR status verification, live endpoint verification or independent test execution was performed for this pack. Paths/status may have changed. Coding agent must verify before implementing.

## Dataset candidates (not imported in v1)

- Bitext Restaurants: https://huggingface.co/datasets/bitext/Bitext-restaurants-llm-chatbot-training-dataset
- Bitext Customer Support: https://www.kaggle.com/datasets/bitext/training-dataset-for-chatbotsvirtual-assistants
- Amazon MASSIVE: https://huggingface.co/datasets/AmazonScience/massive
- IndoCamRest (optional): https://huggingface.co/datasets/SEACrowd/indocamrest

These are candidates for evaluation, not claims of licensing clearance or availability. Check dataset card, license, schema, provenance, and distribution rules at acquisition. Record exact version and transforms. Never mark v1 synthetic rows as public-adapted or primary.

## Technical references to consult during implementation

- Agent Skills specification: https://agentskills.io/specification
- LangChain skills pattern: https://docs.langchain.com/oss/python/langchain/multi-agent/skills
- LangChain Deep Agents skills: https://docs.langchain.com/oss/python/deepagents/skills
- LangGraph overview: https://docs.langchain.com/oss/python/langgraph/overview
- scikit-learn Pipeline: https://scikit-learn.org/stable/modules/generated/sklearn.pipeline.Pipeline.html
- scikit-learn StratifiedGroupKFold: https://scikit-learn.org/stable/modules/generated/sklearn.model_selection.StratifiedGroupKFold.html
- scikit-learn probability calibration: https://scikit-learn.org/stable/modules/calibration.html
- OpenAI model optimization: https://developers.openai.com/api/docs/guides/model-optimization
- llama.cpp server: https://github.com/ggml-org/llama.cpp/blob/master/tools/server/README.md

Technical links are reference pointers, not newly verified documentation. Check current versions and compatibility with repository lockfiles before use. All exact API paths, parameter ranges, metrics thresholds, counts (other than inspected baseline data), skill lists and folder structures are design proposals subject to audit and evaluation.
