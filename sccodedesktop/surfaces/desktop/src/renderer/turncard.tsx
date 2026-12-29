/**
 * What a turn left behind, at its end in the conversation: how many files, their lines, the files — a
 * few, then a count — whoever changed them, the agent's hands or its commands. Finished ones (`finished.tsx`) come
 * first and open in their own program; a click on another opens its change, resting on it shows the first of that
 * beside. Folded, only its head stays. Pictures it made are seen before it (`wordpicture.tsx`). Pages the turn showed stand before it (`shownpages.tsx`).
 */

import { memo, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { createPortal } from 'react-dom';

import type { FileChange } from '@sccode/session/requests/changes';
import { addressIn } from '@sccode/session/words';

import { finishedIn, kindOf, type TurnThatChanged } from './changed.ts';
import { Counts, FileSides, Kind, Lines, PathName, Ratio } from './filechange.tsx';
import { FinishedRow, useSizes } from './finished.tsx';
import { t } from './i18n.ts';
import { Icon } from './icons.tsx';
import { useOpenMenu } from './openin.tsx';
import { causeOf } from './problems.ts';
import { lookAtUndo, nameIn, openChange, useSides, useTurnChanged, type Of } from './review.ts';
import { seePage, ShownPages } from './shownpages.tsx';
import type { ShownPage } from './shown.ts';
import { MadePictures } from './wordpicture.tsx';

/** How many files are listed before the rest are only counted; finished ones, what the turn was for, are shown further. */
const FEW = 4;
const FEW_FINISHED = 12;
/** Of the others, at least as many beside them. */
const FEW_BESIDE = 2;
/** More than this are not all listed in the conversation: the changes window holds them. */
const MOST = 40;
/** Cards folded, or listed whole, by the person: a tab brought back shows them so. */
const folded = new Set<string>();
const whole = new Set<string>();

/** How long the pointer rests on a file before its change shows, and how long it may be away on its way there. */
const REST_MS = 320;
const AWAY_MS = 140;

interface CardProps extends Of {
  readonly turn: number;
  /** The turn it carries on from: an undo of this one goes back there. */
  readonly after: number;
  readonly changed: TurnThatChanged;
  /** A conversation read, not one stood in (a member's): its turns are not undone here. */
  readonly still: boolean;
  /** The pages it showed: one that is a finished file of the turn is on that file's row, the others are listed before. */
  readonly shown: readonly ShownPage[];
  /** The pictures its answer shows already, a line each. */
  readonly pictured: string;
}

export const TurnCard = memo(function TurnCard({ id, project, turn, after, changed, still, shown, pictured }: CardProps) {
  const session: Of = { id, project };
  const key = `${id}:${String(turn)}`;
  const found = useTurnChanged(id, turn, changed.over);
  const [open, setOpen] = useState(!folded.has(key));
  const [all, setAll] = useState(whole.has(key));
  const [peek, setPeek] = useState<{ readonly file: FileChange; readonly row: DOMRect } | undefined>();
  const timer = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(timer.current), []);

  // Outside of this window as well: the one a row names.
  const ways = useOpenMenu(({ target }) => ((path) => (path === undefined ? undefined : { project, path }))((target as Element).closest<HTMLElement>('[data-file]')?.dataset['file']));

  const { files, docs, rest } = useMemo(() => {
    // Until the lines are counted, what the hands recorded stands there: the same rows, so little moves.
    const known: readonly FileChange[] = found?.files ?? changed.recorded.map((path) => ({ path, before: '', after: '' }));
    return { files: known, ...finishedIn(known, changed.made, project) };
  }, [found, changed, project]);
  const sizeNow = useSizes(project, docs);
  const pictures = useMemo(() => docs.flatMap(({ path, kind }) => (kind !== 'picture' || pictured.split('\n').includes(path.replaceAll('\\', '/')) ? [] : [path])), [docs, pictured]);

  // Changed, and changed back, within the turn: nothing to show.
  if (found?.count === 0 && docs.length === 0) return shown.length === 0 ? null : <ShownPages session={id} project={project} shown={shown} />;
  const name = nameIn(session);
  /** Files its changes show; the finished ones elsewhere are in no change, and no undo reaches them. */
  const inChanges = found?.count ?? files.length;
  const count = inChanges + docs.filter((doc) => doc.change === undefined).length;
  const firstDocs = all ? docs : docs.slice(0, FEW_FINISHED);
  const few = Math.max(FEW_BESIDE, FEW - docs.length);
  const listed = all ? rest : rest.slice(0, few);
  const hidden = count - Math.min(docs.length, FEW_FINISHED) - few;
  /** Only finished files, all of them new: made, not changed, and with no lines to count. */
  const onlyMade = count > 0 && docs.length === count && docs.every((doc) => doc.change === undefined || kindOf(doc.change) === 'new');
  const widest = Math.max(...listed.map((file) => String(file.added ?? 0).length), 1);
  const widestGone = Math.max(...listed.map((file) => String(file.removed ?? 0).length), 1);

  const soon = (what: () => void, ms: number): void => {
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(what, ms);
  };
  const over = (file: FileChange, row: HTMLElement): void => {
    if (found === undefined || found === null) return;
    // One open already: the next follows at once, as in a menu.
    soon(() => setPeek({ file, row: row.getBoundingClientRect() }), peek === undefined ? REST_MS : 40);
  };
  const away = (): void => soon(() => setPeek(undefined), AWAY_MS);
  const pageOf = (path: string): ShownPage | undefined => shown.find(({ url }) => url.startsWith('file:') && addressIn(url, project).replaceAll('\\', '/') === path.replaceAll('\\', '/'));
  const others = shown.filter((page) => !firstDocs.some((doc) => pageOf(doc.path) === page));
  const flip = (which: Set<string>, on: boolean): void => void (on ? which.add(key) : which.delete(key));

  const card = (
    <div className="changes-card" style={{ '--add': `${String(widest + 1)}ch`, '--del': `${String(widestGone + 1)}ch` } as CSSProperties}>
      <div className="cc-head">
        <button type="button" className="cc-toggle" aria-expanded={open} onClick={() => (flip(folded, open), setOpen(!open), setPeek(undefined))}>
          <Icon name="right" />
          <span>{count === 0 ? t('正在统计本轮的改动…') : onlyMade ? t('本轮生成了 {n} 个文件', { n: count }) : t('本轮修改了 {n} 个文件', { n: count })}</span>
        </button>
        {found === undefined || found === null || rest.length === 0 ? null : (
          <>
            <Counts added={found.added} removed={found.removed} />
            <Ratio added={found.added} removed={found.removed} />
          </>
        )}
        <span className="spacer" />
        {inChanges === 0 ? null : (
          <button type="button" className="link" onClick={() => openChange(id, turn)}>
            {t('查看全部')}
          </button>
        )}
        {still || inChanges === 0 ? null : (
          <button type="button" className="link quiet" title={t('还原本轮及之后修改的文件；先列出将还原的文件')} onClick={() => lookAtUndo(id, after)}>
            {t('回到这一轮之前')}
          </button>
        )}
      </div>
      {open && count > 0 ? (
        <ul className="cc-list" onClickCapture={ways.pressed} onContextMenu={ways.onContextMenu}>
          {firstDocs.map((doc) => {
            const page = pageOf(doc.path);
            return <FinishedRow key={doc.path} project={project} doc={doc} size={sizeNow(doc.path)} {...(doc.change === undefined ? {} : { onChange: () => openChange(id, turn, doc.change!.path) })} {...(page === undefined ? {} : { onPage: () => seePage(id, page) })} />;
          })}
          {listed.map((file) => (
            <li key={file.path}>
              <button
                type="button"
                className={`cc-row${kindOf(file) === 'gone' ? ' gone' : ''}${peek?.file.path === file.path ? ' over' : ''}`}
                {...(kindOf(file) === 'gone' ? {} : { 'data-file': name(file.path) })}
                title={file.from === undefined ? undefined : t('原路径：{path}', { path: name(file.from) })}
                onPointerEnter={(event) => event.pointerType === 'mouse' && over(file, event.currentTarget)}
                onPointerLeave={away}
                onFocus={(event) => event.currentTarget.matches(':focus-visible') && over(file, event.currentTarget)}
                onBlur={away}
                onKeyDown={(event) => {
                  if (event.key !== 'Escape' || peek === undefined) return;
                  event.stopPropagation();
                  setPeek(undefined);
                }}
                onClick={() => (window.clearTimeout(timer.current), setPeek(undefined), openChange(id, turn, file.path))}
              >
                <PathName path={name(file.path)} />
                {found === undefined || found === null ? null : (
                  <>
                    <Kind file={file} />
                    <Lines file={file} />
                  </>
                )}
              </button>
            </li>
          ))}
          {hidden > 0 ? (
            <li>
              <button type="button" className="cc-more" {...(count > MOST ? {} : { 'aria-expanded': all })} onClick={() => (count > MOST ? openChange(id, turn) : (flip(whole, !all), setAll(!all)))}>
                <Icon name="right" />
                <span>{all ? t('收起') : t('还有 {n} 个', { n: hidden })}</span>
              </button>
            </li>
          ) : null}
        </ul>
      ) : null}
      {found?.why === undefined || !open ? null : <p className="cc-why">{t('本轮没有项目快照：通过命令修改的文件未列出。')}</p>}
      {ways.menu}
      {peek === undefined ? null : <Peek key={peek.file.path} session={session} {...peek} name={name(peek.file.path)} onEnter={() => window.clearTimeout(timer.current)} onLeave={away} onClose={() => setPeek(undefined)} />}
    </div>
  );
  return (
    <>
      <MadePictures project={project} paths={pictures} />
      {others.length === 0 ? null : <ShownPages session={id} project={project} shown={others} />}
      {card}
    </>
  );
});

