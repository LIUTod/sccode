/**
 * The person's ChatGPT plan: signing in to it in the browser, whose it is, and what is left of it. What is left is told
 * by another agent on this computer that is signed in for itself (`program`); without it the models work all the same.
 */

import { useEffect, useState } from 'react';

import type { PlanLimit, PlanModel, PlanView, QuotaRead } from '@sccode/session/protocol';

import { copyText } from '../copying.tsx';
import { t } from '../i18n.ts';
import { Icon } from '../icons.tsx';
import { live } from '../live.ts';
import { openPage } from '../saved.ts';
import { useEvery } from '../still.ts';
import { actions, onConnected, onNotice, useStore } from '../store.ts';
import { ago, soon } from '../when.ts';
import { Stands } from './parts.tsx';

export const PLAN_SERVICE = 'ChatGPT';
export const PLAN_AT = 'https://api.openai.com/v1';
const USAGE_PAGE = 'https://chatgpt.com/settings/usage';

export const plan = live<{ readonly view?: PlanView | undefined; /** The page to sign in on, while that goes on. */ readonly page?: string | undefined; readonly read?: QuotaRead | undefined; readonly reading?: boolean }>({});

const heard = (view: PlanView): void => plan.set({ view, ...(view.state === 'waiting' ? {} : { page: undefined }) });
// A service of earlier code, used until its turns end, knows nothing of it.
/** How the sign-in stands now: a question to the plan can end it without a word of it. */
export const askPlan = (): void => void actions.ask({ kind: 'plan' }).then((answer) => 'planNow' in answer && heard(answer.planNow));
onConnected(askPlan);
onNotice((notice) => {
  if (notice.notice === 'plan') heard(notice.plan);
});

export async function signInToPlan(): Promise<void> {
  const answer = await actions.ask({ kind: 'plan-sign-in', page: { title: 'sccode', done: t('登录完成，可以关闭此页面，回到 sccode。'), failed: t('登录未完成，回到 sccode 查看原因。') } });
  if (!('planPage' in answer)) return;
  plan.set({ page: answer.planPage });
  void openPage(answer.planPage);
}
const signOut = (): void => void actions.ask({ kind: 'plan-sign-out' });

async function readQuota(fresh = false): Promise<void> {
  if (plan.get().reading === true) return;
  plan.set({ reading: true });
  const answer = await actions.ask({ kind: 'plan-quota', ...(fresh ? { fresh: true } : {}) });
  plan.set({ reading: false, ...('planQuota' in answer ? { read: answer.planQuota } : {}) });
}

/** Any model of the plan is there. */
export const useOnPlan = (): boolean => useStore((state) => Object.values(state.settings?.models ?? {}).some((one) => one.plan !== undefined));

const AGAIN_MS = 15 * 60_000;
export interface Left {
  readonly limits: readonly (PlanLimit & { readonly name: string })[];
  readonly plan: string;
  readonly at: string;
  readonly resets: number;
  readonly program: string;
}
const nameOf = (minutes: number): string => (Math.abs(minutes - 300) <= 1 ? t('5 小时') : Math.abs(minutes - 10_080) <= 1 ? t('每周') : minutes >= 40_000 ? t('每月') : t('{n} 小时|for', { n: Math.round(minutes / 60) }));
const titled = (name: string | undefined): string => (name === undefined || name === '' ? '' : name[0]!.toUpperCase() + name.slice(1));

/** The other agent is signed in to another account: what is left there says nothing of this one. */
const another = (read: QuotaRead | undefined, view: PlanView | undefined): string | undefined => (read !== undefined && 'quota' in read && read.quota.email !== undefined && view?.email !== undefined && read.quota.email.toLowerCase() !== view.email.toLowerCase() ? read.quota.email : undefined);

/** What is left, asked for while `on`: at once, and every quarter of an hour. */
export function useLeft(on: boolean): Left | undefined {
  const tick = useEvery(AGAIN_MS);
  useEffect(() => {
    if (on) void readQuota();
  }, [on, tick]);
  const { read, view } = plan.use((now) => now);
  if (!on || view?.state !== 'in' || read === undefined || !('quota' in read) || read.quota.limits.length === 0 || another(read, view) !== undefined) return undefined;
  const { quota } = read;
  return { limits: quota.limits.map((one) => ({ ...one, name: nameOf(one.minutes) })), plan: titled(quota.plan), at: quota.at, resets: quota.resets ?? 0, program: read.program };
}
/** The nearest to its end. */
export const least = (left: Left | undefined): Left['limits'][number] | undefined => left?.limits.reduce((low, one) => (one.left < low.left ? one : low));
const tone = (left: number): string => (left <= 10 ? 'out' : left <= 20 ? 'low' : '');

