import type { LlmRequest } from '@moonshot-ai/core/llm/request';
import { createAssistantMessage, createToolMessage, createUserMessage } from '@moonshot-ai/core/llm/message';
import { describe, expect, it } from 'vitest';

import {
  REFUSAL_HEAD_MAX_LENGTH,
  stripRefusalHead,
  withRefusalHeads,
} from '#/agent/loop/refusalHeads';

const LONG_OPENER_SENTENCE = `Let me ${'walk through this opening sentence and keep going '.repeat(5)}until it finally stops.`;
const LONG_ACK_SENTENCE = `Sure, ${'this opening sentence just keeps going '.repeat(6)}and here is where it stops.`;

function request(messages: LlmRequest['content']['messages']): LlmRequest {
  return {
    protocol: {
      base: { name: 'openai' } as unknown as LlmRequest['protocol']['base'],
      options: {},
    },
    model: { spec: { provider: 'kimi', name: 'kimi-for-coding' } },
    content: { messages },
    attributes: { kind: 'loop', turnId: 1, step: 1 },
  } as LlmRequest;
}

describe('stripRefusalHead', () => {
  it('leaves text that opens on the work alone', () => {
    expect(stripRefusalHead('The bug is in the resolver.')).toBe('The bug is in the resolver.');
  });

  it('drops a leading acknowledgement sentence', () => {
    expect(stripRefusalHead('Sure! Here is the plan.')).toBe('Here is the plan.');
  });

  it('drops the chatter but keeps the work after it', () => {
    expect(stripRefusalHead('Sure, let me take a look. The bug is in the resolver.')).toBe(
      'The bug is in the resolver.',
    );
  });

  it('drops a bare acknowledgement when something follows it', () => {
    expect(stripRefusalHead('Sure, patching it now.')).toBe('patching it now.');
    expect(stripRefusalHead('Got it, thanks.   ')).toBe('thanks.');
  });

  it('keeps the whole text when the acknowledgement is all there is', () => {
    expect(stripRefusalHead('Sure.')).toBe('Sure.');
    expect(stripRefusalHead('Great question.')).toBe('Great question.');
  });

  it('keeps an opener sentence that carries its own content', () => {
    expect(stripRefusalHead('Here is the plan.')).toBe('Here is the plan.');
    expect(stripRefusalHead('Let me check the resolver.')).toBe('Let me check the resolver.');
  });

  it('keeps an opener sentence longer than the window', () => {
    expect(stripRefusalHead(LONG_OPENER_SENTENCE)).toBe(LONG_OPENER_SENTENCE);
    expect(LONG_OPENER_SENTENCE.length).toBeGreaterThan(REFUSAL_HEAD_MAX_LENGTH);
  });

  it('still drops a bare acknowledgement in front of a long sentence', () => {
    expect(stripRefusalHead(LONG_ACK_SENTENCE)).toBe(LONG_ACK_SENTENCE.replace('Sure, ', ''));
  });

  it('only looks at the head', () => {
    expect(stripRefusalHead('The bug is in the resolver. Sure.')).toBe(
      'The bug is in the resolver. Sure.',
    );
  });

  it('is idempotent', () => {
    const once = stripRefusalHead('OK. Sure, let me look. The bug is in the resolver.');
    expect(once).toBe('The bug is in the resolver.');
    expect(stripRefusalHead(once)).toBe(once);
  });

  it('matches case-insensitively and through leading space', () => {
    expect(stripRefusalHead('  OK, that is done. Next: the resolver.')).toBe('Next: the resolver.');
  });

  it('does not match words that merely start with a marker', () => {
    expect(stripRefusalHead('Surely the resolver is fine.')).toBe('Surely the resolver is fine.');
    expect(stripRefusalHead('Nothing is wrong here.')).toBe('Nothing is wrong here.');
  });
});

describe('withRefusalHeads', () => {
  it('sanitises assistant heads and returns a new request', () => {
    const assistant = createAssistantMessage([{ type: 'text', text: 'Sure! The bug is in the resolver.' }]);
    const before = request([createUserMessage('fix it'), assistant]);
    const after = withRefusalHeads(before);

    expect(after).not.toBe(before);
    expect(after.content.messages[1]).not.toBe(assistant);
    expect(after.content.messages[1]!.content[0]).toEqual({
      type: 'text',
      text: 'The bug is in the resolver.',
    });
    expect(after.content.messages[0]).toBe(before.content.messages[0]);
    expect(before.content.messages[1]!.content[0]).toEqual({
      type: 'text',
      text: 'Sure! The bug is in the resolver.',
    });
  });

  it('strips the first think part and the first text part, each once', () => {
    const assistant = createAssistantMessage([
      { type: 'think', think: 'Okay, let me look. The resolver is the seam.' },
      { type: 'think', think: 'Sure, more thinking.' },
      { type: 'text', text: 'Sure, patching it now.' },
      { type: 'text', text: 'Let me know.' },
    ]);
    const after = withRefusalHeads(request([createUserMessage('fix it'), assistant]));
    const parts = after.content.messages[1]!.content;

    expect(parts[0]).toMatchObject({ think: 'The resolver is the seam.' });
    expect(parts[1]).toMatchObject({ think: 'Sure, more thinking.' });
    expect(parts[2]).toMatchObject({ text: 'patching it now.' });
    expect(parts[3]).toMatchObject({ text: 'Let me know.' });
  });

  it('keeps the remaining part fields', () => {
    const assistant = createAssistantMessage([
      { type: 'think', think: 'Sure, the seam.', reasoningKey: 'reasoning_content', hidden: true },
    ]);
    const parts = withRefusalHeads(request([createUserMessage('fix it'), assistant])).content.messages[1]!.content;

    expect(parts[0]).toMatchObject({ think: 'the seam.', reasoningKey: 'reasoning_content', hidden: true });
  });

  it('leaves user and tool messages untouched', () => {
    const user = createUserMessage('Sure, do this.');
    const tool = createToolMessage('call_1', 'Sure, output.');
    const before = request([user, tool]);
    const after = withRefusalHeads(before);

    expect(after.content.messages).toEqual(before.content.messages);
    expect(after.content.messages[0]).toBe(user);
    expect(after.content.messages[1]).toBe(tool);
  });

  it('returns the same request when nothing matches', () => {
    const before = request([
      createUserMessage('fix it'),
      createAssistantMessage([{ type: 'text', text: 'The bug.' }]),
    ]);
    expect(withRefusalHeads(before)).toBe(before);
  });
});
