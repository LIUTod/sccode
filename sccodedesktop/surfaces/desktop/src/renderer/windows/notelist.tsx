/**
 * Notes in a list, as the memory window shows them: each its words, and in the page's margin beside them what sort it
 * is, its day, whose doing it is and what it rests on. Pressed, the words are written on where they stand, and the
 * margin says all there is. And the form one of the person's own is written in. What is written and not saved is kept
 * (`notedrafts.ts`): the note is open with it wherever it is listed.
 */

import { useLayoutEffect, useRef, useState, type KeyboardEvent, type RefObject } from 'react';

import type { NoteAbout, NoteEntry } from '@sccode/session/protocol';

import { Segmented } from '../controls.tsx';
import { NOTE_NAMES } from '../grown.ts';
import { openWords } from '../growth.ts';
import { t } from '../i18n.ts';
import { Icon } from '../icons.tsx';
import { keepNoteDraft, keyOfNote, noteDrafts, type KeptNote, type NoteDraft } from '../notedrafts.ts';
import { add, edit, OWN, place, projectOfNotes, putBack, takeOut } from '../notes.ts';
import { bare, liveAfter, nextTo, onlyBeneath, type NoteRow, type Section } from '../notesrows.ts';
import { causeOf } from '../problems.ts';
import { Told } from '../told.tsx';
import { dayName } from '../when.ts';

export const nameOfKind = (kind: string): string => (kind === 'all' ? t('全部种类') : NOTE_NAMES[kind] === undefined ? kind : t(NOTE_NAMES[kind]!));
/** So many of a list are shown before all of them are asked for. */
const FEW = 40;

/** Whose doing a note is, when it is not the agent's own in a conversation. */
function whose(entry: NoteEntry): string | undefined {
  if (entry.by === 'review') return t('自动记录|tag');
  if (entry.by === 'person') return entry.session === undefined ? t('手动添加') : t('手动修改');
  return entry.date === undefined ? t('手动添加') : undefined;
}

/** The margin of a note. `whole`: its files by name and the person's words in full. */
function Margin({ entry, words, whole }: { readonly entry: NoteEntry; readonly words: readonly string[]; readonly whole: boolean }) {
  const { kind, date, session, turn, title, files = [], quote, replaced } = entry;
  const by = whose(entry);
  const stale = files.find((file) => file.state !== undefined);
  const name = title === undefined || title === '' ? t('新会话') : title;
  const from = turn === undefined ? t('来自「{title}」|note', { title: name }) : t('来自「{title}」第 {n} 轮|note', { title: name, n: turn });
  return (
    <div className={whole ? 'mem-side whole' : 'mem-side'}>
      {kind === undefined ? null : <b>{nameOfKind(kind)}</b>}
      {date === undefined ? null : <time dateTime={date}>{dayName(`${date}T12:00:00`).name}</time>}
      {quote === undefined ? null : (
        <q>
          <Told text={quote} words={words} />
        </q>
      )}
      {replaced === undefined ? null : (
        <span>
          <Told text={t('由「{note}」取代', { note: replaced.by })} />
        </span>
      )}
      {whole ? (
        files.map((file) => (
          <span key={file.path} className={file.state === undefined ? undefined : 'mem-stale'}>
            <Told text={file.state === 'changed' ? t('依据 {path}（已修改）', { path: file.path }) : file.state === 'gone' ? t('依据 {path}（已删除）', { path: file.path }) : t('依据 {path}', { path: file.path })} words={words} />
          </span>
        ))
      ) : stale === undefined ? null : (
        <span className="mem-stale">{stale.state === 'gone' ? t('依据的文件已删除') : t('依据的文件已修改')}</span>
      )}
      {by === undefined ? null : <span>{by}</span>}
      {session === undefined ? null : title === undefined ? (
        <span>{t('来自已删除的会话')}</span>
      ) : (
        <button type="button" className="mem-from" aria-label={from} title={`${t('打开会话')}${t('：')}${from}`} onClick={() => openWords(session, turn, quote)}>
          <Told text={whole ? from : name} words={words} />
        </button>
      )}
    </div>
  );
}