export const Manage = () => (
  <button type="button" className="btn quiet small" data-act="plan-usage" title={USAGE_PAGE} onClick={() => void openPage(USAGE_PAGE)}>
    {t('管理用量')}
    <Icon name="external" />
  </button>
);
export const SignOut = () => (
  <button type="button" className="btn quiet small" data-act="plan-out" onClick={signOut}>
    {t('退出登录')}
  </button>
);

/** Under the plan's name in the settings: whose it is, and how the sign-in stands. */
export function PlanSaid() {
  const { view, read } = plan.use((now) => now);
  const name = read !== undefined && 'quota' in read && another(read, view) === undefined ? titled(read.quota.plan) : '';
  return (
    <div className="service-stands">
      {view?.email === undefined ? null : <span>{view.email}</span>}
      {view?.state === 'in' ? <Stands how="ok">{name === '' ? t('正在使用 ChatGPT 套餐') : t('正在使用 ChatGPT {plan} 套餐', { plan: name })}</Stands> : view?.state === 'waiting' ? <Stands how="busy">{t('等待在浏览器中完成登录')}</Stands> : <Stands how="bad">{view?.state === 'ended' ? t('登录已过期') : t('未登录')}</Stands>}
    </div>
  );
}
/** In the plan's block, when it cannot be asked: the way back. */
export function PlanAgain() {
  const { view } = plan.use((now) => now);
  if (view === undefined || view.state === 'in') return null;
  return (
    <>
    <p className="plan-quota plan-none">
      <span>{view.state === 'waiting' ? t('登录在 ChatGPT 的网页中完成，sccode 不接收密码。登录凭据只保存在本机。') : t('重新登录后继续使用，已添加的模型和设置不变。')}</span>
      <button type="button" className="link" data-act="plan-again" onClick={() => void signInToPlan()}>
        {view.state === 'waiting' ? t('重新打开浏览器') : t('重新登录')}
      </button>
    </p>
    <PlanWhy />
    </>
  );
}

/** At the head of the models: what is left of the plan, or what would bring it here. */
export function PlanQuota() {
  const on = useOnPlan();
  useEffect(() => void (on && askPlan()), [on]);
  const left = useLeft(on);
  const { read, view, reading } = plan.use((now) => now);
  if (!on || view?.state !== 'in') return null;
  const again = (words: string) => (
    <button type="button" className="link" data-act="plan-read" disabled={reading === true} onClick={() => void readQuota(true)}>
      {reading === true ? t('正在读取…') : words}
    </button>
  );
  if (left === undefined) {
    if (read === undefined) return <p className="plan-quota plan-none"><span>{t('正在读取…')}</span></p>;
    const { program } = read;
    const other = another(read, view);
    return (
      <p className="plan-quota plan-none">
        <span>
          {other !== undefined
            ? t('本机的 {program} 登录的是另一个账号（{email}），不显示剩余额度。', { program, email: other })
            : 'none' in read && read.none === 'no-program'
              ? t('本机未找到 {program}。安装并登录后，这里显示剩余额度。', { program: program === '' ? 'ChatGPT' : program })
              : 'none' in read && read.none === 'signed-out'
                ? t('本机的 {program} 未登录 ChatGPT 账号，无法显示剩余额度。', { program })
                : t('未能从本机的 {program} 读取剩余额度。', { program })}
        </span>
        {again(t('重新检测'))}
      </p>
    );
  }
  return (
    <section className="plan-quota" aria-label={t('ChatGPT 剩余额度')}>
      <header>
        <b>{`ChatGPT ${left.plan}`.trim()}</b>
        <span>{t('剩余额度')}</span>
        <span className="spacer" />
        <span>{t('{time}前更新', { time: ago(left.at) })}</span>
        {again(t('刷新'))}
      </header>
      <div className="plan-limits">
        {left.limits.map((one) => {
          const until = one.resetsAt === undefined ? undefined : soon(one.resetsAt);
          return (
            <div key={one.minutes} className={`plan-limit ${tone(one.left)}`}>
              <span>
                <span>{one.name}</span>
                <b>{t('剩余 {n}%', { n: one.left })}</b>
              </span>
              <i className="plan-bar">
                <i style={{ width: `${String(one.left)}%` }} />
              </i>
              <small>{until === undefined ? '' : `${t('{time} 重置', { time: until.at })} · ${until.left}`}</small>
            </div>
          );
        })}
      </div>
      <p>
        <span>{left.resets === 0 ? '' : t('还可重置用量 {n} 次', { n: left.resets })}</span>
        <span className="spacer" />
        <span>{t('来自本机的 {program}', { program: left.program })}</span>
      </p>
    </section>
  );
}
/** The same in one line, where a model is chosen. */
export function PlanLine() {
  const left = useLeft(useOnPlan());
  if (left === undefined) return null;
  return (
    <p className="plan-line">
      <span>{t('ChatGPT 剩余额度')}</span>
      {left.limits.map((one) => (
        <span key={one.minutes} className={tone(one.left)}>
          {one.name} <b>{one.left}%</b>
        </span>
      ))}
    </p>
  );
}
/** Why a question to the plan was refused: used up, and until when, as far as that is known; or signed out. */
export function usePlanTrouble(model: string, failure: string | undefined): string | undefined {
  const mine = useStore((state) => (failure === 'quota' || failure === 'key' || failure === 'forbidden') && state.settings?.models[model]?.plan !== undefined);
  const left = useLeft(mine && failure === 'quota');
  const ended = plan.use((now) => now.view?.state === 'ended');
  useEffect(() => void (mine && failure === 'key' && askPlan()), [mine, failure]);
  if (!mine) return undefined;
  if (failure === 'forbidden') return t('ChatGPT 账号无权使用 {model}。核对套餐和工作区的设置，或更换模型。');
  if (failure === 'key') return ended ? t('ChatGPT 登录已过期。在模型设置中重新登录后继续。') : t('ChatGPT 未接受当前登录。在模型设置中退出登录，然后重新登录。');
  const gone = left?.limits.find((one) => one.left === 0);
  return gone?.resetsAt === undefined ? t('ChatGPT 套餐的可用额度已用完。') : t('ChatGPT 套餐的{name}额度已用完，{time} 重置。', { name: gone.name, time: soon(gone.resetsAt).at });
}

