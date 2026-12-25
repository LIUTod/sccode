/**
 * Going back, looked at before it is done: what an undo does to each file, which files it leaves
 * and why, asked from the turns' window or from the person's own words to be said differently; and the line it leaves
 * in the conversation, with the way back.
 */

import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';

import type { PlannedFile, UndoPlan } from '@sccode/session/requests/changes';
import type { Transcript } from '@sccode/session/transcript';

import { bridge } from './bridge.ts';
import { ofTurns } from './changed.ts';
import { failure } from './client.ts';
import { readComments } from './comments.ts';
import { copiedWords, copyText, useCopied } from './copying.tsx';
import { PathName, sizeOf } from './filechange.tsx';
import { handElements, isCopy, sentAgain, type SentAlong } from './handed.ts';
import { folderNames } from './historyrows.ts';
import { phrase, t } from './i18n.ts';
import type { Mention } from './mention.ts';
import { Icon } from './icons.tsx';
import { draftOf, focusInput, giveBack, keepDraft, splitQuotes } from './inputs.ts';
import { picture } from './pictures.tsx';
import { commentsOf, lookAtUndo, nameIn, planOf, setComments, undo, type Of } from './review.ts';
import { handedName } from './requestnow.ts';
import { actions, getState } from './store.ts';
import { Tick } from './tick.tsx';
import { whatHappens } from './undoplan.ts';

const KEPT_WHY = { changed: phrase('之后又被修改'), gone: phrase('文件已不存在'), others: phrase('写入时本会话没有命令在运行'), unclear: phrase('无法确认是否由本会话新建'), asked: phrase('已选择保留'), refused: phrase('系统拒绝写入') } as const;

export const turnsSaid = (turns: readonly number[]): string => t('第 {turns} 轮', { turns: ofTurns(turns, t('、')) });

/** What will be done, in one line: turns taken back, turns brought back, or both. */
export const undoSaid = (plan: Pick<UndoPlan, 'turns' | 'returning'>): string =>
  [...(plan.turns.length > 0 ? [t('撤销{turns}', { turns: turnsSaid(plan.turns) })] : []), ...(plan.returning.length > 0 ? [t('恢复{turns}', { turns: turnsSaid(plan.returning) })] : [])].join(t('，'));

/** Where the conversation goes on from then. */
const goesOn = (to: number): string => (to === 0 ? t('对话回到开头') : t('对话回到第 {n} 轮之后继续', { n: to }));

function doneTo(file: PlannedFile, plan: UndoPlan): string {
  if (file.does === 'remove') return file.byCommand === true ? t('本轮期间新建，将删除') : t('新文件，将删除');
  if (file.does === 'recreate') return t('已删除，将重新创建');
  return plan.turns.length === 0 ? t('还原为第 {n} 轮之后的内容', { n: plan.to }) : t('还原为修改前的内容');
}

/** Why a file will be left as it is. */
function leftFor(file: PlannedFile): string {
  const turns = turnsSaid(file.turns);
  switch (file.kept) {
    case 'gone':
      return t('{turns}之后被删除，不作更改', { turns });
    case 'others':
      return t('{turns}期间写入，当时本会话没有命令在运行，保留当前内容', { turns });
    case 'unclear':
      return t('{turns}期间新建，无法确认是否由本会话的命令新建，保留文件', { turns });
    default:
      return t('{turns}写入之后又被修改，保留当前内容', { turns });
  }
}

/** One of the chosen, or no more. */
const toggled = (chosen: ReadonlySet<string>, one: string): ReadonlySet<string> => {
  const next = new Set(chosen);
  if (!next.delete(one)) next.add(one);
  return next;
};

type Still = NonNullable<UndoPlan['jobs']>[number];
const keyOf = (job: Still): string => `${job.session} ${job.job}`;

/** What at work is stopped before anything is taken back: the session's own turn, and its members. */
function StopsFirst({ plan }: { readonly plan: UndoPlan }) {
  return (
    <>
      {plan.running === true ? <p className="undo-note">{t('会话正在运行：将先停止，当前一轮一并撤销。')}</p> : null}
      {plan.members === undefined ? null : <p className="undo-note">{t('{n} 个成员正在运行：将先停止。', { n: plan.members })}</p>}
    </>
  );
}

