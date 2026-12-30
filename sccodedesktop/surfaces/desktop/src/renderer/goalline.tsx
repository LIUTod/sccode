/**
 * What stands under a goal being written in the input: how far it may go, a square for each turn it is given, the number
 * beside them, tokens and minutes; where the session asks for approval each time, whether this goal is worked on in 自动;
 * and, on a line of its own, the command that passes when it is reached. What it says is kept with the draft's mark
 * (`goaldraft.ts`); what the line has no room for gives way by the input's own rule (`inputroom.ts`).
 */

import { useState, type KeyboardEvent, type PointerEvent } from 'react';

import { Switch } from './controls.tsx';
import { budgetOf, isNone, MOST_SQUARES, partOf, type GoalDraft } from './goaldraft.ts';
import { goalIn } from './goalview.ts';
import { sentences, t } from './i18n.ts';
import { useInputRoom } from './inputroom.ts';
import { knownOf, useKnown, type Known } from './known.ts';
import { useShutIn } from './shutin.ts';

/** The session asks for approval each time, or did until the goal at work took it to 自动. */
const asksEachTime = (session: Known | undefined): boolean => {
  const goal = goalIn(session?.lines ?? []);
  return session?.mode === 'careful' || (goal?.state === 'active' && goal.before === 'careful');
};
/** What the goal as written is worked on in: 自动 where that was chosen for it, in a session that asks each time; of one not known yet the service looks itself (`session.ts`, `setGoal`). */
export const goalAuto = (id: string, draft: GoalDraft): boolean => {
  const its = knownOf(id);
  return draft.auto && (its === undefined || asksEachTime(its));
};

/** Its steps: the squares go, then the permission stands on a line of its own. */
const STEPS = 2;

/** A number as a person types one (`200,000`, `20 万`, `200k`), one up or down with the arrows. `part`: which of the budget's; `bare`: its unit says what it is; `wrong`: it cannot be read. */
function Limit({ part, name, bare, unit, value, wrong, onChange, onKeyDown }: { readonly part: 'turns' | 'tokens' | 'minutes'; readonly name: string; readonly bare?: boolean; readonly unit?: string; readonly value: string; readonly wrong: boolean; readonly onChange: (value: string) => void; readonly onKeyDown: (event: KeyboardEvent) => void }) {
  const step = (event: KeyboardEvent): void => {
    const by = event.key === 'ArrowUp' ? 1 : event.key === 'ArrowDown' ? -1 : 0;
    const now = isNone(value) ? 0 : partOf(part, value);
    if (by === 0 || now === undefined || now + by < 0 || event.shiftKey || event.altKey || event.metaKey || event.ctrlKey || event.nativeEvent.isComposing) return onKeyDown(event);
    event.preventDefault();
    onChange(String(now + by));
  };
  return (
    <label className="goal-limit">
      {bare === true ? null : <span>{name}</span>}
      <input type="text" aria-label={name} inputMode="numeric" autoComplete="off" spellCheck={false} placeholder="0" aria-invalid={wrong} value={value} onChange={(event) => onChange(event.target.value)} onKeyDown={step} />
      {isNone(value) ? <span className="goal-free">{t('不限')}</span> : unit === undefined ? null : <span>{unit}</span>}
    </label>
  );
}

/** A square for each turn, pressed or drawn along to; the number beside it says the same. */
function Squares({ count, onChange }: { readonly count: number; readonly onChange: (count: number) => void }) {
  const at = (event: PointerEvent<HTMLElement>): void => {
    const box = event.currentTarget.getBoundingClientRect();
    onChange(Math.min(MOST_SQUARES, Math.max(1, Math.ceil(((event.clientX - box.left) / box.width) * MOST_SQUARES))));
  };
  return (
    <span
      className="goal-squares"
      role="slider"
      tabIndex={0}
      aria-label={t('轮数')}
      aria-valuemin={1}
      aria-valuemax={MOST_SQUARES}
      aria-valuenow={Math.min(MOST_SQUARES, count)}
      aria-valuetext={count === 0 ? t('不限') : undefined}
      onPointerDown={(event) => {
        if (event.button !== 0) return;
        event.currentTarget.setPointerCapture(event.pointerId);
        at(event);
      }}
      onPointerMove={(event) => event.currentTarget.hasPointerCapture(event.pointerId) && at(event)}
      // The words keep the focus.
      onMouseDown={(event) => event.preventDefault()}
      onKeyDown={(event) => {
        const by = { ArrowRight: 1, ArrowUp: 1, ArrowLeft: -1, ArrowDown: -1 }[event.key];
        if (by === undefined && event.key !== 'Home' && event.key !== 'End') return;
        event.preventDefault();
        onChange(by === undefined ? (event.key === 'Home' ? 1 : MOST_SQUARES) : Math.min(MOST_SQUARES, Math.max(1, count + by)));
      }}
    >
      {Array.from({ length: MOST_SQUARES }, (_, n) => (
        <i key={n} className={n < count ? 'on' : undefined} />
      ))}
    </span>
  );
}

