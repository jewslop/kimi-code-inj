import { call, held, say, withUsage } from '@moonshot-ai/testkit/model';
import { expect, test as base, vi } from 'vitest';

import { IAgentLoopService } from '#/agent/loop/loop';
import { createTestAgent, takeRequestsWithoutModel, testkitAgentFixtures, type TestkitAgentFixtures } from '../../harness';

const test = base.extend<TestkitAgentFixtures>(testkitAgentFixtures());

const completed = expect.objectContaining({ event: 'turn.ended', args: expect.objectContaining({ reason: 'completed' }) });

test('drives the engine from the shared testkit script and reads the request the provider sent', async ({ agent, model }) => {
  model.script(say('Hello from the agent.'), say('I remember.'));
  for (const question of ['Hello', 'Do you remember?']) {
    await agent.rpc.prompt({ input: [{ type: 'text', text: question }] });
    expect(await agent.untilTurnEnd()).toContainEqual(completed);
  }
  const requests = model.requests('main');
  expect(requests).toHaveLength(2);
  expect(requests[1]!.view.messages.map(({ role, text }) => ({ role, text }))).toEqual([
    { role: 'user', text: 'Hello' },
    { role: 'assistant', text: 'Hello from the agent.' },
    { role: 'user', text: 'Do you remember?' },
  ]);
});

test('keeps a thinking prefill on the request after an ordinary tool call', async ({ agent, model }) => {
  vi.stubEnv('KIMI_CODE_EXPERIMENTAL_THINKING_PREFILL', '1');
  agent.configure({ modelCapabilities: { thinking: true, tool_use: true } });
  agent.get(IAgentLoopService).update({ thinkingLevel: 'high' });
  model.script(call('TodoList', { todos: [] }, { id: 'call-cleanup' }), say('Done.'));
  model.expectCacheBreak('the assistant response replaces the partial thinking prefill', { at: 'history' });

  await agent.rpc.prompt({
    input: [{ type: 'text', text: 'Clean up the flow.' }],
    thinkingPrefill: 'Use ordinary tools for the cleanup.',
  });
  expect(await agent.untilTurnEnd()).toContainEqual(completed);

  const requests = model.requests('main');
  expect(requests).toHaveLength(2);
  for (const request of requests) {
    const body = request.body as {
      readonly messages: readonly { readonly role: string; readonly reasoning_content?: string }[];
    };
    expect(body.messages.at(-1)).toMatchObject({
      role: 'assistant',
      reasoning_content: 'Use ordinary tools for the cleanup.',
    });
  }
});

test('keeps the prefix, its seed and its source on the recorded prompt', async ({ agent, model }) => {
  vi.stubEnv('KIMI_CODE_EXPERIMENTAL_THINKING_PREFILL', '1');
  agent.configure({ modelCapabilities: { thinking: true, tool_use: true } });
  agent.get(IAgentLoopService).update({ thinkingLevel: 'high' });
  // The prefill seed is a stand-in that the answer replaces, and a first step without a tool
  // escalates into a second, sharper step.
  model.expectCacheBreak('the seed partial is replaced by the answer');
  model.script(say('Done.'));
  model.script(say('Done, and the file is open.'));

  await agent.rpc.prompt({
    input: [{ type: 'text', text: 'Wire it.' }],
    thinkingPrefill: 'Already read it —',
    thinkingPrefillContent: 'Doing it.',
    thinkingPrefillSource: 'default#2',
  });
  await agent.untilTurnEnd();

  const recorded = agent.contextData().history.find((message) => message.role === 'user');

  expect(recorded).toMatchObject({
    thinkingPrefill: 'Already read it —',
    thinkingPrefillContent: 'Doing it.',
    thinkingPrefillSource: 'default#2',
  });
});

test('holds the provider stream at a named point until the test releases it', async ({ agent, model }) => {
  model.script(held('after-first-chunk', say(['Hel', 'lo']), 1), say('Still here.'));
  await agent.rpc.prompt({ input: [{ type: 'text', text: 'Hi' }] });
  await model.hold('after-first-chunk').reached();
  expect(model.requests('main')[0]!.state).toBe('held');
  model.hold('after-first-chunk').release();
  expect(await agent.untilTurnEnd()).toContainEqual(completed);
  await agent.rpc.prompt({ input: [{ type: 'text', text: 'Again' }] });
  expect(await agent.untilTurnEnd()).toContainEqual(completed);
  expect(model.requests('main')[1]!.texts('assistant')).toEqual(['Hello']);
});

test('keeps room for a complete compaction summary when measured usage is below the text estimate', async ({ agent, model }) => {
  agent.configure({ modelCapabilities: { maxContextSize: 131_072, tool_use: true } });
  model.script(withUsage({ input: 89_999, output: 1 }, say('context '.repeat(80_000))));
  await agent.rpc.prompt({ input: [{ type: 'text', text: 'Remember this context.' }] });
  expect(await agent.untilTurnEnd()).toContainEqual(completed);

  model.lane('compaction').script(say('Summary retaining the important context.'));
  const compacted = agent.once('compaction.completed');
  await agent.rpc.beginCompaction({});
  await compacted;
  const requests = model.requests('compaction');
  expect(requests).toHaveLength(1);
  const body = requests[0]!.body as { max_tokens?: number; max_completion_tokens?: number };
  const budget = body.max_completion_tokens ?? body.max_tokens;
  expect(budget).toBeGreaterThan(10_000);
  expect(budget).toBeLessThanOrEqual(131_072 - 90_000);

  model.script(say('Continued from the summary.'));
  await agent.rpc.prompt({ input: [{ type: 'text', text: 'Continue.' }] });
  expect(await agent.untilTurnEnd()).toContainEqual(completed);
  expect(model.requests('main').at(-1)!.texts('user')).toEqual(
    expect.arrayContaining([expect.stringContaining('Summary retaining the important context.')]),
  );
});

base('fails an engine test whose agent sends a request without a model', async () => {
  const agent = createTestAgent();
  try {
    await agent.restorePersisted();
    await agent.rpc.prompt({ input: [{ type: 'text', text: 'Hello' }] });
    expect(JSON.stringify(await agent.untilTurnEnd())).toContain('This test agent has no model');
  } finally {
    await agent.dispose();
  }
  expect(takeRequestsWithoutModel()).toEqual([expect.stringContaining('api.example.test')]);
});

base('fails an engine test that leaves a scripted reply unused', async (context) => {
  const fixtures = testkitAgentFixtures();
  const run = fixtures.model(context, async (model) => {
    await fixtures.agent({ model }, async () => {
      model.script(say('never requested'));
    });
  });
  await expect(run).rejects.toThrow(/lane "main" has 1 unused step\(s\)/);
});

base('fails an engine test that leaves a reached hold unreleased', async (context) => {
  const fixtures = testkitAgentFixtures();
  const run = fixtures.model(context, async (model) => {
    await fixtures.agent({ model }, async (agent) => {
      model.script(held('forgotten', say('late')));
      await agent.rpc.prompt({ input: [{ type: 'text', text: 'go' }] });
      await model.hold('forgotten').reached();
    });
  });
  await expect(run).rejects.toThrow(/hold "forgotten" was reached by request #0 but never released, failed, or cut/);
});