/** The background commands that still run and may write again: each can be stopped before anything is put back. */
function StillOn({ jobs, stopping, disabled, onChange }: { readonly jobs: readonly Still[]; readonly stopping: ReadonlySet<string>; readonly disabled: boolean; readonly onChange: (stopping: ReadonlySet<string>) => void }) {
  return (
    <div className="group still-on">
      <span className="sub">{t('{n} 条后台命令仍在运行，可能再次修改文件', { n: jobs.length })}</span>
      <div className="stops">
        {jobs.map((job) => (
          <Tick key={keyOf(job)} on={stopping.has(keyOf(job))} disabled={disabled} onChange={() => onChange(toggled(stopping, keyOf(job)))}>
            <span>{t('撤销前停止')}</span>
            <code title={job.command}>{job.command.trim().split('\n')[0]}</code>
            {job.member === undefined ? null : <span className="why">{t('成员 {name}', { name: job.member })}</span>}
          </Tick>
        ))}
      </div>
    </div>
  );
}

/** How many files are listed before the rest are only counted. */
const FEW = 12;

function FileList<T>({ files, row }: { readonly files: readonly T[]; readonly row: (file: T) => ReactNode }) {
  const [all, setAll] = useState(false);
  return (
    <ul className="undo-files">
      {(all ? files : files.slice(0, FEW)).map(row)}
      {files.length > FEW && !all ? (
        <li>
          <button type="button" className="link" onClick={() => setAll(true)}>
            {t('还有 {n} 个', { n: files.length - FEW })}
          </button>
        </li>
      ) : null}
    </ul>
  );
}

/** The person's focus begins on the answer that changes nothing; still on the end of the line that is being moved, it stays there. */
function useFocusFirst<T extends HTMLElement>(): React.RefObject<T | null> {
  const ref = useRef<T>(null);
  useEffect(() => {
    if (document.activeElement?.closest('.turns-list') == null) ref.current?.focus({ preventScroll: true });
  }, []);
  return ref;
}

const closeOnEscape =
  (close: () => void) =>
  (event: KeyboardEvent): void => {
    if (event.key !== 'Escape') return;
    event.stopPropagation();
    close();
  };

const DOES = { restore: phrase('还原'), remove: phrase('删除'), recreate: phrase('重新创建') } as const;
/** What the person may want otherwise first, then what is taken away; the rest as they come. */
const placeOf = (file: PlannedFile): number => (file.kept !== undefined ? 0 : file.unsure === true ? 1 : file.does === 'remove' ? 2 : 3);

