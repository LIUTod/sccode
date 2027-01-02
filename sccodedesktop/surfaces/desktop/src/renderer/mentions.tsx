/**
 * `@` in the input, drawn (the rules are in `mention.ts`): a list over the input of the project's files,
 * its other sessions and the notes, narrowed as the name is typed; what is chosen stands in the words as a mark, and
 * goes with them. The input keeps the keys while the list is open.
 */

import { useEffect, useMemo, useRef, useState, type RefObject } from 'react';

import type { NoteEntry } from '@sccode/session/protocol';

import { projectOf } from './belongs.ts';
import { shownPath } from './foldername.ts';
import { NOTE_NAMES } from './grown.ts';
import { folderNames } from './historyrows.ts';
import { t } from './i18n.ts';
import { Icon, type IconName } from './icons.tsx';
import { draftOf, keepDraft, useDraft } from './inputs.ts';
import { Leaving } from './leaving.ts';
import { within } from './longlist.tsx';
import { cut, filesFor, named, namingAt, partsOf, put, standing, takenBack, without, type Known, type Mention, type MentionRow, type Naming } from './mention.ts';
import { askNames, namesIn } from './projectfiles.ts';
import { actions, BENCH, getState, stays } from './store.ts';
import { servers } from './servers.ts';
import { lineOf } from './serverwords.ts';
import { Told } from './told.tsx';
import { between, dayAndTime } from './when.ts';

const NONE: readonly Mention[] = [];
const ICONS: Readonly<Record<Mention['kind'], IconName>> = { file: 'doc', folder: 'folder', session: 'clock', note: 'book', server: 'server' };

/** What was noted the last time a list was open: shown at once, then again as it stands now; the files too (`namesIn`). */
const noted = new Map<string, readonly NoteEntry[]>();
interface Around {
  readonly known: Known | undefined;
  readonly notes: readonly NoteEntry[];
}

/** Where the words go to other sessions (`benchbar.ts`), `@` chooses those: the ones offered for what is typed, and one of them taken. */
export interface Choosing {
  readonly ids: readonly string[];
  rows(query: string): readonly MentionRow[];
  add(id: string): void;
}

