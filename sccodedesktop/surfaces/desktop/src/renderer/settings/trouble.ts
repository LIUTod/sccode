/** Why a model service did not answer, in one sentence that says what to do (`session/connecting.ts` tells them apart). */

import type { Response } from '@sccode/session/protocol';

import { namesSocks } from '../failures.ts';
import { phrase, t } from '../i18n.ts';

export type Tried = Extract<Response, { tried: unknown }>['tried'];
export type Failed = Extract<Tried, { answered: false }>;

const SAID: Readonly<Record<Failed['why'], string>> = {
  key: phrase('密钥无效。在服务商的控制台核对后重新粘贴。'),
  forbidden: phrase('密钥有效，但无权使用 {model}。在服务商的控制台开通，或更换模型。'),
  credit: phrase('密钥有效，但账户余额或额度不足。在服务商处充值后重试。'),
  model: phrase('模型名称有误：服务中没有 {model}。核对名称，或从列表中选择。'),
  address: phrase('服务地址有误：{host} 有响应，但没有此接口。核对地址和接口格式。'),
  unreachable: phrase('网络不通：无法连接 {host}。检查网络，并核对地址。'),
  certificate: phrase('网络异常：{host} 的证书无法验证。检查系统时间，以及会替换证书的代理或安全软件。'),
  proxy: phrase('网络不通：代理未接受连接。检查系统或环境变量中的代理设置。'),
  timeout: phrase('网络或服务过慢：{host} 在 30 秒内没有响应。检查网络或代理后重试。'),
  limit: phrase('请求过于频繁，服务暂时拒绝。稍后重试。'),
  server: phrase('服务端出错。稍后重试。'),
  refused: phrase('服务拒绝了请求。核对接口格式和模型。'),
  other: phrase('连接失败。核对地址、密钥和模型。'),
};

/** The same of a plan signed in to: it has no key, no address of the person's, and nothing to be paid in. */
const OF_PLAN: Partial<Readonly<Record<Failed['why'], string>>> = {
  key: phrase('ChatGPT 未接受当前登录。重新登录后重试。'),
  forbidden: phrase('ChatGPT 账号无权使用 {model}。核对套餐和工作区的设置，或更换模型。'),
  credit: phrase('ChatGPT 套餐的可用额度已用完。'),
  refused: phrase('ChatGPT 拒绝了请求。更换模型后重试。'),
  other: phrase('ChatGPT 连接失败。稍后重试。'),
};

/** The host an address names, or the service's own when it has none. */
export function hostOf(baseUrl: string | undefined): string {
  try {
    return baseUrl === undefined ? t('服务') : new URL(baseUrl).host;
  } catch {
    return baseUrl ?? '';
  }
}

/** Known to have no network at all, that is what is wrong, whatever the address. */
const OFFLINE = phrase('本机未连接网络。连接网络后重新测试。');
/** No such name in the network: most likely a letter wrong in the address. */
const NO_HOST = phrase('服务地址有误：找不到 {host}。核对地址；地址无误时，检查网络或代理。');
/** The system names a proxy of a kind that cannot be used. */
const NO_SOCKS = phrase('网络不通：系统设置的 SOCKS 代理暂不支持，直接连接失败。在代理软件中开启 HTTP 代理，并设为系统代理。');
export const troubleOf = (failed: Failed, baseUrl: string | undefined, model: string, online: boolean = navigator.onLine, ofPlan = false): string => {
  const said = (ofPlan ? OF_PLAN[failed.why] : undefined) ?? (failed.why === 'proxy' && namesSocks(failed.detail) ? NO_SOCKS : failed.why !== 'unreachable' || /127\.0\.0\.1|localhost|\[::1\]/.test(baseUrl ?? '') ? SAID[failed.why] : !online ? OFFLINE : /ENOTFOUND/.test(failed.detail) ? NO_HOST : SAID.unreachable);
  return t(said, { host: hostOf(baseUrl), model });
};

/** The same in a few words, for a line of the connections, with the number the service answered with when it gave one. */
const BRIEFLY: Readonly<Record<Failed['why'], string>> = {
  key: phrase('密钥无效'),
  forbidden: phrase('密钥无权使用此模型'),
  credit: phrase('余额或额度不足'),
  model: phrase('服务中没有此模型'),
  address: phrase('地址没有对应的接口'),
  unreachable: phrase('无法连接'),
  certificate: phrase('证书无法验证'),
  proxy: phrase('代理未接受连接'),
  timeout: phrase('30 秒内没有响应'),
  limit: phrase('请求过于频繁'),
  server: phrase('服务端出错'),
  refused: phrase('服务拒绝了请求'),
  other: phrase('连接失败'),
};
const BRIEFLY_OF_PLAN: Partial<Readonly<Record<Failed['why'], string>>> = {
  key: phrase('登录未被接受'),
  forbidden: phrase('账号无权使用此模型'),
  credit: phrase('套餐额度已用完'),
};
export const codeIn = (detail: string): string | undefined => (/^\D{0,24}\b([45]\d\d)\b/.exec(detail) ?? /"(?:code|status)"\s*:\s*"?([45]\d\d)\b/.exec(detail))?.[1];
export function faultOf(failed: Failed, ofPlan = false): string {
  const code = codeIn(failed.detail);
  const what = t((ofPlan ? BRIEFLY_OF_PLAN[failed.why] : undefined) ?? BRIEFLY[failed.why]);
  return code === undefined ? what : t('{what}（{code}）', { what, code });
}

/** Which field to go back to, for a failure that one of them causes. */
export const fieldOf = (why: Failed['why']): 'key' | 'model' | 'address' | undefined => (why === 'key' || why === 'forbidden' ? 'key' : why === 'model' ? 'model' : why === 'address' || why === 'unreachable' ? 'address' : undefined);
