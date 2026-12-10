import { describe, expect, it } from 'vitest';

import {
  shouldEscalate,
  THINKING_PREFILL_ESCALATION_SOURCE,
  THINKING_PREFILL_ESCALATION_TEXT,
  thinkingPrefillEscalationMessage,
  type EscalationInput,
} from '#/agent/loop/thinkingPrefillEscalation';

function input(overrides: Partial<EscalationInput> = {}): EscalationInput {
  return {
    firstStepOfTurn: true,
    finishReason: 'completed',
    toolCallCount: 0,
    aborted: false,
    promptPrefill: 'the seam is the parser.',
    pendingWork: false,
    ...overrides,
  };
}

describe('shouldEscalate', () => {
  it('escalates a tool-free first step of a prefilled prompt', () => {
    expect(shouldEscalate(input())).toBe(true);
  });

  it('leaves later steps alone', () => {
    expect(shouldEscalate(input({ firstStepOfTurn: false }))).toBe(false);
  });

  it('leaves steps that called a tool alone', () => {
    expect(shouldEscalate(input({ toolCallCount: 2 }))).toBe(false);
  });

  it('leaves turns whose prompt carried no prefix alone', () => {
    expect(shouldEscalate(input({ promptPrefill: undefined }))).toBe(false);
  });

  it('leaves an aborted step alone', () => {
    expect(shouldEscalate(input({ aborted: true }))).toBe(false);
  });

  it('leaves a paused step alone', () => {
    expect(shouldEscalate(input({ finishReason: 'paused' }))).toBe(false);
  });

  it('escalates a truncated step, which also ended without a tool', () => {
    expect(shouldEscalate(input({ finishReason: 'truncated' }))).toBe(true);
  });

  it('leaves a step alone when something is already queued behind it', () => {
    expect(shouldEscalate(input({ pendingWork: true }))).toBe(false);
  });
});

describe('thinkingPrefillEscalationMessage', () => {
  it('is a retry user message that carries its own prefix', () => {
    const message = thinkingPrefillEscalationMessage();
    expect(message.role).toBe('user');
    expect(message.attributes?.origin).toEqual({ kind: 'retry' });
    expect(message.attributes?.thinkingPrefillSource).toBe(THINKING_PREFILL_ESCALATION_SOURCE);
    expect(message.attributes?.thinkingPrefill?.length).toBeGreaterThan(0);
    expect(message.content).toEqual([{ type: 'text', text: THINKING_PREFILL_ESCALATION_TEXT }]);
  });
});
