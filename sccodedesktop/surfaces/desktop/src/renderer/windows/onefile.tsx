/**
 * One file of the project: its words, its picture, or why there is nothing to see; and changing it.
 * Changing begins with a double click, Enter, or the button, and ends with Escape; nothing else begins it. What was
 * changed is a draft (`filedrafts.ts`) until it is saved. When the file on the disk is another one by then, both are
 * shown and the person chooses; nothing is written over unseen.
 */

import { useDeferredValue, useEffect, useMemo, useRef, useState, type KeyboardEvent, type RefObject } from 'react';

import type { Edited } from '@sccode/session/requests/changes';

import { bridge } from '../bridge.ts';
import { ofTurns } from '../changed.ts';
import { isFind } from '../commands.ts';
import { Empty, Waiting } from '../controls.tsx';
import { Difference } from '../difference.tsx';
import { ended, fixedBy, stands, type Fixed, type Stands } from '../editing.ts';
import { copyText } from '../copying.tsx';
import { PathName, pictureOf, sizeOf } from '../filechange.tsx';
import { endWords, fileDraft, putFileDraft, saveFile, typed, useFileDraft, useWords } from '../filedrafts.ts';
import { Paper, type Hits, type PaperHandle } from '../filepaper.tsx';
import { moved } from '../find.ts';
import { t } from '../i18n.ts';
import { Icon } from '../icons.tsx';
import { useKept } from '../kept.ts';
import { OpenIn } from '../openin.tsx';
import { occurrences } from '../place.ts';
import { whyOf } from '../problems.ts';
import { cite, linesKey, useFile, type FileView, type Lines } from '../projectfiles.ts';
import type { Mark } from '../projecttree.ts';
import { actions, type SessionState } from '../store.ts';

const SAVE = bridge.platform === 'darwin' ? '⌘S' : 'Ctrl+S';
const isSave = (event: KeyboardEvent): boolean => (bridge.platform === 'darwin' ? event.metaKey && !event.ctrlKey : event.ctrlKey && !event.metaKey) && !event.shiftKey && !event.altKey && event.key.toLowerCase() === 's';
const isGone = (problem: string | undefined): boolean => problem !== undefined && /ENOENT|no such file|is not there/i.test(problem);

interface One {
  readonly session: SessionState;
  readonly path: string;
  readonly mark: Mark | undefined;
  readonly turns: readonly number[] | undefined;
  /** To the tree it covers. */
  readonly onBack: (() => void) | undefined;
}

