/**
 * Notes in a list, as the memory window shows them: each its words, and under them what sort it is, its day and whose
 * doing it is; opened, what it rests on and what can be done to it. And the form one of the person's own is written in.
 */

import { Fragment, useLayoutEffect, useRef, useState, type KeyboardEvent, type ReactNode, type RefObject } from 'react';

import type { NoteAbout, NoteEntry } from '@sccode/session/protocol';

import { Segmented } from '../controls.tsx';
import { NOTE_NAMES } from '../grown.ts';
import { openWords } from '../growth.ts';
import { t } from '../i18n.ts';
import { Icon } from '../icons.tsx';
import { add, edit, place, putBack, takeOut } from '../notes.ts';
import { bare, liveAfter, nextTo, onlyBeneath, type NoteRow, type Section } from '../notesrows.ts';
import { causeOf } from '../problems.ts';
import { Told } from '../told.tsx';
import { dayName } from '../when.ts';

/** What a note of the person's own can be: an environment note rests on a file, not on them. */
const OWN = ['decision', 'fact', 'correction'] as const;
export const nameOfKind = (kind: string): string => (kind === 'all' ? t('全部种类') : NOTE_NAMES[kind] === undefined ? kind : t(NOTE_NAMES[kind]!));
/** So many of a list are shown before all of them are asked for. */
const FEW = 5;

/** Whose doing a note is, when it is not the agent's own in a conversation. */
function whose(entry: NoteEntry): string | undefined {
  if (entry.by === 'review') return t('自动记录|tag');
  if (entry.by === 'person') return entry.session === undefined ? t('手动添加') : t('手动修改');
  return entry.date === undefined ? t('手动添加') : undefined;
}

/** What it is, when it was noted, whose doing it is; that a file it rests on is not as it was; and the person's words, while it is closed. */
function Sort({ entry, words }: { readonly entry: NoteEntry; readonly words: boolean }) {
  const stale = entry.files?.find((file) => file.state !== undefined);
  const parts = [entry.kind === undefined ? undefined : nameOfKind(entry.kind), entry.date === undefined ? undefined : dayName(`${entry.date}T12:00:00`).name, whose(entry)].filter((part) => part !== undefined);
  return (
    <small>
      {parts.join(' · ')}
      {stale === undefined ? null : (
        <span className="mem-stale">
          {parts.length === 0 ? '' : ' · '}
          {stale.state === 'gone' ? t('依据的文件已删除') : t('依据的文件已变更')}
        </span>
      )}
      {!words || entry.quote === undefined ? null : (
        <>
          {parts.length === 0 && stale === undefined ? '' : ' · '}
          <Told text={t('「{said}」', { said: entry.quote })} />
        </>
      )}
    </small>
  );
}

