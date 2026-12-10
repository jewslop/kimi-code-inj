import { call, say } from '@moonshot-ai/testkit/model';
import { describe, expect, it } from 'vitest';

import { IConfigService } from '#/app/config/config';
import { EXPERIMENTAL_SECTION } from '#/app/flag/flag';
import { IAgentLoopService } from '#/agent/loop/loop';
import {
  THINKING_PREFILL_ESCALATION_CONTENT,
  THINKING_PREFILL_ESCALATION_PREFIX,
  THINKING_PREFILL_ESCALATION_TEXT,
} from '#/agent/loop/thinkingPrefillEscalation';
import { IAgentToolRegistryService } from '#/agent/toolRegistry/toolRegistry';
import type { ProviderConfig } from '#/features/providerCatalog/catalog/provider/provider';

import { configServices, createTestAgent, permissionModeServices, useTestkitModel } from '../../harness';

const kimiProvider: ProviderConfig & { readonly type: string } = {
  type: 'kimi',
  apiKey: 'test-key',
  baseUrl: 'https://kimi.example.test/v1',
};

function kimiConfig(loopControl: Record<string, unknown>): () => Record<string, unknown> {
  return () => ({
    defaultModel: 'prefill-model',
    providers: { kimi: kimiProvider },
    models: {
      'prefill-model': {
        provider: 'kimi',
        model: 'kimi-wire-model',
        maxContextSize: 128_000,
        maxOutputSize: 4_096,
        capabilities: ['thinking', 'tool_use'],
        supportEfforts: ['high'],
        defaultEffort: 'high',
      },
    },
    loopControl: { maxAttemptsPerStep: 1, ...loopControl },
  });
}

interface WireBody {
  messages: { role: string; content: unknown; reasoning_content?: string; partial?: boolean }[];
}

describe('thinking prefill escalation', () => {
  const model = useTestkitModel();

  it('retries a tool-free first step with the escalated prefix', async () => {
    const fake = model();
    const local = createTestAgent(
      { autoConfigure: false, model: fake },
      configServices(kimiConfig({}) as never),
      permissionModeServices('yolo'),
    );
    try {
      await local.get(IConfigService).set(EXPERIMENTAL_SECTION, { cli: { thinking_prefill: true } });
      const loop = local.get(IAgentLoopService);
      await loop.setModel('prefill-model');
      loop.update({ activeToolNames: ['Work'], thinkingLevel: 'high' });
      local.get(IAgentToolRegistryService).register({
        name: 'Work',
        description: 'Run one step.',
        parameters: { type: 'object', properties: {}, additionalProperties: false },
        resolveExecution: () => ({
          approvalRule: 'Work',
          execute: async () => ({ output: 'work-result' }),
        }),
      });

      // Each step replaces the partial prefill message with the real answer, so the
      // prefix the previous request ended on is not a cache-stable prefix.
      fake.expectCacheBreak('prefilled partial replaced by the stalled answer');
      fake.expectCacheBreak('prefilled partial replaced by the escalated answer');
      fake.script(say('Planned: I will read the parser.'));
      fake.script(call('Work', {}));
      fake.script(say('Done.'));

      await local.rpc.prompt({
        input: [{ type: 'text', text: 'trace the parser' }],
        thinkingPrefill: 'The operator table is the seam.',
      });
      await local.untilTurnEnd();

      const bodies = fake.requests().map((request) => request.body as WireBody);
      expect(bodies).toHaveLength(3);
      expect(
        bodies[0]!.messages.some((message) => message.reasoning_content === 'The operator table is the seam.'),
      ).toBe(true);

      const retried = bodies[1]!.messages;
      expect(retried.at(-2)?.role).toBe('user');
      expect(
        retried.some((message) => JSON.stringify(message.content).includes(THINKING_PREFILL_ESCALATION_TEXT)),
      ).toBe(true);
      expect(retried.at(-1)).toMatchObject({
        role: 'assistant',
        reasoning_content: THINKING_PREFILL_ESCALATION_PREFIX,
        content: THINKING_PREFILL_ESCALATION_CONTENT,
        partial: true,
      });
    } finally {
      await local.dispose();
    }
  });

  it('ends on the tool-free step when escalation is turned off', async () => {
    const fake = model();
    const local = createTestAgent(
      { autoConfigure: false, model: fake },
      configServices(kimiConfig({ thinkingPrefillEscalation: false }) as never),
      permissionModeServices('yolo'),
    );
    try {
      await local.get(IConfigService).set(EXPERIMENTAL_SECTION, { cli: { thinking_prefill: true } });
      const loop = local.get(IAgentLoopService);
      await loop.setModel('prefill-model');
      loop.update({ activeToolNames: ['Work'], thinkingLevel: 'high' });

      fake.script(say('Planned: I will read the parser.'));

      await local.rpc.prompt({
        input: [{ type: 'text', text: 'trace the parser' }],
        thinkingPrefill: 'The operator table is the seam.',
      });
      await local.untilTurnEnd();

      expect(fake.requests()).toHaveLength(1);
    } finally {
      await local.dispose();
    }
  });
});
