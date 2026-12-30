/**
 * Beside the sessions, what the one gone to came to last, without opening it: what the person said, what was answered,
 * and the files of that turn. It is read for the one the keys or the pointer rest on, not for each passed on the way,
 * and the one before it stands there until it is.
 */

import { useEffect, useRef, useState, type ReactNode } from 'react';

import type { SessionSummary } from '@sccode/session/protocol';

import { projectOf } from '../belongs.ts';
import { bench } from '../bench.ts';
import { within } from '../changed.ts';
import { endedWell, endWord } from '../endwords.ts';
import { Counts } from '../filechange.tsx';
import { shownPath } from '../foldername.ts';
import { nameOf as folder } from '../found.ts';
import { lineOf, stateOf, type Asking, type Waits } from '../historyrows.ts';
import { t } from '../i18n.ts';
import { Icon } from '../icons.tsx';
import { MidPath } from '../midpath.tsx';
import { called } from '../tabwords.ts';
import { useWent, type Answers } from '../wentof.ts';
import { dayAndTime } from '../when.ts';

const RESTS_MS = 80;
/** Not here by then: what the list knows of it is shown. */
const LATE_MS = 600;
/** So many of the files the turn changed are named. */
const FILES = 6;

/** Whether what is gone to has stayed the same for so long. */
function useStood(value: string | undefined, ms: number): boolean {
  const [stood, setStood] = useState(value);
  useEffect(() => {
    const timer = window.setTimeout(() => setStood(value), ms);
    return () => window.clearTimeout(timer);
  }, [value, ms]);
  return stood === value;
}

/** What the person said last, and how much went with it. */
function Said({ text, pictures = 0, files = 0 }: NonNullable<Answers['person']>) {
  const beside = [pictures === 0 ? undefined : t('{n} 张图片', { n: pictures }), files === 0 ? undefined : t('{n} 个文件', { n: files })].filter((part) => part !== undefined).join(' · ');
  if (text === '' && beside === '') return null;
  return (
    <p className="look-asked">
      {text}
      {beside === '' ? null : <small>{beside}</small>}
    </p>
  );
}

function Files({ files, project }: { readonly files: NonNullable<Answers['files']>; readonly project: string }) {
  const shown = files.first.slice(0, FILES);
  return (
    <ul className="look-files" aria-label={t('{n} 个文件', { n: files.count })}>
      {shown.map(({ path, added, removed }) => (
        <li key={path}>
          <Icon name="doc" />
          <MidPath className="look-path" path={within(path, project)} title={shownPath(path)} />
          {added === undefined && removed === undefined ? null : (
            <span className="counts">
              <Counts added={added ?? 0} removed={removed ?? 0} />
            </span>
          )}
        </li>
      ))}
      {files.count > shown.length ? <li>{t('还有 {n} 个', { n: files.count - shown.length })}</li> : null}
    </ul>
  );
}

/** How it stands now, where that is not simply that it ended well. */
function Stands({ summary, waits, asking }: { readonly summary: SessionSummary; readonly waits: Waits | undefined; readonly asking: Asking }) {
  const doing = bench.use((now) => now.doing[summary.id]);
  const stands = stateOf(summary, asking, new Set());
  const { last } = summary;
  const words = waits !== undefined || summary.running ? lineOf(summary, waits, doing) : (stands?.label ?? (last === undefined || last.state === 'running' || endedWell(last) ? '' : endWord(last)));
  if (words === '') return null;
  return (
    <p className={stands?.dot === 'bad' ? 'look-now bad' : 'look-now'}>
      {stands === undefined ? null : <i className={`dot ${stands.dot}`} aria-hidden="true" />}
      <span>{words}</span>
    </p>
  );
}

/** Nothing was answered in it yet. One that was imported or forked began with answers, which are read by opening it. */
const noneYet = ({ from }: SessionSummary): string => (from === undefined ? t('暂无回复') : 'imported' in from ? t('导入后暂无新回复') : t('继续后暂无新回复'));

/** `summary`: of the row gone to; undefined where that is no session. `children`: what can be done here. */
export function SessionLook({ summary, waits, asking, children }: { readonly summary: SessionSummary | undefined; readonly waits: ReadonlyMap<string, Waits>; readonly asking: Asking; readonly children: ReactNode }) {
  const [id, last] = [summary?.id, summary?.last];
  const [rests, late] = [useStood(id, RESTS_MS), useStood(id, LATE_MS)];
  const went = useWent(id ?? '', last, rests && id !== undefined);
  const doing = bench.use((now) => (id === undefined ? undefined : now.doing[id]?.person));
  const ready = summary === undefined || went !== undefined || last === undefined || last.state === 'running' || (late && rests);
  const shown = useRef<{ readonly summary: SessionSummary | undefined; readonly went: Answers | undefined } | undefined>(undefined);
  if (ready) shown.current = { summary, went };
  const its = shown.current?.summary;
  const how = shown.current?.went;
  const person = ready ? (doing ?? how?.person) : how?.person;
  const said = how?.said ?? its?.said ?? '';
  return (
    <aside className="ses-look" aria-label={t('预览')} aria-busy={!ready} data-of={its?.id}>
      {its === undefined ? (
        <div className="look-body">{shown.current === undefined ? null : <p className="look-none">{t('未选中会话')}</p>}</div>
      ) : (
        <div className="look-body soft-end" key={its.id} tabIndex={-1}>
          <header>
            <h3>{called(its)}</h3>
            <small title={shownPath(its.project)}>{[folder(projectOf(its)), dayAndTime(its.updated)].filter((part) => part !== '').join(' · ')}</small>
          </header>
          <Stands summary={its} waits={waits.get(its.id)} asking={asking} />
          {person === undefined ? null : <Said {...person} />}
          {/* One at work is not over: that it has said nothing is no more than how it stands, which is said above. */}
          {said !== '' ? <p className="look-said">{said}</p> : its.running ? null : <p className="look-none">{its.last === undefined ? noneYet(its) : t('本轮没有文字回复')}</p>}
          {how?.files === undefined ? null : <Files files={how.files} project={its.project} />}
        </div>
      )}
      <footer>{children}</footer>
    </aside>
  );
}
