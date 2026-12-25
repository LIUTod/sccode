/**
 * What it knows of the person and the projects, in three pages: the notes, this project's first, those kept since the
 * window was last open marked; the way of working (`ways.tsx`); every change to any of it (`grown.tsx`). Under the notes,
 * what is kept and tidied by itself, with its switches (the same as in the settings), and those no longer in use. That
 * nothing can be kept is said over them. The skills have a window of their own.
 */

import { useDeferredValue, useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';

import type { NoteAbout, NotesView } from '@sccode/session/protocol';

import { bridge } from '../bridge.ts';
import { Choose } from '../choose.tsx';
import { Empty, Waiting } from '../controls.tsx';
import { projectNow } from '../extending.ts';
import { Menu } from '../floating.tsx';
import { wordsOf } from '../found.ts';
import { growth, useGrowth } from '../growth.ts';
import { noteLine } from '../growthwords.ts';
import { phrase, t } from '../i18n.ts';
import { Icon } from '../icons.tsx';
import { tokens } from '../meters.ts';
import { notes, place, takeTidyBack, tidyNow, useFresh, useNotes } from '../notes.ts';
import { failingWords, fileWords, keeps, rowsOf, tidyCounts, tidyWhy, type Kind, type NoteRow, type Section } from '../notesrows.ts';
import { More, Part, Sectioned, Way } from '../sections.tsx';
import { entryOf } from '../settings/entries.ts';
import { UpkeepSwitch } from '../settings/growing.tsx';
import { openSettings } from '../settings/nav.ts';
import { showWords } from '../saved.ts';
import { useStore } from '../store.ts';
import { Told } from '../told.tsx';
import { dayAndTime } from '../when.ts';
import { folderName } from '../workbench.tsx';
import { Grown } from './grown.tsx';
import { nameOfKind, NoteForm, NoteList } from './notelist.tsx';
import { Ways } from './ways.tsx';

const KINDS: readonly Kind[] = ['all', 'correction', 'decision', 'fact', 'environment'];
/** So many notes are read at a glance; from here on they can be looked through. */
const MANY = 8;

/** What a tidying came to, in a line. */
function tidyLine(tidy: NonNullable<NotesView['tidy']>): string {
  if (!tidy.applied) return tidyWhy(tidy.refused);
  return tidy.takenBack ? t('已撤销|tidy') : tidyCounts(tidy);
}

/** What the last tidying did, line by line. */
function Tidied({ view }: { readonly view: NotesView }) {
  const { tidy } = view;
  if (tidy === undefined) return <Empty>{t('尚未整理。')}</Empty>;
  const ops = (tidy.applied ? tidy.ops : undefined) ?? [];
  const file = (path: string): string => fileWords(path, view.project);
  const words = (line: string): ReactNode => <Told text={noteLine(line)?.text ?? line} />;
  const merged = ops.filter((op) => op.op === 'merge');
  const moved = ops.filter((op) => op.op === 'move');
  const retired = ops.filter((op) => op.op === 'retire');
  const left = tidy.applied ? (tidy.left?.length ?? 0) : 0;
  return (
    <div className="page-parts mem-tidied">
      <p className="mem-outcome">
        {[dayAndTime(tidy.at), tidyLine(tidy), left > 0 ? t('{n} 项未通过检查，未应用', { n: left }) : '', tidy.tokens === 0 ? '' : t('用量 {n} token', { n: tokens(tidy.tokens) })].filter((part) => part !== '').join(' · ')}
      </p>
      {merged.length === 0 ? null : (
        <Part name={t('合并|tidy')} count={merged.length}>
          {merged.map((op, at) => (
            <div key={at} className="mem-op">
              <span>{words(op.keep)}</span>
              {op.drop.map((line, k) => (
                <del key={k}>{words(line)}</del>
              ))}
              <small>{t('{where} · 内容相同', { where: file(op.file) })}</small>
            </div>
          ))}
        </Part>
      )}
      {moved.length === 0 ? null : (
        <Part name={t('移动|tidy')} count={moved.length}>
          {moved.map((op, at) => (
            <div key={at} className="mem-op">
              <span>{words(op.line)}</span>
              <small>{t('{from} → {to}', { from: file(op.from), to: file(op.to) })}</small>
            </div>
          ))}
        </Part>
      )}
      {retired.length === 0 ? null : (
        <Part name={t('停用|tidy')} count={retired.length}>
          {retired.map((op, at) => (
            <div key={at} className="mem-op">
              <span>{words(op.line)}</span>
              <small>
                <Told text={[file(op.file), op.later === undefined ? '' : t('由「{note}」取代', { note: noteLine(op.later)?.text ?? op.later }), op.why ?? ''].filter((part) => part !== '').join(' · ')} />
              </small>
            </div>
          ))}
        </Part>
      )}
      <p className="part-foot">{t('整理只合并、移动或停用笔记，不改写内容。更正不会被合并，仅在被更晚的笔记取代时停用。手动添加的笔记不会被合并或停用。')}</p>
    </div>
  );
}

/** Nothing is added by itself any more: since when, why, and what can be done about it. */
function Failing({ failing, file }: { readonly failing: NonNullable<NotesView['failing']>; readonly file: string | undefined }) {
  return (
    <div className="mem-failing" role="alert">
      <i className="dot hold" aria-hidden="true" />
      <span>{failingWords(failing)}</span>
      {failing.why !== 'notes' ? (
        <button type="button" className="btn quiet small" onClick={() => openSettings('models', 'backgroundModel')}>
          {t('更换模型')}
        </button>
      ) : file === undefined ? null : (
        <button type="button" className="btn quiet small" onClick={() => void bridge.showFile(file)}>
          {showWords()}
        </button>
      )}
    </div>
  );
}

/** Something done by itself, with its switch. */
const Kept = ({ id, note }: { readonly id: 'keep' | 'lookBack'; readonly note?: string | undefined }) => (
  <div className="mem-rate" data-act={id}>
    <span className="set-name">
      <span>{t(entryOf(id).name)}</span>
      {note === undefined ? null : <small>{note}</small>}
    </span>
    <UpkeepSwitch id={id} />
  </div>
);

/** A file of notes there is. */
const keptIn = (view: NotesView): string | undefined => [view.person, view.self, view.project].find((page) => page !== undefined && page.entries.length > 0)?.path;

/** What is done by itself and how it stands; the notes no longer in use; where all of them are kept. */
function Upkeep({ view, retired, words }: { readonly view: NotesView; /** Of those, the ones looked for. */ readonly retired: { readonly all: readonly NoteRow[]; readonly shown: readonly NoteRow[] }; readonly words: readonly string[] }) {
  const busy = notes.use((state) => state.busy);
  const { tidy, week, corrections } = view;
  const share = corrections.total === 0 ? 0 : Math.round((corrections.repeated / corrections.total) * 100);
  const kept = keptIn(view);
  return (
    <Part
      name={t('记录和整理')}
      side={
        <button type="button" className="btn quiet small" data-act="tidy" disabled={busy !== undefined} onClick={() => void tidyNow()}>
          {busy === 'tidy' ? t('正在整理…') : t('立即整理')}
        </button>
      }
    >
      <Kept id="keep" note={week.sessions === 0 ? undefined : t('近 7 天记录 {kept} 条，用量 {n} token', { kept: week.kept, n: tokens(week.tokens) })} />
      <Kept id="lookBack" note={t(entryOf('lookBack').note ?? '')} />
      {tidy === undefined ? null : <Way act="tidied" name={t('上次整理')} note={dayAndTime(tidy.at)} value={tidyLine(tidy)} onPress={() => place.set({ tidied: true })} />}
      {corrections.total === 0 ? null : (
        <div className="mem-rate">
          <span className="set-name">
            <span>{t('更正重复率')}</span>
            <small>{t('重复出现的更正所占比例')}</small>
          </span>
          <span className="st">{t('{share}%（{n} / {total}）', { share, n: corrections.repeated, total: corrections.total })}</span>
        </div>
      )}
      {kept === undefined ? null : <Way act="files" name={t('笔记文件')} note={t('可直接编辑')} value={showWords()} onPress={() => void bridge.showFile(kept)} />}
      {retired.all.length === 0 ? null : (
        <More name={t('已停用的笔记')} now={t('{n} 条|notes', { n: retired.all.length })} open={words.length > 0 && retired.shown.length > 0}>
          {retired.shown.length === 0 ? <p className="part-none">{t('没有匹配的笔记。')}</p> : <NoteList section="retired" name={t('已停用的笔记')} rows={retired.all} shown={retired.shown} words={words} />}
        </More>
      )}
    </Part>
  );
}

/** A folder by its name; and the one it is in, when another here has the same name. */
function nameAmong(path: string, all: readonly string[]): string {
  const [parent = '', name = path] = path.split(/[\\/]/).filter((part) => part !== '').slice(-2);
  return all.filter((one) => one.endsWith(name) && folderName(one) === name).length > 1 ? `${name} · ${parent}` : name;
}

/** Which project's notes are shown: the one in front, or another the person looks at. */
function Which({ project, projects, onChoose }: { readonly project: string; readonly projects: readonly string[]; readonly onChoose: (path: string) => void }) {
  const [at, setAt] = useState<Element | undefined>();
  const all = projects.includes(project) ? projects : [project, ...projects];
  if (all.length < 2) return null;
  return (
    <>
      <button type="button" className="btn quiet small" data-act="which" aria-haspopup="menu" aria-expanded={at !== undefined} title={project} onClick={(event) => setAt(at === undefined ? event.currentTarget : undefined)}>
        {t('切换项目')}
        <Icon name="down" />
      </button>
      {at === undefined ? null : <Menu label={t('项目|memory')} at={at} items={all.map((path) => ({ id: path, icon: path === project ? 'check' : 'folder', name: nameAmong(path, all), run: () => onChoose(path) }))} onClose={() => setAt(undefined)} />}
    </>
  );
}

/** The notes looked through: by words, and by what sort they are. */
function Find({ query, kind, many }: { readonly query: string; readonly kind: Kind; readonly many: number }) {
  return (
    <div className="mem-find">
      <input
        className="search"
        type="search"
        aria-label={t('搜索笔记')}
        placeholder={t('搜索 {n} 条笔记', { n: many })}
        value={query}
        onChange={(event) => place.set({ query: event.target.value })}
        onKeyDown={(event: KeyboardEvent) => {
          if (event.key !== 'Escape' || event.nativeEvent.isComposing || query === '') return;
          // What was typed goes first, the window at the next press.
          event.preventDefault();
          event.nativeEvent.stopImmediatePropagation();
          place.set({ query: '' });
        }}
      />
      <Choose small label={t('种类|notes')} options={KINDS.map((value) => ({ value, name: nameOfKind(value) }))} value={kind} onChange={(to) => place.set({ kind: to as Kind })} />
    </div>
  );
}

/** The notes on one page, a part for each thing they are about. */
function Notes({ view, fresh, which, form }: { readonly view: NotesView; readonly fresh: ReadonlySet<string>; readonly which: ReactNode; readonly form: ReactNode }) {
  const many = [view.person, view.self, view.project].reduce((sum, one) => sum + (one?.entries.length ?? 0), 0);
  const gone = notes.use((state) => state.gone);
  const query = place.use((state) => state.query);
  const kind = place.use((state) => state.kind);
  const words = wordsOf(useDeferredValue(query));
  const looking = words.length > 0 || kind !== 'all';
  const of = (section: Section): { readonly all: readonly NoteRow[]; readonly shown: readonly NoteRow[] } => {
    const all = rowsOf(view[section]?.entries ?? [], gone.filter((one) => one.section === section));
    return { all, shown: looking ? all.filter((row) => keeps(row.entry, words, kind)) : all };
  };
  const retired = of('retired');
  const parts: readonly { readonly section: NoteAbout; readonly name: string; readonly note: string; readonly side?: ReactNode }[] = [
    ...(view.project === undefined ? [] : [{ section: 'project' as const, name: t('项目 · {name}', { name: view.project.name }), note: t('仅用于此项目'), side: which }]),
    { section: 'self', name: t('协作'), note: t('沟通和协作的约定，用于所有项目') },
    { section: 'person', name: t('用户'), note: t('背景和偏好，用于所有项目') },
  ];
  const found = parts.map((part) => ({ ...part, ...of(part.section) }));
  const none = found.every((part) => part.shown.length === 0);
  return (
    <div className="page-parts">
      {form}
      {view.failing === undefined ? null : <Failing failing={view.failing} file={keptIn(view)} />}
      {many > MANY || looking || query !== '' ? <Find query={query} kind={kind} many={many} /> : null}
      {looking && none && retired.shown.length === 0 ? (
        <div className="page-none">
          <p>{t('没有匹配的笔记。')}</p>
          <button type="button" className="btn quiet small" onClick={() => place.set({ query: '', kind: 'all' })}>
            {t('清除条件')}
          </button>
        </div>
      ) : !looking && none ? (
        <Part name={found[0]?.section === 'project' ? found[0].name : t('笔记')} side={which}>
          <p className="part-none">{view.keep ? t('暂无笔记。对话中的偏好、决定和更正会自动记录在此。') : t('暂无笔记。')}</p>
        </Part>
      ) : (
        found.map(({ section, name, note, side, all, shown }) =>
          // An empty part says nothing; the project's stays, to look at another's from.
          shown.length === 0 && (looking || section !== 'project') ? null : (
            <Part key={section} name={name} count={shown.length} note={note} side={side}>
              {shown.length === 0 ? <p className="part-none">{t('暂无笔记。')}</p> : <NoteList key={view[section]?.path} section={section} name={name} rows={all} shown={shown} words={words} fresh={fresh} />}
            </Part>
          ),
        )
      )}
      {looking && retired.shown.length === 0 ? null : <Upkeep view={view} retired={retired} words={words} />}
    </div>
  );
}

const PAGES = [
  { value: 'notes', name: phrase('笔记'), icon: 'book' },
  { value: 'ways', name: phrase('工作方式'), icon: 'sliders' },
  { value: 'grown', name: phrase('变更记录'), icon: 'clock' },
] as const;

const seen = (selector: string): HTMLElement | null => document.querySelector<HTMLElement>(`.panel ${selector}`);

export function Memory() {
  const front = useStore(projectNow);
  const projects = useStore((state) => state.projects);
  const connected = useStore((state) => state.connected);
  const other = place.use((state) => state.project);
  const project = other !== undefined && other.beside === front ? other.path : front;
  useNotes(project, connected);
  useGrowth('view', connected);
  const view = notes.use((state) => state.view);
  const busy = notes.use((state) => state.busy);
  const told = growth.use((state) => state.view !== undefined && state.view !== null);
  const part = place.use((state) => state.part);
  const tidied = place.use((state) => state.tidied) && part === 'notes';
  const [adding, setAdding] = useState(false);
  const fresh = useFresh(view, part === 'notes' && !tidied && view !== undefined && view !== null);
  const page = useRef<HTMLDivElement>(null);
  // Closed, it opens at the notes again, not at what a night did.
  useEffect(() => () => place.set({ tidied: false }), []);
  // Another page begins at its top; back from the last tidying, the focus is on what led there.
  const came = useRef(false);
  useLayoutEffect(() => {
    if (came.current && !tidied) seen('[data-act="tidied"]')?.focus();
    else page.current?.scrollTo({ top: 0 });
    came.current = tidied;
  }, [tidied, part]);

  const names: Readonly<Record<(typeof PAGES)[number]['value'], string>> = { notes: t('笔记'), ways: t('工作方式'), grown: t('变更记录') };
  const chooseProject = (path: string): void => {
    place.set({ project: path === front ? undefined : { path, beside: front } });
    // The list is another one now; the focus stays on what chose it.
    requestAnimationFrame(() => seen('[data-act="which"]')?.focus({ preventScroll: true }));
  };
  const added = (kept?: { readonly about: NoteAbout; readonly text: string }): void => {
    setAdding(false);
    requestAnimationFrame(() => {
      const row = kept === undefined ? undefined : [...document.querySelectorAll<HTMLElement>('.mem-note')].find((one) => one.dataset['line']?.includes(kept.text));
      const next = row?.querySelector<HTMLElement>('.mem-head') ?? seen('[data-act="add"]');
      next?.focus({ preventScroll: true });
      next?.scrollIntoView({ block: 'nearest' });
    });
  };
  const undo = view?.tidy?.applied === true && !view.tidy.takenBack ? view.tidy.change : undefined;

  return (
    <Sectioned
      label={t('记忆')}
      options={PAGES.map((one) => ({ value: one.value, name: t(one.name), icon: one.icon }))}
      value={part}
      onChange={(to) => (setAdding(false), place.set({ part: to, tidied: false }))}
      page={page}
      name={tidied ? t('整理结果') : names[part]}
      back={tidied ? { name: t('笔记'), run: () => place.set({ tidied: false }) } : undefined}
      side={
        tidied ? (
          undo === undefined ? null : (
            <button type="button" className="btn quiet small" data-act="tidy-back" disabled={busy !== undefined} onClick={() => void takeTidyBack(undo)}>
              {busy === 'tidy-back' ? t('正在撤销…') : t('撤销本次整理')}
            </button>
          )
        ) : part === 'notes' && view !== undefined && view !== null ? (
          <button type="button" className="btn primary small" data-act="add" aria-expanded={adding} onClick={() => (setAdding(true), page.current?.scrollTo({ top: 0 }))}>
            <Icon name="plus" />
            {t('添加笔记')}
          </button>
        ) : part === 'ways' && told ? (
          <button type="button" className="btn quiet small" data-act="add" aria-expanded={adding} onClick={() => setAdding(true)}>
            <Icon name="plus" />
            {t('添加')}
          </button>
        ) : null
      }
    >
      {part === 'ways' ? (
        <Ways adding={adding} onAdded={() => setAdding(false)} />
      ) : part === 'grown' ? (
        <Grown />
      ) : view === undefined ? (
        <div className="late">
          <Waiting />
        </div>
      ) : view === null ? (
        <Empty>{t('无法读取。')}</Empty>
      ) : tidied ? (
        <Tidied view={view} />
      ) : (
        <Notes
          key={project ?? ''}
          view={view}
          fresh={fresh}
          which={project === undefined ? null : <Which project={project} projects={projects} onChoose={chooseProject} />}
          form={adding ? <NoteForm abouts={[{ value: 'person', name: t('用户') }, { value: 'self', name: t('协作') }, ...(view.project === undefined ? [] : [{ value: 'project' as const, name: t('项目|memory') }])]} onDone={added} /> : null}
        />
      )}
    </Sectioned>
  );
}
