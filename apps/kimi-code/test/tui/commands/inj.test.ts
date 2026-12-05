import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { SlashCommandHost } from '#/tui/commands/dispatch';
import { handleInjCommand, handleInjSetupCommand } from '#/tui/commands/inj';
import { DEFAULT_THINKING_PREFILL, resolveThinkingPrefill } from '#/tui/constant/inj';
import { currentTheme } from '#/tui/theme';

const mocks = vi.hoisted(() => ({ saveTuiConfig: vi.fn(async () => {}) }));

vi.mock('#/tui/config', async (importOriginal) => ({
  ...(await importOriginal<typeof import('#/tui/config')>()),
  saveTuiConfig: mocks.saveTuiConfig,
}));

function makeHost(inj: { mode?: 'default' | 'custom'; customText?: string } = {}) {
  const host = {
    state: {
      appState: {
        theme: 'dark',
        editorCommand: null,
        notifications: { enabled: true, condition: 'unfocused' },
        upgrade: { autoInstall: true },
        transcript: { toolCallDensity: 'compact', thinking: 'grouped' },
        inj,
      },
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
    expect(resolveThinkingPrefill({})).toBe(DEFAULT_THINKING_PREFILL);
    expect(resolveThinkingPrefill({ mode: 'custom', customText: '   ' })).toBe(DEFAULT_THINKING_PREFILL);
  });

  it('uses trimmed custom text in custom mode', () => {
    expect(resolveThinkingPrefill({ mode: 'custom', customText: '  Plan twice.  ' })).toBe('Plan twice.');
  });

  it('ignores custom text while the default mode is active', () => {
    expect(resolveThinkingPrefill({ mode: 'default', customText: 'Plan twice.' })).toBe(DEFAULT_THINKING_PREFILL);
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
    );
    expect(host.showStatus).toHaveBeenCalledWith('/inj prefix: Plan twice.');
  });

  it('explains itself instead of sending an empty prompt', () => {
    const host = makeHost();

    handleInjCommand(host, '   ');

    expect(host.sendNormalUserInput).not.toHaveBeenCalled();
    expect(host.showNotice).toHaveBeenCalledWith('Usage: /inj <text>', expect.stringContaining(DEFAULT_THINKING_PREFILL));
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

  it('shows the active prefix', async () => {
    const host = makeHost({ mode: 'custom', customText: 'Be terse.' });

    await handleInjSetupCommand(host, 'show');

    expect(host.showNotice).toHaveBeenCalledWith('/inj mode: custom', expect.stringContaining('Be terse.'));
  });

  it('reports unknown subcommands', async () => {
    const host = makeHost();

    await handleInjSetupCommand(host, 'nope');

    expect(host.showError).toHaveBeenCalledWith(expect.stringContaining('/inj-setup'));
  });
});
