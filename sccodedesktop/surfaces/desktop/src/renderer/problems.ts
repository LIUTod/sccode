/**
 * Why something could not be done, in the window's words. The host, the system and the main process answer in English
 * with the cause as they have it; the ones a person meets are known here by their shape, and the words as they came
 * stay beside them, to be read and copied.
 */

import { amountIn } from './amounts.ts';
import { getPrefs } from './prefs.ts';
import { t } from './i18n.ts';

/** `whole`: one of the program's own fixed sentences, which its words here say all of; it is not shown a second time. */
type Known = readonly [RegExp, (found: RegExpExecArray) => string, 'whole'?];

/** To a tenth, rounded up: what is over a limit is not shown as the limit itself. */
const megabytes = (bytes: string): number => Math.ceil((Number(bytes) / 1048576) * 10) / 10;
/** The browser for pages, ended as it started: how, and what it said of it (`hands/browser/chrome.ts`). */
function browserEnded(how: string, said: string | undefined): string {
  const code = /^exit code (\d+)$/.exec(how)?.[1];
  const ended = t('进程已退出（{how}）', { how: code === undefined ? how : t('退出码 {code}', { code }) });
  const more = said?.replace(/Where the browser cannot run its own sandbox \(a container\), (\w+=1) turns it off/, (_all, set: string) => t('在容器等无法使用浏览器沙箱的环境中，可设置 {set} 关闭沙箱', { set }));
  return more === undefined ? ended : t('{what}：{why}', { what: ended, why: more });
}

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
  [/^there is no side question /, () => t('单独问已结束'), 'whole'],
  [/^that offer is answered already$/, () => t('该建议已处理'), 'whole'],
  [/^the output is not there any more$/, () => t('该输出已不存在'), 'whole'],
  [/^not the address of a page$/, () => t('不是网页地址'), 'whole'],
  // A project, or a folder of it, that was deleted, moved or disconnected while the window was open.
  [/^(.+) is not a project folder$/s, (found) => t('项目文件夹不可用：{folder}', { folder: found[1]! }), 'whole'],
  [/^the project (.+) is not there$/s, (found) => t('项目文件夹不存在：{folder}', { folder: found[1]! }), 'whole'],
  [/^there is no folder (.+)$/s, (found) => t('文件夹不存在：{path}', { path: found[1]! }), 'whole'],
  [/^the repository of this copy is not at (.+) any more$/s, (found) => t('原仓库已不在 {folder}', { folder: found[1]! }), 'whole'],
  // A link among the files leads anywhere.
  [/ is not in the project$/, () => t('该文件在项目之外')],
  [/ is kept out of reach$/, () => t('该位置受保护，不允许访问')],
  [/ is not a file$|^it is a folder, not a file$|^it is not a regular file but /, () => t('不是普通文件')],
  [/^it would be (\d+) bytes, more than is edited here \((\d+)\)$/, (found) => t('内容为 {size} MB，编辑上限为 {most} MB', { size: megabytes(found[1]!), most: megabytes(found[2]!) }), 'whole'],
  [/^the copy cannot go into the home itself$/, () => t('不能导出到 sccode 的数据目录中'), 'whole'],
  [/^(\d+) terminals are open, the most there can be$/, (found) => t('已打开 {n} 个终端，达到上限', { n: Number(found[1]) }), 'whole'],
  [/^these background commands were told to end and still run: (.+); no file was changed$/s, (found) => t('{n} 条后台命令未能停止，未还原任何文件', { n: found[1]!.split(', ').length }), 'whole'],
  [/^the settings of this repository cannot be read by git$/, () => t('git 无法读取此仓库的配置'), 'whole'],
  [/^git did not list the changes in time$/, () => t('git 未在时限内列出改动'), 'whole'],
  [/^the files changed since they were listed$/, () => t('文件在列出后有变化，核对后重试'), 'whole'],
  [/^git (\d[\d.]*) is too old: ([\d.]+) or later is needed$/, (found) => t('git 版本为 {version}，需要 {least} 或更高版本', { version: found[1]!, least: found[2]! }), 'whole'],
  [/^no model is set up$/, () => t('尚未设置模型'), 'whole'],
  [/^the model gave no message$/, () => t('模型的回复为空'), 'whole'],
  [/ is not a skill listed here$/, () => t('该技能已不存在')],
  // Of what sccode learns by itself (`session/requests/learning.ts`).
  [/^what learning may use today is spent$/, () => t('今天剩余的用量不足一次学习所需'), 'whole'],
  [/^there is no project to learn from$/, () => t('没有可供学习的项目'), 'whole'],
  [/^that is not there any more$/, () => t('该条目已不存在'), 'whole'],
  [/^it cannot be put back here$/, () => t('该条目不能在此处恢复'), 'whole'],
  [/^it cannot be taken out here$/, () => t('该条目不能在此处裁剪'), 'whole'],
  [/^it is not in use already$/, () => t('该条目已不在使用'), 'whole'],
  [/^the tokens a day are a whole number of at least ([\d,]+)/, (found) => t('每日上限至少为 {n} token，即一次学习所需的用量', { n: amountIn(Number(found[1]!.replaceAll(',', ''))) }), 'whole'],
  [/^sccode is closing$/, () => t('sccode 正在退出'), 'whole'],
  // The service still at work is of a version before this window's.
  [/^there is no request \S+$/, () => t('sccode 后台更新后可用'), 'whole'],
  // Of a conversation in another app.
  [/^this conversation is no longer there$/, () => t('原会话已不存在'), 'whole'],
  [/^nothing can be read in this conversation$/, () => t('会话中没有可读取的内容'), 'whole'],
  [/^too large$/, () => t('内容过大'), 'whole'],
  [/^the browser did not answer within (\d+) s and was ended$/, (found) => t('{n} 秒内没有响应', { n: Number(found[1]) }), 'whole'],
  [/^the browser ended \((.+?)\)(?:[.:] (.+))?$/s, (found) => browserEnded(found[1]!, found[2]), 'whole'],
  // A file of the home, changed by hand.
  [/^(?:.*[\\/])?([^\\/]+\.json) is not valid JSON\b.*?\(line (\d+) column (\d+)\)/s, (found) => t('{name} 不是有效的 JSON（第 {line} 行第 {column} 列）', { name: found[1]!, line: found[2]!, column: found[3]! })],
  [/^(?:.*[\\/])?([^\\/]+\.json) is not valid JSON\b/, (found) => t('{name} 不是有效的 JSON', { name: found[1]! })],
  [/^(?:.*[\\/])?([^\\/]+\.json) needs "(\w+)": /, (found) => t('{name} 中没有 {field}', { name: found[1]!, field: found[2]! })],
  // An entry of the person's rules (`home/store/rules.ts`).
  [/^it is either allow or deny, not both or neither$/, () => t('须有 {a} 或 {b} 其中一个', { a: 'allow', b: 'deny' }), 'whole'],
  [/^(\S+) is not one of (run, .+)$/, (found) => t('不支持 {name}，可用：{all}', { name: found[1]!, all: found[2]! }), 'whole'],
  [/^it needs the command it is about$/, () => t('缺少 {name}', { name: 'command' }), 'whole'],
  [/^it needs the server it is about$/, () => t('缺少 {name}', { name: 'on' }), 'whole'],
  [/^it needs the folder it is about, as an absolute path$/, () => t('{name} 须为完整路径', { name: 'path' }), 'whole'],
  [/^it needs the service \(or service\.tool\) it is about$/, () => t('缺少 {name}', { name: 'tool' }), 'whole'],
  [/^it needs the site \(host\) it is about$/, () => t('缺少 {name}', { name: 'host' }), 'whole'],
  [/^its command is not text$/, () => t('{name} 须为文本', { name: 'command' }), 'whole'],
  // A calendar rule, as it is typed for a task (`home/store/schedules.ts`).
  [/^"(.+)" is not NAME=VALUE$/s, (found) => t('「{part}」不是 NAME=VALUE 格式', { part: found[1]! }), 'whole'],
  [/^(\S+) is not understood here; (.+) are$/, (found) => t('不支持 {name}，可用：{all}', { name: found[1]!, all: found[2]!.replace(' and ', ', ') }), 'whole'],
  [/^say the .+: (BY\w+)$/, (found) => t('缺少 {name}', { name: found[1]! }), 'whole'],
  [/^FREQ is (HOURLY, .+)$/, (found) => t('{name} 的值可以是 {all}', { name: 'FREQ', all: found[1]!.replace(' or ', ', ') }), 'whole'],
  [/^BYDAY is a list of (MO, .+)$/, (found) => t('{name} 的值可以是 {all}', { name: 'BYDAY', all: found[1]! }), 'whole'],
  [/^(BY\w+) is a list of (\d+) to (\d+)$/, (found) => t('{name} 的值是 {low} 至 {high} 的整数', { name: found[1]!, low: found[2]!, high: found[3]! }), 'whole'],
  [/^(INTERVAL|COUNT) is a whole number from 1$/, (found) => t('{name} 的值是大于 0 的整数', { name: found[1]! }), 'whole'],
  [/^UNTIL is a date like (\S+) or (\S+)$/, (found) => t('{name} 的值是日期，例如 {day} 或 {time}', { name: 'UNTIL', day: found[1]!, time: found[2]! }), 'whole'],
  [/\bE(?:ACCES|PERM)\b/, () => t('没有访问权限')],
  [/\bENOSPC\b/, () => t('磁盘空间不足')],
  // What the page itself keeps has a limit of its own.
  [/\bexceeded the quota\b/, () => t('存储空间已满'), 'whole'],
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
  // What the system says of it comes first: no rights, no program there, too many files open.
  [/^a terminal cannot be opened here: /, () => t('Shell 无法启动')],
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

/** The same, to stand in a sentence: in the window's words where they are known, else as it came. */
export function causeOf(error: string): string {
  const { why, raw } = whyOf(error);
  return why ?? raw ?? '';
}
