/**
 * Less than an undo: one file put back as it was before its changes, or one stretch of it, the
 * conversation left where it stands. Done at once, with the way back beside what was done; asked first only when the
 * file holds something that is not of these turns. The line it leaves in the conversation, with the same way back.
 */

import { useMemo, useRef, useState, type ReactNode } from 'react';

import type { FileChange, TakeBack, TakenBack } from '@sccode/session/requests/changes';
import { replaced, type Stretch } from '@sccode/session/stretch';
import type { Transcript } from '@sccode/session/transcript';

import { namesIn } from './changed.ts';
import { Confirm } from './floating.tsx';
import { phrase, t } from './i18n.ts';
import { Icon } from './icons.tsx';
import { nameIn, takeBack, useSides, type Of, type Scope, type Sides } from './review.ts';
import { actions, type SessionState } from './store.ts';
import { turnsSaid } from './undoing.tsx';

/** Why the core left a file as it is, as it says it. */
const WHY: Readonly<Record<string, string>> = {
  'it is gone': phrase('文件已不存在'),
  'these lines were changed since': phrase('这一段之后又有修改'),
  'it was changed since': phrase('之后又有修改'),
  'it is not a file of the project': phrase('文件不在项目中'),
  'it is a link': phrase('文件是链接'),
  'it is not text': phrase('文件不是文本，或编码未知'),
  'it cannot be written again in its encoding as it is': phrase('文件的编码无法原样写回'),
  'its earlier contents are not kept any more': phrase('之前的内容已不再保留'),
  'a folder with other files in it is in its place': phrase('其位置现在是文件夹，其中有其他文件'),
  'a file is in the place of its folder': phrase('其所在文件夹的位置现在是一个文件'),
  'a link is in the place of its folder': phrase('其所在文件夹的位置现在是一个链接'),
  'a file whose name differs from it in case alone is in its place': phrase('其位置现在是仅大小写不同的同名文件'),
  'git keeps it through a filter': phrase('git 对该文件使用了过滤程序'),
  'git could not be asked for it': phrase('无法从 git 读取'),
  'a turn is running': phrase('会话正在运行'),
};
const whySaid = (why: string): string => (WHY[why] === undefined ? why : t(WHY[why]));
const notDone = (what: string, taken: TakenBack | string): void => actions.fail(what, whySaid(typeof taken === 'string' ? taken : (taken.why ?? '')));

/** Puts back again what was put back, by the lines of the record it is written on. */
async function again(session: string, lines: readonly number[]): Promise<void> {
  const taken = await takeBack(session, { again: lines });
  if (typeof taken === 'string' || taken.kept !== undefined) return notDone(t('未能恢复改动'), taken);
  actions.fail(t('未能恢复改动'), undefined);
  actions.done(t('已恢复改动'));
}

/** What can be taken back in the file in front. */
export interface TakingBack {
  /** The whole file, when it can be: at its head. */
  readonly file: ReactNode;
  /** Asked at its button first: what else the file holds. */
  readonly asked: ReactNode;
  /** One stretch, at its head. */
  readonly part: ((stretch: () => Stretch) => ReactNode) | undefined;
}

/**
 * `now`: the same file in the session as a whole, when only one turn of it is looked at. `turn`: that turn.
 * `onGone`: the file is as it was, and leaves the list. In a member's own session nothing is taken back here: its record is its lead's.
 */