/** The rows for what is typed: files first, then sessions, then notes; each group a few. */
function rowsFor(query: string, project: string, session: string, around: Around, choosing: Choosing | undefined): MentionRow[] {
  // Before a session is chosen there is no project whose files could be meant.
  if (choosing !== undefined && project === '') return [...choosing.rows(query)];
  const wanted = query.toLowerCase();
  const now = Date.now();
  const inProject = (around.known === undefined ? [] : filesFor(around.known, query, query === '' ? 6 : 12)).map(({ path, folder, files: inside, touched }): MentionRow => {
    const text = named(folder ? `${path}/` : path);
    return {
      key: text,
      kind: folder ? 'folder' : 'file',
      name: `${path.slice(path.lastIndexOf('/') + 1)}${folder ? '/' : ''}`,
      where: folder ? `${path}/ · ${t('{n} 个文件', { n: inside ?? 0 })}` : path,
      when: touched === undefined ? undefined : t('{ago}前修改', { ago: between(now - touched) }),
      mention: { text, kind: folder ? 'folder' : 'file' },
    };
  });
  const at = getState().sessions[session];
  const own = at === undefined ? project : projectOf(at);
  const summaries = getState().summaries.filter((one) => one.id !== session && one.title !== '' && one.archived === undefined);
  const names = folderNames(summaries.map(projectOf));
  const sessions = choosing !== undefined ? choosing.rows(query) : summaries
    .filter((one) => (wanted === '' ? projectOf(one) === own : one.title.toLowerCase().includes(wanted)))
    .sort((a, b) => Number(projectOf(b) === own) - Number(projectOf(a) === own) || (a.updated < b.updated ? 1 : -1))
    .slice(0, query === '' ? 3 : 5)
    .map((one): MentionRow => {
      const text = `@${cut(one.title.replace(/[\s@]+/g, ' ').trim())}`;
      return {
        key: one.id,
        kind: 'session',
        name: one.title,
        where: `${names.get(projectOf(one)) ?? projectOf(one)} · ${t('{n} 轮', { n: one.turn })}`,
        when: dayAndTime(one.updated),
        // Facts of it, for the agent: its id and its turns are what `recall` reads one by.
        mention: { text, kind: 'session', about: { name: text, text: `Session ${one.id}, "${one.title}", in ${shownPath(one.project)}: ${String(one.turn)} turns, the last on ${one.updated.slice(0, 10)}. recall reads a turn of it by session and turn.` } },
      };
    });
  const remembered = around.notes
    .filter((one) => wanted === '' || one.text.toLowerCase().includes(wanted) || (one.quote ?? '').toLowerCase().includes(wanted))
    .slice(0, query === '' ? 3 : 5)
    .map((one): MentionRow => {
      const text = `@${cut(one.text.replace(/[\s@]+/g, ' ').trim())}`;
      const kind = one.kind === undefined ? undefined : NOTE_NAMES[one.kind];
      return {
        key: one.line,
        kind: 'note',
        name: one.text,
        where: [kind === undefined ? t('Agent 笔记') : t(kind), ...(one.date === undefined ? [] : [one.date.slice(5)])].join(' · '),
        mention: { text, kind: 'note', about: { name: text, text: `A note (${[one.kind ?? 'written by the person', ...(one.date === undefined ? [] : [one.date])].join(', ')}): ${one.text}${one.quote === undefined ? '' : `\nIts words: "${one.quote}"`}` } },
      };
    });
  const machines = (choosing === undefined ? servers.get().list : [])
    .filter(({ name, ip = '', apart }) => apart !== true && (name.toLowerCase().includes(wanted) || ip.includes(wanted)))
    .slice(0, query === '' ? 3 : 5)
    .map((one): MentionRow => ({ key: `server ${one.name}`, kind: 'server', name: one.name, where: one.address, when: lineOf(one), mention: { text: `@${one.name}`, kind: 'server' } }));
  return [...machines, ...inProject, ...sessions, ...remembered];
}

export interface Mentions {
  readonly open: boolean;
  /** Nothing in the input but the name being typed: it is coloured as a command is. */
  readonly alone: boolean;
  /** After every change of the words or the caret. */
  look(): void;
  /** A key while the caret is in the words; true: it was the list's, or took a mark away. */
  key(event: React.KeyboardEvent<HTMLTextAreaElement>): boolean;
  close(): void;
  /** What goes to the agent beside the words. */
  beside(text: string): { readonly name: string; readonly text: string }[];
  readonly list: { readonly rows: readonly MentionRow[]; readonly at: number; readonly project: string; pick(row: MentionRow): void; hover(at: number): void } | undefined;
}

