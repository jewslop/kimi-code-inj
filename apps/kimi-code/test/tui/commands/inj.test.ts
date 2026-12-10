import { beforeEach, describe, expect, it, vi } from 'vitest';

import { thinkingPrefillSupportError } from '@moonshot-ai/agent-core-v2/agent/loop/thinkingPrefillSupport';
import type { SlashCommandHost } from '#/tui/commands/dispatch';
import type { InjConfig } from '#/tui/config';
import { handleInjCommand, handleInjSetupCommand, parseInjArgs } from '#/tui/commands/inj';
import {
  DEFAULT_THINKING_PREFILL,
  DEFAULT_THINKING_PREFILL_CONTENT,
  DEFAULT_THINKING_PREFILL_SEEDS,
  DEFAULT_THINKING_PREFILL_VARIANTS,
  INJ_ASK_MAX_LENGTH,
  prefillVariantIndex,
  resolveInjection,
  resolveThinkingPrefill,
  resolveThinkingPrefillContent,
} from '#/tui/constant/inj';
import { currentTheme } from '#/tui/theme';

const mocks = vi.hoisted(() => ({ saveTuiConfig: vi.fn(async () => {}) }));

const plain = (text: string) => text.replace(' {ask}', '');

vi.mock('#/tui/config', async (importOriginal) => ({
  ...(await importOriginal<typeof import('#/tui/config')>()),
  saveTuiConfig: mocks.saveTuiConfig,
}));

function makeHost(inj: InjConfig = {}) {
  const host = {
    state: {
      appState: {
        theme: 'dark',
        editorCommand: null,
        notifications: { enabled: true, condition: 'unfocused' },
        upgrade: { autoInstall: true },
        transcript: { toolCallDensity: 'compact', thinking: 'grouped' },
        inj,
        model: 'kimi-code/k3.1-pro',
        thinkingEffort: 'high',
        availableModels: { 'kimi-code/k3.1-pro': { provider: 'kimi-code', protocol: 'openai' } },
        availableProviders: { 'kimi-code': { type: 'kimi' } },
      },
      editor: { setText: vi.fn() },
      theme: currentTheme,
      ui: { requestRender: vi.fn() },
      transcriptContainer: { addChild: vi.fn(), setPresentationOptions: vi.fn() },
    },
    setAppState: vi.fn((patch: Record<string, unknown>) => Object.assign(host.state.appState, patch)),
    showError: vi.fn(),
    showNotice: vi.fn(),
    showStatus: vi.fn(),
    mountEditorReplacement: vi.fn(),
    restoreEditor: vi.fn(),
    sendNormalUserInput: vi.fn(),
  } as unknown as SlashCommandHost;
  return host;
}

beforeEach(() => {
  mocks.saveTuiConfig.mockClear();
});

describe('resolveThinkingPrefill', () => {
  it('falls back to the default prefix', () => {
    expect(resolveThinkingPrefill({})).toBe(plain(DEFAULT_THINKING_PREFILL));
    expect(resolveThinkingPrefill({ mode: 'custom', customText: '   ' })).toBe(plain(DEFAULT_THINKING_PREFILL));
  });

  it('uses trimmed custom text in custom mode', () => {
    expect(resolveThinkingPrefill({ mode: 'custom', customText: '  Plan twice.  ' })).toBe('Plan twice.');
  });

  it('ignores custom text while the default mode is active', () => {
    expect(resolveThinkingPrefill({ mode: 'default', customText: 'Plan twice.' })).toBe(plain(DEFAULT_THINKING_PREFILL));
  });
});