/** An undo worked out: how many files it touches, every one of them with what is done to it, and the two answers. */
export function UndoPreview({ session, plan, waiting, onCancel }: { readonly session: Of; readonly plan: UndoPlan; /** Another is being worked out: this one cannot be agreed to. */ readonly waiting: boolean; readonly onCancel: () => void }) {
  const [force, setForce] = useState<ReadonlySet<string>>(new Set());
  const [keep, setKeep] = useState<ReadonlySet<string>>(new Set());
  const [stopping, setStopping] = useState<ReadonlySet<string>>(new Set());
  const [state, setState] = useState<'asked' | 'doing' | { readonly problem: string }>('asked');
  const cancel = useFocusFirst<HTMLButtonElement>();
  const name = nameIn(session);
  const files = useMemo(() => [...plan.files].sort((a, b) => placeOf(a) - placeOf(b)), [plan]);
  const { back, deleted, left } = whatHappens(plan.files, force, keep);
  const doing = state === 'doing';
  const go = (): void => {
    setState('doing');
    void undo(session.id, plan.to, { force, keep, stop: (plan.jobs ?? []).filter((job) => stopping.has(keyOf(job))) }).then((problem) => problem !== undefined && setState({ problem }));
  };
  const rowOf = (file: PlannedFile): ReactNode => {
    const { path, kept, unsure } = file;
    const stays = kept === undefined ? keep.has(path) : !force.has(path);
    const why = kept !== undefined ? (stays ? leftFor(file) : doneTo(file, plan)) : unsure === true ? (stays ? t('保留当前内容') : t('{done}；无法确认是否由本会话的命令修改', { done: doneTo(file, plan) })) : undefined;
    return (
      <li key={path} className={why === undefined ? undefined : `kept${unsure === true ? ' unsure' : ''}`} title={why === undefined ? doneTo(file, plan) : undefined}>
        <PathName path={name(path)} />
        <span className="time">{turnsSaid(file.turns)}</span>
        <span className={`does${stays ? ' stays' : ''}`}>{stays ? t('保留') : t(DOES[file.does])}</span>
        {why === undefined ? null : (
          <>
            {kept === undefined ? (
              <button type="button" className="btn quiet small" aria-pressed={stays} disabled={doing} onClick={() => setKeep(toggled(keep, path))}>
                {t('保留')}
              </button>
            ) : (
              <button type="button" className="btn quiet small" aria-pressed={!stays} disabled={doing} title={t('选择「仍然还原」后，这些文件的当前内容将被覆盖或删除。')} onClick={() => setForce(toggled(force, path))}>
                {t('仍然还原')}
              </button>
            )}
            <span className="why">{why}</span>
          </>
        )}
      </li>
    );
  };
  return (
    <div className={`undo-preview${waiting ? ' waiting' : ''}`} role="group" aria-label={undoSaid(plan)} aria-busy={waiting} onKeyDown={closeOnEscape(onCancel)}>
      <div className="undo-goes">
        <StopsFirst plan={plan} />
        {plan.jobs === undefined ? null : <StillOn jobs={plan.jobs} stopping={stopping} disabled={doing} onChange={setStopping} />}
        {plan.files.length === 0 ? (
          <p>{t('没有需要还原的文件。')}</p>
        ) : (
          <div className="group">
            <p className="undo-sums" title={goesOn(plan.to)}>
              <b>{t('{n} 个文件', { n: plan.files.length })}</b>
              {back === 0 ? null : <span>{t('还原 {n}', { n: back })}</span>}
              {deleted === 0 ? null : <span>{t('删除 {n}', { n: deleted })}</span>}
              {left === 0 ? null : <span className="stays">{t('保留 {n}', { n: left })}</span>}
            </p>
            <FileList files={files} row={rowOf} />
          </div>
        )}
        {plan.tooBig === undefined ? null : (
          <div className="group">
            <span className="sub">{t('{n} 个文件过大，不在快照中，保持现状', { n: plan.tooBig.length })}</span>
            <FileList
              files={plan.tooBig}
              row={(file) => (
                <li key={file.path}>
                  <PathName path={name(file.path)} />
                  <span className="time">{sizeOf(file.bytes)}</span>
                </li>
              )}
            />
          </div>
        )}
        {plan.partial === undefined ? null : <p className="undo-note">{plan.partial.folders === undefined ? t('{turns}没有项目快照：通过命令修改的文件不会还原。', { turns: turnsSaid(plan.partial.turns) }) : t('{turns}没有 {names} 的快照：其中通过命令修改的文件不会还原。', { turns: turnsSaid(plan.partial.turns), names: [...folderNames(plan.partial.folders).values()].join(t('、')) })}</p>}
        {typeof state === 'object' ? (
          <p className="undo-note" role="alert">
            {t('未能撤销：{error}', { error: state.problem })}
          </p>
        ) : null}
      </div>
      <div className="row">
        <button ref={cancel} type="button" className="btn quiet small" onClick={onCancel}>
          {t('取消')}
        </button>
        <button type="button" className="btn primary small" disabled={doing || waiting} title={t('撤销的对话保留在记录中，可以恢复。')} onClick={go}>
          {doing ? <i className="spin" /> : null}
          {undoSaid(plan)}
        </button>
      </div>
    </div>
  );
}

/**
 * The person's own words, to be said differently: taken back into the input together with the turn they began and those
 * after it. What that does is said first, in a sheet out of the button.
 */