export function OneFile({ session, path, mark, turns, onBack }: One) {
  const { project } = session;
  const { view, problem } = useFile(session, path);
  const [asked] = useKept<Lines | undefined>(linesKey(session.id), undefined);
  const draft = useFileDraft(project, path);
  const fixed = useMemo(() => (view === undefined ? undefined : fixedBy(view)), [view]);
  const state = useMemo((): Stands | undefined => (draft === undefined || view === undefined ? undefined : stands(draft, view)), [draft, view]);
  const gone = isGone(problem);
  const text = useWords(project, path, view);

  /** Where the changing began; undefined: it is only read. */
  const [editing, setEditing] = useState<readonly [number, number] | undefined>();
  // It ends, or the window goes: the field with it.
  useEffect(() => () => endWords(project, path), [project, path, editing === undefined]);
  const [busy, setBusy] = useState(false);
  /** Why the last saving did not go. */
  const [failed, setFailed] = useState<string | undefined>();
  const [saved, setSaved] = useState(false);
  /** The two versions are shown instead of the text; until the person says, only when they come to it from elsewhere. */
  const [comparing, setComparing] = useState<boolean | undefined>();
  const paper = useRef<PaperHandle>(null);
  const root = useRef<HTMLDivElement>(null);
  const find = useFind(text, paper);

  const clash = state?.is === 'moved' ? state : undefined;
  const compared = clash?.theirs !== undefined && (comparing ?? editing === undefined);
  useEffect(() => {
    if (state?.is === 'same') putFileDraft(project, path, undefined);
    else if (state?.is === 'kept' && state.draft !== draft) putFileDraft(project, path, state.draft);
  }, [state]);
  useEffect(() => {
    if (clash === undefined) setComparing(undefined);
  }, [clash === undefined]);
  // Back from the two versions: the caret is where it was.
  const shut = useRef(false);
  useEffect(() => {
    if (shut.current && !compared && editing !== undefined) paper.current?.focus();
    shut.current = compared;
  }, [compared]);

  const change = (next: string): void => {
    setFailed(undefined);
    setSaved(false);
    if (view !== undefined) typed(project, path, view, next);
    else if (draft !== undefined) putFileDraft(project, path, { ...draft, text: next });
  };
  const save = async (over?: string | null): Promise<void> => {
    if (busy || fileDraft(project, path) === undefined) return;
    setBusy(true);
    setFailed(undefined);
    const done = await saveFile(session.id, project, path, view, over);
    setBusy(false);
    setSaved(done.why === undefined);
    if (done.why === 'changed') setComparing(true);
    else if (done.why === 'letters' || done.why === 'refused') setFailed(whySaid(done, view));
  };
  /** The words become these by the person's own choice: in the field as if typed, so it can be undone there; elsewhere the message at the top can take it back. */
  const choose = (next: string): void => {
    if (editing !== undefined && paper.current !== null && !compared) paper.current.put(next);
    else change(next);
  };
  const drop = (): void => {
    const had = fileDraft(project, path);
    if (had === undefined) return;
    setFailed(undefined);
    putFileDraft(project, path, undefined);
    actions.done(t('已放弃修改'), { path, act: { label: t('恢复'), run: () => fileDraft(project, path) === undefined && putFileDraft(project, path, had) } });
  };
  const begin = fixed !== undefined || text === undefined || (gone && draft === undefined) ? undefined : (from: number, to: number): void => setEditing([from, to]);
  const leave = (): void => {
    setEditing(undefined);
    // After it is drawn as something to read again.
    requestAnimationFrame(() => root.current?.querySelector<HTMLElement>('.fs-text')?.focus({ preventScroll: true }));
  };

  const keys = (event: KeyboardEvent): void => {
    if (event.nativeEvent.isComposing) return;
    if (isSave(event)) {
      event.preventDefault();
      event.stopPropagation();
      void save();
    } else if (isFind(event.nativeEvent) && text !== undefined) {
      event.preventDefault();
      event.stopPropagation();
      const field = event.target instanceof HTMLTextAreaElement ? event.target : undefined;
      const words = field === undefined ? (window.getSelection()?.toString() ?? '') : field.value.slice(field.selectionStart, field.selectionEnd);
      find.begin(words.includes('\n') || words.length > 200 ? '' : words);
    }
  };

  const facts =
    view === undefined
      ? []
      : [
          ...(text === undefined ? [] : [t('{n} 行', { n: text === '' ? 0 : countLines(text) })]),
          sizeOf(view.bytes),
          ...(view.encoding === undefined ? [] : [view.encoding.toUpperCase()]),
          ...(turns === undefined || turns.length === 0 ? [] : [mark === 'new' ? t('第 {turns} 轮新建', { turns: ofTurns(turns.slice(0, 1), t('、')) }) : t('第 {turns} 轮修改', { turns: ofTurns(turns, t('、')) })]),
        ];
  return (
    <div className="fs-view" ref={root} onKeyDown={keys}>
      <div className="view-head">
        {onBack === undefined ? (
          <Icon name="doc" />
        ) : (
          <button type="button" className="icon" aria-label={t('返回文件列表')} title={t('返回文件列表')} onClick={onBack}>
            <Icon name="left" />
          </button>
        )}
        <span className="grow" title={path}>
          <PathName path={path} />
          {draft === undefined ? null : <i className="mod unsaved" role="img" aria-label={t('未保存')} title={t('未保存')} />}
          <span className="meta">{facts.join(' · ')}</span>
        </span>
        <span className="view-acts">
          {begin === undefined && editing === undefined ? null : editing === undefined ? (
            <button type="button" className="btn quiet small" data-act="edit" title={t('编辑（双击或 Enter）')} onClick={() => begin?.(0, 0)}>
              {t('编辑')}
            </button>
          ) : (
            <button type="button" className="btn quiet small" data-act="edit-end" title={t('结束编辑（Esc）')} onClick={leave}>
              {t('结束编辑')}
            </button>
          )}
          <button type="button" className="btn quiet small" title={t('在输入框中引用该文件')} onClick={() => cite(session.id, path)}>
            <span className="at">@</span>
            {t('引用')}
          </button>
          <OpenIn project={project} path={path} line={asked?.path === path ? asked.from : undefined} />
          <button type="button" className="btn quiet small" onClick={() => void copyText(path).then(() => actions.done(t('已复制路径')))}>
            {t('复制路径')}
          </button>
        </span>
      </div>
      <div className="fs-body view-body">
        {clash !== undefined || (gone && draft !== undefined) ? (
          <Clash
            gone={gone}
            state={clash}
            compared={compared}
            busy={busy}
            onCompare={() => setComparing(!compared)}
            onBoth={(both) => {
              // Begun from what the disk says now: saving goes over exactly that.
              if (clash?.theirs !== undefined && view?.hash !== undefined) putFileDraft(project, path, { ...draft!, was: view.hash, base: clash.theirs });
              setComparing(undefined);
              choose(both);
            }}
            onMine={() => void save(gone ? null : view?.hash)}
            onTheirs={drop}
          />
        ) : null}
        {compared && draft !== undefined ? (
          <div className="fs-compare" role="region" tabIndex={0} aria-label={t('磁盘上的版本与你的修改')}>
            <Difference before={ended(clash.theirs)} after={ended(draft.text)} path={path} />
          </div>
        ) : null}
        <div className="fs-words" hidden={compared}>
          {find.open && text !== undefined ? (
            <div className="fs-finder">
              <FindInFile find={find} />
            </div>
          ) : null}
          {problem !== undefined && draft === undefined ? (
            <p className="undo-note" role="alert">
              {gone ? t('该文件已不存在。') : t('无法读取该文件：{error}', { error: whyOf(problem).why ?? problem })}
            </p>
          ) : view === undefined && draft === undefined ? (
            <Waiting />
          ) : (
            <Words view={view} text={text} path={path} paper={paper} asked={asked?.path === path ? asked : undefined} base={draft?.base ?? text ?? ''} editing={editing} onBegin={begin} onText={change} onLeave={leave} hits={find.hits} />
          )}
        </div>
      </div>
      <div className="fs-foot view-foot">
        {failed === undefined ? null : (
          <p className="undo-note" role="alert">
            {failed}
          </p>
        )}
        {draft !== undefined ? (
          <div className="fs-save">
            <span className="grow">{t('有未保存的修改')}</span>
            <button type="button" className="btn quiet small" disabled={busy} onClick={() => (editing === undefined || compared ? drop() : choose(draft.base))}>
              {t('放弃修改')}
            </button>
            <button type="button" className="btn primary small" data-act="save" disabled={busy || clash !== undefined || gone} title={SAVE} onClick={() => void save()}>
              {t('保存')}
            </button>
          </div>
        ) : (
          <p className="muted small" role={saved ? 'status' : undefined}>
            {saved
              ? t('已保存。')
              : editing !== undefined
                ? t('{save} 保存，Tab 缩进，Esc 结束编辑。', { save: SAVE })
                : `${fixed === undefined || fixed.why === 'no-text' ? '' : whyFixed(fixed)}${t('密钥文件等受保护的文件不显示。名称后的点表示本会话修改过，绿色为新建，空心为文件夹中有改动，空心蓝点为未保存。')}`}
          </p>
        )}
      </div>
    </div>
  );
}