/** What the account has for sccode; asked for when they are to be chosen from. */
export function usePlanModels(): { readonly models?: readonly PlanModel[]; readonly problem?: string; readonly again: () => void } {
  const [turn, setTurn] = useState(0);
  const [its, setIts] = useState<{ readonly models?: readonly PlanModel[]; readonly problem?: string }>({});
  useEffect(() => {
    let over = false;
    setIts({});
    void actions.ask({ kind: 'plan-models' }).then((answer) => !over && setIts('planModels' in answer ? { models: answer.planModels } : { problem: 'planRefused' in answer ? answer.planRefused.detail : answer.ok ? '' : answer.error }));
    return () => void (over = true);
  }, [turn]);
  return { ...its, again: () => setTurn(turn + 1) };
}

const WHY: Readonly<Record<string, () => string>> = {
  withheld: () => t('登录未获允许。需要在 ChatGPT 的页面中允许 sccode 使用套餐。'),
  unreachable: () => t('未能连接 ChatGPT。检查网络或代理后重试。'),
  slow: () => t('登录超时，浏览器中没有完成登录。'),
};
/** Why the last sign-in came to nothing, in the service's own words where it gave some. */
function PlanWhy() {
  const why = plan.use((now) => now.view?.why);
  return why === undefined ? null : <p className="set-problem" role="alert">{WHY[why.kind]?.() ?? t('登录未完成：{why}', { why: why.detail })}</p>;
}
/** Before it is signed in to, and while the browser has the sign-in. */
export function PlanSignIn() {
  const { view, page } = plan.use((now) => now);
  if (view?.state === 'waiting')
    return (
      <div className="plan-wait">
        <Stands how="busy">{t('等待在浏览器中完成登录')}</Stands>
        <p className="set-hint">{t('登录在 ChatGPT 的网页中完成，sccode 不接收密码。登录凭据只保存在本机。')}</p>
        <div className="set-acts start">
          <button type="button" className="btn quiet small" disabled={page === undefined} onClick={() => page !== undefined && void openPage(page)}>
            {t('重新打开浏览器')}
          </button>
          <button type="button" className="btn quiet small" disabled={page === undefined} onClick={() => page !== undefined && void copyText(page)}>
            {t('复制登录链接')}
          </button>
          <button type="button" className="btn quiet small" onClick={() => void actions.ask({ kind: 'plan-stop' })}>
            {t('取消')}
          </button>
        </div>
      </div>
    );
  return (
    <div className="services">
      <section className="sponsor plan-card" aria-label="ChatGPT">
        <span className="set-name">
          <span>{t('ChatGPT 套餐')}</span>
          <small>{view?.state === 'ended' ? t('登录已过期') : t('使用已有的 ChatGPT 套餐，不需要密钥')}</small>
        </span>
        <span className="sponsor-acts">
          <button type="button" className="btn primary" data-act="plan-in" onClick={() => void signInToPlan()}>
            {t('使用 ChatGPT 登录')}
          </button>
        </span>
      </section>
      <PlanWhy />
      <dl className="plan-facts">
        <div>
          <dt>{t('套餐')}</dt>
          <dd>{['Go', 'Plus', 'Pro', 'Business'].join(t('、'))}</dd>
        </div>
        <div>
          <dt>{t('额度')}</dt>
          <dd>{t('计入 ChatGPT 套餐，每周上限可在 ChatGPT 的用量页设置')}</dd>
        </div>
      </dl>
    </div>
  );
}
