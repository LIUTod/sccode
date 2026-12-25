/**
 * What changed: the session from its first moment to now, one of its turns, or what git says is
 * not committed; the files, and the difference of the one in front. In a small window one under the other; where there
 * is room the files stand beside, and old and new side by side. Comments written on lines gather for the next words.
 *
 * Keys, with the window in front: N and P go from change to change (and on to the next file), ] and [ from file to
 * file, C comments on the change gone to. A stretch, or the whole file, can be put back as it was (`takingback.tsx`).
 *
 * What is not committed can be committed here: files and parts of them are ticked, the words written, the branch
 * pushed (`committing.tsx`).
 */

import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';

import type { Changed, FileChange } from '@sccode/session/requests/changes';

import { ChangedFiles, type Ticks } from '../changedfiles.tsx';
import { kindOf, namesIn, ofTurns, turnsThatChanged } from '../changed.ts';
import { choiceOf, chosenOf, partOf, toggled, togglePart, type Choice, type HeadFile } from '../chosen.ts';
import { Choose } from '../choose.tsx';
import type { Comment } from '../comments.ts';
import { BranchRow, CommitBox, ofBranch, RequestApart, Tick } from '../committing.tsx';
import { Empty, Segmented, Waiting } from '../controls.tsx';
import { copyText } from '../copying.tsx';
import type { ChangePlace, DifferenceHandle, Parts, Range } from '../difference.tsx';
import { Counts, FileSides, Kind, PathName } from '../filechange.tsx';
import { t } from '../i18n.ts';
import { Icon, type IconName } from '../icons.tsx';
import { useKept } from '../kept.ts';
import { NoteBox, NoteKept } from '../notes.tsx';
import { OpenIn } from '../openin.tsx';
import { Merging } from '../pulling.tsx';
import { change, mark, useRepository } from '../repository.ts';
import { closeAll, useRequest } from '../requests.ts';
import { commentsOf, nameIn, setComments, setLooks, setView, useComments, useHead, useLooks, useSides, useTurnChanged, useView, useWhole, useWidth, type Scope, type Sides, type View } from '../review.ts';
import { transcriptOf } from '../steady.ts';
import { actions, useStore, type SessionState } from '../store.ts';
import { Settling } from '../settling.tsx';
import { useTakingBack } from '../takingback.tsx';

/** From this width the files stand beside the difference; from the next, old and new do too. */
const WIDE = 720;
const SIDES = 640;

