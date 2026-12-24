/** What came of something asked for in the settings: done, or why not. */

import type { Response } from '@sccode/session/protocol';

import { failure } from '../client.ts';
import { phrase, t } from '../i18n.ts';

/** Why the host did not keep a rule (`session/requests/settings.ts`). */
type Why = NonNullable<Extract<Response, { whyNot?: unknown }>['whyNot']>;
export const REFUSED: Readonly<Record<Why, string>> = {
  empty: phrase('内容不能为空'),
  chained: phrase('只能允许单条命令：不能包含 ; && | 或命令替换'),
  'not-absolute': phrase('填写完整路径，或点击「选择…」'),
  'not-there': phrase('此文件夹不存在'),
  home: phrase('sccode 的数据目录始终不可写，此规则不会生效'),
  'not-a-site': phrase('填写网站的域名，例如 docs.example.com'),
  same: phrase('已有相同的规则'),
};

/** Of a rule taken out or put back: why it was not; undefined when it was. */
export const ruleRefused = (answer: Response): string | undefined =>
  failure(answer) ?? ('whyNot' in answer && answer.whyNot !== undefined ? t(REFUSED[answer.whyNot]) : 'problem' in answer && typeof answer.problem === 'string' ? answer.problem : undefined);

/** Of notes and skills brought in: what came, or why nothing did. */
export function broughtIn(answer: Response): { readonly grown?: string; readonly problem?: string } {
  if (!('grown' in answer)) return { problem: failure(answer) ?? '' };
  const { notes, skills } = answer.grown;
  return { grown: notes + skills === 0 ? t('没有新的笔记或技能') : t('已导入 {notes} 条笔记、{skills} 个技能，并记入变更记录', { notes, skills }) };
}
