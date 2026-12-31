/**
 * What each kind of failure of the model service is, in the window's words, and the one thing that helps:
 * a sentence saying what happened and what to do, and the button that does it. The service's
 * own words go beneath. What no rule could tell is said as that, not guessed at.
 */

import { notWritten } from '@sccode/session/cutoff';

import { phrase, t } from './i18n.ts';
import type { FailureKind } from './work.ts';

export type Remedy = 'models' | 'model' | 'computer' | 'retry';

export interface FailureWords {
  readonly title: string;
  /** `{model}`: the model that was asked. */
  readonly what: string;
  readonly remedy: Remedy;
}

export const FAILURES: Readonly<Record<FailureKind, FailureWords>> = {
  key: { title: phrase('密钥无效'), what: phrase('模型服务拒绝了 {model} 的密钥。检查密钥是否正确、是否过期。'), remedy: 'models' },
  forbidden: { title: phrase('没有权限'), what: phrase('当前密钥或所在地区不能使用该模型。更换模型，或在服务商处开通。'), remedy: 'model' },
  quota: { title: phrase('额度已用完'), what: phrase('模型服务的余额或额度已用完。充值后重试，或更换模型。'), remedy: 'model' },
  model: { title: phrase('模型不存在'), what: phrase('模型服务没有该名称的模型，或当前密钥不能使用。检查模型名称。'), remedy: 'models' },
  address: { title: phrase('接口地址有误'), what: phrase('该地址没有模型接口。检查接口地址和协议。'), remedy: 'models' },
  'too-large': { title: phrase('发送的内容过大'), what: phrase('内容超出模型一次能接收的大小。更换上下文更大的模型后重试。'), remedy: 'model' },
  blocked: { title: phrase('内容被拦截'), what: phrase('模型服务的内容审核拦截了请求或回复。更换模型，或调整内容后重新发送。'), remedy: 'model' },
  rate: { title: phrase('请求过于频繁'), what: phrase('达到模型服务的频率上限。稍后重试。'), remedy: 'retry' },
  overloaded: { title: phrase('模型服务繁忙'), what: phrase('模型服务当前负载过高。稍后重试，或更换模型。'), remedy: 'model' },
  service: { title: phrase('模型服务出错'), what: phrase('模型服务未能完成回复。重试，或更换模型。'), remedy: 'model' },
  unreachable: { title: phrase('连接中断'), what: phrase('无法连接模型服务，或连接中途断开。检查网络后重试。'), remedy: 'retry' },
  certificate: { title: phrase('证书不受信任'), what: phrase('模型服务的证书未通过验证，常见于代理软件或公司网络。将其根证书加入系统信任，检查系统时间，然后重试。'), remedy: 'retry' },
  proxy: { title: phrase('代理不可用'), what: phrase('通过代理连接失败。检查代理程序是否在运行、是否需要密码。'), remedy: 'computer' },
  request: { title: phrase('请求被拒绝'), what: phrase('模型服务不接受该请求，常见于模型与接口不兼容。更换模型后重试。'), remedy: 'model' },
  other: { title: phrase('执行失败'), what: phrase('本轮因错误中止，原因见下方。'), remedy: 'retry' },
};

/** The system names a proxy of a kind that cannot be used, and going directly failed (`model/failures.ts`, `wordsOf`). */
const SOCKS: FailureWords = { ...FAILURES.proxy, what: phrase('系统设置的 SOCKS 代理暂不支持，直接连接失败。在代理软件中开启 HTTP 代理，并设为系统代理。') };
export const namesSocks = (said: string | undefined): boolean => said?.includes("the system's proxy is SOCKS") === true;
/** Not the model service's doing: the session's record could not be written (`home/store/records.ts`). The reason is said with it. */
const RECORD: FailureWords = { title: phrase('会话记录无法写入'), what: phrase('会话在此停止，之后的内容未保存。排除原因后重试。'), remedy: 'retry' };
export const failureWords = (kind: FailureKind | undefined, said: string | undefined): FailureWords => (kind === 'proxy' && namesSocks(said) ? SOCKS : notWritten(said) ? RECORD : FAILURES[kind ?? 'other']);

/** Since when it could not answer. One that is busy, or says a limit is reached, was reached all the same. */
export const sinceWords = (kind: FailureKind | undefined, time: string): string => (kind === 'overloaded' || kind === 'rate' ? t('自 {time} 起多次重试未成功。', { time }) : t('自 {time} 起未能连接。', { time }));

/** The context was nearly full, or the person asked for it (`asked`), and nothing was set aside: what a face says of it, and whether it is tried again. */
export const crowdedWords = ({ failure, asked }: { readonly failure?: FailureKind; readonly asked?: true }): string =>
  asked === true
    ? failure === undefined ? t('未能压缩上下文：模型没有写出摘要') : t('未能压缩上下文：{why}', { why: t(FAILURES[failure].title) })
    : failure === undefined ? t('上下文接近上限，模型没有写出摘要，稍后自动重试') : t('上下文接近上限，未能压缩（{why}），稍后自动重试', { why: t(FAILURES[failure].title) });

/**
 * A service's own words in one line: its status and its message, without the JSON they came in. Whole where it is not
 * that; the card and the title of the line hold them as they came.
 */
export function shortReason(reason: string): string {
  const flat = reason.replace(/\s+/g, ' ').trim();
  const from = flat.indexOf('{');
  if (from < 0) return flat;
  const message = /"message"\s*:\s*"((?:[^"\\]|\\.)+)"/.exec(flat.slice(from))?.[1];
  if (message === undefined) return flat;
  const before = flat.slice(0, from).replace(/[\s:·-]+$/, '');
  const words = message.replace(/\\(["\\/])/g, '$1').replace(/\\[nrt]/g, ' ');
  return before === '' ? words : `${before} ${words}`;
}