const countLines = (text: string): number => {
  let n = 1;
  for (let at = text.indexOf('\n'); at >= 0; at = text.indexOf('\n', at + 1)) n += 1;
  return n;
};
export const whyFixed = (fixed: Fixed): string =>
  fixed.why === 'encoding'
    ? t('该文件的编码无法原样写回，不能在此编辑。')
    : fixed.why === 'lines'
      ? t('该文件有 {n} 行，不能在此编辑。', { n: fixed.n.toLocaleString('en-US') })
      : fixed.why === 'line'
        ? t('该文件有一行长达 {n} 个字符，不能在此编辑。', { n: fixed.n.toLocaleString('en-US') })
        : '';
export const whySaid = ({ why, said = '' }: Edited, view: FileView | undefined): string =>
  why === 'letters' ? t('未保存：该文件的编码（{encoding}）不包含字符 {letters}', { encoding: (view?.encoding ?? 'utf-8').toUpperCase(), letters: said }) : t('未保存：{error}', { error: whyOf(said).why ?? said });

interface WordsProps extends Omit<Parameters<typeof Paper>[0], 'handle' | 'text'> {
  readonly view: FileView | undefined;
  readonly text: string | undefined;
  readonly paper: RefObject<PaperHandle | null>;
}
function Words({ view, text, paper, ...rest }: WordsProps) {
  if (view?.base64 !== undefined)
    return (
      <div className="fs-picture">
        <img src={pictureOf(view, rest.path)} alt={rest.path} />
      </div>
    );
  if (text === undefined) return <Empty>{view?.big === true ? t('文件过大（{size}），不显示内容。', { size: sizeOf(view.bytes) }) : t('二进制文件，不支持预览。')}</Empty>;
  if (text === '' && rest.editing === undefined) return <Empty>{t('空文件。')}</Empty>;
  return <Paper {...rest} text={text} handle={paper} />;
}