/** The words of a note being written: as high as they are; Enter keeps them, Escape leaves without. */
function Words({ box, label, text, bad, onText, onKeep, onLeave }: {
  readonly box: RefObject<HTMLTextAreaElement | null>;
  readonly label: string;
  readonly text: string;
  readonly bad: boolean;
  readonly onText: (text: string) => void;
  readonly onKeep: () => void;
  readonly onLeave: () => void;
}) {
  return (
    <textarea
      ref={box}
      rows={1}
      aria-label={label}
      aria-invalid={bad}
      placeholder={label}
      value={text}
      onChange={(event) => onText(event.target.value)}
      onKeyDown={(event: KeyboardEvent) => {
        // Its own keys: Escape leaves the note, not the window.
        event.stopPropagation();
        event.nativeEvent.stopImmediatePropagation();
        if (event.nativeEvent.isComposing) return;
        if (event.key === 'Enter') {
          event.preventDefault();
          onKeep();
        } else if (event.key === 'Escape') onLeave();
      }}
    />
  );
}

/** Asked for by the person, the field under `key` has the keys and is in sight; one that only came back with its page leaves both as they are. */
function useFront(key: string, box: RefObject<HTMLTextAreaElement | null>): void {
  useLayoutEffect(() => {
    if (noteDrafts.get().front !== key) return;
    noteDrafts.set({ front: undefined });
    const field = box.current;
    field?.focus({ preventScroll: true });
    field?.setSelectionRange(field.value.length, field.value.length);
    // The page goes to its top as another place comes to the front, after this.
    requestAnimationFrame(() => field?.scrollIntoView({ block: 'nearest' }));
  }, []);
}

/**
 * A note's words written on in place. `kept`: what was written of it before. `onSame`: they are the note's own words
 * again; `onOut`: it is to go. `lost`: there is no such note any more, and what is written becomes one of its own.
 */
export function Editing({ about, entry, kept, lost = false, onSame, onDone, onOut }: {
  readonly about: NoteAbout;
  readonly entry: NoteEntry;
  readonly kept?: KeptNote | undefined;
  readonly lost?: boolean;
  readonly onSame?: () => void;
  readonly onDone: (line: string) => void;
  readonly onOut?: () => void;
}) {
  const [text, setText] = useState(kept?.draft.text ?? entry.text);
  const [problem, setProblem] = useState<string | undefined>();
  const [busy, setBusy] = useState(false);
  const box = useRef<HTMLTextAreaElement>(null);
  const project = projectOfNotes();
  const key = kept?.key ?? keyOfNote(about, project, entry.line);
  useFront(key, box);
  const write = (to: string): void => {
    setText(to);
    setProblem(undefined);
    if (!lost && to.trim() === entry.text) {
      onSame?.();
      keepNoteDraft(key, undefined);
    } else keepNoteDraft(key, { about, ...(about === 'project' && project !== undefined ? { project } : {}), kind: entry.kind ?? 'fact', line: entry.line, was: entry.text, ...kept?.draft, text: to });
  };
  const leave = (line: string): void => {
    keepNoteDraft(key, undefined);
    onDone(line);
  };
  const save = async (): Promise<void> => {
    if (busy || text.trim() === '') return;
    if (!lost && text.trim() === entry.text) return leave(entry.line);
    setBusy(true);
    const done = await edit(about, entry, text);
    setBusy(false);
    if ('problem' in done) setProblem(done.problem);
    else leave(done.line);
  };
  const rests = lost ? t('原笔记已修改或停用，保存后为新笔记') : bare(entry.quote ?? '') !== '' ? t('修改后仍保留原话和出处') : (entry.files?.length ?? 0) > 0 ? t('修改后仍保留依据的文件') : undefined;
  return (
    <div className="mem-edit">
      <Words box={box} label={t('编辑笔记')} text={text} bad={problem !== undefined} onText={write} onKeep={() => void save()} onLeave={() => leave(entry.line)} />
      {problem !== undefined ? <small className="bad" role="alert">{causeOf(problem)}</small> : rests === undefined ? null : <small>{rests}</small>}
      <div className="mem-keys">
        <button type="button" className="btn primary small" disabled={busy || text.trim() === ''} onClick={() => void save()}>
          {t('保存')}
        </button>
        <button type="button" className="btn plain small" data-act="leave" onClick={() => leave(entry.line)}>
          {lost ? t('放弃') : t('取消')}
        </button>
        {onOut === undefined ? null : (
          <>
            <span className="spacer" />
            <button type="button" className="btn plain small" data-act="out" onClick={() => (keepNoteDraft(key, undefined), onOut())}>
              {t('删除')}
            </button>
          </>
        )}
      </div>
    </div>
  );
}