export function Changes({ session }: { readonly session: SessionState }) {
  const view = useView(session.id);
  const [box, width] = useWidth();
  const wide = width >= WIDE;
  const name = useMemo(() => nameIn(session), [session.id, session.project]);

  const whole = useWhole(session, view.scope === 'session');
  const head = useHead(session);
  const turns = turnsThatChanged(session.lines, session.running);
  const conversation = transcriptOf(session.lines).turns;
  const shown = conversation.filter((turn) => turns.get(turn.n)?.over === true);
  // One gone since it was chosen (undone): the whole again.
  const turn = view.scope === 'session' && shown.some((one) => one.n === view.turn) ? view.turn : undefined;
  const one = useTurnChanged(session.id, turn ?? 0, turn !== undefined);

  const changed: Changed | null | undefined = view.scope === 'head' ? head.value : turn === undefined ? whole.value : one;
  const problem = view.scope === 'head' ? head.problem : turn === undefined ? whole.problem : one === null ? t('没有这一轮的记录') : undefined;
  const files = changed?.files ?? [];
  const wanted = view.path === undefined ? undefined : files.find((file) => name(file.path) === name(view.path!));
  const file = wanted ?? files.find((each) => each.turns?.length !== 0) ?? files[0];
  const look = (next: Partial<View>): void => setView(session.id, { ...view, line: undefined, ...next });

  const comments = useComments(session.id);
  const noted = useMemo(() => {
    const counts = new Map<string, number>();
    for (const comment of comments) counts.set(comment.path, (counts.get(comment.path) ?? 0) + 1);
    return counts;
  }, [comments]);
  const looks = useLooks();

  // What the next commit takes (`chosen.ts`). A merge under way is committed whole or not at all.
  const { repository, marks, doing, request, beside } = useRepository(session, view.scope === 'head');
  const waiting = view.scope === 'head' ? (head.value?.files ?? []) : [];
  const staged = repository ?? { staged: [], partly: [] };
  const merging = repository?.doing !== undefined;
  const chosen = useMemo(() => (repository === undefined || repository === null ? [] : chosenOf(waiting, merging ? {} : marks, merging ? { staged: [], partly: [] } : staged)), [waiting, marks, repository]);
  const byPath = useMemo(() => new Map(waiting.map((each) => [each.path, each])), [waiting]);
  const taken = (paths: readonly string[]): Choice => {
    const choices = new Set(paths.flatMap((path) => (byPath.has(path) ? [merging ? 'all' : choiceOf(byPath.get(path)!, marks, staged)] : [])));
    return choices.size === 1 ? [...choices][0]! : choices.size === 0 ? 'none' : 'part';
  };
  const ticks: Ticks | undefined = view.scope !== 'head' || repository === undefined || repository === null ? undefined : { of: taken, toggle: (paths) => mark(session.project, (now) => toggled(paths.flatMap((path) => byPath.get(path) ?? []), now, staged)), disabled: merging || doing === 'commit' };
  // The request to merge stands where the difference does, where there is room: until a file is gone to, or the window closed.
  const standing = useRequest(session.project, ofBranch(repository))?.request;
  const apart = wide && view.scope === 'head' && beside === true && (request !== undefined || standing !== undefined);
  useEffect(() => () => change(session.project, { beside: undefined }), [session.project, view.path, view.line]);
  const all = beside === true && request === undefined;
  useEffect(() => (all ? closeAll : undefined), [all, session.project]);
  const busy = useStore((state) => Object.values(state.sessions).some((one) => one.running && one.project === session.project));

  if (conversation.length === 0 && head.value === null) return <Empty>{t('本会话暂无文件改动。')}</Empty>;
  const scope = (
    <Segmented<Scope>
      label={t('范围')}
      options={[
        { value: 'session', name: t('本会话') },
        { value: 'head', name: t('未提交（git）') },
      ]}
      value={view.scope}
      onChange={(next) => look({ scope: next, turn: undefined })}
    />
  );
  const asked = (n: number): string => {
    const words = conversation.find((each) => each.n === n)?.items.find((item) => item.kind === 'words' && item.who !== 'agent');
    return words?.kind === 'words' ? words.parts.flatMap((part) => (part.type === 'text' ? [part.text] : [])).join(' ').replace(/\s+/g, ' ').slice(0, 60) : '';
  };
  const byTurn =
    view.scope === 'head' || shown.length < 2 ? null : (
      <Choose small label={t('按轮筛选')} options={[{ value: '', name: t('全部轮次') }, ...shown.map((each) => ({ value: String(each.n), name: t('第 {n} 轮', { n: each.n }), note: asked(each.n) }))]} value={turn === undefined ? '' : String(turn)} onChange={(value) => look({ turn: value === '' ? undefined : Number(value) })} />
    );
  const sum = changed === undefined || changed === null ? null : <Sum changed={changed} />;
  const list = file === undefined ? null : <ChangedFiles files={files} name={name} picked={apart ? '' : file.path} onPick={(next) => (change(session.project, { beside: undefined }), look({ path: next.path }))} wide={wide} tree={looks.tree} noted={noted} ticks={ticks} />;
  const every = ticks === undefined || waiting.length === 0 ? null : (
    <>
      <Tick choice={taken([...byPath.keys()])} disabled={ticks.disabled} label={t('提交全部文件')} onToggle={() => ticks.toggle([...byPath.keys()])} />
      <span className="sub">{t('已选 {n} / {all}', { n: chosen.length, all: waiting.length })}</span>
    </>
  );
  const arrange = files.length < 2 ? null : <Tool icon={looks.tree ? 'list' : 'tree'} label={looks.tree ? t('按列表排列') : t('按文件夹排列')} onClick={() => setLooks({ tree: !looks.tree })} />;
  const notes = (
    <>
      {changed?.why === undefined ? null : <p className="undo-note">{t('没有项目快照：通过命令修改的文件未列出。')}</p>}
      {view.scope === 'head' && head.value?.unlisted === true ? <p className="undo-note">{t('文件过多：未跟踪的文件未列出。')}</p> : null}
      {changed === undefined || changed === null || changed.count <= changed.files.length ? null : <p className="muted small">{t('仅列出前 {n} 个文件。', { n: changed.files.length })}</p>}
    </>
  );
  const nothing: ReactNode =
    problem !== undefined ? (
      <p className="undo-note" role="alert">
        {t('无法读取改动：{error}', { error: problem })}
      </p>
    ) : view.scope === 'head' && changed === null ? (
      <Empty>{t('此项目不是 git 仓库。')}</Empty>
    ) : view.scope === 'session' && conversation.length === 0 ? (
      <Empty>{t('本会话暂无文件改动。')}</Empty>
    ) : changed === undefined ? (
      <Waiting />
    ) : (
      <Empty>{view.scope === 'head' ? t('没有未提交的改动。') : t('本会话暂无文件改动。')}</Empty>
    );
  const step = (by: 1 | -1): FileChange | undefined => files[files.indexOf(file!) + by];
  const difference =
    file === undefined ? null : (
      <FileInFront
        key={`${view.scope}\n${name(file.path)}`}
        session={session}
        file={file}
        scope={view.scope}
        parting={ticks === undefined || ticks.disabled ? undefined : { file: byPath.get(file.path), marks, staged }}
        turn={turn}
        now={turn === undefined ? undefined : whole.value?.files.find((each) => each.path === file.path)}
        name={name}
        wide={wide}
        room={wide ? width - 288 : width}
        line={wanted === undefined ? undefined : view.line}
        onStep={(by) => {
          const next = step(by);
          if (next !== undefined) look({ path: next.path });
          return next !== undefined;
        }}
      />
    );
  const git =
    view.scope !== 'head' || head.value === undefined || head.value === null ? null : (
      <div className="git-part">
        <Merging project={session.project} />
        <CommitBox project={session.project} files={chosen} of={waiting.length} busy={busy} />
        <BranchRow project={session.project} apart={wide} />
      </div>
    );

  if (!wide)
    return (
      <div className="review" ref={box}>
        <div className="scope-row">
          {scope}
          {byTurn}
        </div>
        {file === undefined ? (
          <>
            {nothing}
            {git}
          </>
        ) : (
          <>
            <div className="group">
              <div className={`files-sum${every === null ? '' : ' with-tick'}`}>
                {every}
                {every === null ? null : <span className="spacer" />}
                {sum}
                {every === null ? <span className="spacer" /> : null}
                {arrange}
              </div>
              {list}
              {notes}
            </div>
            {git}
            {difference}
          </>
        )}
      </div>
    );
  return (
    <div className="review wide" ref={box}>
      <div className="scope-bar">
        {scope}
        {byTurn}
        <span className="spacer" />
        {sum}
      </div>
      <div className="review-cols">
        <nav className="files-col" aria-label={t('改动的文件')}>
          <div className={`files-sum${every === null ? '' : ' with-tick'}`}>
            {every ?? <span className="sub">{view.scope === 'head' ? t('未提交') : turn === undefined ? t('全部轮次') : t('第 {n} 轮', { n: turn })}</span>}
            <span className="spacer" />
            {arrange}
          </div>
          {list}
          {notes}
          {git}
          <p className="muted small files-foot">{t('点击行号添加意见，拖动可选多行。意见随下一条消息发送。')}</p>
        </nav>
        {apart ? <RequestApart project={session.project} /> : file === undefined ? <div className="diff-col">{nothing}</div> : difference}
      </div>
    </div>
  );
}