interface ClashProps {
  readonly gone: boolean;
  readonly state: Extract<Stands, { is: 'moved' }> | undefined;
  readonly compared: boolean;
  readonly busy: boolean;
  /** What is chosen is saved with it; else it is still to be. */
  readonly atOnce?: boolean;
  readonly onCompare: () => void;
  readonly onBoth: (both: string) => void;
  readonly onMine: () => void;
  readonly onTheirs: () => void;
}
/** The file on the disk is not the one the changes were begun from: what there is to choose. */
export function Clash({ gone, state, compared, busy, atOnce = false, onCompare, onBoth, onMine, onTheirs }: ClashProps) {
  const both = state?.both;
  return (
    <div className="fs-clash" role="alert">
      <p>{gone ? t('该文件已从磁盘上删除，你的修改尚未保存。') : state?.theirs === undefined ? t('该文件在磁盘上已不是可编辑的文本，你的修改尚未保存。') : compared ? t('该文件在磁盘上已被修改。− 为磁盘上的版本，+ 为你的修改。') : t('该文件在磁盘上已被修改，你的修改尚未保存。')}</p>
      <span className="fs-ways">
        {both === undefined ? null : (
          <button type="button" className="btn primary small" data-act="both" disabled={busy} title={atOnce ? t('两处修改没有重叠') : t('两处修改没有重叠，合并后仍需保存')} onClick={() => onBoth(both)}>
            {t('合并两边的修改')}
          </button>
        )}
        {!gone && state?.theirs === undefined ? null : (
          <button type="button" className={`btn small ${gone ? 'primary' : 'quiet'}`} data-act="mine" disabled={busy} onClick={onMine}>
            {gone ? t('重新创建') : t('用我的修改覆盖')}
          </button>
        )}
        <button type="button" className="btn quiet small" data-act="theirs" disabled={busy} onClick={onTheirs}>
          {gone ? t('放弃修改') : t('使用磁盘上的版本')}
        </button>
        {gone || state?.theirs === undefined ? null : (
          <button type="button" className="btn quiet small" data-act="compare" aria-pressed={compared} onClick={onCompare}>
            {compared ? t('返回编辑') : t('查看差异')}
          </button>
        )}
      </span>
    </div>
  );
}

