/** A side question in the window, against a service that answers when the test says so. */

import { describe, expect, it, vi } from 'vitest';

import { asideView } from './asideview.ts';
import { answers, attach, eachAlone, kept, settle, type Asked, type Port } from './storekit.ts';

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
    asides.again('s', 'Why?');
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
    asides.again('s', 'More to it.\n\nAnd more.');
    expect(await went(port)).toMatchObject({ aside: 'x', text: 'And more.' });
    tell({ kind: 'turn-end', n: 2, reason: 'failed', error: FULL }, ...answered(3, 'More to it.\n\nAnd more.', 'It goes on.'));
    expect(shown()).toEqual(['Why? /  / done', 'More to it.\n\nAnd more. / It goes on. / done']);
  });

  it('asked again under one that was stopped, with others after it, is that one', async () => {
    const { asides, ask, port, tell, shown, broke } = await over();
    await ask('Why?');
    tell({ kind: 'turn-start', n: 1, after: 0, by: 'person' }, { kind: 'said', who: 'person', text: 'Why?' }, { kind: 'turn-end', n: 1, reason: 'stopped' });
    await ask('And then?');
    tell(...answered(2, 'And then?', 'It goes on.'));
    asides.again('s', 'Why?');
    expect(await went(port)).toMatchObject({ aside: 'x', text: 'Why?' });
    expect(shown()).toEqual(['Why? /  / stopped', 'And then? / It goes on. / done', 'Why? /  / running']);
    tell({ kind: 'turn-start', n: 3, after: 2, by: 'person' }, { kind: 'said', who: 'person', text: 'Why?' });
    // With one that waits behind it and could not be asked: that goes along, and this is what was pressed.
    await ask('More to it.');
    broke();
    expect(shown().slice(2)).toEqual(['Why? /  / failed', 'More to it. /  / failed']);
    asides.again('s', 'Why?');
    expect(await went(port)).toMatchObject({ aside: 'x', text: 'Why?' });
    tell({ kind: 'turn-end', n: 3, reason: 'failed', error: FULL }, ...answered(4, 'More to it.\n\nWhy?', 'Because.'));
    expect(shown().slice(2)).toEqual(['Why? /  / failed', 'More to it.\n\nWhy? / Because. / done']);
  });

  it('the service does not have any more, with words that still waited: the next has all of them', async () => {
    const { asides, ask, port, shown, broke } = await over();
    await ask('First.');
    broke();
    await ask('Second.', 'there is no side question x');
    expect(shown()).toEqual(['First. /  / failed', 'Second. /  / failed']);
    asides.again('s', 'First.');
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

/** A page so wide, with nothing drawn in it, and nothing that moves. */
const page = (offsetWidth: number): void => {
  vi.stubGlobal('matchMedia', () => ({ matches: true, addEventListener: () => {} }));
  vi.stubGlobal('document', { hidden: false, hasFocus: () => true, addEventListener: () => {}, querySelectorAll: () => [], querySelector: (selector: string) => (selector === '.page' ? { offsetWidth } : null), documentElement: undefined });
};
const row = (id: string, minute: number, text: string, more: object = {}): object => ({ id, at: `2026-01-01T00:0${String(minute)}:00.000Z`, text, questions: 1, running: false, ...more });
/** The service, by what the record of each side question has: `said` answers for the kinds that ask for them. */
const recordOf = (id: string, text: string, answer: string): object => ({ aside: id, record: answered(1, text, answer).map((fact, n) => ({ line: n + 1, at, ...fact })), soFar: '' });

describe('several side questions of a session', () => {
  /** The window at `s`, its side questions in the service as they are told. */
  async function window(told: readonly object[] = [], wide = 1200) {
    const { asides, talkOf, viewOf, rowsOf } = await import('./asides.ts');
    const store = await import('./store.ts');
    page(wide);
    const port = attach();
    await answers(port);
    store.actions.activate('s');
    let named = 0;
    /** Answers all that is asked for; a new question gets the next name (`q1`, `q2`), and what was asked is given back. */
    const service = async (): Promise<readonly Aside[]> => {
      const asked: Aside[] = [];
      for (let quiet = 0; quiet < 3; ) {
        const request = port.asked.shift() as (Aside & { readonly aside?: string }) | undefined;
        if (request === undefined) quiet += 1;
        else if (typeof request.id === 'number') {
          quiet = 0;
          asked.push(request);
          const said = request.kind === 'aside' ? { aside: request.aside ?? `q${String((named += 1))}` } : request.kind === 'asides' ? { asides: told } : request.kind === 'aside-read' ? recordOf(request.aside!, `Asked in ${request.aside!}`, `Said in ${request.aside!}`) : { sessions: [], questions: [], projects: [] };
          port.give({ id: request.id, ok: true, ...said });
        }
        await settle();
      }
      return asked;
    };
    const tell = (aside: string, ...facts: object[]): void => facts.forEach((fact, n) => port.give({ notice: 'aside', session: 's', aside, line: { line: 10 + n, at, ...fact } }));
    const shown = (session = 's'): string[] => (talkOf(session) === undefined ? [] : viewOf(talkOf(session)!).questions.map((one) => `${one.text} / ${one.answer} / ${one.state}`));
    const state = store.getState;
    return { asides, port, service, tell, shown, state, actions: store.actions, talkOf, rowsOf };
  }

  it('asked while another is being answered, each is answered in its own; what is told of one before its name is known here is not lost', async () => {
    const { asides, port, service, tell, shown, state } = await window();
    void asides.ask('s', 'One?');
    await service();
    asides.fresh('s');
    expect(shown()).toEqual([]);
    void asides.ask('s', 'Two?');
    await settle();
    // Its answer begins before the service said how it is called.
    tell('q1', ...answered(1, 'One?', 'First.'));
    tell('q2', ...answered(1, 'Two?', 'Second.'));
    expect(shown()).toEqual(['Two? /  / running']);
    expect((await service()).find((one) => one.kind === 'aside')).toMatchObject({ text: 'Two?' });
    expect(shown()).toEqual(['Two? / Second. / done']);
    asides.pick('s', 'q1');
    // Its key is the window's own, given before the service named it.
    asides.pick('s', 'new 1');
    expect(shown()).toEqual(['One? / First. / done']);
    void asides.ask('s', 'And?');
    expect((await service()).find((one) => one.kind === 'aside')).toMatchObject({ aside: 'q1', text: 'And?' });
    // None of it went to the conversation, nor stopped it.
    expect(port.asked.some((one) => ['say', 'stop', 'steer'].includes(one.kind))).toBe(false);
    expect(state().asideCards).toEqual({ s: true });
  });

  it('are none of another session: neither shown there, nor what is told of them', async () => {
    const { asides, port, service, tell, shown, state } = await window();
    void asides.ask('s', 'One?');
    await service();
    void asides.ask('other', 'Elsewhere?');
    await service();
    tell('q1', ...answered(1, 'One?', 'First.'));
    port.give({ notice: 'aside', session: 'other', aside: 'q2', line: { line: 1, at, kind: 'turn-start', n: 1, after: 0, by: 'person' } });
    port.give({ notice: 'aside', session: 'other', aside: 'q2', line: { line: 2, at, kind: 'said', who: 'person', text: 'Elsewhere?' } });
    port.give({ notice: 'aside', session: 'other', aside: 'q2', live: { kind: 'delta', part: { type: 'text', text: 'There.' } } });
    expect([shown(), shown('other')]).toEqual([['One? / First. / done'], ['Elsewhere? / There. / running']]);
    asides.closeCard('s');
    expect(state().asideCards['other']).toBe(true);
  });

  it('closed, one goes on; its answer is new until it is looked at', async () => {
    const { asides, service, tell, shown, state, talkOf } = await window();
    void asides.ask('s', 'One?');
    const asked = await service();
    asides.closeCard('s');
    expect(state().asideCards['s']).toBeUndefined();
    tell('q1', ...answered(1, 'One?', 'First.'));
    expect((await service()).some((one) => one.kind === 'aside-stop')).toBe(false);
    expect(asked.some((one) => one.kind === 'aside-stop')).toBe(false);
    expect(talkOf('s')?.unseen).toBe(true);
    void asides.show('s');
    await service();
    expect([state().asideCards['s'], talkOf('s')?.unseen, shown()]).toEqual([true, false, ['One? / First. / done']]);
  });

  it('of before are there in a window opened anew, the latest in front, each read when it is looked at, and gone on with', async () => {
    const { asides, service, shown, state, rowsOf } = await window([row('b', 5, 'Later?'), row('a', 1, 'Earlier?')]);
    // The mark at the edge.
    void asides.look('s');
    const asked = await service();
    expect(asked.filter((one) => one.kind.startsWith('aside')).map((one) => [one.kind, one.aside])).toEqual([['asides', undefined], ['aside-read', 'b']]);
    expect([state().asideCards['s'], shown()]).toEqual([true, ['Asked in b / Said in b / done']]);
    asides.pick('s', 'a');
    await service();
    expect(shown()).toEqual(['Asked in a / Said in a / done']);
    void asides.ask('s', 'And?');
    expect((await service()).find((one) => one.kind === 'aside')).toMatchObject({ aside: 'a', text: 'And?' });
    expect(rowsOf({ talks: [], told: [row('b', 5, 'Later?'), row('a', 1, 'Earlier?')] as never }).map((one) => one.key)).toEqual(['b', 'a']);
  });

  it('in a window opened anew, words go on from what is in sight, and are a new one where none is: /btw with words; alone, it brings the latest of before to the card', async () => {
    const before = [row('b', 5, 'Later?'), row('a', 1, 'Earlier?')];
    const asks = async (service: () => Promise<readonly Aside[]>): Promise<unknown> => (await service()).filter((one) => one.kind === 'aside').map((one) => [one.text, one.aside]);
    const anew = (): void => (vi.resetModules(), void Reflect.deleteProperty(globalThis, 'document'));
    const card = await window(before);
    void card.asides.ask('s', 'How far is it now?');
    expect(await asks(card.service)).toEqual([['How far is it now?', undefined]]);
    // Asked in this window, `/btw` brings it back, and what is written next follows it.
    card.asides.closeCard('s');
    void card.asides.show('s');
    expect(card.state().asideCards['s']).toBe(true);

    anew();
    const alone = await window(before);
    void alone.asides.show('s');
    await alone.service();
    expect([alone.state().asideCards['s'], alone.shown()]).toEqual([true, ['Asked in b / Said in b / done']]);
    void alone.asides.ask('s', 'And today?');
    expect(await asks(alone.service)).toEqual([['And today?', 'b']]);

    anew();
    const right = await window(before);
    right.actions.placeAside('s', 'right', true);
    right.actions.closeDock();
    void right.asides.show('s', true);
    await right.service();
    // The column comes with a new one to be written, those of before in its list.
    expect([right.state().docks['s']?.open, right.shown()]).toEqual(['aside', []]);
    void right.asides.ask('s', 'And now?');
    expect(await asks(right.service)).toEqual([['And now?', undefined]]);

    anew();
    const open = await window(before);
    open.actions.placeAside('s', 'right', true);
    void open.asides.look('s');
    await open.service();
    void open.asides.show('s', true);
    await open.service();
    expect(open.shown()).toEqual(['Asked in b / Said in b / done']);
    void open.asides.ask('s', 'And then?');
    expect(await asks(open.service)).toEqual([['And then?', 'b']]);
  });

  it('with none asked, the card stays away, and the column is there to write in', async () => {
    const { asides, service, state, actions } = await window();
    for (const how of ['show', 'look'] as const) {
      void asides[how]('s');
      await service();
      expect(state().asideCards['s']).toBeUndefined();
    }
    actions.placeAside('s', 'right', true);
    expect(state().docks['s']).toMatchObject({ open: 'aside' });
  });

  it('are read again once the service is back: what it was answering is over, or has gone on', async () => {
    const { asides, service, shown } = await window([row('q1', 1, 'One?')]);
    void asides.ask('s', 'One?');
    await service();
    void asides.ask('s', 'And?');
    await service();
    expect(shown()).toEqual(['One? /  / running', 'And? /  / running']);
    const port = attach();
    await answers(port, { said: { asides: { asides: [row('q1', 1, 'One?')] }, 'aside-read': recordOf('q1', 'One?', 'Kept in the record.') } });
    // What waited in the service that is gone says so, and can be asked again.
    expect(shown()).toEqual(['One? / Kept in the record. / done', 'And? /  / failed']);
  });
});

describe('where the side question is shown', () => {
  const opened = async (wide = 1200) => {
    const { asides, goesRight, fieldOf } = await import('./asides.ts');
    const { actions, getState } = await import('./store.ts');
    const inputs = await import('./inputs.ts');
    page(wide);
    const port = attach();
    await answers(port);
    actions.activate('s');
    const ask = async (text: string): Promise<void> => {
      void asides.ask('s', text);
      await answers(port, { said: { aside: { aside: 'q1' } } });
    };
    return { asides, actions, getState, goesRight, inputs, ask, right: () => getState().docks['s']?.open === 'aside', card: () => getState().asideCards['s'] === true, field: () => inputs.draftOf(fieldOf('s')) };
  };

  it('is where it was put last, in the next session and after a restart; without room beside, it is the card meanwhile', async () => {
    const first = await opened();
    await first.ask('One?');
    expect([first.card(), first.right()]).toEqual([true, false]);
    first.asides.toRight('s');
    expect([first.card(), first.right(), first.getState().docked]).toEqual([false, true, ['aside']]);
    // Another window put away there does not change where it goes.
    first.actions.closeDock();
    expect([first.right(), first.goesRight('s'), first.goesRight('other')]).toEqual([false, true, true]);
    await new Promise((done) => setTimeout(done, 350));
    expect(JSON.parse(kept.get('sccode.window') ?? '{}')).toMatchObject({ docked: ['aside'] });

    vi.resetModules();
    Reflect.deleteProperty(globalThis, 'document');
    const again = await opened();
    await again.ask('Two?');
    expect([again.card(), again.right()]).toEqual([false, true]);
    page(700);
    again.asides.toCard('s', true);
    expect([again.card(), again.right(), again.getState().docked]).toEqual([true, false, ['aside']]);
    again.asides.closeCard('s');
    await again.ask('Three?');
    expect([again.card(), again.right()]).toEqual([true, false]);
    page(1200);
    again.asides.closeCard('s');
    void again.asides.show('s');
    expect([again.card(), again.right()]).toEqual([false, true]);
    again.asides.toCard('s');
    expect([again.card(), again.right(), again.getState().docked]).toEqual([true, false, []]);
  });

  it('without room beside the conversation it is not moved there, and that is said', async () => {
    const { asides, ask, card, right, getState } = await opened(700);
    await ask('One?');
    asides.toRight('s');
    expect([card(), right(), getState().docked]).toEqual([true, false, []]);
    expect(getState().message?.text).toBe('窗口宽度不足，无法在侧边打开');
  });

  it('moved, it takes what was being written to follow it along, and leaves words for the conversation where they are', async () => {
    const { asides, ask, inputs, field } = await opened();
    await ask('One?');
    inputs.setDraft('s', { text: 'and then', chip: { kind: 'aside', name: '' }, quotes: [{ text: 'said' }], pastes: [{ key: 'p', text: 'long' }] });
    asides.toRight('s');
    expect([inputs.draftOf('s').text, inputs.draftOf('s').chip, field().text, field().quotes?.length, field().pastes]).toEqual(['', undefined, 'and then\n\nlong', 1, undefined]);
    asides.toCard('s');
    expect([inputs.draftOf('s').text, inputs.draftOf('s').chip?.kind, inputs.draftOf('s').quotes?.length, field().text]).toEqual(['and then\n\nlong', 'aside', 1, '']);

    inputs.setDraft('s', { text: 'for the conversation' });
    asides.toRight('s');
    expect([inputs.draftOf('s').text, field().text]).toEqual(['for the conversation', '']);
    inputs.keepDraft('s/aside', { text: 'half a question' });
    asides.toCard('s');
    expect([inputs.draftOf('s').text, inputs.draftOf('s').chip, field().text]).toEqual(['for the conversation', undefined, 'half a question']);
  });

  it('the page gets too narrow for the column with nothing written there: the next words in the input stay the conversation’s; what was written goes along, marked', async () => {
    const { asides, ask, inputs, field, card, right } = await opened();
    await ask('One?');
    asides.toRight('s');
    page(700);
    // As the column does when its page has no room (`sidedock.tsx`).
    asides.toCard('s', true);
    expect([card(), right(), inputs.draftOf('s').chip]).toEqual([true, false, undefined]);
    page(1200);
    asides.toRight('s');
    inputs.keepDraft('s/aside', { text: 'and then' });
    page(700);
    asides.toCard('s', true);
    expect([inputs.draftOf('s').text, inputs.draftOf('s').chip?.kind, field().text]).toEqual(['and then', 'aside', '']);
    inputs.setDraft('s', { text: '' });
    page(1200);
    asides.toRight('s');
    // A part of an answer to be asked about is something written.
    inputs.keepDraft('s/aside', { quotes: [{ text: 'said there' }] });
    page(700);
    asides.toCard('s', true);
    expect([inputs.draftOf('s').quotes, inputs.draftOf('s').chip?.kind]).toEqual([[{ text: 'said there' }], 'aside']);
    inputs.setDraft('s', { text: '' });

    // A new one to be written, and nothing written yet: there is no card, so there is no mark either, whoever moved it.
    for (const forced of [true, false]) {
      page(1200);
      asides.toRight('s');
      asides.fresh('s');
      if (forced) page(700);
      asides.toCard('s', forced);
      expect([card(), right(), inputs.draftOf('s').chip]).toEqual([false, false, undefined]);
    }
  });

  it('moved over the input by the person, the next words follow what is on the card', async () => {
    const { asides, ask, inputs, card } = await opened();
    await ask('One?');
    asides.toRight('s');
    asides.toCard('s');
    expect([card(), inputs.draftOf('s').chip?.kind]).toEqual([true, 'aside']);
  });

  it('made a session of its own from the card, the input is the conversation’s again; words written to follow it keep their mark', async () => {
    const { asides, actions, inputs, card } = await opened();
    for (const [n, text] of ['', 'and then'].entries()) {
      const port = attach();
      await answers(port);
      actions.activate('s');
      inputs.setDraft('s', { text, chip: { kind: 'aside', name: '' } });
      void asides.ask('s', 'One?');
      await answers(port, { said: { aside: { aside: `k${String(n)}` } } });
      void asides.keep('s');
      await answers(port, { said: { 'aside-keep': { kept: `k${String(n)}` } } });
      expect([card(), inputs.draftOf('s').text, inputs.draftOf('s').chip?.kind]).toEqual([false, text, text === '' ? undefined : 'aside']);
    }
  });

  it('at the right, words of an answer go into its own field, and the input stays as it is', async () => {
    const { asides, ask, inputs, field, actions, right } = await opened();
    await ask('One?');
    asides.toRight('s');
    actions.closeDock();
    inputs.setDraft('s', { text: 'for the conversation' });
    asides.quote('s', { text: 'said there' });
    expect([right(), field().quotes, inputs.draftOf('s')]).toEqual([true, [{ text: 'said there' }], { text: 'for the conversation' }]);
  });
});