/** One of the person's own: its words, what it is about and what sort it is. `onDone`: kept, as these words, or left. */
export function NoteForm({ first, project, abouts, onDone }: { /** Where it applies unless another is chosen. */ readonly first: NoteAbout; readonly project: string | undefined; readonly abouts: readonly { readonly value: NoteAbout; readonly name: string }[]; readonly onDone: (kept?: { readonly about: NoteAbout; readonly text: string }) => void }) {
  const kept = noteDrafts.use((now) => now.of['']);
  /** As it is while nothing is written in it. */
  const [blank, setBlank] = useState<Pick<NoteDraft, 'about' | 'kind'>>({ about: first, kind: 'decision' });
  const its = kept ?? { ...blank, text: '' };
  const about = abouts.some((one) => one.value === its.about) ? its.about : first;
  const kind = OWN.find((one) => one === its.kind) ?? 'decision';
  const [problem, setProblem] = useState<string | undefined>();
  const [busy, setBusy] = useState(false);
  const box = useRef<HTMLTextAreaElement>(null);
  useFront('', box);
  const put = (to: Partial<Pick<NoteDraft, 'about' | 'kind' | 'text'>>): void => {
    const next = { about, kind, text: its.text, ...to };
    setBlank({ about: next.about, kind: next.kind });
    keepNoteDraft('', next.text === '' ? undefined : { ...next, ...(next.about === 'project' && project !== undefined ? { project } : {}) });
  };
  const leave = (): void => {
    keepNoteDraft('', undefined);
    onDone();
  };
  const { text } = its;
  const keep = async (): Promise<void> => {
    if (busy || text.trim() === '') return;
    setBusy(true);
    const why = await add(about, kind, text);
    setBusy(false);
    setProblem(why);
    if (why !== undefined) return;
    keepNoteDraft('', undefined);
    // Seen where it was put, whatever was looked for.
    place.set({ query: '', kind: 'all' });
    onDone({ about, text: text.trim() });
  };
  return (
    <section className="mem-form" aria-label={t('添加笔记')}>
      <Words box={box} label={t('笔记内容')} text={text} bad={problem !== undefined} onText={(to) => (put({ text: to }), setProblem(undefined))} onKeep={() => void keep()} onLeave={leave} />
      <div className="mem-which">
        <span>{t('适用范围')}</span>
        <Segmented label={t('适用范围')} options={abouts} value={about} onChange={(to) => put({ about: to })} />
      </div>
      <div className="mem-which">
        <span>{t('种类|notes')}</span>
        <Segmented label={t('种类|notes')} options={OWN.map((value) => ({ value, name: nameOfKind(value) }))} value={kind} onChange={(to) => put({ kind: to })} />
      </div>
      <div className="mem-foot">
        {problem === undefined ? <small /> : <small className="bad" role="alert">{causeOf(problem)}</small>}
        <button type="button" className="btn quiet small" onClick={leave}>
          {t('取消')}
        </button>
        <button type="button" className="btn primary small" disabled={busy || text.trim() === ''} onClick={() => void keep()}>
          {t('保存')}
        </button>
      </div>
    </section>
  );
}

/** Which element is to have the focus once the rows are drawn again: a row's line and one of its buttons. */
type Next = { readonly line: string; readonly act: string } | undefined;