/** Where it was said, the files and the words it rests on: one line of words, going on under itself. */
function From({ entry, words }: { readonly entry: NoteEntry; readonly words: readonly string[] }) {
  const { session, turn, title, files = [], quote, replaced } = entry;
  const parts: ReactNode[] = replaced === undefined ? [] : [t('由「{note}」取代', { note: replaced.by })];
  if (session !== undefined) {
    const name = title === undefined || title === '' ? t('新会话') : title;
    parts.push(
      title === undefined ? (
        t('来自已删除的会话')
      ) : (
        <button type="button" className="mem-from" title={t('打开会话')} onClick={() => openWords(session, turn, quote)}>
          {turn === undefined ? t('来自「{title}」|note', { title: name }) : t('来自「{title}」第 {n} 轮|note', { title: name, n: turn })}
        </button>
      ),
    );
  }
  for (const file of files)
    parts.push(
      <span className={file.state === undefined ? undefined : 'mem-stale'}>
        {file.state === 'changed' ? t('依据 {path}（已变更）', { path: file.path }) : file.state === 'gone' ? t('依据 {path}（已删除）', { path: file.path }) : t('依据 {path}', { path: file.path })}
      </span>,
    );
  if (quote !== undefined)
    parts.push(
      <>
        {t('原文|quote')}
        <q className="mem-said">
          <Told text={quote} words={words} />
        </q>
      </>,
    );
  if (parts.length === 0) return null;
  return (
    <p className="mem-origin">
      {parts.map((part, at) => (
        <Fragment key={at}>
          {at === 0 ? null : '\u00a0· '}
          {part}
        </Fragment>
      ))}
    </p>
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

function Editing({ about, entry, onDone }: { readonly about: NoteAbout; readonly entry: NoteEntry; readonly onDone: (line: string) => void }) {
  const [text, setText] = useState(entry.text);
  const [problem, setProblem] = useState<string | undefined>();
  const [busy, setBusy] = useState(false);
  const box = useRef<HTMLTextAreaElement>(null);
  useLayoutEffect(() => {
    box.current?.focus();
    box.current?.setSelectionRange(entry.text.length, entry.text.length);
  }, []);
  const save = async (): Promise<void> => {
    if (busy) return;
    if (text.trim() === entry.text) return onDone(entry.line);
    setBusy(true);
    const done = await edit(about, entry.line, text);
    setBusy(false);
    if ('problem' in done) setProblem(done.problem);
    else onDone(done.line);
  };
  const quote = bare(entry.quote ?? '');
  const rests = quote !== '' ? t('原文「{quote}」和出处保留', { quote: quote.length > 24 ? `${quote.slice(0, 23)}…` : quote }) : (entry.files?.length ?? 0) > 0 ? t('依据的文件保留') : undefined;
  return (
    <div className="mem-edit">
      <Words box={box} label={t('编辑笔记')} text={text} bad={problem !== undefined} onText={(to) => (setText(to), setProblem(undefined))} onKeep={() => void save()} onLeave={() => onDone(entry.line)} />
      <div className="mem-foot">
        {problem === undefined ? <small>{rests}</small> : <small className="bad" role="alert">{causeOf(problem)}</small>}
        <button type="button" className="btn quiet small" onClick={() => onDone(entry.line)}>
          {t('取消')}
        </button>
        <button type="button" className="btn primary small" disabled={busy || text.trim() === ''} onClick={() => void save()}>
          {t('保存')}
        </button>
      </div>
    </div>
  );
}

/** One of the person's own: its words, what it is about and what sort it is. `onDone`: kept, as these words, or left. */
export function NoteForm({ abouts, onDone }: { readonly abouts: readonly { readonly value: NoteAbout; readonly name: string }[]; readonly onDone: (kept?: { readonly about: NoteAbout; readonly text: string }) => void }) {
  const [text, setText] = useState('');
  const [about, setAbout] = useState<NoteAbout>('person');
  const [kind, setKind] = useState<(typeof OWN)[number]>('decision');
  const [problem, setProblem] = useState<string | undefined>();
  const [busy, setBusy] = useState(false);
  const box = useRef<HTMLTextAreaElement>(null);
  useLayoutEffect(() => box.current?.focus({ preventScroll: true }), []);
  const keep = async (): Promise<void> => {
    if (busy || text.trim() === '') return;
    setBusy(true);
    const why = await add(about, kind, text);
    setBusy(false);
    setProblem(why);
    if (why !== undefined) return;
    // Seen where it was put, whatever was looked for.
    place.set({ query: '', kind: 'all' });
    onDone({ about, text: text.trim() });
  };
  return (
    <section className="mem-form" aria-label={t('添加笔记')}>
      <Words box={box} label={t('笔记内容')} text={text} bad={problem !== undefined} onText={(to) => (setText(to), setProblem(undefined))} onKeep={() => void keep()} onLeave={() => onDone()} />
      <div className="mem-which">
        <span>{t('适用范围')}</span>
        <Segmented label={t('适用范围')} options={abouts} value={about} onChange={setAbout} />
      </div>
      <div className="mem-which">
        <span>{t('种类|notes')}</span>
        <Segmented label={t('种类|notes')} options={OWN.map((value) => ({ value, name: nameOfKind(value) }))} value={kind} onChange={setKind} />
      </div>
      <div className="mem-foot">
        {problem === undefined ? <small /> : <small className="bad" role="alert">{causeOf(problem)}</small>}
        <button type="button" className="btn quiet small" onClick={() => onDone()}>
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

/** The notes of one section: `rows` in order, `shown` of them those looked for; `fresh`: the lines not seen before. */
export function NoteList({ section, name, rows, shown, words, fresh }: { readonly section: Section; readonly name: string; readonly rows: readonly NoteRow[]; readonly shown: readonly NoteRow[]; readonly words: readonly string[]; readonly fresh?: ReadonlySet<string> }) {
  const [all, setAll] = useState(false);
  const [open, setOpen] = useState<string | undefined>();
  const [editing, setEditing] = useState<string | undefined>();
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
  const looking = words.length > 0;
  const seen = all || looking || shown.length <= FEW + 1 ? shown : shown.slice(0, FEW);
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
                    next.current = { line: entry.line, act: 'out' };
                    void putBack(about, entry, liveAfter(rows, key));
                  }}
                >
                  {t('撤销')}
                </button>
              </li>
            );
          if (about !== undefined && editing === key)
            return (
              <li key={key} className="mem-note" data-line={entry.line}>
                <Editing
                  about={about}
                  entry={entry}
                  onDone={(line) => {
                    next.current = { line, act: 'edit' };
                    setEditing(undefined);
                    // The changed one is another line: it stays open under its new words.
                    setOpen(line === entry.line ? key : `0 ${line}`);
                  }}
                />
              </li>
            );
          // What was looked for stands in what it rests on: shown, or nothing would say why it is here.
          const shows = open === key || onlyBeneath(entry, words);
          return (
            <li key={key} className={shows ? 'mem-note open' : 'mem-note'} data-line={entry.line}>
              <button type="button" className="mem-head" aria-expanded={shows} onClick={() => setOpen(open === key ? undefined : key)}>
                <span className="mem-body">
                  <span className="mem-text">
                    {fresh?.has(entry.line) === true ? <i className="mem-new" role="img" aria-label={t('新增')} /> : null}
                    <Told text={entry.text} words={words} />
                  </span>
                  <Sort entry={entry} words={!shows} />
                </span>
                <Icon name="right" />
              </button>
              {shows ? (
                <div className="mem-more">
                  <From entry={entry} words={words} />
                  {about === undefined ? null : (
                    <span className="mem-acts">
                      <button type="button" className="btn quiet small" data-act="edit" onClick={() => setEditing(key)}>
                        {t('编辑')}
                      </button>
                      <button
                        type="button"
                        className="btn quiet small"
                        data-act="out"
                        onClick={() => {
                          next.current = { line: entry.line, act: 'back' };
                          void takeOut(about, entry, nextTo(rows, key));
                        }}
                      >
                        {t('删除')}
                      </button>
                    </span>
                  )}
                </div>
              ) : null}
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
