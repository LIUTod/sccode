/**
 * What it knows of the person and the projects. The notes, a page for each place they apply to, this project's first,
 * and one for those no longer in use; those kept since the window was last open are marked. The way of working
 * (`ways.tsx`); all that grew here as a tree, with every change to it (`evolved.tsx`). At the foot, what sccode learns
 * by itself (`learning.tsx`), and what is kept and tidied by itself, with its switches (the same as in the settings).
 * That nothing can be kept is said over the notes. The skills have a window of their own.
 */

import { useDeferredValue, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';

import type { NoteAbout, NotesView } from '@sccode/session/protocol';

import { Choose } from '../choose.tsx';
import { Empty, Waiting } from '../controls.tsx';
import { evolve, useEvolving } from '../evolve.ts';
import { projectNow } from '../extending.ts';
import { projectName, shownPath } from '../foldername.ts';
import { wordsOf } from '../found.ts';
import { growth, useGrowth } from '../growth.ts';
import { noteLine } from '../growthwords.ts';
import { t } from '../i18n.ts';
import { tokens } from '../meters.ts';
import { noteDrafts, stoodIn, type KeptNote } from '../notedrafts.ts';
import { notes, place, takeTidyBack, tidyNow, useFresh, useNotes, type MemoryPart } from '../notes.ts';
import { failingWords, fileWords, keeps, rowsOf, tidyCounts, tidyWhy, type Kind, type NoteRow, type Section } from '../notesrows.ts';
import { FindField, HeadAdd, Part, Sectioned, Way, type SectionOf } from '../sections.tsx';
import { entryOf } from '../settings/entries.ts';
import { UpkeepSwitch } from '../settings/growing.tsx';
import { openSettings } from '../settings/nav.ts';
import { showPlace, showWords } from '../saved.ts';
import { useStore } from '../store.ts';
import { Told } from '../told.tsx';
import { dayAndTime } from '../when.ts';
import { folderName } from '../workbench.tsx';
import { Evolved } from './evolved.tsx';
import { Learning, LearnKey, Switched } from './learning.tsx';
import { nameOfKind, NoteForm, NoteList } from './notelist.tsx';
import { Lost, Unsaved } from './noteunsaved.tsx';
import { Ways } from './ways.tsx';

/** The places a note can be in, in their order. */
const PLACES = ['project', 'self', 'person', 'retired'] as const satisfies readonly Section[];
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
        {[dayAndTime(tidy.at), tidyLine(tidy), left > 0 ? t('{n} 处整理不符合规则，未采用', { n: left }) : '', tidy.tokens === 0 ? '' : t('用量 {n} token', { n: tokens(tidy.tokens) })].filter((part) => part !== '').join(' · ')}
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
      <p className="part-foot">{t('整理只合并、移动或停用笔记，不改写内容。手动添加的笔记不合并、不停用；纠正不合并，有更新的说法时才停用。')}</p>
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
        <button type="button" className="btn quiet small" onClick={() => void showPlace(file)}>
          {showWords()}
        </button>
      )}
    </div>
  );
}

/** A file of notes there is. */
const keptIn = (view: NotesView): string | undefined => [view.person, view.self, view.project].find((page) => page !== undefined && page.entries.length > 0)?.path;

