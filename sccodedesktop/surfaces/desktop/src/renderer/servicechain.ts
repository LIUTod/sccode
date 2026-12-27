/** How an MCP server stands, at a glance: in the colour of its line, and in a few words. */

import type { ServiceView, ServiceWhy } from '@sccode/session/protocol';

import { stateWords } from './extendwords.ts';
import { phrase, t } from './i18n.ts';

/** `live`: something goes on with it now; `wait`: the person is asked for; `rest`: not started yet. */
export type Look = 'ok' | 'live' | 'bad' | 'wait' | 'off' | 'rest';

const LOOKS: Readonly<Record<ServiceView['state'], Look>> = { idle: 'rest', starting: 'live', connected: 'ok', ready: 'ok', failed: 'bad', 'sign-in': 'wait', 'signing-in': 'live', asks: 'wait', refused: 'off', off: 'off' };

export const isUp = ({ state }: Pick<ServiceView, 'state'>): boolean => state === 'connected' || state === 'ready';

export const lookOf = (service: ServiceView): Look => (service.covered === true ? 'off' : LOOKS[service.state]);

/** Why it is not there, in as few words as a row has room for. */
const SHORT: Readonly<Partial<Record<ServiceWhy['kind'], string>>> = {
  'no-command': phrase('找不到命令 {detail}'),
  'no-folder': phrase('工作目录不存在'),
  ended: phrase('进程已退出'),
  slow: phrase('启动超时'),
  starting: phrase('启动超时'),
  unreachable: phrase('无法连接'),
  status: phrase('地址返回 {detail}'),
  'not-mcp': phrase('不是 MCP 服务'),
  'too-long': phrase('消息过大'),
  'sign-in': phrase('需要登录'),
  variables: phrase('缺少环境变量'),
  settings: phrase('配置无法使用'),
  stopped: phrase('已停止'),
};
export const shortWhy = ({ kind, detail = '' }: ServiceWhy): string => t(SHORT[kind] ?? phrase('启动失败'), { detail });

/** One in a line of the list. */
export function shortLine(service: ServiceView): string {
  const { state, why, tools } = service;
  if (service.covered === true) return t('未使用：同名的个人服务优先');
  if (state === 'failed' && why !== undefined) return shortWhy(why);
  if (state === 'idle') return t('未启动');
  if (state === 'signing-in') return t('正在登录…');
  return isUp(service) ? `${stateWords(state)} · ${t('{n} 个工具', { n: tools?.length ?? 0 })}` : stateWords(state);
}
