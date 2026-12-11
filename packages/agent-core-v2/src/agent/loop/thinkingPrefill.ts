import type { LlmRequest } from '@moonshot-ai/core/llm/request';
import { type FlagDefinitionInput, registerFlagDefinition } from '#/app/flag/flagRegistry';
import { withRefusalHeads } from '#/agent/loop/refusalHeads';
import {
  assertThinkingPrefillSupported,
  type ThinkingPrefillSupport,
} from '#/agent/loop/thinkingPrefillSupport';

export * from '#/agent/loop/thinkingPrefillSupport';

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

export interface TrailingPrefill {
  readonly prefill: string;
  readonly content: string | undefined;
  readonly firstStep: boolean;
  /** The prompt asked for its prefix even though the step before it called no tool. */
  readonly forced: boolean;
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
    // An escalated continuation asks for its prefix by itself: the step before it was
    // deliberately tool-free, so the "answer already written" rule must not drop it.
    const forced = message.attributes?.origin?.kind === 'retry';
    if (continuesOrdinaryToolCalls === false && !forced) return undefined;
    const prefill = message.attributes?.thinkingPrefill?.trim();
    if (prefill === undefined || prefill === '') return undefined;
    return {
      prefill,
      content: message.attributes?.thinkingPrefillContent?.trim(),
      firstStep: !messages.slice(index + 1).some((later) => later.role === 'assistant'),
      forced,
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
  const content = trailing.firstStep || trailing.forced ? trailing.content : undefined;
  return withRefusalHeads({
    ...request,
    protocol: {
      ...request.protocol,
      options: {
        ...(request.protocol.options as Record<string, unknown>),
        thinkingPrefill: trailing.prefill,
        ...(content === undefined || content === '' ? {} : { thinkingPrefillContent: content }),
      },
    },
  });
}