/** What is learnt by itself; and how the notes are: kept, tidied, looked through for a new session, and where they are kept. */
function Upkeep({ view }: { readonly view: NotesView }) {
  const { tidy, week, corrections } = view;
  const busy = notes.use((state) => state.busy);
  const share = corrections.total === 0 ? 0 : Math.round((corrections.repeated / corrections.total) * 100);
  const kept = keptIn(view);
  return (
    <Learning
      failing={view.failing === undefined ? null : <Failing failing={view.failing} file={kept} />}
      keeps={view.keep}
      keep={
        <Switched act="keep" name={t(entryOf('keep').name)} note={t(entryOf('keep').note ?? '')}>
          <UpkeepSwitch id="keep" />
        </Switched>
      }
    >
      <Part
        name={t('Agent 笔记')}
        note={week.sessions === 0 ? undefined : t('近 7 天记录 {kept} 条，用量 {n} token', { kept: week.kept, n: tokens(week.tokens) })}
        side={
          <button type="button" className="btn quiet small" data-act="tidy" disabled={busy !== undefined} onClick={() => void tidyNow()}>
            {busy === 'tidy' ? t('正在整理…') : t('立即整理')}
          </button>
        }
      >
        <Switched act="lookBack" name={t(entryOf('lookBack').name)} note={t(entryOf('lookBack').note ?? '')}>
          <UpkeepSwitch id="lookBack" />
        </Switched>
        {tidy === undefined ? null : <Way act="tidied" name={t('上次整理')} note={dayAndTime(tidy.at)} value={tidyLine(tidy)} onPress={() => place.set({ tidied: true })} />}
        {corrections.total === 0 ? null : (
          <div className="mem-rate">
            <span className="set-name">
              <span>{t('重复纠正的比例')}</span>
              <small>{t('同一件事被再次纠正的比例，越低越好')}</small>
            </span>
            <span className="st">{t('{share}%（{n} / {total}）', { share, n: corrections.repeated, total: corrections.total })}</span>
          </div>
        )}
        {kept === undefined ? null : <Way act="files" name={t('笔记文件')} note={t('可直接编辑')} value={showWords()} onPress={() => void showPlace(kept)} />}
      </Part>
    </Learning>
  );
}

/** A folder by its name; and the one it is in, when another here has the same name. */
function nameAmong(path: string, all: readonly string[]): string {
  const [parent = '', name = path] = shownPath(path).split(/[\\/]/).filter((part) => part !== '').slice(-2);
  return all.filter((one) => one.endsWith(name) && folderName(one) === name).length > 1 ? `${name} · ${parent}` : name;
}

/** Which project's notes are shown: the one in front, or another the person looks at. */
function Which({ project, projects, onChoose }: { readonly project: string; readonly projects: readonly string[]; readonly onChoose: (path: string) => void }) {
  const all = projects.includes(project) ? projects : [project, ...projects];
  if (all.length < 2) return <span title={shownPath(project)}>{projectName(project)}</span>;
  return <Choose small label={t('切换项目')} options={all.map((path) => ({ value: path, name: nameAmong(path, all) }))} value={project} onChange={onChoose} />;
}

/** The notes looked through: by words, and by what sort they are. */
function Find({ query, kind, many }: { readonly query: string; readonly kind: Kind; readonly many: number }) {
  return (
    <div className="mem-find">
      <FindField className="mem-words" label={t('搜索笔记')} value={query} onChange={(query) => place.set({ query })} field={{ placeholder: t('搜索 {n} 条笔记', { n: many }) }} />
      <Choose small label={t('种类|notes')} options={KINDS.map((value) => ({ value, name: nameOfKind(value) }))} value={kind} onChange={(to) => place.set({ kind: to as Kind })} />
    </div>
  );
}

const nameOf = (section: Section): string => ({ project: t('本项目'), self: t('协作约定'), person: t('用户信息'), retired: t('已停用|notes') })[section];
/** Where the notes of a place are used. */
const useOf = (section: Section): string => ({ project: t('仅用于此项目'), self: t('关于沟通和做事方式的笔记，用于所有项目'), person: t('背景和偏好，用于所有项目'), retired: t('不再提供给 Agent') })[section];