/** `write` puts words in the input as if typed; `off`: something else has the input (a command, a card). */
export function useMentions({ session, project, choosing, input, write, off }: { readonly session: string; readonly choosing?: Choosing | undefined; readonly project: string; readonly input: RefObject<HTMLTextAreaElement | null>; readonly write: (text: string) => void; readonly off: boolean }): Mentions {
  const [naming, setNaming] = useState<Naming | undefined>();
  const [at, setAt] = useState(0);
  const [around, setAround] = useState<Around>({ known: undefined, notes: [] });
  /** Closed with Escape on this `@`: it stays closed until another one is typed. */
  const closedOn = useRef<number | undefined>(undefined);
  const open = naming !== undefined && !off;
  useEffect(() => setNaming(undefined), [session]);
  useEffect(() => {
    if (!open || (choosing !== undefined && project === '')) return;
    let live = true;
    setAround({ known: namesIn(project), notes: noted.get(project) ?? [] });
    if (project !== '')
      void askNames(project).then((known) => {
        if (live && known !== undefined) setAround((now) => (now.known === known ? now : { ...now, known }));
      });
    void actions.ask({ kind: 'notes', ...(project === '' ? {} : { project }) }).then((answer) => {
      if (!('notes' in answer)) return;
      // What was noted last is what is meant most often.
      noted.set(project, [answer.notes.project, answer.notes.person, answer.notes.self].flatMap((page) => page?.entries ?? []).sort((a, b) => ((a.date ?? '') < (b.date ?? '') ? 1 : -1)));
      if (live) setAround((now) => ({ ...now, notes: noted.get(project)! }));
    });
    return () => {
      live = false;
    };
  }, [open, project]);
  const query = naming?.query ?? '';
  const rows = useMemo(() => (open ? rowsFor(query, project, session === BENCH ? '' : session, around, choosing) : []), [open, query, project, session, around, choosing?.ids]);
  const chosen = Math.min(at, rows.length - 1);

  const pick = (row: MentionRow): void => {
    const box = input.current;
    if (box === null || naming === undefined) return;
    const caret = naming.from + 1 + naming.query.length;
    if (row.to !== undefined) {
      // It is no word of what is written.
      const left = without(box.value, naming, caret);
      write(left.text);
      box.setSelectionRange(left.caret, left.caret);
      setNaming(undefined);
      choosing?.add(row.key);
      return box.focus();
    }
    const next = put(box.value, naming, caret, row.mention);
    const had = draftOf(session).mentions ?? NONE;
    write(next.text);
    keepDraft(session, { mentions: [...had.filter((one) => one.text !== row.mention.text), row.mention] });
    box.setSelectionRange(next.caret, next.caret);
    box.focus();
    setNaming(undefined);
  };

  return {
    open: open && (rows.length > 0 || query === ''),
    alone: open && input.current?.value === `@${query}`,
    look() {
      const box = input.current;
      const next = box === null || box.selectionStart !== box.selectionEnd ? undefined : namingAt(box.value, box.selectionStart);
      if (next === undefined || next.from !== closedOn.current) closedOn.current = undefined;
      if (next !== undefined && closedOn.current !== undefined) return;
      // The name of a mark already chosen is not being typed again.
      const done = next !== undefined && standing(box!.value.slice(next.from), draftOf(session).mentions ?? NONE).some((one) => box!.value.startsWith(one.text, next.from));
      setNaming((was) => {
        const now = done ? undefined : next;
        if (was?.from === now?.from && was?.query === now?.query) return was;
        setAt(0);
        return now;
      });
    },
    key(event) {
      if (event.nativeEvent.isComposing) return false;
      const box = event.currentTarget;
      if (event.key === 'Backspace' && box.selectionStart === box.selectionEnd) {
        const back = takenBack(box.value, box.selectionStart, draftOf(session).mentions ?? NONE);
        if (back === undefined) return false;
        event.preventDefault();
        write(back.text);
        box.setSelectionRange(back.caret, back.caret);
        return true;
      }
      if (!open || (rows.length === 0 && query !== '')) return false;
      const move = event.key === 'ArrowDown' ? 1 : event.key === 'ArrowUp' ? -1 : 0;
      if (event.key === 'Escape') {
        closedOn.current = naming?.from;
        setNaming(undefined);
      } else if (move !== 0 && rows.length > 0) setAt((chosen + move + rows.length) % rows.length);
      else if ((event.key === 'Enter' || event.key === 'Tab') && !event.shiftKey && rows[chosen] !== undefined) pick(rows[chosen]);
      else return false;
      event.preventDefault();
      event.stopPropagation();
      return true;
    },
    close: () => setNaming(undefined),
    beside: (text) => standing(text, draftOf(session).mentions ?? NONE).flatMap((one) => (one.about === undefined ? [] : [one.about])),
    list: open ? { rows, at: chosen, project, pick, hover: setAt } : undefined,
  };
}

