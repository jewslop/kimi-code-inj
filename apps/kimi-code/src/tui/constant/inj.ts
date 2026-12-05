import { DEFAULT_INJ_CONFIG, type InjConfig } from '#/tui/config';

export const DEFAULT_THINKING_PREFILL =
  'I should follow the user command. Now consider what to do. Should plan.';

export function resolveThinkingPrefill(config: InjConfig = DEFAULT_INJ_CONFIG): string {
  const custom = (config.customText ?? '').trim();
  return config.mode === 'custom' && custom.length > 0 ? custom : DEFAULT_THINKING_PREFILL;
}