const Sum = ({ changed }: { readonly changed: Changed }) => (
  <span className="sum">
    {t('{n} 个文件', { n: changed.count })} <Counts added={changed.added} removed={changed.removed} />
  </span>
);

function Tool({ icon, label, onClick, on, disabled }: { readonly icon: IconName; readonly label: string; readonly onClick: () => void; readonly on?: boolean; readonly disabled?: boolean }) {
  return (
    <button type="button" className={`icon${on === true ? ' on' : ''}`} aria-label={label} title={label} onClick={onClick} disabled={disabled} {...(on === undefined ? {} : { 'aria-pressed': on })}>
      <Icon name={icon} />
    </button>
  );
}

interface InFront {
  readonly session: SessionState;
  readonly file: FileChange;
  readonly scope: Scope;
  /** What the next commit takes of it, part by part; undefined: not chosen here. */
  readonly parting: { readonly file: HeadFile | undefined; readonly marks: Parameters<typeof partOf>[2]; readonly staged: Parameters<typeof partOf>[3] } | undefined;
  /** Only this turn's change of it. */
  readonly turn: number | undefined;
  /** The file in the session as a whole, when one turn is looked at. */
  readonly now: FileChange | undefined;
  readonly name: (path: string) => string;
  readonly wide: boolean;
  /** The width the difference has. */
  readonly room: number;
  readonly line: View['line'];
  /** On to the next file, or the one before; false: there is none. */
  readonly onStep: (by: 1 | -1) => boolean;
}