export function useTakingBack(session: SessionState, file: FileChange, scope: Scope, sides: Sides | undefined, turn: number | undefined, now: FileChange | undefined, onGone: () => void): TakingBack {
  const [ask, setAsk] = useState<TakenBack | undefined>();
  const [doing, setDoing] = useState(false);
  const button = useRef<HTMLButtonElement>(null);

  // Looked at one turn, the file may have gone on since: a stretch that is not in it any more cannot be taken out.
  const later = turn !== undefined && now !== undefined && now.after !== file.after ? now : undefined;
  const { sides: standing } = useSides(session, later ?? file, 'session', later !== undefined);
  const text = later === undefined ? undefined : standing?.after?.text?.replaceAll('\r\n', '\n');
  const known = useMemo(() => new Map<string, boolean>(), [text]);
  const isThere = (stretch: Stretch): boolean => {
    if (text === undefined) return true;
    const key = `${String(stretch.at)}\n${stretch.now}\0${stretch.was}`;
    const had = known.get(key) ?? replaced(text, stretch) !== undefined;
    known.set(key, had);
    return had;
  };

  if (session.member !== undefined) return { file: null, asked: null, part: undefined };
  const { name } = namesIn(file.path);
  const busy = session.running ? t('会话正在运行，结束后可还原') : undefined;

  const send = async (what: TakeBack, done: string, failed: string): Promise<void> => {
    setDoing(true);
    const taken = await takeBack(session.id, what);
    setDoing(false);
    // Left as it is for what else it holds: said here, for the person to decide.
    if (typeof taken !== 'string' && 'to' in what && (taken.kept === 'changed' || taken.kept === 'gone')) return setAsk(taken);
    if (typeof taken === 'string' || taken.kept !== undefined) return notDone(failed, taken);
    setAsk(undefined);
    actions.fail(failed, undefined);
    const { line } = taken;
    if (line === undefined) return actions.done(t('文件已是修改前的内容'));
    if ('to' in what && turn === undefined) onGone();
    actions.done(done, { path: name, act: { label: t('恢复改动'), run: () => void again(session.id, [line]) } });
  };
  const whole = (force: boolean): void => void send({ path: file.path, ...(file.from === undefined ? {} : { from: file.from }), to: scope === 'head' ? 'head' : 'before', ...(turn === undefined ? {} : { turn }), ...(force ? { force } : {}) }, t('已还原'), t('未能还原文件'));

  // Changed only outside the turns: nothing of the session's to take back.
  const own = scope === 'head' || turn !== undefined || file.turns === undefined || file.turns.length > 0;
  const label = scope === 'head' ? t('还原此文件：放弃未提交的改动') : turn === undefined ? t('还原此文件：撤销本会话的改动') : t('还原此文件：撤销第 {n} 轮的改动', { n: turn });
  const twoSides = sides?.before?.text !== undefined && sides.after?.text !== undefined;
  return {
    file: own ? (
      <button ref={button} type="button" className="icon" aria-label={label} title={busy ?? label} aria-expanded={ask !== undefined} disabled={doing || session.running} onClick={() => whole(false)}>
        <Icon name="undo" />
      </button>
    ) : null,
    asked:
      ask === undefined || button.current === null ? null : (
        <Confirm at={button.current} title={t('还原此文件？')} text={holds(ask, scope)} yes={t('仍然还原')} onYes={() => whole(true)} onClose={() => setAsk(undefined)} />
      ),
    part: twoSides
      ? (stretch) => {
          const there = isThere(stretch());
          return (
            <button type="button" disabled={doing || session.running || !there} title={busy ?? (there ? t('只还原这一段，本文件的其他改动保留') : t('这一段已不在当前文件中'))} onClick={() => void send({ path: file.path, part: stretch() }, t('已撤销一段修改'), t('未能撤销这段修改'))}>
              <Icon name="undo" />
              <span>{t('撤销这段')}</span>
            </button>
          );
        }
      : undefined,
  };
}

/** What else the file holds, which would go with it. */
function holds(taken: TakenBack, scope: Scope): string {
  if (taken.kept === 'gone') return t('此文件已被删除，还原将重新创建。');
  if (scope === 'head') return t('此文件还包含本会话之外的改动，还原将一并放弃。');
  if (taken.turns === undefined) return t('此文件之后又被修改，还原将覆盖这些改动。');
  return taken.byHand === true ? t('{turns}和手动编辑也修改了此文件，还原将一并撤销。', { turns: turnsSaid(taken.turns) }) : t('{turns}也修改了此文件，还原将一并撤销。', { turns: turnsSaid(taken.turns) });
}

const FEW = 3;
/** Files put back between two turns, in the conversation where it happened; `last`: nothing came after it. */
export function RestoreNote({ session, restore, last }: { readonly session: Of; readonly restore: Transcript['restores'][number]; readonly last: boolean }) {
  const name = nameIn(session);
  const [all, setAll] = useState(false);
  const { files } = restore;
  const shown = all ? files : files.slice(0, FEW);
  return (
    <>
      <span className="restored">
        {t('已还原：')}
        {shown.map((file, at) => (
          <span key={file.path}>
            {at === 0 ? null : t('、')}
            <code>{name(file.path)}</code>
            {file.after === undefined ? t('（已删除）') : file.part ? t('（部分改动）') : null}
          </span>
        ))}
      </span>
      {files.length > shown.length ? (
        <button type="button" className="link" onClick={() => setAll(true)}>
          {t('还有 {n} 个', { n: files.length - shown.length })}
        </button>
      ) : null}
      {last ? (
        <button type="button" className="link" onClick={() => void again(session.id, restore.lines)}>
          <Icon name="undo" className="redo" />
          {t('恢复改动')}
        </button>
      ) : null}
    </>
  );
}
