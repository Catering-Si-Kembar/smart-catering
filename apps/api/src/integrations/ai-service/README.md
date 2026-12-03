# Integrasi Internal `ai-service` (`apps/api/src/integrations/ai-service`)

Client HTTP internal bertipe penuh (`@smart-catering/types`) untuk komunikasi **Express API (`apps/api`) → Python FastAPI (`apps/ai-service`)** pada seluruh kapabilitas AI & Machine Learning:

- **AI-02:** `predictRelevance()`, `getRelevanceMetadata()`
- **AI-03:** `predictSentiment()`, `predictSentimentBatch()`
- **AI-04:** `queryKnowledgeBase()`, `ingestKnowledgeBase()`
- **AI-05:** `ragChat()`
- **AI-06:** `generateBusinessInsight()` _(otomatis mengunci `X-Actor-Role: ADMIN`)_
- **DS-05:** `forecastMenuDemand()`, `getForecastMetadata()`

## Contoh Pemakaian di Route Handler Express (`FS-07`, `FS-08`, `AI-07`)

```ts
import { createAiServiceClient } from '../../integrations/ai-service/index.js';

const aiClient = createAiServiceClient();

const chatResult = await aiClient.ragChat(
  {
    message: req.body.message,
    conversation_id: sessionId,
    user_role: actor.role,
    user_id: actor.id,
    history: recentTurns,
  },
  { request: req },
);
```

## Jaminan Keamanan & Ketahanan

1. Otomatis menyertakan `X-Internal-Token` (`INTERNAL_SERVICE_SECRET`), meneruskan `X-Request-Id` korelasi dari `Request` Express, dan mengatur `AbortSignal.timeout()` proporsional per beban kerja.
2. Seluruh kegagalan jaringan, timeout (`504`), rate limit (`429`), atau container AI mati (`503`) otomatis dinormalisasi ke `ApiHttpError` RFC 9457 (`handleApiError`) tanpa pernah membocorkan `INTERNAL_SERVICE_SECRET` maupun stack trace internal.
