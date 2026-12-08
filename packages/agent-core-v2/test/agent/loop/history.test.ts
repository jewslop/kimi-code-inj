import { describe, expect, it } from 'vitest';

import { contextFromHistoryEntry } from '#/agent/loop/history';

describe('contextFromHistoryEntry thinkingPrefill', () => {
  it('keeps the injected prefix on the prompt so the journal records it', () => {
    const message = contextFromHistoryEntry({
      role: 'user',
      content: [{ type: 'text', text: 'fix the parser' }],
      attributes: { thinkingPrefill: 'Already read it, editing now —' },
    } as never);

    expect(message.thinkingPrefill).toBe('Already read it, editing now —');
  });

  it('omits the prefix when the prompt carries none', () => {
    const message = contextFromHistoryEntry({
      role: 'user',
      content: [{ type: 'text', text: 'fix the parser' }],
      attributes: {},
    } as never);

    expect(message.thinkingPrefill).toBeUndefined();
    expect('thinkingPrefill' in message).toBe(false);
  });
});