/** Which end of a file to begin at, when it was reached by going from change to change. */
let arriving: 'first' | 'last' | undefined;

function FileInFront({ session, file, scope, parting, turn, now, name, wide, room, line, onStep }: InFront) {
  const { sides, problem } = useSides(session, file, scope);
  const looks = useLooks();
  const back = useTakingBack(session, file, scope, sides, turn, now, () => void (onStep(1) || onStep(-1)));
  const handle = useRef<DifferenceHandle>(null);
  const box = useRef<HTMLDivElement>(null);
  const [place, setPlace] = useState<ChangePlace | undefined>();
  // Half written, it is there again when the file is, with its words (`notes.tsx`).
  const noteOf = `note:${session.id}:${scope}${String(turn ?? '')}:${file.path}`;
  const [writing, setWriting] = useKept<(Range & { readonly of?: Comment }) | undefined>(noteOf, undefined);
  const comments = useComments(session.id);
  const path = name(file.path);
  const text = sides !== undefined && [sides.before, sides.after].every((side) => side === undefined || side.text !== undefined) && (sides.before ?? sides.after) !== undefined;
  const beside = room >= SIDES;
  const layout = beside ? looks.layout : 'column';

  const go = (by: 1 | -1): void => {
    if (handle.current?.step(by) === true) return;
    arriving = by === 1 ? 'first' : 'last';
    if (!onStep(by)) arriving = undefined;
  };
  // Reached from the file before it: at its first change.
  useEffect(() => {
    if (sides === undefined || arriving === undefined) return;
    const end = arriving;
    arriving = undefined;
    requestAnimationFrame(() => handle.current?.edge(end));
  }, [sides === undefined]);
  // A line asked for (a comment's, in the conversation).
  useEffect(() => {
    if (sides !== undefined && line !== undefined) requestAnimationFrame(() => handle.current?.line(line.side, line.at));
  }, [sides === undefined, line]);

  // Keys go to the window in front, wherever in it the focus is, but never to a field being typed in.
  const keys = useRef<(event: globalThis.KeyboardEvent) => void>(() => {});
  keys.current = (event) => {
    const { target } = event;
    if (!(target instanceof Element) || event.altKey || event.ctrlKey || event.metaKey || target.closest('textarea, input, [role="listbox"]') !== null || target.closest('.review') === null) return;
    const did = event.key === 'n' || event.key === 'N' ? go(1) : event.key === 'p' || event.key === 'P' ? go(-1) : event.key === ']' ? onStep(1) : event.key === '[' ? onStep(-1) : event.key === 'c' || event.key === 'C' ? noteHere() : null;
    if (did !== null) event.preventDefault();
  };
  useEffect(() => {
    const listen = (event: globalThis.KeyboardEvent): void => keys.current(event);
    window.addEventListener('keydown', listen);
    return () => window.removeEventListener('keydown', listen);
  }, []);
  // Opened from the conversation, or gone on to from the file before: the keys are here from the first.
  useEffect(() => {
    const at = document.activeElement;
    if (at === null || at === document.body || at.closest('.changes-card, .notes-sent, .chip.comments') !== null) box.current?.focus({ preventScroll: true });
  }, []);
  const noteHere = (): void => {
    const range = handle.current?.current();
    if (range !== undefined) setWriting(range);
  };

  const linesOf = (range: Range, from: Sides): string => {
    const side = range.side === 'old' ? from.before : from.after;
    return (side?.text ?? '').split(/\r?\n/).slice(range.from - 1, range.to).join('\n');
  };
  const keep = (words: string): void => {
    if (writing === undefined || sides === undefined) return;
    const { of, ...range } = writing;
    const next: Comment = { path, side: range.side, from: range.from, to: range.to, code: linesOf(range, sides), words };
    const now = commentsOf(session.id);
    // The one it changes may have been sent or removed meanwhile.
    setComments(session.id, of === undefined || !now.includes(of) ? [...now, next] : now.map((comment) => (comment === of ? next : comment)));
    setWriting(undefined);
    box.current?.focus({ preventScroll: true });
  };
  const keeping = useRef(keep);
  keeping.current = keep;
  const under = useMemo(() => {
    const places = new Map<string, ReactNode>();
    const add = (key: string, node: ReactNode): void => void places.set(key, places.has(key) ? <>{places.get(key)}{node}</> : node);
    for (const [at, comment] of comments.entries())
      if (comment.path === path && comment !== writing?.of) add(`${comment.side}:${String(comment.to)}`, <NoteKept key={at} comment={comment} onChange={() => setWriting({ side: comment.side, from: comment.from, to: comment.to, of: comment })} onRemove={() => setComments(session.id, commentsOf(session.id).filter((one) => one !== comment))} />);
    if (writing !== undefined) add(`${writing.side}:${String(writing.to)}`, <NoteBox key={`${writing.side}${String(writing.from)}-${String(writing.to)}`} name={noteOf} at={writing} words={writing.of?.words ?? ''} onKeep={(words) => keeping.current(words)} onLeave={() => (setWriting(undefined), box.current?.focus({ preventScroll: true }))} />);
    return places;
  }, [comments, path, writing]);
  const pick = useCallback((range: Range) => setWriting(range), []);

  // A file with both sides as text can be committed in parts; a new or a deleted one is one part.
  const parts = parting?.file !== undefined && sides?.before?.text !== undefined && sides.after?.text !== undefined ? { ...parting, file: parting.file } : undefined;
  const partTick = ({ its, all }: Parts): ReactNode =>
    parts === undefined ? null : (
      <span className="part-tick">
        <Tick choice={partOf(parts.file, its, parts.marks, parts.staged)} label={t('提交这一段')} onToggle={() => mark(session.project, (now) => togglePart(parts.file, its, all, now, parts.staged))} />
      </span>
    );

  const head = (
    <div className="file-head">
      <PathName path={path} />
      <Kind file={file} />
      {file.turns !== undefined && file.turns.length > 0 && wide ? <span className="time">{t('第 {turns} 轮', { turns: ofTurns(file.turns, t('、')) })}</span> : null}
      {text ? (
        <span className="stepper">
          <Tool icon="up" label={t('上一处改动（P）')} onClick={() => go(-1)} />
          <span className="time">{place === undefined || place.of === 0 ? '' : place.at < 0 ? t('{n} 处|changes', { n: place.of }) : `${String(place.at + 1)} / ${String(place.of)}`}</span>
          <Tool icon="down" label={t('下一处改动（N）')} onClick={() => go(1)} />
        </span>
      ) : null}
      {text && beside ? <Tool icon="sides" on={looks.layout === 'sides'} label={t('左右对比')} onClick={() => setLooks({ layout: looks.layout === 'sides' ? 'column' : 'sides' })} /> : null}
      {text && layout === 'column' ? <Tool icon="wrap" on={looks.wrap} label={t('自动换行')} onClick={() => setLooks({ wrap: !looks.wrap })} /> : null}
      {back.file}
      {kindOf(file) === 'gone' ? null : <OpenIn project={session.project} path={path} line={() => handle.current?.here()} compact />}
      <Tool icon="copy" label={t('复制路径')} onClick={() => void copyText(path).then(() => actions.done(t('已复制路径')))} />
    </div>
  );
  const body =
    problem !== undefined ? (
      <p className="undo-note" role="alert">
        {t('无法读取该文件的历史版本：{error}', { error: problem })}
      </p>
    ) : sides === undefined ? (
      <Waiting />
    ) : (
      <FileSides
        sides={sides}
        file={file}
        layout={layout}
        wrap={looks.wrap}
        handle={handle}
        onPlace={setPlace}
        picked={writing}
        onPick={pick}
        under={under}
        // Looked at one turn, or in a member's work, the file in front is not the one there is now.
        settle={turn !== undefined || session.member !== undefined ? undefined : (conflict) => <Settling session={session} path={path} conflict={conflict} />}
        actions={(stretch, range, its) => (
          <>
            {partTick(its)}
            {back.part?.(stretch)}
            <button type="button" aria-label={t('对这一段添加意见')} title={t('对这一段添加意见（C）')} onClick={() => setWriting(range)}>
              <Icon name="comment" />
              {t('添加意见')}
            </button>
          </>
        )}
      />
    );
  const escape = (event: KeyboardEvent): void => {
    if (event.key !== 'Escape' || writing === undefined) return;
    event.stopPropagation();
    setWriting(undefined);
  };
  return (
    <div className={wide ? 'diff-col' : 'diff-under'} ref={box} tabIndex={-1} onKeyDown={escape} role="region" aria-label={t('{path} 的差异', { path: namesIn(path).name })}>
      {head}
      {back.asked}
      {body}
    </div>
  );
}