/** `onEnter`: the goal is set from here too. `onLeave`: Escape leaves one that is being changed. */
export function GoalLine({ session, draft, onChange, onEnter, onLeave }: { readonly session: string; readonly draft: GoalDraft; readonly onChange: (change: Partial<GoalDraft>) => void; readonly onEnter: () => void; readonly onLeave: (() => void) | undefined }) {
  const shutIn = useShutIn();
  const careful = useKnown(session, asksEachTime);
  const [line, setLine] = useState<HTMLElement | null>(null);
  const { budget, why, unread = [] } = budgetOf(draft);
  const state = why === 'number' ? t('上限为整数，0 为不限') : !careful ? undefined : draft.auto ? t('目标停止后恢复「默认」') : t('需要批准时暂停');
  useInputRoom(line, [draft.turns, draft.tokens, draft.minutes, state, careful].join('\n'), STEPS);
  const enter = (event: KeyboardEvent): void => {
    if (event.key !== 'Enter' || event.nativeEvent.isComposing) return;
    event.preventDefault();
    onEnter();
  };
  const leave = (event: KeyboardEvent): void => {
    if (event.key !== 'Escape' || onLeave === undefined || event.nativeEvent.isComposing) return;
    event.preventDefault();
    event.stopPropagation();
    onLeave();
  };
  const auto = draft.auto
    ? sentences(shutIn ? t('项目内的修改和命令直接执行；写入项目外、推送或发布等、无法撤销的操作仍请求批准。') : t('项目内的修改和命令直接执行；推送或发布等、无法撤销的操作仍请求批准。本机没有沙箱：命令可写入项目外。'), t('目标停止后恢复为「默认」。'))
    : t('当前权限为「默认」：修改文件、运行命令前需要批准，未批准时目标暂停在该处。');
  return (
    <>
      <div className="goal-line" ref={setLine} onKeyDown={leave}>
        <div className="goal-limits" role="group" aria-label={t('上限')} title={t('0 为不限。达到任意一项上限时停止；当前一轮结束后开始。token 含从缓存读取的部分。')}>
          <span className="goal-most">{t('最多')}</span>
          <Squares count={budget.turns ?? 0} onChange={(turns) => onChange({ turns: String(turns) })} />
          <Limit part="turns" name={t('轮数')} bare unit={t('轮|unit', { n: budget.turns ?? 0 })} value={draft.turns} wrong={unread.includes('turns')} onChange={(turns) => onChange({ turns })} onKeyDown={enter} />
          <Limit part="tokens" name={t('token')} value={draft.tokens} wrong={unread.includes('tokens')} onChange={(tokens) => onChange({ tokens })} onKeyDown={enter} />
          <Limit part="minutes" name={t('时间')} unit={t('分钟|unit', { n: budget.minutes ?? 0 })} value={draft.minutes} wrong={unread.includes('minutes')} onChange={(minutes) => onChange({ minutes })} onKeyDown={enter} />
        </div>
        {state === undefined ? null : (
          <div className="goal-alone" title={careful ? auto : undefined}>
            <span className={why === undefined ? undefined : 'wrong'} role={why === undefined ? undefined : 'status'}>{state}</span>
            {careful ? (
              <>
                <span aria-hidden="true">{t('自动')}</span>
                <Switch label={t('本目标使用「自动」')} on={draft.auto} onChange={(on) => onChange({ auto: on })} />
              </>
            ) : null}
          </div>
        )}
      </div>
      {/* Beside the line, not in it: what that has room for is seen by where its last part stands. */}
      <label className="goal-check" onKeyDown={leave}>
        <span>{t('完成检查')}</span>
        <input type="text" autoComplete="off" spellCheck={false} title={t('Agent 报告完成后，由 sccode 运行此命令；通过后目标才结束')} placeholder={t('可选：一条命令，运行通过才算完成')} value={draft.check ?? ''} onChange={(event) => onChange({ check: event.target.value })} onKeyDown={enter} />
      </label>
    </>
  );
}
