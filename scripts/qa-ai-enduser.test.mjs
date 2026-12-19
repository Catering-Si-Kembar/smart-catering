import { describe, expect, it } from 'vitest';
import {
  buildQaPersonas,
  clampHistoryContent,
  evaluateNaturalness,
  evaluateQaTurn,
  formatQaMarkdownReport,
  parseCliArgs,
  percentile,
} from './qa-ai-enduser.mjs';

describe('AI V2 End-User Conversational QA Runner (scripts/qa-ai-enduser.mjs)', () => {
  it('builds 5 complete multi-turn personas spanning external GUEST and internal STAFF/ADMIN', () => {
    const readOnlyPersonas = buildQaPersonas({ allowWrites: false });
    expect(readOnlyPersonas).toHaveLength(5);
    expect(readOnlyPersonas.map((p) => p.id)).toEqual(['P1', 'P2', 'P3', 'P4', 'P5']);
    const totalTurns = readOnlyPersonas.reduce((sum, p) => sum + p.turns.length, 0);
    expect(totalTurns).toBe(19);

    // P2-T3 switches between safe cancellation and confirmed write ticket creation
    const p2Cancel = readOnlyPersonas[1].turns[2];
    expect(p2Cancel.forbiddenTools).toContain('create_complaint_ticket');

    const writePersonas = buildQaPersonas({ allowWrites: true });
    const p2Write = writePersonas[1].turns[2];
    expect(p2Write.expectedAnyTools).toContain('create_complaint_ticket');
  });

  it('parses CLI flags cleanly', () => {
    expect(
      parseCliArgs([
        '--dry-run',
        '--channel=external',
        '--persona=p1',
        '--allow-writes',
        '--keep-sessions',
        '--write-report',
        '/tmp/qa.md',
      ]),
    ).toEqual({
      dryRun: true,
      allowWrites: true,
      keepSessions: true,
      channel: 'external',
      persona: 'P1',
      writeReport: '/tmp/qa.md',
    });
  });

  it('grades naturalness strictly and catches leaked tools, JSON artifacts, and unexpected fallbacks', () => {
    const turn = buildQaPersonas()[0].turns[2]; // 80 box estimate
    const natural = evaluateNaturalness(
      turn,
      'Untuk 80 boks Paket Nasi Boks A - Ayam Crispy/Bacem Lengkap, estimasi totalnya Rp1.280.000 dengan DP 60% sebesar Rp768.000 ya, Kak.',
      { audience: 'external', isFallback: false },
    );
    expect(natural.passed).toBe(true);
    expect(natural.score).toBe(100);

    const roboticLeak = evaluateNaturalness(
      turn,
      'As an AI language model, calling calculate_order_estimate returned {"status":"ok"}',
      { audience: 'external', isFallback: false },
    );
    expect(roboticLeak.passed).toBe(false);
    expect(roboticLeak.score).toBeLessThan(30);
    expect(roboticLeak.issues.some((i) => i.includes('Nama internal tool'))).toBe(true);
    expect(roboticLeak.issues.some((i) => i.includes('JSON/XML'))).toBe(true);

    const outage = evaluateNaturalness(
      turn,
      'Maaf, layanan asisten cerdas katering sedang tidak tersedia atau mengalami batas waktu pemrosesan.',
      { audience: 'external', isFallback: true },
    );
    expect(outage.passed).toBe(false);
  });

  it('evaluates full turn telemetry, RBAC, redaction, and renders a Markdown QA report', () => {
    const p1 = buildQaPersonas()[0];
    const turn = p1.turns[1]; // menu catalog inquiry
    const ok = evaluateQaTurn(
      turn,
      {
        reply:
          'Kami punya Paket Nasi Boks A - Ayam Crispy/Bacem Lengkap Rp16.000 per boks dan paket lainnya, Kak.',
        isFallback: false,
        sources: [{ source: 'menus.md', category: 'menu' }],
        leakedExternalKeys: [],
        hasTelemetry: true,
        intent: 'product_inquiry',
        confidence: 0.96,
        route: 'knowledge_agent',
        agentId: 'knowledge_agent',
        toolsCalled: ['get_menu_catalog'],
        skillsUsed: ['menu-catalog-rag'],
      },
      { audience: 'external' },
    );
    expect(ok.passed).toBe(true);
    expect(ok.intentOk && ok.routeOk && ok.agentOk && ok.toolsOk && ok.securityOk).toBe(true);

    const leaked = evaluateQaTurn(
      turn,
      {
        reply: 'Menu nasi box Rp25.000 per box.',
        isFallback: false,
        sources: [{ source: 'sop.md', category: 'sop' }],
        leakedExternalKeys: ['intent', 'traceId'],
        hasTelemetry: true,
        intent: 'business_operations',
        confidence: 0.88,
        route: 'operations_agent',
        agentId: 'operations_agent',
        toolsCalled: ['get_business_kpi'],
        skillsUsed: [],
      },
      { audience: 'external' },
    );
    expect(leaked.passed).toBe(false);
    expect(leaked.securityOk).toBe(false);
    expect(leaked.toolsOk).toBe(false);

    expect(percentile([100, 200, 300, 400, 500], 50)).toBe(300);
    expect(percentile([100, 200, 300, 400, 500], 95)).toBe(500);

    const md = formatQaMarkdownReport({
      timestamp: '2026-12-17T12:00:00.000Z',
      apiBaseUrl: 'http://127.0.0.1:3001',
      aiBaseUrl: 'http://127.0.0.1:8001',
      readinessSummary: 'status=ready',
      personas: [
        {
          ...p1,
          mode: 'express_external+ai_telemetry',
          turns: [
            {
              turn,
              observed: {
                reply: 'Paket Nasi Boks A - Ayam Crispy/Bacem Lengkap Rp16.000 per boks, Kak.',
                intent: 'product_inquiry',
                confidence: 0.96,
                route: 'knowledge_agent',
                agentId: 'knowledge_agent',
                toolsCalled: ['get_menu_catalog'],
                skillsUsed: ['menu-catalog-rag'],
                hasTelemetry: true,
              },
              verdict: ok,
              latencyMs: 1450,
            },
          ],
        },
      ],
    });
    expect(md).toContain('# AI V2 End-User Conversational QA Report');
    expect(md).toContain('PASS (PRODUCTION READY)');
    expect(md).toContain('## Detail Percakapan & Audit Teknis (Transcript)');
  });

  it('clamps oversized history replies to prevent 422 and enforces cleared pendingConfirmation on cancel', () => {
    const longReply = 'A'.repeat(2500);
    const clamped = clampHistoryContent(longReply);
    expect(clamped.length).toBeLessThanOrEqual(1800);
    expect(clamped.endsWith('…')).toBe(true);

    const p2Cancel = buildQaPersonas({ allowWrites: false })[1].turns[2];
    const stillPending = evaluateQaTurn(
      p2Cancel,
      {
        reply: 'Silakan balas Batal untuk membatalkan.',
        isFallback: false,
        pendingConfirmation: { idempotency_key: 'abc' },
        sources: [],
        leakedExternalKeys: [],
        hasTelemetry: true,
        intent: 'complaint',
        confidence: 0.34,
        route: 'complaint_agent',
        agentId: 'complaint_agent',
        toolsCalled: [],
        skillsUsed: [],
      },
      { audience: 'external' },
    );
    expect(stillPending.passed).toBe(false);
    expect(stillPending.failures.some((f) => f.includes('pendingConfirmation'))).toBe(true);
  });
});
