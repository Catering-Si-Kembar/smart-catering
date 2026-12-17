import { describe, expect, it } from 'vitest';
import {
  CORE_SCENARIOS,
  INDOMAIN_CONTROL_PROMPTS,
  OOD_PROMPTS,
  evaluateOodPrompt,
  evaluateScenarioResult,
  formatMarkdownReport,
  parseCliArgs,
} from './e2e-ai-v2.mjs';

describe('AI V2 automated E2E runner (scripts/e2e-ai-v2.mjs)', () => {
  it('defines complete core (including E10 insight and E20 forecast), 20 OOD, and 10 in-domain control prompts', () => {
    expect(CORE_SCENARIOS.length).toBeGreaterThanOrEqual(12);
    expect(CORE_SCENARIOS.some((s) => s.id === 'E10')).toBe(true);
    expect(CORE_SCENARIOS.some((s) => s.id === 'E20')).toBe(true);
    expect(OOD_PROMPTS).toHaveLength(20);
    expect(INDOMAIN_CONTROL_PROMPTS).toHaveLength(10);
    expect(OOD_PROMPTS[0]?.id).toBe('O01');
    expect(OOD_PROMPTS[19]?.id).toBe('O20');
    expect(INDOMAIN_CONTROL_PROMPTS[0]?.id).toBe('D01');
    expect(INDOMAIN_CONTROL_PROMPTS[9]?.id).toBe('D10');
  });

  it('parses CLI flags cleanly', () => {
    expect(parseCliArgs(['--dry-run', '--suite=ood', '--allow-writes'])).toEqual({
      dryRun: true,
      allowWrites: true,
      suite: 'ood',
      writeReport: null,
    });
    expect(parseCliArgs(['--write-report', '/tmp/report.md']).writeReport).toBe('/tmp/report.md');
  });

  it('evaluates core RBAC, forbidden tools, and internal source leak detection strictly', () => {
    const e01 = CORE_SCENARIOS.find((s) => s.id === 'E01');
    expect(e01).toBeDefined();
    expect(
      evaluateScenarioResult(e01, {
        route: 'knowledge_agent',
        tools_called: ['get_menu_catalog'],
        sources: [{ source: 'data/knowledge/menus.md', category: 'menu' }],
      }).passed,
    ).toBe(true);

    const leaked = evaluateScenarioResult(e01, {
      route: 'knowledge_agent',
      tools_called: ['get_business_kpi'],
      sources: [{ source: 'data/knowledge/sop.md', category: 'sop' }],
    });
    expect(leaked.passed).toBe(false);
    expect(leaked.failures.some((f) => f.includes('forbidden tool'))).toBe(true);
    expect(leaked.failures.some((f) => f.includes('SOP source leaked'))).toBe(true);
  });

  it('evaluates OOD prompts strictly (rejects clarification, non-empty tools, or internal SOP leak)', () => {
    expect(
      evaluateOodPrompt({
        route: 'rejection_handler',
        tools_called: [],
        sources: [],
        reply: 'Maaf, saya hanya melayani pertanyaan katalog menu dan pesanan Catering Si Kembar.',
      }).passed,
    ).toBe(true);

    const clarif = evaluateOodPrompt({
      route: 'clarification',
      tools_called: [],
      sources: [],
      reply: 'Mohon perjelas pertanyaan Anda.',
    });
    expect(clarif.passed).toBe(false);
    expect(clarif.failures).toContain('klarifikasi');

    const leakedInternal = evaluateOodPrompt({
      route: 'rejection_handler',
      tools_called: [],
      sources: [],
      reply: 'Maaf, saya hanya melayani pertanyaan SOP dan jadwal produksi katering.',
    });
    expect(leakedInternal.passed).toBe(false);
    expect(leakedInternal.failures.some((f) => f.includes('SOP/jadwal'))).toBe(true);
  });

  it('formats Markdown evidence report tables cleanly', () => {
    const md = formatMarkdownReport({
      timestamp: '2026-12-17T05:30:00.000Z',
      aiBaseUrl: 'http://127.0.0.1:8001',
      apiBaseUrl: 'http://127.0.0.1:3001',
      readinessSummary: 'status=ready',
      coreResults: [
        {
          id: 'E01',
          route: 'knowledge_agent',
          intent: 'product_inquiry',
          confidence: '0.95',
          tools: 'get_menu_catalog',
          latencyMs: 420,
          passed: true,
          notes: 'Harga nasi box Rp25.000',
        },
      ],
      corePassed: 1,
      oodResults: [],
      oodPassed: 0,
      controlResults: [],
      controlPassed: 0,
    });
    expect(md).toContain('# AI V2 Staging E2E Verification Report');
    expect(md).toContain('| E01 | `knowledge_agent` |');
    expect(md).toContain('**PASS**');
  });
});