export function Rewrite({ session, after, text, pasted, sent, mentions }: { readonly session: Of; readonly after: number; readonly text: string; /** Long texts that went with the words. */ readonly pasted: readonly PastedText[]; readonly sent: SentAlong; readonly mentions: readonly Mention[] }) {
  const [open, setOpen] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  const close = (): void => {
    setOpen(false);
    button.current?.focus({ preventScroll: true });
  };
  return (
    <>
      <button ref={button} type="button" aria-haspopup="dialog" aria-expanded={open} title={t('撤销本轮，并将内容放回输入框')} onClick={() => setOpen(!open)}>
        <Icon name="rename" />
        {t('改写')}
      </button>
      {open ? <RewriteSheet session={session} after={after} text={text} pasted={pasted} sent={sent} mentions={mentions} onClose={close} /> : null}
    </>
  );
}

interface PastedText {
  readonly name: string;
  readonly text: string;
}
/** Whether the session still keeps that file, or one it has no copy of is still in its place. */
const there = async (session: string, path: string): Promise<boolean> => (isCopy(path) ? failure(await actions.ask({ kind: 'kept', session, path })) === undefined : (await bridge.call('side.look', path, false)) !== undefined);
/** Pictures, files and elements of pages go back into the input of a session; what is no longer kept is named. */
async function alongBack(to: string, session: string, sent: SentAlong): Promise<void> {
  const { items, missing } = await sentAgain(session, sent, { picture, there });
  if (items.length > 0) handElements(items, to);
  if (missing.length > 0) actions.fail(t('附件已不在磁盘上，未放回：{names}', { names: missing.join(t('、')) }), '');
}

/** A message put back in the input of a session, with what went with its words, beside what is there already; the tab in front may be another by then. */
export function backToInput(session: string, text: string, pasted: readonly PastedText[], mentions: readonly Mention[], after: number, from: string, sent: SentAlong): void {
  const said = readComments(text);
  if (said !== undefined) setComments(session, [...commentsOf(session), ...said.comments]);
  const { quotes, rest } = splitQuotes(said?.typed ?? text);
  const had = draftOf(session);
  keepDraft(session, { quotes: [...(had.quotes ?? []), ...quotes.map((quote) => ({ text: quote }))], pastes: [...(had.pastes ?? []), ...pasted.map(({ name, text }, at) => ({ key: `back-${String(after)}-${String(at)}`, text, ...(handedName(name) === undefined ? {} : { name }) }))], mentions: [...(had.mentions ?? []), ...mentions] });
  void alongBack(session, from, sent);
  if (rest === '') return getState().active === session ? focusInput() : undefined;
  // A paragraph of its own, after what is written there.
  const words = had.text.trim() === '' ? rest : `\n${rest}`;
  if (getState().active === session) return actions.putDraft(words);
  giveBack(session, words);
}

