/**
 * Why something could not be done, in the window's words. The host, the system and the main process answer in English
 * with the cause as they have it; the ones a person meets are known here by their shape, and the words as they came
 * stay beside them, to be read and copied.
 */

import { getPrefs } from './prefs.ts';
import { t } from './i18n.ts';

/** `whole`: one of the program's own fixed sentences, which its words here say all of; it is not shown a second time. */
type Known = readonly [RegExp, (found: RegExpExecArray) => string, 'whole'?];

const KNOWN: readonly Known[] = [
  [/^this session was taken over by another sccode/, () => t('此会话已由另一个 sccode 接管'), 'whole'],
  [/^another sccode \(process \d+ on .+\) is writing this session/, () => t('另一个 sccode 正在使用此会话')],
  [/^(.+) is (\d+) MB; at most (\d+) MB can go with words/, (found) => t('{name} 为 {size} MB，附件上限为 {most} MB', { name: found[1]!, size: found[2]!, most: found[3]! }), 'whole'],
  [/^the copy of the project this session worked in was taken away$/, () => t('副本已移除，可在项目中继续'), 'whole'],
  [/^the project folder is not there: (.+)$/s, (found) => t('项目文件夹不存在：{folder}', { folder: found[1]! }), 'whole'],
  [/^there is no model "(.+?)"/, (found) => t('模型「{name}」未配置', { name: found[1]! })],
  [/^the model "(.+?)" is no longer in the settings/, (found) => t('模型「{name}」已移除', { name: found[1]! }), 'whole'],
  [/^no model is chosen$/, () => t('未选择模型|why'), 'whole'],
  [/is not among the deleted ones$/, () => t('该会话已彻底删除'), 'whole'],
  [/^there is no session |^session \S+ is not open$|^session \S+ is not one of /, () => t('该会话不存在或已关闭'), 'whole'],
  [/ has no turn \d+$|^there is no turn \d+$/, () => t('该轮次不存在'), 'whole'],
  [/^there is no schedule /, () => t('该定时任务已不存在'), 'whole'],
  [/^member .+ is not at work$/, () => t('该成员已停止运行'), 'whole'],
  [/^the last turn did not fail$/, () => t('最近一轮未失败，无需重试'), 'whole'],
  [/^the words of the last turn are not there any more$/, () => t('该消息已不存在，需重新输入'), 'whole'],
  [/^that terminal is closed$/, () => t('该终端已关闭'), 'whole'],
  [/ is not a shell of this computer$/, () => t('本机没有此 Shell'), 'whole'],
  [/^there is no side question /, () => t('该提问已结束'), 'whole'],
  [/^that offer is answered already$/, () => t('该建议已处理'), 'whole'],
  [/^the output is not there any more$/, () => t('该输出已不存在'), 'whole'],
  [/^not the address of a page$/, () => t('不是网页地址'), 'whole'],
  [/\bE(?:ACCES|PERM)\b/, () => t('没有访问权限')],
  [/\bENOSPC\b/, () => t('磁盘空间不足')],
  // Node has no name for a quota that is used up, only the system's number: 69 on macOS, 122 on Linux.
  [/\bEDQUOT\b|\bUnknown system error -(?:69|122)\b/, () => t('磁盘配额已用完')],
  [/\bEIO\b/, () => t('磁盘读写出错')],
  [/\bEROFS\b/, () => t('该位置为只读')],
  [/\bENOENT\b/, () => t('文件或文件夹不存在')],
  [/\bE(?:BUSY|TXTBSY)\b/, () => t('文件正被其他程序使用')],
  [/\bE[MN]FILE\b/, () => t('打开的文件过多')],
  [/\bECONNREFUSED\b/, () => t('连接被拒绝')],
  [/\bETIMEDOUT\b/, () => t('连接超时')],
  [/\b(?:ENOTFOUND|EAI_AGAIN)\b/, () => t('网络未连接，或地址不存在')],
];

/** Words for a person already: in the window's language, or short enough to stand after a colon in English. */
const readable = (error: string): boolean => /\p{Script=Han}/u.test(error) || (getPrefs().language === 'en' && error.length <= 120 && !error.includes('\n'));

/** Without what the bridge to the main process puts before an error. */
const bare = (error: string): string => error.replace(/^(?:Error: )?Error invoking remote method '[^']*': /, '').replace(/^(?:Error: )+/, '').trim();

/** Why, when it is known; `raw`: the words as they came, when they say more than that. */
export function whyOf(error: string): { readonly why?: string; readonly raw?: string } {
  const words = bare(error);
  for (const [shape, said, whole] of KNOWN) {
    const found = shape.exec(words);
    if (found !== null) return { why: said(found), ...(whole === undefined ? { raw: words } : {}) };
  }
  if (words === '') return {};
  return readable(words) ? { why: words } : { raw: words };
}
