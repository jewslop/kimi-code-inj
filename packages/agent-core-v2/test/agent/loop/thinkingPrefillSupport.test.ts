import { describe, expect, it } from 'vitest';

import {
  assertThinkingPrefillSupported,
  thinkingPrefillSupportError,
  type ThinkingPrefillSupport,
} from '#/agent/loop/thinkingPrefillSupport';

const supported: ThinkingPrefillSupport = { providerType: 'kimi', protocol: 'openai', thinking: 'high' };

describe('thinkingPrefillSupportError', () => {
  it('accepts a Kimi OpenAI model with thinking on', () => {
    expect(thinkingPrefillSupportError(supported)).toBeUndefined();
  });

  it('names the foreign provider first', () => {
    expect(thinkingPrefillSupportError({ ...supported, providerType: 'openai', protocol: 'anthropic' })).toBe(
      '/inj needs a Kimi model; the current provider is openai.',
    );
  });

  it('names the foreign protocol when the provider is Kimi', () => {
    expect(thinkingPrefillSupportError({ ...supported, protocol: 'anthropic' })).toBe(
      '/inj needs the Kimi OpenAI chat protocol; the model uses anthropic.',
    );
  });

  it('asks for thinking last', () => {
    expect(thinkingPrefillSupportError({ ...supported, thinking: 'off' })).toBe(
      '/inj needs thinking turned on; enable it with /thinking first.',
    );
  });

  it('refuses unknown capabilities by default', () => {
    expect(thinkingPrefillSupportError({ ...supported, providerType: undefined, protocol: undefined })).toBe(
      '/inj needs a Kimi model; the current provider is unknown.',
    );
    expect(thinkingPrefillSupportError({ ...supported, protocol: undefined })).toBe(
      '/inj needs the Kimi OpenAI chat protocol; the model uses an unknown protocol.',
    );
  });

  it('skips only the unknown checks when unknown capabilities are tolerated', () => {
    const rules = { tolerateUnknown: true };
    expect(
      thinkingPrefillSupportError({ ...supported, providerType: undefined, protocol: undefined }, rules),
    ).toBeUndefined();
    expect(thinkingPrefillSupportError({ ...supported, providerType: undefined, protocol: 'anthropic' }, rules)).toBe(
      '/inj needs the Kimi OpenAI chat protocol; the model uses anthropic.',
    );
    expect(thinkingPrefillSupportError({ ...supported, providerType: undefined, thinking: 'off' }, rules)).toBe(
      '/inj needs thinking turned on; enable it with /thinking first.',
    );
  });
});

describe('assertThinkingPrefillSupported', () => {
  it('throws with the same message the preflight shows', () => {
    expect(() => assertThinkingPrefillSupported({ ...supported, thinking: 'off' })).toThrow(
      '/inj needs thinking turned on; enable it with /thinking first.',
    );
    expect(() => assertThinkingPrefillSupported(supported)).not.toThrow();
  });
});
