/**
 * The line that says how many notes were kept by themselves since a session was last opened, and, on asking, which:
 * each can be undone where it stands, and restored. It is there when the session is first drawn or not at all, and gone
 * once something is said.
 */

import { useId, useLayoutEffect, useState } from 'react';

import { failure } from './client.ts';
import { t } from './i18n.ts';
import { keep, useKept } from './kept.ts';
import { live } from './live.ts';
import { notesOf, sinceOf, stands, taken, type NotedNote, type Told } from './noted.ts';
import { noteRefusal } from './notesrows.ts';
import { showMemory } from './panels.tsx';
import { scanned } from './scanned.ts';
import { actions, onConnected, onNotice, useStore } from './store.ts';
import { Told as Words } from './told.tsx';
import { projectName } from './foldername.ts';

const TOLD = 'sccode.notes-told';
const noted = live<Told>({ fresh: [], shown: {} });

const told = (): string | null => {
  try {
    return localStorage.getItem(TOLD);
  } catch {
    return null;
  }
};

/** Asked for before a session is opened, so that the line never comes after the conversation. */
async function fetchKept(): Promise<void> {
  const since = sinceOf(told(), new Date());
  const answer = await actions.ask({ kind: 'notes-kept', since });
  // Told while the answer was on its way: those are not news again.
  if ('noted' in answer) noted.set({ fresh: answer.noted.filter((one) => one.at > sinceOf(told(), new Date())) });
}
let soon: number | undefined;
onConnected(() => void fetchKept());
onNotice((notice) => {
  if (notice.notice !== 'notes') return;
  // Several are kept one after the other: asked for once.
  window.clearTimeout(soon);
  soon = window.setTimeout(() => void fetchKept(), 200);
});

function tell(session: string, turns: number): void {
  const next = taken(noted.get(), session, turns);
  if (next === undefined) return;
  noted.set(next.now);
  try {
    localStorage.setItem(TOLD, next.told);
  } catch {
    // Then it is told once more after the next start.
  }
}

/** Whether something of this is said, or to be said, in the conversation opened next. */
export const newsOf = (id: string): boolean => noted.get().fresh.length > 0 || noted.get().shown[id] !== undefined;

/** How many turns were begun. */
const begunIn = scanned(() => ({ n: 0 }), (seen, line) => void (line.kind === 'turn-start' && (seen.n += 1)));

const goneKey = (note: NotedNote): string => `noted-gone:${note.session} ${note.line}`;

function Row({ note, project }: { readonly note: NotedNote; readonly project: string }) {
  const [gone] = useKept(goneKey(note), false);
  const [busy, setBusy] = useState(false);
  const { about, line } = note;
  const change = async (): Promise<void> => {
    setBusy(true);
    const problem = failure(await actions.ask({ kind: gone ? 'note-back' : 'forget', about, line, ...(note.project === undefined ? {} : { project: note.project }) }));
    actions.fail(gone ? t('未能恢复 Agent 笔记') : t('未能撤销 Agent 笔记'), problem === undefined ? undefined : noteRefusal(problem));
    if (problem === undefined) keep(goneKey(note), !gone);
    setBusy(false);
  };
  const where = about === 'person' ? t('用户信息') : about === 'self' ? t('协作约定') : note.project === project ? t('当前项目') : projectName(note.project ?? '');
  return (
    <li className={gone ? 'gone' : undefined}>
      <span className="auto-text">
        <Words text={note.text} />
      </span>
      <small>{[where, note.title === undefined || note.title === '' ? undefined : t('来自「{title}」|note', { title: note.title }), gone ? t('已撤销') : undefined].filter((part) => part !== undefined).join(' · ')}</small>
      <button type="button" className="btn quiet small" disabled={busy} aria-label={`${gone ? t('恢复') : t('撤销')}${t('：')}${note.text}`} onClick={() => void change()}>
        {gone ? t('恢复') : t('撤销')}
      </button>
    </li>
  );
}

export function Noted({ id }: { readonly id: string }) {
  const lines = useStore((state) => state.sessions[id]?.lines);
  const project = useStore((state) => state.sessions[id]?.project ?? '');
  // A member's session is the agent's own, and one at work has other things to say.
  const quiet = useStore((state) => state.sessions[id]?.running !== true && state.sessions[id]?.member === undefined);
  const turns = lines === undefined ? 0 : begunIn(lines).n;
  const shown = noted.use((state) => state.shown[id]);
  const [open, setOpen] = useKept(`noted:${id}`, false);
  const list = useId();
  // As it is opened, before it is drawn: later than that, it waits for the next one.
  useLayoutEffect(() => {
    if (quiet) tell(id, turns);
  }, [id]);
  if (shown === undefined || !quiet || !stands(shown, turns)) return null;
  const notes = notesOf(shown.reviews);
  return (
    <div className="msg note auto-notes">
      <span>{t('自动记录了 {n} 条 Agent 笔记', { n: notes.length })}</span>
      <button type="button" className="link" aria-expanded={open} aria-controls={list} onClick={() => setOpen(!open)}>
        {open ? t('收起') : t('查看')}
      </button>
      {open ? (
        <div className="auto-list" id={list}>
          <ul>
            {notes.map((note) => (
              <Row key={goneKey(note)} note={note} project={project} />
            ))}
          </ul>
          <button type="button" className="link" onClick={() => showMemory('notes', notes[0]?.text)}>
            {t('全部 Agent 笔记')}
          </button>
        </div>
      ) : null}
    </div>
  );
}
