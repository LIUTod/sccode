/**
 * What was learnt, where it shows outside its own window: a line under an answer that used something of it or added to
 * it, and on the workbench a way found on the web, tried, to be taken up or not. Nothing is there when there is nothing.
 */

import { useEffect, useState, type ReactNode } from 'react';

import type { FoundView } from '@sccode/session/protocol';

import { answerFound, evolve, fetchLast, grove, useEvolving } from './evolve.ts';
import { beforeAfter, lineWords } from './evolvewords.ts';
import { projectName } from './foldername.ts';
import { t } from './i18n.ts';
import { bare } from './notesrows.ts';
import { showMemory } from './panels.tsx';
import { openPage } from './saved.ts';
import { transcriptOf } from './steady.ts';
import { actions, useStore } from './store.ts';
import { Told } from './told.tsx';

/** The tree with one of its branches opened, in sight. */
export function showLimb(limb?: string): void {
  if (limb !== undefined) grove.set({ wanted: limb });
  showMemory('grown');
}

/** Under the last answer of a session, once its turn is over: what it used of what was learnt, what it added. */
export function UsedLimbs({ id }: { readonly id: string }) {
  const connected = useStore((state) => state.connected);
  // A member's session is the agent's own, and one at work has other things to say.
  const over = useStore((state) => state.sessions[id] !== undefined && state.sessions[id].running !== true && state.sessions[id].member === undefined);
  const lines = useStore((state) => state.sessions[id]?.lines);
  const turn = lines === undefined ? undefined : transcriptOf(lines).turns.at(-1)?.n;
  const last = evolve.use((now) => now.last[id]);
  useEffect(() => {
    if (connected && over && turn !== undefined) void fetchLast(id);
  }, [id, connected, over, turn]);
  if (!over || last === undefined || last.turn !== turn) return null;
  return lineWords(last.used, last.made).map(({ limb, words, low }) => (
    <div key={words} className="msg note" data-limb={limb}>
      <span>
        <Told text={words} />
      </span>
      {low === undefined ? null : <span>{low}</span>}
      <button type="button" className="link" onClick={() => showLimb(limb)}>
        {t('查看')}
      </button>
    </div>
  ));
}

function Found({ found, onAnswer }: { readonly found: FoundView; readonly onAnswer: (yes: boolean) => void }) {
  const busy = evolve.use((now) => now.busy);
  const { id, name, why, project, from, session } = found;
  const sides = beforeAfter(found);
  const answer = (yes: boolean): void => void answerFound(id, yes).then((done) => done && onAnswer(yes));
  return (
    <li className="g-offer" data-found={id}>
      <p className="g-task" title={bare(name)}>
        <Told text={name} />
      </p>
      <p className="why">
        <Told text={[project === undefined ? undefined : projectName(project), why].filter((part) => part !== undefined && part !== '').join(' · ')} />
      </p>
      <dl className="ev-sum">
        {sides === undefined ? null : (
          <>
            <dt>{t('现在|found')}</dt>
            <dd>{sides.before}</dd>
            <dt>{t('采用后')}</dt>
            <dd>{sides.after}</dd>
          </>
        )}
        {from.length === 0 ? null : (
          <>
            <dt>{t('来源')}</dt>
            <dd className="ev-pages">
              {from.map(({ title, url }) => (
                <button key={url} type="button" className="link" title={url} onClick={() => void openPage(url)}>
                  {title === '' ? url : title}
                </button>
              ))}
            </dd>
          </>
        )}
      </dl>
      <div className="g-row">
        <button type="button" className="btn plain small" onClick={() => void actions.open(session)}>
          {t('打开会话')}
        </button>
        <span className="g-answers">
          <button type="button" className="btn plain small" data-act="leave" disabled={busy !== undefined} onClick={() => answer(false)}>
            {t('忽略')}
          </button>
          <button type="button" className="btn quiet small" data-act="take" disabled={busy !== undefined} onClick={() => answer(true)}>
            {t('采用')}
          </button>
        </span>
      </div>
    </li>
  );
}

/** What was found, for the list of suggestions on the workbench; one just answered says so where it stood. */
export function useFound(): { readonly any: boolean; readonly rows: ReactNode } {
  const connected = useStore((state) => state.connected);
  useEvolving('tree', connected);
  const found = evolve.use((now) => now.tree?.found);
  const limbs = evolve.use((now) => now.tree?.limbs);
  const [answered, setAnswered] = useState<{ readonly found: FoundView; readonly yes: boolean } | undefined>();
  const open = (found ?? []).filter((one) => one.id !== answered?.found.id);
  return {
    any: open.length > 0 || answered !== undefined,
    rows: (
      <>
        {answered === undefined ? null : (
          <li className="g-offer taken" role="status">
            <span>{answered.yes ? t('已采用：{name}', { name: bare(answered.found.name) }) : t('已忽略：{name}', { name: bare(answered.found.name) })}</span>
            {answered.yes ? (
              <button type="button" className="link" onClick={() => showLimb(limbs?.find((one) => one.id === answered.found.id || one.name === answered.found.name)?.id)}>
                {t('查看')}
              </button>
            ) : null}
          </li>
        )}
        {open.map((one) => (
          <Found key={one.id} found={one} onAnswer={(yes) => setAnswered({ found: one, yes })} />
        ))}
      </>
    ),
  };
}
