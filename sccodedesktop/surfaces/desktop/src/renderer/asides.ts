/**
 * The side questions of the window, by session (the core's part is `session/side.ts`), and what the
 * person can do. One at a time for a session: closed, it goes on answering and can be opened again (`/btw`) until
 * another is asked. `aside.tsx` draws the card.
 */

import { asideView, heardAside, NO_TALK, type Talk } from './asideview.ts';
import { failure } from './client.ts';
import { t } from './i18n.ts';
import { live } from './live.ts';
import { actions, onNotice } from './store.ts';

const talks = live<{ readonly by: Readonly<Record<string, Talk | undefined>> }>({ by: {} });
const put = (session: string, talk: Talk | undefined): void => talks.set(({ by }) => ({ by: { ...by, [session]: talk } }));
export const useTalk = (session: string): Talk | undefined => talks.use(({ by }) => by[session]);
export const talkOf = (session: string): Talk | undefined => talks.get().by[session];

onNotice((notice) => {
  if (notice.notice !== 'aside') return;
  const talk = talkOf(notice.session);
  if (talk === undefined) return;
  const now = heardAside(talk, notice);
  if (now !== talk) put(notice.session, now);
});

export const asides = {
  /** Asks beside the session: on from the card that is open, or a new one. */
  async ask(session: string, text: string): Promise<void> {
    const had = talkOf(session);
    const goesOn = had !== undefined && had.open && had.id !== undefined && had.gone !== true;
    // What its record did not take waits, and goes with this one; asked again, it is among that.
    const again = goesOn && had.problem !== undefined && had.asked.includes(text);
    // Where the service does not have it any more, they wait nowhere but here.
    const all = goesOn || had?.open !== true || had.gone !== true ? [text] : [...had.asked.filter((one) => one !== text), text];
    put(session, goesOn ? { ...had, problem: undefined, asked: again ? had.asked : [...had.asked, text] } : { ...NO_TALK, asked: all, past: had?.id });
    const answer = await actions.ask({ kind: 'aside', session, text: all.join('\n\n'), ...(goesOn ? { aside: had.id! } : {}) });
    const problem = failure(answer);
    const now = talkOf(session);
    if (problem !== undefined && now !== undefined && now.asked.includes(text)) put(session, { ...now, problem, gone: true });
    else if ('aside' in answer && now !== undefined && now.id === undefined) put(session, { ...now, id: answer.aside });
  },
  /** The last question again, after it failed or was stopped. */
  again(session: string): void {
    const talk = talkOf(session);
    // Several its record did not take may be shown as one: they wait each by itself, and the last brings all of them.
    const text = talk?.asked.at(-1) ?? (talk === undefined ? undefined : asideView(talk).questions.at(-1)?.text);
    if (text !== undefined && text !== '') void asides.ask(session, text);
  },
  stop(session: string): void {
    const id = talkOf(session)?.id;
    if (id !== undefined) void actions.ask({ kind: 'aside-stop', aside: id });
  },
  show(session: string, open: boolean): boolean {
    const talk = talkOf(session);
    if (talk === undefined || talk.open === open) return false;
    put(session, { ...talk, open });
    return true;
  },
  /** Makes a session of its own of it, and opens that. */
  async keep(session: string): Promise<void> {
    const id = talkOf(session)?.id;
    if (id === undefined) return;
    const answer = await actions.ask({ kind: 'aside-keep', aside: id });
    if (!('kept' in answer) || typeof answer.kept !== 'string') return actions.fail(t('未能保存为会话'), failure(answer));
    put(session, undefined);
    void actions.refreshSummaries();
    await actions.open(answer.kept);
  },
};
