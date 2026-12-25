import { describe, expect, it } from 'vitest';

import { fakeConnect } from './fake.ts';

type Asking = Parameters<ReturnType<typeof fakeConnect>['model']['ask']>[0];
type Message = Asking['messages'][number];

const source = { session: 's', line: 1 };
const said = (who: 'person' | 'app', text: string): Message => ({ role: 'user', who, parts: [{ type: 'text', text }], source });
const step = (n: number, tool: string): Message[] => [
  { role: 'assistant', parts: [], calls: [{ id: `c${String(n)}.1`, tool, args: {} }], source },
  { role: 'tool', call: `c${String(n)}.1`, ok: true, parts: [{ type: 'text', text: 'done' }], source },
];
/** Told as soon as it is known, at a turn's first question or a later one (`session/found.ts`). */
const EARLIER = said('app', 'Earlier sessions of this project speak of the same thing (recall reads any turn in full):\n- 2026-12-25 · 20261225T025531Z-e61f#1 · person: build it slowly');

const { model } = fakeConnect('main', { protocol: 'openai', model: 'large', baseUrl: 'https://example.com/v1' });
const asked = async (...messages: Message[]): Promise<{ finish: string; tools: string[] }> => {
  const outcome = await model.ask({ system: '', here: '', tools: [], messages }, new AbortController().signal, () => undefined);
  if ('failure' in outcome) throw new Error(outcome.failure);
  return { finish: outcome.finish, tools: outcome.calls.map((call) => call.tool) };
};

describe('the scripted model answers what was asked, not what is told beside it', () => {
  it('goes on with its answer when something is told after a result', async () => {
    const turn = [said('person', '整理发布说明'), ...step(1, 'shell')];
    expect(await asked(turn[0]!)).toEqual({ finish: 'calls', tools: ['shell'] });
    expect(await asked(...turn)).toEqual({ finish: 'end', tools: [] });
    expect(await asked(...turn, EARLIER)).toEqual({ finish: 'end', tools: [] });
  });

  it('takes the script of the words, whatever is told after them, at every step', async () => {
    const words = said('person', 'build it slowly: 把构建改为增量');
    const [first, second] = [await asked(words), await asked(words, ...step(1, 'todo'))];
    expect(first.tools).toEqual(['todo']);
    expect(await asked(words, EARLIER)).toEqual(first);
    expect(await asked(words, EARLIER, ...step(1, 'todo'))).toEqual(second);
    expect(await asked(words, ...step(1, 'todo'), EARLIER)).toEqual(second);
  });

  it('takes what the program says by itself, after an answer, as words of its own', async () => {
    const done: Message = { role: 'assistant', parts: [{ type: 'text', text: '已完成。' }], calls: [], source };
    expect((await asked(said('person', 'build it slowly: 把构建改为增量'), done, said('app', 'A background command ended.'))).tools).toEqual(['shell']);
  });
});
