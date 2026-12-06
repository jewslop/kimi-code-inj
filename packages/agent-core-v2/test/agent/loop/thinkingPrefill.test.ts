import type { LlmRequest } from '@moonshot-ai/core/llm/request';
import { createUserMessage } from '@moonshot-ai/core/llm/message';
import { describe, expect, it } from 'vitest';

import {
  assertThinkingPrefillSupported,
  thinkingPrefillSupportError,
  trailingThinkingPrefill,
  withThinkingPrefill,
  type ThinkingPrefillSupport,
} from '#/agent/loop/thinkingPrefill';

const KIMI: ThinkingPrefillSupport = {
  providerType: 'kimi',
  protocol: 'openai',
  thinking: 'high',
};

function request(overrides: Partial<LlmRequest> = {}): LlmRequest {
  return {
    protocol: {
      base: { name: 'openai' } as unknown as LlmRequest['protocol']['base'],
      options: { reasoningKey: 'reasoning_content' },
    },
    model: { spec: { provider: 'kimi', name: 'kimi-for-coding' }, thinking: { effort: 'high' } },
    content: { messages: [createUserMessage('think first')] },
    attributes: { kind: 'loop', turnId: 1, step: 1 },
    ...overrides,
  } as LlmRequest;
}

function withPrefill(prefill: string | undefined): LlmRequest {
  const base = request();
  const [message] = base.content.messages;
  return {
    ...base,
    content: {
      messages: [{ ...message!, attributes: { ...message!.attributes, thinkingPrefill: prefill } }],
    },
  } as LlmRequest;
}

describe('thinkingPrefillSupportError', () => {
  it('accepts a kimi model on the openai protocol with thinking on', () => {
    expect(thinkingPrefillSupportError(KIMI)).toBeUndefined();
  });

  it('rejects other providers', () => {
    expect(thinkingPrefillSupportError({ ...KIMI, providerType: 'anthropic' })).toContain('Kimi model');
  });

  it('rejects other protocols', () => {
    expect(thinkingPrefillSupportError({ ...KIMI, protocol: 'anthropic' })).toContain('OpenAI chat protocol');
  });

  it('rejects thinking turned off', () => {
    expect(thinkingPrefillSupportError({ ...KIMI, thinking: 'off' })).toContain('/thinking');
  });

  it('throws with the same message when asserted', () => {
    expect(() => assertThinkingPrefillSupported({ ...KIMI, thinking: 'off' })).toThrow(/\/thinking/);
  });
});

describe('trailingThinkingPrefill', () => {
  it('reads the prefix from the trailing user message', () => {
    expect(trailingThinkingPrefill(withPrefill('  step one.  '))).toBe('step one.');
  });

  it('ignores a blank prefix', () => {
    expect(trailingThinkingPrefill(withPrefill('   '))).toBeUndefined();
  });

  it('ignores requests that are not loop turns', () => {
    expect(
      trailingThinkingPrefill({ ...withPrefill('step one.'), attributes: { kind: 'compaction' } }),
    ).toBeUndefined();
  });

  it('keeps the prefix when a reminder injection follows it', () => {
    const base = withPrefill('step one.');
    const reminder = {
      role: 'user' as const,
      content: [{ type: 'text' as const, text: 'reminder' }],
      attributes: { origin: { kind: 'injection' as const, variant: 'date' } },
    };
    expect(
      trailingThinkingPrefill({ ...base, content: { messages: [...base.content.messages, reminder] } }),
    ).toBe('step one.');
  });

  it('stops at a newer user prompt after the prefix', () => {
    const base = withPrefill('step one.');
    const newer = { role: 'user' as const, content: [{ type: 'text' as const, text: 'newer' }] };
    expect(
      trailingThinkingPrefill({ ...base, content: { messages: [...base.content.messages, newer] } }),
    ).toBeUndefined();
  });

  it('ignores a trailing message that is not from the user', () => {
    const base = withPrefill('step one.');
    const assistant = {
      role: 'assistant' as const,
      content: [{ type: 'text' as const, text: 'ok' }],
      toolCalls: [],
    };
    expect(
      trailingThinkingPrefill({ ...base, content: { messages: [...base.content.messages, assistant] } }),
    ).toBeUndefined();
  });
});

describe('withThinkingPrefill', () => {
  it('rides the prefix on the protocol options', () => {
    const patched = withThinkingPrefill(withPrefill('step one.'), KIMI);
    expect(patched.protocol.options).toEqual({
      reasoningKey: 'reasoning_content',
      thinkingPrefill: 'step one.',
    });
  });

  it('returns the request untouched without a prefix', () => {
    const base = request();
    expect(withThinkingPrefill(base, KIMI)).toBe(base);
  });

  it('throws when the model cannot take it', () => {
    const base = withPrefill('step one.');
    expect(() => withThinkingPrefill(base, { ...KIMI, thinking: 'off' })).toThrow(/\/thinking/);
  });
});
