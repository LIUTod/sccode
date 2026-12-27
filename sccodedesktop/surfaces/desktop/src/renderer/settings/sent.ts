/** Which content a setting sends to a model, and whose service that model is: the one line under its name. */

import type { SettingsView } from '@sccode/session/protocol';

import { phrase, t } from '../i18n.ts';
import { whereOf } from './whose.ts';

/** What each one gives the model: `session/reflect.ts`, `meant.ts`, `grow.ts`; the background model also names sessions and drafts messages. */
const WHAT = {
  keep: phrase('会话中的消息、每条回复的开头、打开过的文件名和已有的 Agent 笔记'),
  lookBack: phrase('首条消息，以及以前会话的消息开头和文件名'),
  grow: phrase('工作方式、Agent 笔记中的更正和决定，以及已恢复原样的改动'),
  backgroundModel: phrase('会话内容、全部 Agent 笔记和待起草说明的改动'),
} as const;
export type Sends = keyof typeof WHAT;

/** Undefined while no model is set up. `on`: whether it is switched on now. */
export function sentBy(what: Sends, settings: SettingsView | undefined, on: boolean): string | undefined {
  if (settings === undefined || settings.problem !== undefined) return undefined;
  // A new way of working is drafted by the default model, the rest by the one for the background.
  const name = what === 'grow' ? settings.default : (settings.background ?? settings.default);
  const connection = settings.models[name];
  if (connection === undefined) return undefined;
  const words = { to: t('{name}（{service}）', { name, service: whereOf(connection) }), what: t(WHAT[what]) };
  return on ? t('发送给 {to}：{what}', words) : t('开启后发送给 {to}：{what}', words);
}