/** The notes of one place; or, looked for by words, those of every place, each under its name. `onGo`: what was written elsewhere, or of a new one, is gone on with. */
function Notes({ view, section, project, fresh, form, onGo }: { readonly view: NotesView; readonly section: Section; readonly project: string | undefined; readonly fresh: ReadonlySet<string>; readonly form: ReactNode; readonly onGo: (one: KeptNote, section: Section) => void }) {
  const many = [view.person, view.self, view.project].reduce((sum, one) => sum + (one?.entries.length ?? 0), 0);
  const gone = notes.use((state) => state.gone);
  const query = place.use((state) => state.query);
  const kind = place.use((state) => state.kind);
  const to = place.use((state) => state.to);
  const words = wordsOf(useDeferredValue(query));
  const all = query.trim() !== '' && words.length > 0;
  const found = (all ? PLACES : [section]).map((one) => {
    const rows = rowsOf(view[one]?.entries ?? [], gone.filter((each) => each.section === one));
    return { section: one, rows, shown: all || kind !== 'all' ? rows.filter((row) => keeps(row.entry, all ? words : [], kind)) : rows };
  });
  const some = found.filter((one) => one.shown.length > 0);
  const written = noteDrafts.use((now) => now.of);
  const stood = stoodIn(written, view, project);
  const [here, lost] = [
    new Map(some.map((one) => [one.section, new Map(stood.flatMap(({ about, entry, key, draft }) => (about === one.section && entry !== undefined && one.shown.some((row) => row.entry.line === entry.line) ? [[entry.line, { key, draft }]] : [])))])),
    all || kind !== 'all' ? [] : stood.filter((one) => one.about === section && one.entry === undefined),
  ];
  const open = new Set([...[...here.values()].flatMap((one) => [...one.values()].map(({ key }) => key)), ...lost.map(({ key }) => key), ...(form === null ? [] : [''])]);
  return (
    <div className="page-parts mem-page" data-place={all ? 'all' : section}>
      {form}
      <Unsaved kept={Object.entries(written).flatMap(([key, draft]) => (open.has(key) ? [] : [{ key, draft }]))} onGo={(one) => onGo(one, stood.find(({ key }) => key === one.key)?.about ?? one.draft.about)} />
      {view.failing === undefined ? null : <Failing failing={view.failing} file={keptIn(view)} />}
      {many > MANY || query !== '' || kind !== 'all' ? <Find query={query} kind={kind} many={many} /> : null}
      {lost.length === 0 ? null : <Lost stood={lost} onDone={() => seen('.mem-say')?.focus({ preventScroll: true })} />}
      {some.length > 0 ? (
        some.map(({ section: one, rows, shown }) => {
          const list = <NoteList key={view[one]?.path ?? one} section={one} name={nameOf(one)} rows={rows} shown={shown} words={all ? words : NO_WORDS} fresh={fresh} kept={here.get(one)} to={to} />;
          return all ? (
            <Part key={one} name={one === 'project' && view.project !== undefined ? view.project.name : nameOf(one)} count={shown.length}>
              {list}
            </Part>
          ) : (
            list
          );
        })
      ) : all || kind !== 'all' ? (
        <div className="page-none">
          <p>{t('没有匹配的笔记。')}</p>
          <button type="button" className="btn quiet small" onClick={() => place.set({ query: '', kind: 'all' })}>
            {t('清除条件')}
          </button>
        </div>
      ) : (
        <p className="part-none">{view.keep && section !== 'retired' ? t('暂无笔记。对话中的偏好、决定和纠正会自动记录在此。') : t('暂无笔记。')}</p>
      )}
    </div>
  );
}

const NO_WORDS: readonly string[] = [];

const seen = (selector: string): HTMLElement | null => document.querySelector<HTMLElement>(`.panel ${selector}`);

/** One of the column at the left: a place of the notes, or another part of the window. */
type At = Section | Exclude<MemoryPart, 'notes'>;
const isPlace = (at: At): at is Section => (PLACES as readonly string[]).includes(at);

/** The form of a new note, at the top of the notes, with the keys in it. */
function beginNote(): void {
  noteDrafts.set({ front: '' });
  place.set({ adding: true });
  seen('.sectioned-page')?.scrollTo({ top: 0 });
}

