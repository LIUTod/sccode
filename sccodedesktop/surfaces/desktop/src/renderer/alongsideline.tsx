/**
 * Over the input, one line of fact: another session is at work in this project, and which file both have changed. Pressed,
 * it opens that session. It stands in room that is always there, so nothing moves when it comes or goes; with a todo
 * over the input, in one row with it.
 */

import { useMemo } from 'react';

import { alongside, alongsideWords } from './alongside.ts';
import { bench } from './bench.ts';
import { t } from './i18n.ts';
import { Icon } from './icons.tsx';
import { Leaving } from './leaving.ts';
import { transcriptOf } from './steady.ts';
import { actions, stays, useStore, type Line } from './store.ts';

const NONE: readonly Line[] = [];

export function AlongsideLine({ session }: { readonly session: string }) {
  const project = useStore((state) => state.sessions[session]?.project);
  const lead = useStore((state) => state.sessions[session]?.member?.lead);
  const summaries = useStore((state) => state.summaries);
  const questions = useStore((state) => state.questions);
  const lines = useStore((state) => state.sessions[session]?.lines ?? NONE);
  const doing = bench.use((now) => now.doing);
  const there = project !== undefined && summaries.some((one) => one.running && one.id !== session && one.project === project);
  // The record is gone through only while there is another to compare with.
  const mine = useMemo(() => (there ? transcriptOf(lines).turns.flatMap((turn) => turn.changed) : []), [there, lines]);
  const found = useMemo(
    () => (there ? alongside({ session, project, lead, mine, summaries, doing, waiting: new Set(questions.flatMap((one) => (one.member === undefined ? [one.session] : []))) }) : undefined),
    [there, session, project, lead, mine, summaries, doing, questions],
  );
  if (found === undefined) return null;
  const words = alongsideWords(found);
  return (
    <Leaving as="button" seen={stays()} type="button" className="alongside on-line" title={`${words}\n${t('打开该会话')}`} data-session={found.session} onClick={() => void actions.open(found.session)}>
      <span className="slot">
        <i className={`dot ${found.held ? 'waiting' : 'running'}`} />
      </span>
      <span className="ell">{words}</span>
      <Icon name="right" />
    </Leaving>
  );
}
