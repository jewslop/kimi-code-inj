import type { ThinkingEffort } from '@moonshot-ai/core/llm/request';
import { getProviderDefinitions } from '#/features/providerCatalog/catalog/provider/provider-definition';
import type { Protocol } from '#/features/providerCatalog/catalog/protocol/protocol';
import { ErrorCodes, Error2 } from '#/errors';

export interface ThinkingPrefillSupport {
  readonly providerType: string | undefined;
  readonly protocol: Protocol | undefined;
  readonly thinking: ThinkingEffort;
}

export interface ThinkingPrefillSupportRules {
  readonly tolerateUnknown?: boolean;
}

export function thinkingPrefillSupportError(
  support: ThinkingPrefillSupport,
  rules: ThinkingPrefillSupportRules = {},
): string | undefined {
  const tolerateUnknown = rules.tolerateUnknown === true;
  const takesPrefill =
    support.providerType === undefined
      ? undefined
      : getProviderDefinitions(support.providerType).some(
          (definition) => definition.thinkingPrefill === true,
        );
  if (takesPrefill === undefined ? !tolerateUnknown : !takesPrefill) {
    return `/inj needs a Kimi model; the current provider is ${support.providerType ?? 'unknown'}.`;
  }
  if (support.protocol === undefined ? !tolerateUnknown : support.protocol !== 'openai') {
    return `/inj needs the Kimi OpenAI chat protocol; the model uses ${support.protocol ?? 'an unknown protocol'}.`;
  }
  if (support.thinking === 'off') {
    return '/inj needs thinking turned on; enable it with /thinking first.';
  }
  return undefined;
}

export function assertThinkingPrefillSupported(support: ThinkingPrefillSupport): void {
  const error = thinkingPrefillSupportError(support);
  if (error !== undefined) throw new Error2(ErrorCodes.REQUEST_INVALID, error);
}