/** The first of a file's change, beside its row: under it when there is room, else over it. */
function Peek({ session, file, row, name, onEnter, onLeave, onClose }: { readonly session: Of; readonly file: FileChange; readonly row: DOMRect; readonly name: string; readonly onEnter: () => void; readonly onLeave: () => void; readonly onClose: () => void }) {
  const { sides, problem } = useSides(session, file, 'session');
  const box = useRef<HTMLDivElement>(null);
  const [place, setPlace] = useState<CSSProperties>({ visibility: 'hidden' });
  useLayoutEffect(() => {
    const element = box.current;
    if (element === null) return;
    const fit = (): void => {
      const { offsetHeight: height, offsetWidth: width } = element;
      const input = document.querySelector('.dock')?.getBoundingClientRect().top ?? innerHeight;
      const under = row.bottom + 6 + height <= input - 8;
      setPlace({ left: Math.max(12, Math.min(row.right - width, innerWidth - width - 12)), top: under ? row.bottom + 6 : Math.max(8, row.top - 6 - height), transformOrigin: under ? '80% 0' : '80% 100%' });
    };
    fit();
    // Its words come a moment later; it is placed again as tall as it is then.
    const watcher = new ResizeObserver(fit);
    watcher.observe(element);
    // The row it stands beside moves away: it goes.
    const chat = document.querySelector('.chat');
    chat?.addEventListener('scroll', onClose, { passive: true });
    return () => {
      watcher.disconnect();
      chat?.removeEventListener('scroll', onClose);
    };
  }, [row]);
  return createPortal(
    <div ref={box} className="peek" role="tooltip" style={place} onPointerEnter={onEnter} onPointerLeave={onLeave}>
      <div className="peek-head">
        <PathName path={name} />
        <Kind file={file} />
        <Lines file={file} />
      </div>
      {problem !== undefined ? <p className="muted small">{t('无法读取该文件的历史版本：{error}', { error: causeOf(problem) })}</p> : sides === undefined ? <p className="muted small late">{t('加载中…')}</p> : <FileSides sides={sides} file={file} compact style={{ maxHeight: 190 }} />}
      <p className="peek-foot">{t('点击后在「改动」中查看完整差异')}</p>
    </div>,
    document.body,
  );
}