describe('{ask} anchor', () => {
  it('ends the prefix on the ask', () => {
    const { prefill, source } = resolveInjection({}, 'trace the replay builder');
    expect(prefill.endsWith(' is trace the replay builder')).toBe(true);
    expect(source).toMatch(/^default#\d$/);
  });

  it('cannot change which variant the hint picks', () => {
    const hint = 'replay builder';
    expect(resolveInjection({}, hint).variant).toBe(prefillVariantIndex(hint, DEFAULT_THINKING_PREFILL_VARIANTS.length));
  });

  it('flattens a multi-line ask onto one line', () => {
    expect(resolveInjection({}, '  first\n\n  second   third ').prefill.endsWith(' is first second third')).toBe(true);
  });

  it('cuts a long ask at a word and marks the cut', () => {
    const { prefill } = resolveInjection({}, `${'word '.repeat(60).trim()}`);
    expect(prefill).toMatch(/word…$/);
    expect(prefill.length).toBeLessThanOrEqual(DEFAULT_THINKING_PREFILL.length + INJ_ASK_MAX_LENGTH + 1);
  });

  it('drops the token and its space when there is no ask', () => {
    const { prefill } = resolveInjection({}, '   ');
    expect(prefill).not.toContain('{ask}');
    expect(prefill.endsWith(' is')).toBe(true);
  });

  it('anchors custom text too', () => {
    expect(resolveInjection({ mode: 'custom', customText: 'Working on {ask} now.' }, 'the pool').prefill).toBe(
      'Working on the pool now.',
    );
  });

  it('replaces every token', () => {
    expect(resolveInjection({ mode: 'custom', customText: '{ask} / {ask}' }, 'x').prefill).toBe('x / x');
  });

  it('leaves custom text without a token alone', () => {
    expect(resolveInjection({ mode: 'custom', customText: 'Plan twice.' }, 'x').prefill).toBe('Plan twice.');
  });
});

describe('/inj', () => {
  it('sends the prompt with the resolved prefix', () => {
    const host = makeHost({ mode: 'custom', customText: 'Plan twice.' });

    handleInjCommand(host, 'list the tests');

    expect(host.sendNormalUserInput).toHaveBeenCalledWith(
      'list the tests',
      undefined,
      'default',
      'Plan twice.',
      DEFAULT_THINKING_PREFILL_CONTENT,
      'custom',
    );
    expect(host.showStatus).toHaveBeenCalledWith('/inj [custom] prefix: Plan twice.');
  });

  it('explains itself instead of sending an empty prompt', () => {
    const host = makeHost();

    handleInjCommand(host, '   ');

    expect(host.sendNormalUserInput).not.toHaveBeenCalled();
    expect(host.showNotice).toHaveBeenCalledWith('Usage: /inj <text>', expect.stringContaining(plain(DEFAULT_THINKING_PREFILL)));
  });

  it('keeps the prompt out of the editor when the prefix previews', () => {
    const host = makeHost({ mode: 'custom', customText: 'Plan twice.' });

    handleInjCommand(host, '--dry-run list the tests');

    expect(host.sendNormalUserInput).not.toHaveBeenCalled();
    expect(host.showNotice).toHaveBeenCalledWith(
      '/inj --dry-run [custom]',
      expect.stringContaining('Prefix (11 chars):\nPlan twice.'),
    );
    expect(host.state.editor.setText).not.toHaveBeenCalled();
  });

  it('previews the selected variant and the seed it pairs with', () => {
    const host = makeHost();
    const variant = prefillVariantIndex('list the tests', DEFAULT_THINKING_PREFILL_VARIANTS.length);

    handleInjCommand(host, '--dry-run list the tests');

    const [title, body] = (host.showNotice as unknown as { mock: { calls: [string, string][] } }).mock
      .calls[0]!;
    expect(title).toBe(`/inj --dry-run [default#${variant}]`);
    expect(body).toContain(plain(DEFAULT_THINKING_PREFILL_VARIANTS[variant]!));
    expect(body).toContain(DEFAULT_THINKING_PREFILL_SEEDS[variant]!);
    expect(body).toContain('Ready to send.');
  });

  it('previews the canonical variant without a prompt', () => {
    const host = makeHost();

    handleInjCommand(host, '--dry-run');

    expect(host.showNotice).toHaveBeenCalledWith('/inj --dry-run [default#0]', expect.stringContaining('Ready'));
  });

  it('says the seed is off in a preview', () => {
    const host = makeHost({ seed: false });

    handleInjCommand(host, '--dry-run list the tests');

    expect(host.showNotice).toHaveBeenCalledWith(
      expect.stringContaining('[default#'),
      expect.stringContaining('Content seed (0 chars):\n(off)'),
    );
  });

  it('names the refusal in a preview instead of blocking it', () => {
    const host = makeHost();
    Object.assign(host.state.appState, { thinkingEffort: 'off' });

    handleInjCommand(host, '--dry-run list the tests');

    expect(host.showError).not.toHaveBeenCalled();
    expect(host.showNotice).toHaveBeenCalledWith(
      expect.any(String),
      expect.stringContaining('Would refuse: /inj needs thinking turned on; enable it with /thinking first.'),
    );
  });

  it('reads the flag only at the start', () => {
    expect(parseInjArgs('--dry-run fix it')).toEqual({ dryRun: true, prompt: 'fix it' });
    expect(parseInjArgs('--dry-run')).toEqual({ dryRun: true, prompt: '' });
    expect(parseInjArgs('fix --dry-run it')).toEqual({ dryRun: false, prompt: 'fix --dry-run it' });
    expect(parseInjArgs('  ')).toEqual({ dryRun: false, prompt: '' });
  });

  it('refuses before sending on a non-Kimi provider and hands the text back', () => {
    const host = makeHost();
    Object.assign(host.state.appState, { availableProviders: { openrouter: { type: 'openai' } } });
    host.state.appState.availableModels['kimi-code/k3.1-pro'] = { provider: 'openrouter' } as never;

    handleInjCommand(host, 'list the tests');

    expect(host.sendNormalUserInput).not.toHaveBeenCalled();
    expect(host.showError).toHaveBeenCalledWith(expect.stringContaining('needs a Kimi model'));
    expect(host.state.editor.setText).toHaveBeenCalledWith('list the tests');
  });

  it('refuses before sending when thinking is off', () => {
    const host = makeHost();
    Object.assign(host.state.appState, { thinkingEffort: 'off' });

    handleInjCommand(host, 'list the tests');

    expect(host.sendNormalUserInput).not.toHaveBeenCalled();
    expect(host.showError).toHaveBeenCalledWith(expect.stringContaining('thinking turned on'));
    expect(host.state.editor.setText).toHaveBeenCalledWith('list the tests');
  });

  it('refuses before sending on a non-OpenAI protocol', () => {
    const host = makeHost();
    host.state.appState.availableModels['kimi-code/k3.1-pro'] = {
      provider: 'kimi-code',
      protocol: 'anthropic',
    } as never;

    handleInjCommand(host, 'list the tests');

    expect(host.sendNormalUserInput).not.toHaveBeenCalled();
    expect(host.showError).toHaveBeenCalledWith(expect.stringContaining('OpenAI chat protocol'));
  });

  it('lets the send through when the provider type is unknown', () => {
    const host = makeHost();
    host.state.appState.availableModels = {};
    host.state.appState.availableProviders = {};

    handleInjCommand(host, 'list the tests');

    expect(host.sendNormalUserInput).toHaveBeenCalled();
    expect(host.showError).not.toHaveBeenCalled();
  });

  it('quotes the engine rule verbatim for a refused provider', () => {
    const host = makeHost();
    Object.assign(host.state.appState, { availableProviders: { openrouter: { type: 'openai' } } });
    host.state.appState.availableModels['kimi-code/k3.1-pro'] = { provider: 'openrouter' } as never;

    handleInjCommand(host, 'list the tests');

    expect(host.showError).toHaveBeenCalledWith(
      thinkingPrefillSupportError({ providerType: 'openai', protocol: undefined, thinking: 'high' }),
    );
  });

  it('still refuses a known foreign protocol while the provider type is unknown', () => {
    const host = makeHost();
    host.state.appState.availableModels['kimi-code/k3.1-pro'] = { protocol: 'anthropic' } as never;

    handleInjCommand(host, 'list the tests');

    expect(host.sendNormalUserInput).not.toHaveBeenCalled();
    expect(host.showError).toHaveBeenCalledWith(expect.stringContaining('OpenAI chat protocol'));
  });

  it('still refuses thinking off while the provider type is unknown', () => {
    const host = makeHost();
    Object.assign(host.state.appState, { thinkingEffort: 'off' });
    host.state.appState.availableModels = {};

    handleInjCommand(host, 'list the tests');

    expect(host.sendNormalUserInput).not.toHaveBeenCalled();
    expect(host.showError).toHaveBeenCalledWith(expect.stringContaining('thinking turned on'));
  });
});

describe('resolveInjection', () => {
  it('pairs the seed with the chosen variant', () => {
    for (let index = 0; index < DEFAULT_THINKING_PREFILL_VARIANTS.length; index += 1) {
      const hint = `ask ${index}`;
      const injection = resolveInjection({}, hint);
      const variant = prefillVariantIndex(hint, DEFAULT_THINKING_PREFILL_VARIANTS.length);
      expect(injection.prefill).toBe(DEFAULT_THINKING_PREFILL_VARIANTS[variant]!.replace('{ask}', hint));
      expect(injection.content).toBe(DEFAULT_THINKING_PREFILL_SEEDS[variant]);
      expect(injection.source).toBe(`default#${variant}`);
      expect(injection.variant).toBe(variant);
    }
  });

  it('names the source of a custom prefix and keeps its variant undefined', () => {
    const injection = resolveInjection({ mode: 'custom', customText: 'Fixed.' }, 'ask 1');

    expect(injection).toEqual({
      prefill: 'Fixed.',
      content: DEFAULT_THINKING_PREFILL_CONTENT,
      source: 'custom',
      variant: undefined,
    });
  });

  it('drops the seed when it is off but keeps the prefix', () => {
    const injection = resolveInjection({ seed: false }, 'ask 1');

    expect(injection.content).toBeUndefined();
    expect(injection.prefill.length).toBeGreaterThan(0);
  });

  it('answers with the canonical variant and no hint', () => {
    expect(resolveInjection({}).source).toBe('default#0');
    expect(resolveInjection({}).prefill).toBe(plain(DEFAULT_THINKING_PREFILL));
  });

  it('keeps one seed per variant', () => {
    expect(DEFAULT_THINKING_PREFILL_SEEDS).toHaveLength(DEFAULT_THINKING_PREFILL_VARIANTS.length);
  });
});

describe('prefill rotation', () => {
  it('is stable for one prompt', () => {
    expect(prefillVariantIndex('explain the retry path', 4)).toBe(
      prefillVariantIndex('explain the retry path', 4),
    );
  });

  it('reaches every variant across prompts', () => {
    const seen = new Set(
      Array.from({ length: 24 }, (_, index) => prefillVariantIndex(`prompt number ${index}`, 4)),
    );
    expect(seen).toEqual(new Set([0, 1, 2, 3]));
  });

  it('stays non-negative and survives an empty pool', () => {
    expect(prefillVariantIndex('anything', 0)).toBe(0);
    for (let index = 0; index < 200; index += 1) {
      expect(prefillVariantIndex(`ask ${index}`, 4)).toBeGreaterThanOrEqual(0);
    }
  });

  it('rotates the default but never a custom prefix', () => {
    const defaultRun = new Set(
      Array.from({ length: 12 }, (_, index) => resolveThinkingPrefill({ mode: 'default' }, `ask ${index}`)),
    );
    expect(defaultRun.size).toBeGreaterThan(1);
    expect(resolveThinkingPrefill({ mode: 'custom', customText: 'Fixed.' }, 'ask 1')).toBe('Fixed.');
    expect(resolveThinkingPrefill({ mode: 'custom', customText: 'Fixed.' }, 'ask 2')).toBe('Fixed.');
  });
});

describe('resolveThinkingPrefillContent', () => {
  it('seeds by default', () => {
    expect(resolveThinkingPrefillContent({})).toBe(DEFAULT_THINKING_PREFILL_CONTENT);
    expect(resolveThinkingPrefillContent({ seed: true })).toBe(DEFAULT_THINKING_PREFILL_CONTENT);
  });

  it('drops the seed when it is switched off', () => {
    expect(resolveThinkingPrefillContent({ seed: false })).toBeUndefined();
  });
});

describe('/inj-setup', () => {
  it('saves a custom prefix and switches to it', async () => {
    const host = makeHost();

    await handleInjSetupCommand(host, 'set Be terse.');

    expect(mocks.saveTuiConfig).toHaveBeenCalledWith(expect.objectContaining({
      inj: { mode: 'custom', customText: 'Be terse.' },
    }));
    expect(host.setAppState).toHaveBeenCalledWith({ inj: { mode: 'custom', customText: 'Be terse.' } });
  });

  it('refuses to switch to custom mode without saved text', async () => {
    const host = makeHost({ mode: 'default' });

    await handleInjSetupCommand(host, 'custom');

    expect(host.showError).toHaveBeenCalledWith(expect.stringContaining('/inj-setup set <text>'));
    expect(mocks.saveTuiConfig).not.toHaveBeenCalled();
  });

  it('switches back to the default prefix and keeps the custom text', async () => {
    const host = makeHost({ mode: 'custom', customText: 'Be terse.' });

    await handleInjSetupCommand(host, 'default');

    expect(mocks.saveTuiConfig).toHaveBeenCalledWith(expect.objectContaining({
      inj: { mode: 'default', customText: 'Be terse.' },
    }));
  });

  it('switches the content seed off and on', async () => {
    const host = makeHost();

    await handleInjSetupCommand(host, 'seed off');
    expect(mocks.saveTuiConfig).toHaveBeenCalledWith(expect.objectContaining({
      inj: expect.objectContaining({ seed: false }),
    }));

    await handleInjSetupCommand(host, 'seed on');
    expect(mocks.saveTuiConfig).toHaveBeenCalledWith(expect.objectContaining({
      inj: expect.objectContaining({ seed: true }),
    }));
  });

  it('reports a bad seed argument', async () => {
    const host = makeHost();

    await handleInjSetupCommand(host, 'seed maybe');

    expect(host.showError).toHaveBeenCalledWith('Usage: /inj-setup seed on|off');
    expect(mocks.saveTuiConfig).not.toHaveBeenCalled();
  });

  it('shows the active prefix', async () => {
    const host = makeHost({ mode: 'custom', customText: 'Be terse.' });

    await handleInjSetupCommand(host, 'show');

    expect(host.showNotice).toHaveBeenCalledWith('/inj mode: custom', expect.stringContaining('Be terse.'));
  });

  it('lists the default pool with its seeds in show', async () => {
    const host = makeHost();

    await handleInjSetupCommand(host, 'show');

    const body = (host.showNotice as unknown as { mock: { calls: [string, string][] } }).mock.calls[0]![1];
    for (const [index, seed] of DEFAULT_THINKING_PREFILL_SEEDS.entries()) {
      expect(body).toContain(`default#${index}:`);
      expect(body).toContain(seed);
    }
  });

  it('explains the ask token in show', async () => {
    const host = makeHost();

    await handleInjSetupCommand(host, 'show');

    const body = (host.showNotice as unknown as { mock: { calls: [string, string][] } }).mock.calls[0]![1];
    expect(body).toContain('is replaced by the prompt');
  });

  it('reports unknown subcommands', async () => {
    const host = makeHost();

    await handleInjSetupCommand(host, 'nope');

    expect(host.showError).toHaveBeenCalledWith(expect.stringContaining('/inj-setup'));
  });
});