interface Finding {
  readonly open: boolean;
  readonly words: string;
  /** How often it was asked for: again while it is open, its words are chosen. */
  readonly asked: number;
  readonly hits: Hits | undefined;
  begin(words: string): void;
  look(words: string): void;
  step(by: number): void;
  close(): void;
}
/** Finding words in the file: the hits follow the words looked for and the text; the first one is the next after where the person was. */
function useFind(text: string | undefined, paper: RefObject<PaperHandle | null>): Finding {
  const [looking, setLooking] = useState<{ readonly words: string; readonly asked: number } | undefined>();
  const [at, setAt] = useState(0);
  const from = useRef(0);
  const words = useDeferredValue(looking?.words ?? '');
  const all = useMemo(() => (text === undefined || words === '' ? [] : occurrences(text, [words])), [text, words]);
  useEffect(() => {
    if (looking === undefined || all.length === 0) return;
    const next = Math.max(0, all.findIndex(([begins]) => begins >= from.current));
    setAt(next);
    paper.current?.goTo(...all[next]!);
  }, [words, looking?.asked]);
  const place = Math.min(at, all.length - 1);
  const hits = useMemo(() => (all.length === 0 ? undefined : { all, at: place }), [all, place]);
  return {
    open: looking !== undefined,
    words: looking?.words ?? '',
    asked: looking?.asked ?? 0,
    hits,
    begin(chosen) {
      from.current = paper.current?.place() ?? 0;
      setLooking((now) => ({ words: chosen === '' ? (now?.words ?? '') : chosen, asked: (now?.asked ?? 0) + 1 }));
    },
    look: (next) => setLooking((now) => ({ words: next, asked: now?.asked ?? 0 })),
    step(by) {
      if (all.length === 0) return;
      const next = moved(place, by, all.length);
      setAt(next);
      from.current = all[next]![0];
      paper.current?.goTo(...all[next]!);
    },
    close() {
      setLooking(undefined);
      paper.current?.focus();
    },
  };
}

function FindInFile({ find }: { readonly find: Finding }) {
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    input.current?.focus();
    input.current?.select();
  }, [find.asked]);
  const { hits, words } = find;
  return (
    <div
      className="findbar"
      role="search"
      aria-label={t('在文件中查找')}
      onKeyDown={(event) => {
        if (event.nativeEvent.isComposing) return;
        if (event.key === 'Escape') {
          event.stopPropagation();
          event.preventDefault();
          find.close();
        } else if (event.target === input.current && (event.key === 'Enter' || event.key === 'ArrowDown' || event.key === 'ArrowUp')) {
          event.preventDefault();
          find.step(event.key === 'ArrowUp' || (event.key === 'Enter' && event.shiftKey) ? -1 : 1);
        }
      }}
    >
      <Icon name="search" />
      <input ref={input} type="text" value={words} aria-label={t('在文件中查找')} placeholder={t('在文件中查找')} spellCheck={false} onChange={(event) => find.look(event.target.value)} />
      <span className="cnt" role="status">
        {words === '' ? '' : hits === undefined ? t('无结果') : `${String(hits.at + 1)}/${String(hits.all.length)}`}
      </span>
      <button type="button" className="icon" aria-label={t('上一处')} title={t('上一处（Shift+Enter）')} disabled={hits === undefined} onClick={() => find.step(-1)}>
        <Icon name="up" />
      </button>
      <button type="button" className="icon" aria-label={t('下一处')} title={t('下一处（Enter）')} disabled={hits === undefined} onClick={() => find.step(1)}>
        <Icon name="down" />
      </button>
      <button type="button" className="icon" aria-label={t('关闭（Esc）')} title={t('关闭（Esc）')} onClick={find.close}>
        <Icon name="x" />
      </button>
    </div>
  );
}
