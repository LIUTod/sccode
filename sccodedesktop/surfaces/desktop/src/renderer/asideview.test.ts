import { describe, expect, it } from 'vitest';

import { asideView, heardAside, NO_TALK, type AsideNotice, type Talk } from './asideview.ts';

const at = '2026-12-23T10:00:00.000Z';
const said = (line: Record<string, unknown>): AsideNotice => ({ notice: 'aside', session: 's', aside: 'x', line: { at, ...line } as unknown as NonNullable<AsideNotice['line']> });
const words = (text: string): AsideNotice => ({ notice: 'aside', session: 's', aside: 'x', live: { kind: 'delta', part: { type: 'text', text } } });

/** What the host tells of one question, read a file for, and answered. */
const ANSWERED: readonly AsideNotice[] = [
  said({ line: 2, kind: 'turn-start', n: 5, after: 0, by: 'person' }),
  said({ line: 3, kind: 'said', who: 'app', text: 'Asked aside…' }),
  said({ line: 4, kind: 'said', who: 'person', text: 'does it cancel the request?' }),
  said({ line: 5, kind: 'said', who: 'agent', parts: [] }),
  said({ line: 6, kind: 'call', id: 'c5.1', tool: 'read', args: { path: '/p/a.ts' } }),
  said({ line: 7, kind: 'result', call: 'c5.1', ok: true, text: '1 a' }),
  said({ line: 8, kind: 'model', model: 'm', in: 1000, cacheRead: 2000, out: 100, ms: 900, finish: 'calls' }),
  words('It does '),
  words('not.'),
  said({ line: 9, kind: 'said', who: 'agent', text: 'It does not.' }),
  said({ line: 10, kind: 'model', model: 'm', in: 4, out: 5, ms: 900, before: { tries: 1, ms: 30, why: 'service', in: 6 }, finish: 'end' }),
  said({ line: 11, kind: 'turn-end', n: 5, reason: 'done' }),
];
const after = (count: number, from: Talk = { ...NO_TALK, id: 'x', asked: ['does it cancel the request?'] }): Talk => ANSWERED.slice(0, count).reduce(heardAside, from);

describe('a side question as its card shows it', () => {
  it('asked, before anything came back: the question is there, and it is answering', () => {
    expect(asideView(after(0))).toMatchObject({ running: true, questions: [{ text: 'does it cancel the request?', answer: '', state: 'running' }] });
  });

  it('streams into the answer; what it read and spent is counted; answered, it rests', () => {
    const streaming = asideView(after(8));
    expect(streaming).toMatchObject({ running: true, questions: [{ answer: 'It does ', state: 'running' }] });
    const done = asideView(after(ANSWERED.length));
    expect(done).toMatchObject({ running: false, spent: 3115, files: 1, questions: [{ text: 'does it cancel the request?', answer: 'It does not.', state: 'done' }] });
    // The question told by the record takes the place of the one held until then.
    expect(done.questions).toHaveLength(1);
  });

  it('a question that follows is under it at once', () => {
    const next = asideView({ ...after(ANSWERED.length), asked: ['and with a signal?'] });
    expect(next.questions.map((one) => one.text)).toEqual(['does it cancel the request?', 'and with a signal?']);
    expect(next.running).toBe(true);
  });

  it('one asked while the last is being answered waits under it, then is answered from there', () => {
    const talk: Talk = { ...after(9), asked: ['and in Python?'] };
    expect(asideView(talk).questions.map((one) => [one.text, one.answer])).toEqual([['does it cancel the request?', 'It does not.'], ['and in Python?', '']]);
    const told = [said({ line: 10, kind: 'said', who: 'person', text: 'and in Python?', typedAt: at }), said({ line: 12, kind: 'said', who: 'agent', text: 'The same.' })].reduce(heardAside, { ...after(10), asked: ['and in Python?'] });
    expect(asideView(told).questions.map((one) => [one.text, one.answer, one.state])).toEqual([['does it cancel the request?', 'It does not.', 'done'], ['and in Python?', 'The same.', 'running']]);
  });

  it('one that failed says so', () => {
    const failed = asideView([...ANSWERED.slice(0, 3), said({ line: 5, kind: 'turn-end', n: 5, reason: 'failed', error: 'the service is down' })].reduce(heardAside, { ...NO_TALK, id: 'x', asked: ['does it cancel the request?'] }));
    expect(failed).toMatchObject({ running: false, questions: [{ state: 'failed', error: 'the service is down' }] });
  });

  it('one whose record could not be written failed for that, though nothing there says that it ended', () => {
    const broke: AsideNotice = { notice: 'aside', session: 's', aside: 'x', problem: 'the record could not be written (ENOSPC)' };
    for (const count of [0, 1, 3, 5]) {
      const view = asideView(heardAside(after(count), broke));
      expect(view).toMatchObject({ running: false, questions: [{ text: 'does it cancel the request?', state: 'failed', error: broke.problem }] });
      expect(view.questions).toHaveLength(1);
    }
    // One waiting under it, that the record does not have either.
    const two = asideView(heardAside({ ...after(5), asked: ['and in Python?'] }, broke));
    expect(two.questions.map((one) => [one.text, one.state])).toEqual([['does it cancel the request?', 'failed'], ['and in Python?', 'failed']]);
  });

  it('asked again as it was told that the record broke: being answered, it has not failed', () => {
    const broke: AsideNotice = { notice: 'aside', session: 's', aside: 'x', problem: 'the record could not be written (ENOSPC)' };
    const talk = ANSWERED.slice(0, 5).reduce(heardAside, heardAside(after(0), broke));
    expect(asideView(talk)).toMatchObject({ running: true, questions: [{ text: 'does it cancel the request?', state: 'running' }] });
  });

  it('what is told of an older one changes nothing', () => {
    const now = { ...NO_TALK, id: 'y', asked: ['new'] };
    expect(heardAside(now, ANSWERED[0]!)).toBe(now);
  });
});
