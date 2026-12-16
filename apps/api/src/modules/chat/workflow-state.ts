import type {
  ActiveWorkflowState,
  AgentChatData,
  AgentEntityScalar,
  ChatPendingConfirmationSummary,
  ChatSourceItem,
  SpecializedAgentId,
} from '@smart-catering/types';

const VALID_SPECIALIZED_AGENTS: ReadonlySet<string> = new Set<SpecializedAgentId>([
  'knowledge_agent',
  'transaction_agent',
  'complaint_agent',
  'operations_agent',
]);

const EXTERNAL_FORBIDDEN_SOURCE_CATEGORIES: ReadonlySet<string> = new Set([
  'sop',
  'internal_sop',
  'internal_operations',
  'finance_internal',
]);

function isEntityScalar(value: unknown): value is AgentEntityScalar {
  return typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean';
}

function asNonEmptyString(value: unknown): string | null {
  if (typeof value !== 'string') {
    return null;
  }
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

function extractScalarEntities(raw: unknown): Record<string, AgentEntityScalar> {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
    return {};
  }
  const result: Record<string, AgentEntityScalar> = {};
  for (const [key, value] of Object.entries(raw as Record<string, unknown>)) {
    if (isEntityScalar(value)) {
      result[key] = value;
    }
  }
  return result;
}

/**
 * Converts FastAPI AgentChatData.pending_confirmation into the ActiveWorkflowState
 * persisted on ChatSession.workflowStateJson. Returns null whenever there is no active
 * pending confirmation so stale workflow state is cleared immediately.
 */
export function serializeWorkflowState(data: AgentChatData): ActiveWorkflowState | null {
  const pending = data.pending_confirmation;
  if (!pending || typeof pending !== 'object') {
    return null;
  }

  const verifiedEntities = extractScalarEntities(pending);
  if (Object.keys(verifiedEntities).length === 0) {
    return null;
  }

  const workflowType =
    asNonEmptyString(verifiedEntities['workflow_type']) ?? 'complaint_escalation';
  const step = asNonEmptyString(verifiedEntities['step']) ?? 'awaiting_confirmation';
  // A complaint draft can outlive a topic switch, where agent_id is the agent of the new topic.
  const agentId: SpecializedAgentId =
    workflowType !== 'complaint_escalation' &&
    data.agent_id !== null &&
    VALID_SPECIALIZED_AGENTS.has(data.agent_id)
      ? data.agent_id
      : 'complaint_agent';

  return Object.freeze({
    workflow_type: workflowType,
    agent_id: agentId,
    step,
    pending_confirmation: true,
    verified_entities: Object.freeze(verifiedEntities),
  });
}

/**
 * Defensively hydrates ChatSession.workflowStateJson back into ActiveWorkflowState
 * for FastAPI POST /api/v1/agents/chat. Returns undefined if absent or malformed.
 */
export function hydrateActiveWorkflow(raw: unknown): ActiveWorkflowState | undefined {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
    return undefined;
  }
  const candidate = raw as Record<string, unknown>;
  const workflowType = asNonEmptyString(candidate['workflow_type']);
  const rawAgentId = asNonEmptyString(candidate['agent_id']);
  const step = asNonEmptyString(candidate['step']);
  const pendingConfirmation = candidate['pending_confirmation'];

  if (
    workflowType === null ||
    rawAgentId === null ||
    !VALID_SPECIALIZED_AGENTS.has(rawAgentId) ||
    step === null ||
    typeof pendingConfirmation !== 'boolean'
  ) {
    return undefined;
  }

  const verifiedEntities = extractScalarEntities(candidate['verified_entities']);

  return Object.freeze({
    workflow_type: workflowType,
    agent_id: rawAgentId as SpecializedAgentId,
    step,
    pending_confirmation: pendingConfirmation,
    verified_entities: Object.freeze(verifiedEntities),
  });
}

/**
 * Produces a UI-safe pending confirmation summary without leaking internal fields
 * such as idempotency_key or internal session IDs.
 */
export function toClientPendingConfirmation(
  raw: Readonly<Record<string, AgentEntityScalar>> | null | undefined,
): ChatPendingConfirmationSummary | null {
  if (!raw || typeof raw !== 'object') {
    return null;
  }
  const workflowType = asNonEmptyString(raw['workflow_type']) ?? 'complaint_escalation';
  const category = asNonEmptyString(raw['category']);
  const summary = asNonEmptyString(raw['summary']);
  const orderNumber = asNonEmptyString(raw['order_number']);
  const expiresAt = asNonEmptyString(raw['expires_at']);

  return Object.freeze({
    workflowType,
    ...(category !== null ? { category } : { category: null }),
    ...(summary !== null ? { summary } : { summary: null }),
    ...(orderNumber !== null ? { orderNumber } : { orderNumber: null }),
    ...(expiresAt !== null ? { expiresAt } : { expiresAt: null }),
  });
}

/**
 * Defense-in-depth source redaction for EXTERNAL audience responses.
 */
export function sanitizeExternalSources(
  sources: readonly ChatSourceItem[],
): readonly ChatSourceItem[] {
  return sources.filter(
    (item) => !EXTERNAL_FORBIDDEN_SOURCE_CATEGORIES.has(item.category.trim().toLowerCase()),
  );
}