/** The notes of one section: `rows` in order, `shown` of them those looked for; `fresh`: the lines not seen before; `kept`: what is written of them and not saved, by their lines; `to`: the line of the one gone to from elsewhere, drawn however far down it is. */
export function NoteList({ section, name, rows, shown, words, fresh, kept, to }: { readonly section: Section; readonly name: string; readonly rows: readonly NoteRow[]; readonly shown: readonly NoteRow[]; readonly words: readonly string[]; readonly fresh?: ReadonlySet<string>; readonly kept?: ReadonlyMap<string, KeptNote> | undefined; readonly to?: string | undefined }) {
  const [all, setAll] = useState(false);
  /** Pressed, and with the note's own words still. One with other words is open by them: another note pressed does not close it. */
  const [editing, setEditing] = useState<ReadonlySet<string>>(new Set());
  const list = useRef<HTMLUListElement>(null);
  const next = useRef<Next>(undefined);
  const about = section === 'retired' ? undefined : section;
  // The focus goes with what was done: to the way back from a note taken out, to the note put back or changed.
  useLayoutEffect(() => {
    if (next.current === undefined) return;
    const { line, act } = next.current;
    const button = [...(list.current?.children ?? [])].find((row) => (row as HTMLElement).dataset['line'] === line)?.querySelector<HTMLElement>(`[data-act="${act}"]`);
    if (button === null || button === undefined) return;
    next.current = undefined;
    button.focus({ preventScroll: true });
  });
  const begin = ({ key, entry }: NoteRow): void => {
    // The words were marked with the pointer, to be copied: not pressed.
    if (about === undefined || (getSelection()?.toString() ?? '') !== '') return;
    noteDrafts.set({ front: keyOfNote(about, projectOfNotes(), entry.line) });
    setEditing(new Set([key]));
  };
  const leave = (key: string): void => setEditing((now) => new Set([...now].filter((one) => one !== key)));
  const seen = all || shown.length <= FEW + 1 || shown.slice(FEW).some(({ entry }) => entry.line === to || kept?.has(entry.line)) ? shown : shown.slice(0, FEW);
  return (
    <>
      <ul className="mem-list" ref={list} aria-label={name}>
        {seen.map((row) => {
          const { entry, key } = row;
          if (row.gone === true)
            return (
              <li key={key} className="mem-note gone" data-line={entry.line}>
                <p className="mem-text">
                  <Told text={entry.text} words={words} />
                </p>
                <button
                  type="button"
                  className="btn quiet small"
                  data-act="back"
                  onClick={() => {
                    if (about === undefined) return;
                    next.current = { line: entry.line, act: 'edit' };
                    void putBack(about, entry, liveAfter(rows, key));
                  }}
                >
                  {t('撤销')}
                </button>
              </li>
            );
          const its = kept?.get(entry.line);
          const writing = about !== undefined && (editing.has(key) || its !== undefined);
          const says = (
            <>
              {fresh?.has(entry.line) === true ? <i className="mem-new" role="img" aria-label={t('新增')} /> : null}
              <Told text={entry.text} words={words} />
            </>
          );
          return (
            <li key={key} className={writing ? 'mem-note open' : 'mem-note'} data-line={entry.line}>
              {about === undefined ? (
                <p className="mem-text">{says}</p>
              ) : writing ? (
                <Editing
                  about={about}
                  entry={entry}
                  kept={its}
                  onSame={() => setEditing((now) => new Set([...now, key]))}
                  onDone={(line) => {
                    next.current = { line, act: 'edit' };
                    leave(key);
                  }}
                  onOut={() => {
                    next.current = { line: entry.line, act: 'back' };
                    leave(key);
                    void takeOut(about, entry, nextTo(rows, key));
                  }}
                />
              ) : (
                <button type="button" className="mem-say" data-act="edit" title={t('编辑')} onClick={() => begin(row)}>
                  <span className="mem-text">{says}</span>
                </button>
              )}
              {/* What was looked for stands in what it rests on: shown whole, or nothing would say why it is here. */}
              <Margin entry={entry} words={words} whole={writing || about === undefined || onlyBeneath(entry, words)} />
            </li>
          );
        })}
      </ul>
      {seen.length === shown.length ? null : (
        <button type="button" className="part-way show-all" onClick={() => setAll(true)}>
          <span>{t('显示全部 {n} 条', { n: shown.length })}</span>
          <Icon name="down" />
        </button>
      )}
    </>
  );
}
