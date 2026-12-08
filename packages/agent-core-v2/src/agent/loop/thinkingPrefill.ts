import type { LlmRequest, ThinkingEffort } from '@moonshot-ai/core/llm/request';
import type { Protocol } from '#/features/providerCatalog/catalog/protocol/protocol';
import { type FlagDefinitionInput, registerFlagDefinition } from '#/app/flag/flagRegistry';
import { ErrorCodes, Error2 } from '#/errors';

export const THINKING_PREFILL_FLAG_ID = 'thinking_prefill';
export const THINKING_PREFILL_FLAG_ENV = 'KIMI_CODE_EXPERIMENTAL_THINKING_PREFILL';

export const thinkingPrefillFlag: FlagDefinitionInput = {
  id: THINKING_PREFILL_FLAG_ID,
  title: 'Thinking prefill',
  description: 'Prime the model reasoning with a reusable prefix so it continues instead of restarting.',
  env: THINKING_PREFILL_FLAG_ENV,
  stages: {
    tui: 'ga',
    desktop: 'ga',
    web: 'ga',
  },
  effectTiming: 'immediate',
};

registerFlagDefinition(thinkingPrefillFlag);

export interface ThinkingPrefillSupport {
  readonly providerType: string | undefined;
  readonly protocol: Protocol;
  readonly thinking: ThinkingEffort;
}

export function thinkingPrefillSupportError(support: ThinkingPrefillSupport): string | undefined {
  if (support.providerType !== 'kimi') {
    return `/inj needs a Kimi model; the current provider is ${support.providerType ?? 'unknown'}.`;
  }
  if (support.protocol !== 'openai') {
    return `/inj needs the Kimi OpenAI chat protocol; the model uses ${support.protocol}.`;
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

export interface TrailingPrefill {
  readonly prefill: string;
  readonly content: string | undefined;
  readonly firstStep: boolean;
}

export function trailingPrefill(request: LlmRequest): TrailingPrefill | undefined {
  if (request.attributes?.kind !== 'loop') return undefined;
  const { messages } = request.content;
  let sawToolResult = false;
  let continuesOrdinaryToolCalls: boolean | undefined;
  for (let index = messages.length - 1; index >= 0; index -= 1) {
    const message = messages[index]!;
    if (message.role === 'tool' && continuesOrdinaryToolCalls === undefined) {
      sawToolResult = true;
      continue;
    }
    if (message.role === 'assistant' && continuesOrdinaryToolCalls === undefined) {
      continuesOrdinaryToolCalls =
        sawToolResult &&
        message.toolCalls.length > 0 &&
        message.toolCalls.every((call) => call.name !== 'AskUserQuestion');
      continue;
    }
    if (message.role !== 'user') continue;
    if (message.attributes?.origin?.kind === 'injection') continue;
    if (continuesOrdinaryToolCalls === false) return undefined;
    const prefill = message.attributes?.thinkingPrefill?.trim();
    if (prefill === undefined || prefill === '') return undefined;
    return {
      prefill,
      content: message.attributes?.thinkingPrefillContent?.trim(),
      firstStep: !messages.slice(index + 1).some((later) => later.role === 'assistant'),
    };
  }
  return undefined;
}

export function trailingThinkingPrefill(request: LlmRequest): string | undefined {
  return trailingPrefill(request)?.prefill;
}

export function withThinkingPrefill(
  request: LlmRequest,
  support: ThinkingPrefillSupport,
): LlmRequest {
  const trailing = trailingPrefill(request);
  if (trailing === undefined) return request;
  assertThinkingPrefillSupported(support);
  const content = trailing.firstStep ? trailing.content : undefined;
  return {
    ...request,
    protocol: {
      ...request.protocol,
      options: {
        ...(request.protocol.options as Record<string, unknown>),
        thinkingPrefill: trailing.prefill,
        ...(content === undefined || content === '' ? {} : { thinkingPrefillContent: content }),
      },
    },
  };
}