export function MentionList({ id, list }: { readonly id: string; readonly list: NonNullable<Mentions['list']> }) {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const on = box.current?.querySelector<HTMLElement>('.fn-item.on');
    if (on != null) within(box.current!, on);
  }, [list.at]);
  const { rows } = list;
  const group = (row: MentionRow | undefined): string | undefined => (row === undefined ? undefined : (row.to?.under ?? (row.kind === 'folder' ? 'file' : row.kind)));
  const names: Readonly<Record<string, string>> = { file: list.project === '' ? t('文件') : `${t('文件')} · ${list.project.split(/[\\/]/).at(-1) ?? ''}`, session: t('会话'), note: t('Agent 笔记'), server: t('服务器') };
  return (
    <Leaving seen={stays()} className="fn mention">
      <div className="fn-list" id={id} role="listbox" aria-label={t('引用')} ref={box}>
        {rows.length === 0 ? <div className="fn-none">{t('输入文件名、会话标题或 Agent 笔记内容')}</div> : null}
        {rows.flatMap((row, at) => [
          group(row) === group(rows[at - 1]) ? null : (
            <div key={`g-${group(row)!}`} className="fn-group" role="presentation">
              {row.to?.under ?? names[group(row)!]}
            </div>
          ),
          <button key={row.key} id={`${id}-${String(at)}`} type="button" role="option" aria-selected={at === list.at} className={at === list.at ? 'fn-item on' : 'fn-item'} tabIndex={-1} onMouseDown={(event) => event.preventDefault()} onMouseMove={() => at !== list.at && list.hover(at)} onClick={() => list.pick(row)}>
            {row.to === undefined ? <Icon name={ICONS[row.kind]} /> : <i className={`dot ${row.to.dot}`} aria-hidden="true" />}
            <span className="t">
              <span>{row.kind === 'note' ? <Told text={row.name} /> : row.name}</span>
              <small className={row.kind === 'file' || row.kind === 'folder' ? 'from-path' : undefined}>{row.where}</small>
            </span>
            <span className="how">{row.when ?? ''}</span>
          </button>,
        ])}
      </div>
      <div className="fn-foot" aria-hidden="true">
        <span>
          <kbd>↑↓</kbd>
          {t('选择')}
        </span>
        <span>
          <kbd>Enter</kbd>
          {t('放入')}
        </span>
        <span>
          <kbd>Esc</kbd>
          {t('关闭')}
        </span>
      </div>
    </Leaving>
  );
}

/** The marks under the words: the same words, drawn as the input draws them, with the names on a tint. */
export function MentionMarks({ session, input }: { readonly session: string; readonly input: RefObject<HTMLTextAreaElement | null> }) {
  const mentions = useDraft(session, (kept) => kept.mentions) ?? NONE;
  const text = useDraft(session, (kept) => (kept.mentions === undefined || kept.mentions.length === 0 ? '' : kept.text));
  const box = useRef<HTMLDivElement>(null);
  const parts = useMemo(() => (mentions.length === 0 ? [] : partsOf(text, mentions)), [text, mentions]);
  const any = parts.some((part) => part.mention !== undefined);
  useEffect(() => {
    const words = input.current;
    if (!any || words === null) return;
    const follow = (): void => {
      if (box.current === null) return;
      // As wide as the words are, without the bar that scrolls them.
      box.current.style.width = `${String(words.clientWidth)}px`;
      box.current.scrollTop = words.scrollTop;
    };
    follow();
    words.addEventListener('scroll', follow);
    return () => words.removeEventListener('scroll', follow);
  }, [any, text]);
  if (!any) return null;
  return (
    <div className="mention-marks" aria-hidden="true" ref={box}>
      {parts.map((part, at) => (part.mention === undefined ? part.text : <mark key={at}>{part.text}</mark>))}
      {'\u200b'}
    </div>
  );
}

/** Words that were sent, their names on the same tint: a session's or a note's by what went with it, a file's by its path. */
export function MentionedWords({ text, names }: { readonly text: string; readonly names: readonly string[] }) {
  const paths = [...text.matchAll(/(?<![A-Za-z0-9._%+@/\\-])@(?:"[^"\n]+"|[^\s@"]*[/.][^\s@"]*[\p{L}\p{N}/])/gu)].map((found) => found[0]);
  if (names.length + paths.length === 0) return text;
  return partsOf(text, [...names, ...paths].map((name) => ({ text: name, kind: 'file' as const }))).map((part, at) => (part.mention === undefined ? part.text : <mark key={at} className="mentioned">{part.text}</mark>));
}
