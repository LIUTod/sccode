/** A side question in the window, against a service that answers when the test says so. */

import { describe, expect, it } from 'vitest';

import { asideView } from './asideview.ts';
import { answers, attach, eachAlone, settle, type Asked, type Port } from './storekit.ts';

eachAlone();

type Aside = Asked & { readonly text?: string; readonly aside?: string };
const at = '2026-01-01T00:00:00.000Z';
const FULL = 'the record could not be written (ENOSPC)';

/** The window at a session, asking aside; `x` is what the service calls the side question. */
async function over() {
  const { asides, talkOf } = await import('./asides.ts');
  const port = attach();
  await answers(port);
  let line = 1;
  const tell = (...facts: object[]): void => facts.forEach((fact) => port.give({ notice: 'aside', session: 's', aside: 'x', line: { line: (line += 1), at, ...fact } }));
  /** Asks this, and what the window asked the service for. */
  const ask = async (text: string, wrong?: string): Promise<Aside> => {
    void asides.ask('s', text);
    return went(port, wrong);
  };
  const shown = (): string[] => asideView(talkOf('s')!).questions.map((one) => `${one.text} / ${one.answer} / ${one.state}`);
  return { asides, port, tell, ask, shown, broke: () => port.give({ notice: 'aside', session: 's', aside: 'x', problem: FULL }) };
}
async function went(port: Port, wrong?: string): Promise<Aside> {
  await settle();
  const request = port.asked.find((one) => one.kind === 'aside') as Aside;
  await answers(port, { wrong: () => wrong, said: { aside: { aside: request.aside ?? 'x' } } });
  return request;
}
const answered = (n: number, text: string, answer: string): object[] => [{ kind: 'turn-start', n, after: n - 1, by: 'person' }, { kind: 'said', who: 'person', text }, { kind: 'said', who: 'agent', text: answer }, { kind: 'turn-end', n, reason: 'done' }];

describe('a side question', () => {
  it('that broke at its record goes on where it was: what was answered stays, what was said meanwhile is shown and goes with the next', async () => {
    const { ask, tell, shown, broke } = await over();
    expect((await ask('Why?')).aside).toBeUndefined();
    tell(...answered(1, 'Why?', 'Because.'));
    await ask('And then?');
    tell({ kind: 'turn-start', n: 2, after: 1, by: 'person' }, { kind: 'said', who: 'person', text: 'And then?' });
    await ask('More to it.');
    await ask('And more.');
    expect(shown()).toEqual(['Why? / Because. / done', 'And then? /  / running', 'More to it. /  / running', 'And more. /  / running']);
    broke();
    expect(shown()).toEqual(['Why? / Because. / done', 'And then? /  / failed', 'More to it. /  / failed', 'And more. /  / failed']);
    expect(await ask('Well?')).toMatchObject({ aside: 'x', text: 'Well?' });
    tell({ kind: 'turn-end', n: 2, reason: 'failed', error: FULL }, ...answered(3, 'More to it.\n\nAnd more.\n\nWell?', 'It goes on.'));
    expect(shown()).toEqual(['Why? / Because. / done', 'And then? /  / failed', 'More to it.\n\nAnd more.\n\nWell? / It goes on. / done']);
  });

  it('asked again where it could not begin is that one, once', async () => {
    const { asides, ask, port, tell, shown, broke } = await over();
    await ask('Why?');
    broke();
    expect(shown()).toEqual(['Why? /  / failed']);
    asides.again('s');
    expect(await went(port)).toMatchObject({ aside: 'x', text: 'Why?' });
    expect(shown()).toEqual(['Why? /  / running']);
    tell(...answered(1, 'Why?', 'Because.'));
    expect(shown()).toEqual(['Why? / Because. / done']);
  });

  it('asked again where several were to go as one is those, once', async () => {
    const { asides, ask, port, tell, shown, broke } = await over();
    await ask('Why?');
    tell({ kind: 'turn-start', n: 1, after: 0, by: 'person' }, { kind: 'said', who: 'person', text: 'Why?' });
    await ask('More to it.');
    await ask('And more.');
    tell({ kind: 'turn-end', n: 1, reason: 'done' }, { kind: 'turn-start', n: 2, after: 1, by: 'person' });
    broke();
    expect(shown()).toEqual(['Why? /  / done', 'More to it.\n\nAnd more. /  / failed']);
    asides.again('s');
    expect(await went(port)).toMatchObject({ aside: 'x', text: 'And more.' });
    tell({ kind: 'turn-end', n: 2, reason: 'failed', error: FULL }, ...answered(3, 'More to it.\n\nAnd more.', 'It goes on.'));
    expect(shown()).toEqual(['Why? /  / done', 'More to it.\n\nAnd more. / It goes on. / done']);
  });

  it('the service does not have any more, with words that still waited: the next has all of them', async () => {
    const { asides, ask, port, shown, broke } = await over();
    await ask('First.');
    broke();
    await ask('Second.', 'there is no side question x');
    expect(shown()).toEqual(['First. /  / failed', 'Second. /  / failed']);
    asides.again('s');
    const again = await went(port);
    expect([again.aside, again.text]).toEqual([undefined, 'First.\n\nSecond.']);
    expect(shown()).toEqual(['First. /  / running', 'Second. /  / running']);
  });

  it('the service does not have any more: the next is one of its own', async () => {
    const { ask, tell, shown } = await over();
    await ask('Why?');
    tell(...answered(1, 'Why?', 'Because.'));
    expect((await ask('And then?', 'there is no side question x')).aside).toBe('x');
    expect(shown()).toEqual(['Why? / Because. / done', 'And then? /  / failed']);
    expect((await ask('And then?')).aside).toBeUndefined();
    expect(shown()).toEqual(['And then? /  / running']);
  });
});