/** In the window's head: what the part in front can be given. What is changed or tidied by itself has nothing to add. */
export function MemoryHead() {
  const part = place.use((state) => state.part);
  const adding = place.use((state) => state.adding);
  const read = notes.use((state) => state.view !== undefined && state.view !== null);
  const told = growth.use((state) => state.view !== undefined && state.view !== null);
  if (!(part === 'notes' ? read : part === 'ways' && told)) return null;
  return (
    <span className="head-acts">
      {part === 'notes' ? <HeadAdd name={t('添加笔记')} act="add" on={adding} onPress={beginNote} /> : <HeadAdd name={t('添加要求')} act="add" on={adding} onPress={() => place.set({ adding: true })} />}
    </span>
  );
}

export function Memory() {
  const front = useStore(projectNow);
  const projects = useStore((state) => state.projects);
  const connected = useStore((state) => state.connected);
  const other = place.use((state) => state.project);
  const project = other !== undefined && other.beside === front ? other.path : front;
  useNotes(project, connected);
  useGrowth('view', connected);
  useEvolving('learning', connected);
  const view = notes.use((state) => state.view);
  const busy = notes.use((state) => state.busy);
  const trial = growth.use((state) => state.view?.trial !== undefined);
  const learning = evolve.use((state) => state.learning);
  const part = place.use((state) => state.part);
  const asked = place.use((state) => state.section);
  // Without a project there are no notes of one; nor does the page of those out of use stay once it is empty.
  const section: Section = (asked === 'project' && project === undefined) || (asked === 'retired' && view?.retired.entries.length === 0) ? (project === undefined ? 'self' : 'project') : asked;
  const looking = place.use((state) => state.query.trim() !== '') && part === 'notes';
  const tidied = place.use((state) => state.tidied) && part === 'keep';
  const wanted = place.use((state) => state.wanted);
  const adding = place.use((state) => state.adding);
  const fresh = useFresh(view, part === 'notes' && view !== undefined && view !== null);
  const [been, setBeen] = useState<ReadonlySet<Section>>(new Set());
  const page = useRef<HTMLDivElement>(null);
  // Closed, it opens at what stood there, not at what a night did.
  useEffect(() => () => place.set({ tidied: false, adding: false, to: undefined }), []);
  // Another page begins at its top; back from the last tidying, the focus is on what led there.
  const came = useRef(false);
  useLayoutEffect(() => {
    if (came.current && !tidied) seen('[data-act="tidied"]')?.focus();
    else page.current?.scrollTo({ top: 0 });
    came.current = tidied;
  }, [tidied, part, section]);
  useEffect(() => {
    if (part === 'notes' && !been.has(section)) setBeen(new Set([...been, section]));
  }, [part, section, been]);

  const there = view === undefined || view === null ? undefined : view;
  const show = (line: (one: HTMLElement) => boolean, otherwise?: string): void =>
    void requestAnimationFrame(() => {
      const row = [...document.querySelectorAll<HTMLElement>('.panel .mem-note')].find(line);
      const next = row?.querySelector<HTMLElement>('.mem-say') ?? (otherwise === undefined ? null : seen(otherwise));
      next?.focus({ preventScroll: true });
      next?.scrollIntoView({ block: 'nearest' });
    });
  // Asked for from elsewhere: the place it is in, and the keys on it.
  useEffect(() => {
    if (wanted === undefined || there === undefined || part !== 'notes') return;
    const at = PLACES.find((one) => there[one]?.entries.some((entry) => entry.text === wanted));
    const to = at === undefined ? undefined : there[at]!.entries.find((entry) => entry.text === wanted)!.line;
    place.set({ wanted: undefined, ...(at === undefined ? {} : { section: at, query: '', kind: 'all', to }) });
    if (to !== undefined) show((one) => one.dataset['line'] === to);
  }, [wanted, there, part]);

  const added = (kept?: { readonly about: NoteAbout; readonly text: string }): void => {
    place.set({ adding: false });
    // Seen where it was put.
    if (kept !== undefined) place.set({ section: kept.about });
    show((one) => kept !== undefined && one.dataset['line']?.includes(kept.text) === true, '[data-act="add"]');
  };
  const goOn = ({ key, draft }: KeptNote, at: Section): void => {
    const of = draft.about === 'project' ? draft.project : undefined;
    place.set({ query: '', kind: 'all', ...(of === undefined || of === project ? {} : { project: of === front ? undefined : { path: of, beside: front } }) });
    if (key === '') return beginNote();
    noteDrafts.set({ front: key });
    place.set({ section: at });
  };
  const undo = view?.tidy?.applied === true && !view.tidy.takenBack ? view.tidy.change : undefined;
  const called = (one: Section): string => (one === 'project' && project !== front ? t('项目|memory') : nameOf(one));
  const count = (one: Section): Pick<SectionOf<At>, 'count' | 'fresh'> => ({ count: there?.[one]?.entries.length, fresh: section !== one && !been.has(one) && there?.[one]?.entries.some((entry) => fresh.has(entry.line)) === true });
  const options: readonly SectionOf<At>[] = [
    ...PLACES.filter((one) => (one === 'project' ? project !== undefined : one !== 'retired' || (there?.retired.entries.length ?? 0) > 0)).map((one, at) => ({ value: one, name: called(one), ...count(one), ...(at === 0 ? { cap: t('Agent 笔记') } : {}) })),
    { value: 'grown', name: t('进化清单'), cap: t('自进化') },
    { value: 'ways', name: t('行为准则'), said: trial ? t('试行中|nav') : undefined },
    { value: 'keep', name: t('自行学习'), low: learning === undefined || learning === null ? [] : [learning.running !== undefined ? t('正在学习') : learning.on ? t('已开启|learning') : t('已关闭|learning')] },
  ];
  const names = { ways: t('行为准则'), grown: t('进化清单'), keep: tidied ? t('整理结果') : t('自行学习') } as const;

  return (
    <Sectioned
      label={t('记忆')}
      options={options}
      value={part !== 'notes' ? part : looking ? undefined : section}
      // The form of a new note stays with what is written in it, whichever place is looked at.
      onChange={(to) => place.set({ ...(isPlace(to) ? { part: 'notes' as const, section: to } : { part: to }), adding: adding && part === 'notes' && isPlace(to) && noteDrafts.get().of[''] !== undefined, query: '', tidied: false, wanted: undefined })}
      page={page}
      name={part !== 'notes' ? names[part] : looking ? t('搜索结果') : called(section)}
      beside={
        part !== 'notes' || looking ? null : (
          <>
            {section === 'project' && project !== undefined ? <Which project={project} projects={projects} onChoose={(path) => place.set({ project: path === front ? undefined : { path, beside: front } })} /> : null}
            <p>{useOf(section)}</p>
          </>
        )
      }
      back={tidied ? { name: t('自行学习'), run: () => place.set({ tidied: false }) } : undefined}
      side={
        tidied ? (
          undo === undefined ? null : (
            <button type="button" className="btn quiet small" data-act="tidy-back" disabled={busy !== undefined} onClick={() => void takeTidyBack(undo)}>
              {busy === 'tidy-back' ? t('正在撤销…') : t('撤销本次整理')}
            </button>
          )
        ) : part === 'keep' ? (
          <LearnKey />
        ) : null
      }
    >
      {part === 'ways' ? (
        <Ways adding={adding} onAdded={() => place.set({ adding: false })} />
      ) : part === 'grown' ? (
        <Evolved />
      ) : view === undefined ? (
        <div className="late">
          <Waiting />
        </div>
      ) : view === null ? (
        <Empty>{t('无法读取。')}</Empty>
      ) : tidied ? (
        <Tidied view={view} />
      ) : part === 'keep' ? (
        <Upkeep view={view} />
      ) : (
        <Notes
          view={view}
          section={section}
          project={project}
          fresh={fresh}
          onGo={goOn}
          form={
            adding ? (
              <NoteForm
                first={section === 'retired' ? 'person' : section}
                project={project}
                abouts={[...(view.project === undefined ? [] : [{ value: 'project' as const, name: t('项目|memory') }]), { value: 'self', name: t('协作约定') }, { value: 'person', name: t('用户信息') }]}
                onDone={added}
              />
            ) : null
          }
        />
      )}
    </Sectioned>
  );
}
