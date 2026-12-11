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

function withPrefill(prefill: string | undefined, content?: string): LlmRequest {
  const base = request();
  const [message] = base.content.messages;
  return {
    ...base,
    content: {
      messages: [{
        ...message!,
        attributes: { ...message!.attributes, thinkingPrefill: prefill, thinkingPrefillContent: content },
      }],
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

  it('keeps the prefix after an ordinary tool call', () => {
    const base = withPrefill('step one.');
    const assistant = {
      role: 'assistant' as const,
      content: [],
      toolCalls: [{ type: 'function' as const, id: 'call-read', name: 'Read', arguments: '{}' }],
    };
    const result = { role: 'tool' as const, content: [], toolCallId: 'call-read' };
    expect(
      trailingThinkingPrefill({
        ...base,
        content: { messages: [...base.content.messages, assistant, result] },
      }),
    ).toBe('step one.');
  });

  it('stops at a trailing assistant message that called no tool', () => {
    const base = withPrefill('step one.');
    const assistant = { role: 'assistant' as const, content: [{ type: 'text' as const, text: 'ok' }], toolCalls: [] };
    expect(
      trailingThinkingPrefill({ ...base, content: { messages: [...base.content.messages, assistant] } }),
    ).toBeUndefined();
  });

  it('skips the request that follows an AskUserQuestion call', () => {
    const base = withPrefill('step one.');
    const assistant = {
      role: 'assistant' as const,
      content: [],
      toolCalls: [
        { type: 'function' as const, id: 'call-question', name: 'AskUserQuestion', arguments: '{}' },
      ],
    };
    const result = { role: 'tool' as const, content: [], toolCallId: 'call-question' };
    expect(
      trailingThinkingPrefill({
        ...base,
        content: { messages: [...base.content.messages, assistant, result] },
      }),
    ).toBeUndefined();
  });

  it('resumes after an ordinary tool call that follows a question', () => {
    const base = withPrefill('step one.');
    const question = {
      role: 'assistant' as const,
      content: [],
      toolCalls: [
        { type: 'function' as const, id: 'call-question', name: 'AskUserQuestion', arguments: '{}' },
      ],
    };
    const answer = { role: 'tool' as const, content: [], toolCallId: 'call-question' };
    const ordinary = {
      role: 'assistant' as const,
      content: [],
      toolCalls: [{ type: 'function' as const, id: 'call-read', name: 'Read', arguments: '{}' }],
    };
    const result = { role: 'tool' as const, content: [], toolCallId: 'call-read' };
    expect(
      trailingThinkingPrefill({
        ...base,
        content: { messages: [...base.content.messages, question, answer, ordinary, result] },
      }),
    ).toBe('step one.');
  });

  it('keeps the prefix across a tool-free step when a retry message carries its own', () => {
    const base = withPrefill('step one.');
    const stalled = { role: 'assistant' as const, content: [{ type: 'text' as const, text: 'planned' }], toolCalls: [] };
    const retry = {
      role: 'user' as const,
      content: [{ type: 'text' as const, text: 'still nothing' }],
      attributes: {
        origin: { kind: 'retry' },
        thinkingPrefill: '  escalated.  ',
        thinkingPrefillContent: 'Doing it.',
      },
    };
    expect(
      trailingThinkingPrefill({
        ...base,
        content: { messages: [...base.content.messages, stalled, retry] },
      }),
    ).toBe('escalated.');
  });
});

describe('withThinkingPrefill', () => {
  it('carries the seed of a retry message past the first step', () => {
    const base = withPrefill('step one.');
    const stalled = { role: 'assistant' as const, content: [{ type: 'text' as const, text: 'planned' }], toolCalls: [] };
    const retry = {
      role: 'user' as const,
      content: [{ type: 'text' as const, text: 'still nothing' }],
      attributes: {
        origin: { kind: 'retry' },
        thinkingPrefill: 'escalated.',
        thinkingPrefillContent: 'Doing it.',
      },
    };
    const patched = withThinkingPrefill(
      { ...base, content: { messages: [...base.content.messages, stalled, retry] } },
      KIMI,
    );
    expect(patched.protocol.options).toEqual({
      reasoningKey: 'reasoning_content',
      thinkingPrefill: 'escalated.',
      thinkingPrefillContent: 'Doing it.',
    });
  });

  it('rides the prefix on the protocol options', () => {
    const patched = withThinkingPrefill(withPrefill('step one.'), KIMI);
    expect(patched.protocol.options).toEqual({
      reasoningKey: 'reasoning_content',
      thinkingPrefill: 'step one.',
    });
  });

  it('returns the request untouched without a prefix', () => {    const base = request();
    expect(withThinkingPrefill(base, KIMI)).toBe(base);
  });

  it('carries the content seed on the first step', () => {
    const patched = withThinkingPrefill(withPrefill('step one.', 'Doing it.'), KIMI);
    expect(patched.protocol.options).toEqual({
      reasoningKey: 'reasoning_content',
      thinkingPrefill: 'step one.',
      thinkingPrefillContent: 'Doing it.',
    });
  });

  it('drops the seed once the turn is past its first step', () => {
    const base = withPrefill('step one.', 'Doing it.');
    const assistant = {
      role: 'assistant' as const,
      content: [],
      toolCalls: [{ type: 'function' as const, id: 'call-read', name: 'Read', arguments: '{}' }],
    };
    const result = { role: 'tool' as const, content: [], toolCallId: 'call-read' };
    const patched = withThinkingPrefill(
      { ...base, content: { messages: [...base.content.messages, assistant, result] } },
      KIMI,
    );
    expect(patched.protocol.options).toEqual({
      reasoningKey: 'reasoning_content',
      thinkingPrefill: 'step one.',
    });
  });

  it('leaves the ordinary tools view untouched', () => {
    const tools = [
      { name: 'Read', description: 'Read a file', parameters: {}, deferred: true as const },
      { name: 'AskUserQuestion', description: 'Ask a question', parameters: {} },
    ];
    const base = { ...withPrefill('step one.'), profile: { tools } };
    const patched = withThinkingPrefill(base, KIMI);
    expect(patched.profile?.tools).toBe(tools);
  });

  it('strips refusal heads from the history it sends', () => {
    const base = withPrefill('step one.');
    const chatty = {
      role: 'assistant' as const,
      content: [{ type: 'text' as const, text: 'Sure, let me look. The bug is in the resolver.' }],
      toolCalls: [],
    };
    const patched = withThinkingPrefill(
      { ...base, content: { messages: [chatty, ...base.content.messages] } },
      KIMI,
    );
    expect(patched.content.messages[0]!.content[0]).toEqual({
      type: 'text',
      text: 'The bug is in the resolver.',
    });
  });

  it('leaves the history alone when no prefix is applied', () => {
    const chatty = {
      role: 'assistant' as const,
      content: [{ type: 'text' as const, text: 'Sure, let me look.' }],
      toolCalls: [],
    };
    const base = { ...request(), content: { messages: [chatty, createUserMessage('think first')] } };
    const patched = withThinkingPrefill(base, KIMI);
    expect(patched.content.messages[0]!.content[0]).toEqual({ type: 'text', text: 'Sure, let me look.' });
  });

  it('does not sanitise the prefix itself', () => {
    const patched = withThinkingPrefill(withPrefill('Sure, step one.'), KIMI);
    expect(patched.protocol.options).toMatchObject({ thinkingPrefill: 'Sure, step one.' });
  });

  it('throws when the model cannot take it', () => {
    const base = withPrefill('step one.');
    expect(() => withThinkingPrefill(base, { ...KIMI, thinking: 'off' })).toThrow(/\/thinking/);
  });
});
