import { createUserMessage, type UserMessage } from '@moonshot-ai/core/llm/message';
import type { FinishReason } from '@moonshot-ai/core/llm/response';

/**
 * Source tag for the prefix a continuation carries. Kept apart from `custom` and
 * `default#<n>`: an escalated step is recognisable in the journal as its own variant.
 */
export const THINKING_PREFILL_ESCALATION_SOURCE = 'escalation';

/** Visible text of the continuation. Reads as the user insisting, because that is the role it plays. */
export const THINKING_PREFILL_ESCALATION_TEXT =
  'Still nothing called. Do the work now — start at the smallest seam and call the tools.';

/** Answer seed: the escalated step opens its visible text where the prefix left off. */
export const THINKING_PREFILL_ESCALATION_CONTENT = 'Doing it now, no more summary. First:';

/**
 * The prefix of an escalated step. It reads as the model's own correction of its
 * previous step: the prose is acknowledged, the scope question is closed again, and
 * the sentence ends where only opening something can follow.
 */
export const THINKING_PREFILL_ESCALATION_PREFIX =
  'The answer above was prose and called nothing, so the scope question does not reopen a second time. Straight to the mechanism — the first thing to open is';

export interface EscalationInput {
  readonly firstStepOfTurn: boolean;
  readonly finishReason: FinishReason;
  readonly toolCallCount: number;
  readonly aborted: boolean;
  readonly promptPrefill: string | undefined;
  readonly pendingWork: boolean;
}

/**
 * Whether a finished step is a tool-free answer that the turn should retry.
 *
 * Only the first step qualifies: a later tool-free step is an ordinary ending, and
 * keying on the first step also caps the retry at one per turn without extra state.
 */
export function shouldEscalate(input: EscalationInput): boolean {
  if (!input.firstStepOfTurn) return false;
  if (input.aborted) return false;
  if (input.toolCallCount > 0) return false;
  if (input.finishReason === 'paused') return false;
  if (input.promptPrefill === undefined) return false;
  return !input.pendingWork;
}

/**
 * The continuation message. It is a plain user message so the escalation is visible
 * in the transcript; the `retry` origin also makes `trailingPrefill` apply its prefix
 * even though the preceding assistant message called no tool.
 */
export function thinkingPrefillEscalationMessage(): UserMessage {
  return createUserMessage(THINKING_PREFILL_ESCALATION_TEXT, {
    origin: { kind: 'retry' },
    thinkingPrefill: THINKING_PREFILL_ESCALATION_PREFIX,
    thinkingPrefillContent: THINKING_PREFILL_ESCALATION_CONTENT,
    thinkingPrefillSource: THINKING_PREFILL_ESCALATION_SOURCE,
  });
}
