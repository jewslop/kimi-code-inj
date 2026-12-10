import { ChoicePickerComponent } from '../components/dialogs/choice-picker';
import { InjPrefixEditorComponent } from '../components/dialogs/inj-prefix-editor';
import { DEFAULT_INJ_CONFIG, saveTuiConfig, type InjConfig } from '../config';
import {
  DEFAULT_THINKING_PREFILL,
  DEFAULT_THINKING_PREFILL_SEEDS,
  DEFAULT_THINKING_PREFILL_VARIANTS,
  INJ_ASK_MAX_LENGTH,
  INJ_ASK_TOKEN,
  injPreflightError,
  resolveInjection,
  resolveThinkingPrefill,
} from '../constant/inj';
import { formatErrorMessage } from '../utils/event-payload';
import { currentTuiConfig } from './config';
import type { SlashCommandHost } from './dispatch';

const INJ_SETUP_USAGE = 'Usage: /inj-setup [default|custom|edit|show|seed on|off|set <text>]';
const DRY_RUN_FLAG = '--dry-run';

export function parseInjArgs(args: string): { dryRun: boolean; prompt: string } {
  const trimmed = args.trim();
  if (trimmed === DRY_RUN_FLAG) return { dryRun: true, prompt: '' };
  if (trimmed.startsWith(`${DRY_RUN_FLAG} `)) {
    return { dryRun: true, prompt: trimmed.slice(DRY_RUN_FLAG.length).trim() };
  }
  return { dryRun: false, prompt: trimmed };
}

export function handleInjCommand(host: SlashCommandHost, args: string): void {
  const { dryRun, prompt } = parseInjArgs(args);
  if (prompt.length === 0 && !dryRun) {
    const active = resolveThinkingPrefill(host.state.appState.inj);
    host.showNotice(
      'Usage: /inj <text>',
      `Prefix sent with the prompt:\n${active}\n\nPreview without sending: /inj ${DRY_RUN_FLAG} <text>`,
    );
    return;
  }
  const injection = resolveInjection(host.state.appState.inj, prompt);
  const unsupported = injPreflightError(host.state.appState);
  if (dryRun) {
    previewInjection(host, injection, unsupported);
    return;
  }
  if (unsupported !== undefined) {
    host.showError(unsupported);
    host.state.editor.setText(args);
    return;
  }
  host.sendNormalUserInput(prompt, undefined, 'default', injection.prefill, injection.content, injection.source);
  host.showStatus(`/inj [${injection.source}] prefix: ${firstLine(injection.prefill)}`);
}

function previewInjection(
  host: SlashCommandHost,
  injection: ReturnType<typeof resolveInjection>,
  unsupported: string | undefined,
): void {
  const seed = injection.content === undefined ? '(off)' : injection.content;
  host.showNotice(
    `/inj ${DRY_RUN_FLAG} [${injection.source}]`,
    `Prefix (${injection.prefill.length} chars):\n${injection.prefill}\n\nContent seed (${(injection.content ?? '').length} chars):\n${seed}\n\n${unsupported === undefined ? 'Ready to send.' : `Would refuse: ${unsupported}`}`,
  );
}

export async function handleInjSetupCommand(host: SlashCommandHost, args: string): Promise<void> {
  const match = /^(\S*)\s*([\s\S]*)$/.exec(args);
  const subcommand = match?.[1]?.toLowerCase() ?? '';
  const rest = match?.[2] ?? '';
  const current = host.state.appState.inj ?? DEFAULT_INJ_CONFIG;
  switch (subcommand) {
    case '':
      showInjSetupPicker(host, current);
      return;
    case 'show':
      showInjSetting(host, current);
      return;
    case 'default':
      await applyInjConfig(host, { ...current, mode: 'default' });
      return;
    case 'custom':
      if ((current.customText ?? '').trim().length === 0) {
        host.showError('No custom prefix saved yet. Use /inj-setup set <text> or /inj-setup edit.');
        return;
      }
      await applyInjConfig(host, { ...current, mode: 'custom' });
      return;
    case 'set':
      if (rest.trim().length === 0) {
        host.showError('Usage: /inj-setup set <text>');
        return;
      }
      await applyInjConfig(host, { ...current, mode: 'custom', customText: rest.trim() });
      return;
    case 'seed': {
      const value = rest.trim().toLowerCase();
      if (value !== 'on' && value !== 'off') {
        host.showError('Usage: /inj-setup seed on|off');
        return;
      }
      await applyInjConfig(host, { ...current, seed: value === 'on' });
      return;
    }
    case 'edit':
      host.mountEditorReplacement(
        new InjPrefixEditorComponent(host.state.ui, current.customText ?? '', (result) => {
          host.restoreEditor();
          if (result.kind === 'ok') void applyInjConfig(host, { mode: 'custom', customText: result.value });
        }),
      );
      return;
    default:
      host.showError(INJ_SETUP_USAGE);
  }
}

function showInjSetupPicker(host: SlashCommandHost, current: InjConfig): void {
  const hasCustom = (current.customText ?? '').trim().length > 0;
  host.mountEditorReplacement(
    new ChoicePickerComponent({
      title: 'Thinking prefix for /inj',
      currentValue: current.mode,
      options: [
        { value: 'default', label: 'Default prefix', description: DEFAULT_THINKING_PREFILL },
        {
          value: 'custom',
          label: 'Custom prefix',
          description: hasCustom ? firstLine(current.customText ?? '') : 'No custom text saved yet — choose Edit',
        },
        {
          value: 'edit',
          label: 'Edit custom text…',
          description: 'Multi-line; saved custom text is kept when switching back to default',
        },
        { value: 'show', label: 'Show current setting' },
      ],
      onSelect: (value) => {
        host.restoreEditor();
        void handleInjSetupCommand(host, value);
      },
      onCancel: () => {
        host.restoreEditor();
      },
    }),
  );
}

function showInjSetting(host: SlashCommandHost, current: InjConfig): void {
  const active = resolveThinkingPrefill(current);
  const saved = (current.customText ?? '').trim();
  const pool = DEFAULT_THINKING_PREFILL_VARIANTS.map(
    (variant, index) => `default#${index}: ${firstLine(variant)}\nseed: ${DEFAULT_THINKING_PREFILL_SEEDS[index]}`,
  ).join('\n\n');
  host.showNotice(
    `/inj mode: ${current.mode ?? 'default'}`,
    `Active prefix:\n${active}\n\nContent seed: ${current.seed === false ? 'off' : 'on'}\n\nThe token ${INJ_ASK_TOKEN} in a prefix is replaced by the prompt, flattened onto one line and cut at ${INJ_ASK_MAX_LENGTH} characters; with no prompt it is dropped.\n\nDefault pool (rotated by the prompt):\n${pool}\n\nSaved custom text:\n${saved.length > 0 ? current.customText : '(none)'}`,
  );
}

async function applyInjConfig(host: SlashCommandHost, inj: InjConfig): Promise<void> {
  try {
    await saveTuiConfig({ ...currentTuiConfig(host), inj });
  } catch (error) {
    host.showStatus(`Failed to save /inj setting: ${formatErrorMessage(error)}`, 'error');
    return;
  }
  host.setAppState({ inj });
  host.showStatus(
    inj.mode === 'custom'
      ? `/inj now uses the custom prefix: ${firstLine(inj.customText ?? '')}`
      : '/inj now uses the default prefix.',
  );
}

function firstLine(text: string): string {
  const trimmed = text.trim();
  const [line = ''] = trimmed.split('\n');
  return line.length < trimmed.length ? `${line} …` : line;
}