function RewriteSheet({ session, after, text, pasted, sent, mentions, onClose }: { readonly session: Of; readonly after: number; readonly text: string; readonly pasted: readonly PastedText[]; readonly sent: SentAlong; readonly mentions: readonly Mention[]; readonly onClose: () => void }) {
  const [plan, setPlan] = useState<UndoPlan | string | undefined>();
  const [problem, setProblem] = useState<string | undefined>();
  const [doing, setDoing] = useState(false);
  const [stopping, setStopping] = useState<ReadonlySet<string>>(new Set());
  const { how, take } = useCopied();
  const cancel = useFocusFirst<HTMLButtonElement>();
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    let here = true;
    void planOf(session.id, after).then((found) => here && setPlan(found));
    const outside = (event: PointerEvent): void => {
      if (box.current?.parentElement?.contains(event.target as Node) === false) onClose();
    };
    window.addEventListener('pointerdown', outside);
    return () => {
      here = false;
      window.removeEventListener('pointerdown', outside);
    };
  }, []);
  // The last message is at the end of the conversation: the sheet comes into view as it opens.
  useEffect(() => {
    box.current?.scrollIntoView({ block: 'nearest' });
  }, [plan]);
  const name = nameIn(session);
  const known = typeof plan === 'object' ? plan : undefined;
  const back = known?.files.filter((file) => file.kept === undefined) ?? [];
  const left = (known?.files.length ?? 0) - back.length + (known?.tooBig?.length ?? 0);
  const go = (): void => {
    setDoing(true);
    void undo(session.id, after, { stop: (known?.jobs ?? []).filter((job) => stopping.has(keyOf(job))) }).then((failed) => {
      if (failed !== undefined) {
        setDoing(false);
        return setProblem(failed);
      }
      backToInput(session.id, text, pasted, mentions, after, session.id, sent);
    });
  };
  return (
    <div ref={box} className="rewrite" role="dialog" aria-label={t('改写这条消息')} onKeyDown={closeOnEscape(onClose)}>
      <div className="pop-head">
        <span>{t('改写这条消息')}</span>
        {known === undefined ? null : <small>{t('将撤销{turns}', { turns: turnsSaid(known.turns) })}</small>}
      </div>
      {plan === undefined ? (
        <p className="muted">{t('正在核对文件…')}</p>
      ) : typeof plan === 'string' ? (
        <p className="undo-note">{t('未能核对将还原的文件：{error}', { error: plan })}</p>
      ) : back.length === 0 ? (
        <p>{t('内容放回输入框。没有需要还原的文件。')}</p>
      ) : (
        <>
          <p>{t('内容放回输入框。以下 {n} 个文件还原到第 {turn} 轮开始前：', { n: back.length, turn: Math.min(...plan.turns) })}</p>
          <FileList
            files={back}
            row={(file) => (
              <li key={file.path}>
                <PathName path={name(file.path)} />
                {file.unsure === true ? <span className="time">{t('无法确认由谁修改')}</span> : null}
              </li>
            )}
          />
        </>
      )}
      {left > 0 ? <p className="muted">{t('{n} 个文件保留当前内容，不还原。', { n: left })}</p> : null}
      {known === undefined ? null : <StopsFirst plan={known} />}
      {known?.jobs === undefined ? null : <StillOn jobs={known.jobs} stopping={stopping} disabled={doing} onChange={setStopping} />}
      {known?.partial === undefined ? null : <p className="undo-note">{t('{turns}没有项目快照：通过命令修改的文件不会还原。', { turns: turnsSaid(known.partial.turns) })}</p>}
      {problem === undefined ? null : (
        <p className="undo-note" role="alert">
          {t('未能撤销：{error}', { error: problem })}
        </p>
      )}
      <div className="row">
        <button type="button" className="btn quiet small" onClick={() => take(copyText(text).then((there) => (there && onClose(), there)))}>
          {copiedWords(how, t('仅复制文字'))}
        </button>
        <span className="spacer" />
        <button ref={cancel} type="button" className="btn quiet small" onClick={onClose}>
          {t('取消')}
        </button>
        <button type="button" className="btn primary small" disabled={doing || known === undefined} onClick={go}>
          {doing ? <i className="spin" /> : null}
          {t('撤销并改写')}
        </button>
      </div>
    </div>
  );
}

/** What an undo did, in the conversation where it happened; `last`: nothing came after it, so it can be taken back. */
export function UndoNote({ session, undo: done, last }: { readonly session: Of; readonly undo: Transcript['undos'][number]; readonly last: boolean }) {
  const name = nameIn(session);
  const [all, setAll] = useState(false);
  const files = done.restored.length;
  const returned = done.returned.length > 0 && done.left.length === 0;
  const kept = all ? done.kept : done.kept.slice(0, 3);
  return (
    <>
      <span>{returned ? t('已恢复{turns}和 {n} 个文件', { turns: turnsSaid(done.returned), n: files }) : t('已撤销{turns}，还原 {n} 个文件', { turns: turnsSaid(done.left), n: files })}</span>
      {last ? (
        <button type="button" className="link" onClick={() => lookAtUndo(session.id, done.from)}>
          <Icon name="undo" className="redo" />
          {returned ? t('撤销') : t('恢复')}
        </button>
      ) : null}
      {done.kept.length === 0 ? null : (
        <span className="undo-kept">
          {kept.map((file) => (
            <span key={file.path}>
              {t('未还原：')}
              <code>{name(file.path)}</code>
              {t('（{why}）', { why: t(KEPT_WHY[file.why]) })}
            </span>
          ))}
          {done.kept.length > kept.length ? (
            <button type="button" className="link" onClick={() => setAll(true)}>
              {t('还有 {n} 个', { n: done.kept.length - kept.length })}
            </button>
          ) : null}
        </span>
      )}
    </>
  );
}
