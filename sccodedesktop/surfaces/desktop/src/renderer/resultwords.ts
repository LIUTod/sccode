/**
 * What a tool answered in the program's own fixed sentences (`hands/`, `session/`: English, written for the model), as
 * a step opened by the person says it: in the window's words. What a command printed, a page said or a file holds is
 * not touched, and a sentence not known here stands as it came.
 */

import { phrase, t } from './i18n.ts';

type Found = RegExpExecArray;
type Known = readonly [RegExp, (found: Found) => string];

/** What was not done, as the first words of the answer say it; the reason follows. */
const NOT: Readonly<Record<string, string>> = {
  'Not run': phrase('未运行'),
  'Not read': phrase('未读取'),
  'Not written': phrase('未写入'),
  'Not changed': phrase('未修改'),
  'Not fetched': phrase('未获取'),
  'Not searched': phrase('未搜索'),
  'Not called': phrase('未调用'),
  'Not typed': phrase('未输入'),
  'Not pressed': phrase('未按键'),
  'Not opened': phrase('未打开'),
  'Not closed': phrase('未关闭'),
  'Not done': phrase('未执行'),
  'Not given': phrase('未提供'),
  'Not stopped': phrase('未停止'),
  'Not scheduled': phrase('未添加定时任务'),
  'Not removed': phrase('未移除'),
  'Not connected': phrase('未接入'),
  'Not added': phrase('未添加'),
  'Not joined': phrase('未接入'),
  'Not tested': phrase('未测试'),
  'Not kept': phrase('未记录'),
  'Not dropped': phrase('未裁剪'),
  'Not answered': phrase('未回答'),
  'No goal set': phrase('未设定目标'),
};

/** What became of a command there when the way to its server did not hold. */
export const brokeWords = ({ server: name, ran }: { readonly server: string; readonly ran: boolean }): string => (ran ? t('与 {name} 的连接在命令运行中断开，命令随之结束；已完成的部分保留。', { name }) : t('未运行：无法连接 {name}。', { name }));

/** Why not. */
const WHY: readonly Known[] = [
  [/^(\S+) cannot be reached: ([\s\S]*?)\.?$/, (found) => t('无法连接 {name}：{why}', { name: found[1]!, why: first(WHY, found[2]!) ?? found[2]! })],
  [/^this computer has no ssh(?:; |$)/, () => t('未找到 ssh 命令')],
  [/^this computer is in no network(?:; |$)/, () => t('本机未连接网络')],
  [/^there is no such address(?:; |$)/, () => t('找不到此地址')],
  [/^no way leads to it(?:; |$)/, () => t('网络不可达')],
  [/^it does not answer(?:; |$)/, () => t('连接超时')],
  [/^it refused the connection(?:; |$)/, () => t('连接被拒绝')],
  [/^it closed the connection(?:; |$)/, () => t('连接被关闭')],
  [/^it shows another key than it did, /, () => t('指纹已改变')],
  [/^its key was not accepted by the person(?:; |$)/, () => t('指纹未确认')],
  [/^it did not let the person in(?:; |$)/, () => t('登录被拒绝')],
  [/^the connection was lost(?:; |$)/, () => t('连接中断')],
  [/^the connection was lost while it ran$/, () => t('执行中连接断开，结果以仓库当前状态为准')],
  // ssh's own words, where it was not known before that the server is away.
  [/^ssh: Could not resolve hostname /i, () => t('找不到此地址')],
  [/^ssh: .*(?:No route to host|Network is unreachable|Host is down)$/i, () => t('网络不可达')],
  [/^ssh: .*timed out$/i, () => t('连接超时')],
  [/^ssh: .*Connection refused$/i, () => t('连接被拒绝')],
  [/^[^\s:]+: Permission denied \([^)]*\)\.?$/, () => t('登录被拒绝')],
  [/^(?:client_loop: |Connection to \S+ closed|Connection (?:reset|closed) by )/, () => t('连接中断')],
  [/^it asks for something to sign in, /, () => t('等待登录，在 SSH 页面输入')],
  [/^it is not (?:among the servers of sccode any more|there any more)$/, () => t('服务器列表中没有该服务器')],
  [/^it runs Windows, /, () => t('服务器运行 Windows，暂不支持在其上的项目')],
  [/^there is no such file or folder$/, () => t('文件或文件夹不存在')],
  [/^permission denied$/, () => t('没有权限')],
  [/^stopped(?: before it began)?\.$/i, () => t('已停止')],
  [/^there is no skill called (.+)\. skill\.list has all of them\.$/, (found) => t('未找到技能 {name}', { name: found[1]! })],
  [/^(\S+) has no version (\S+)\. skill\.list /, (found) => t('技能 {name} 没有版本 {id}', { name: found[1]!, id: found[2]! })],
  [/^.+ is outside sccode's home, and no versions are kept of it\.$/, () => t('此技能不在 sccode 的技能文件夹中，没有保留版本')],
  [/^The person said no: [\s\S]*?(?:\nThey said: ([\s\S]*))?$/, (found) => (found[1] === undefined ? t('未获批准') : t('未获批准，说明：{words}', { words: found[1] }))],
  [/^Needs the person's yes, and no one can be asked now: /, () => t('需要批准，当时无人处理')],
  [/^the person's rule: never /, () => t('已保存的规则禁止此操作')],
  [/^Read-only: |^the person set read-only\.$/, () => t('当前为只读权限')],
  [/^sccode keeps its keys /, () => t('不允许读取密钥和浏览器数据')],
  [/^This is the key file of one of the servers/, () => t('不允许读取服务器的密钥文件')],
  [/^No tool writes here: /, () => t('不允许写入 sccode 的数据目录')],
  [/^the session ended\.$/, () => t('会话已结束')],
  [/^the side question was answered\.$/, () => t('单独问已结束')],
  [/^(.+) exists \([^\n]*\), and you have not read it\.$/, (found) => t('{path} 已存在，写入前需要先读取', { path: found[1]! })],
  [/^(.+) has changed since you last read or wrote it \([^\n]*\)\.$/, (found) => t('{path} 在上次读取之后有改动，需要重新读取', { path: found[1]! })],
  [/^(.+) is not UTF-8 text, /, (found) => t('{path} 不是 UTF-8 文本', { path: found[1]! })],
  [/^(.+) is written in (\S+), which has no (.+)\.$/, (found) => t('{path} 的编码 {encoding} 不含字符 {character}', { path: found[1]!, encoding: found[2]!, character: found[3]! })],
  [/^(.+) is written in (\S+), and writing it again would change other bytes of it too\.$/, (found) => t('{path} 的编码 {encoding} 无法原样写回', { path: found[1]!, encoding: found[2]! })],
  [/^(.+) is not text in an encoding known here\.$/, (found) => t('{path} 不是文本，或编码未知', { path: found[1]! })],
  [/^old_string is not in ([^\n]+?)\.(?:\s|$)/, (found) => t('{path} 中没有要替换的文字', { path: found[1]! })],
  [/^old_string appears (\d+) times in (.+) \(lines ([^)]*)\)\.$/, (found) => t('要替换的文字在 {path} 中有 {n} 处（第 {lines} 行），未指明是哪一处', { n: Number(found[1]), path: found[2]!, lines: found[3]! })],
  [/^writable names folders, and (.+) is a file\.$/, (found) => t('{path} 是文件，不是文件夹', { path: found[1]! })],
  [/^there is no folder (.+)\.$/, (found) => t('未找到文件夹 {path}', { path: found[1]! })],
  [/^there is no file (.+)\.$/, (found) => t('未找到文件 {path}', { path: found[1]! })],
  [/^terminal (\d+) is the person's: /, (found) => t('{n} 号终端不是 Agent 打开的，只能读取', { n: found[1]! })],
  [/^terminal (\d+) is another session's: /, (found) => t('{n} 号终端属于其他会话，只能读取', { n: found[1]! })],
  [/^the shell of terminal (\d+) has ended\.$/, (found) => t('{n} 号终端已结束', { n: found[1]! })],
  [/^the person has taken the keyboard of terminal (\d+)\. /, (found) => t('{n} 号终端已由用户接手；交还后可继续输入', { n: found[1]! })],
  [/^the text has control characters in it; /, () => t('文字中含有控制字符')],
  [/^the person (?:has the browser in|took the browser into) their own hands/, () => t('浏览器已由用户接手；交还后可继续操作')],
  [/^the page may have changed since it was asked\./, () => t('等待期间页面可能已改变')],
  [/^(\S+) is not visible on the page now\.$/, () => t('该元素当前不可见')],
  [/^(\S+) is covered by /, () => t('该元素被其他内容遮挡')],
  [/^only http, https, file, data and about:blank addresses are opened, | addresses are not opened$/, () => t('不支持这种地址')],
  [/^(\d+) pages are open, the most there can be; /, (found) => t('已打开 {n} 个页面，达到上限', { n: found[1]! })],
  [/^no answer within (\d+) s\.$/, (found) => t('{n} 秒内没有响应', { n: found[1]! })],
  [/^the page broke off while it was read\.$/, () => t('读取时连接中断')],
  [/^(?:\d+ bytes, )?more than this reads \(/, () => t('内容过大')],
  [/^commands cannot be kept from writing on this computer, so a side question runs none\./, () => t('本机没有沙箱，单独问时不能运行命令')],
  [/^this is a side question, /, () => t('单独问只能读取，不能修改')],
  [/^by that rule it never runs from now on\.$/, () => t('按此时间设置不会再运行')],
  [/^(\d{4}-\d\d-\d\d \d\d:\d\d) has passed /, (found) => t('{when} 已过', { when: found[1]! })],
  [/^\S+ runs in (.+), not in this project; /, (found) => t('该任务属于其他项目：{path}', { path: found[1]! })],
  [/^(?:it|the quote) holds what looks like a key or a password; /, () => t('内容疑似包含密钥或密码')],
  [/^give the note\.$/, () => t('未指定笔记')],
  [/^say why\.$/, () => t('未写明原因')],
  [/^no note told in this project says this word for word; /, () => t('未找到这条笔记')],
  [/^it was changed meanwhile\.$/, () => t('笔记在此期间有改动')],
  [/^(?:the quote is not something the person said in|why quotes the person's own words from) this session\.$/, () => t('引用的原文不在本会话中')],
  [/^a fact about the project names the files that show it\.$/, () => t('项目事实需要注明依据的文件')],
  [/^there is already a member (.+); to give it more, /, (found) => t('已有同名成员 {name}', { name: found[1]! })],
  [/^there is no member (.+?)\. (?:This session|Members of)/, (found) => t('没有成员 {name}', { name: found[1]! })],
  [/^(.+) is not inside this project \(/, (found) => t('{path} 不在本项目内', { path: found[1]! })],
  [/^(?:give|say|about is|no goal|a name is up to|to goes on with) ?/i, () => t('调用不完整')],
  // Of a server that is added (`session/serverhands.ts`).
  [/^the person did not accept its key$/, () => t('指纹未确认')],
  [/^the person did not give what it asks for to sign in$/, () => t('未提供登录信息')],
  [/^it asks for what only the person can give, /, () => t('需要登录，当时无人处理')],
  [/^it was given up before it had come in$/, () => t('已取消')],
  [/^another one, (\S+), is being added now$/, (found) => t('正在添加另一台服务器 {name}', { name: found[1]! })],
  [/^ssh does not use the file of its key, /, () => t('密钥文件权限过宽')],
  [/^there is no such file of a key/, () => t('找不到此密钥文件')],
  [/ is no address ssh takes\. /, () => t('地址格式不正确')],
  [/^(\S+): ((?:it|the|there|no|this|another|ssh|stopped)\b[^\n]*?)\.?(?:\n[\s\S]*)?$/, (found) => t('{what}：{why}', { what: found[1]!, why: first(WHY, found[2]!) ?? found[2]! })],
];

/** Whole answers. */
const WHOLE: readonly Known[] = [
  [/^The person has no server in sccode\.$/, () => t('暂无服务器。')],
  [/^Added: (\S+)(?: \(|\. It is one of the person's now)/, (found) => t('已添加 {name}，并接入本会话', { name: found[1]! })],
  [/^This session is joined to (\S+) \([\s\S]*?\)(?: already\.|, one of the person's already\.)/, (found) => t('本会话已接入 {name}', { name: found[1]! })],
  [/^(?:Give |Say |Options are up to |Only http and https addresses)/, () => t('调用不完整')],
  [/^old_string and new_string are the same: /, () => t('替换前后的文字相同，没有修改')],
  [/^There is no file (.+)\.$/, (found) => t('未找到文件 {path}', { path: found[1]! })],
  [/^There is no folder (.+)\.$/, (found) => t('未找到文件夹 {path}', { path: found[1]! })],
  [/^There is no terminal (\d+) in this project now; /, (found) => t('当前项目没有 {n} 号终端', { n: found[1]! })],
  [/^There is no model "(.+)" set up; /, (found) => t('任务未派出：没有设置模型 {name}', { name: found[1]! })],
  [/^There is no job (\S+) in this session\.$/, (found) => t('本会话没有后台命令 {id}', { id: found[1]! })],
  [/^There is no schedule (\S+)\.$/, () => t('没有此定时任务')],
  [/^There is no session \S+\.$|^Session \S+ has no turn \d+\.$/, () => t('没有此会话或轮次')],
  [/^There is no goal being worked on now\.$/, () => t('当前没有进行中的目标')],
  [/^Python was not found on this computer /, () => t('本机未找到 Python')],
  [/^No one can answer now\.$/, () => t('无人回答')],
  [/^Stopped waiting\.$/, () => t('已停止等待')],
  [/^Ended: the call it ran inside ended first\.$/, () => t('随上一级步骤结束')],
  [/^The tool failed: ([\s\S]*)$/, (found) => t('工具出错：{why}', { why: found[1]! })],
  [/^Stopping job (\S+); /, (found) => t('正在停止后台命令 {id}', { id: found[1]! })],
  [/^Job (\S+) is being stopped, /, (found) => t('正在停止后台命令 {id}', { id: found[1]! })],
  [/^Job \S+ is stopped\.$/, () => t('后台命令已停止')],
  [/^Job (\S+) had already ended(?:\.|: [^\n]*)$/, (found) => t('后台命令 {id} 已结束', { id: found[1]! })],
  // How it ended, and what it printed, has a row of its own (`endedrows.tsx`).
  [/^Job \S+ (?!is still running)[^\n]+, as told next\.$/, () => t('后台命令已结束')],
  [/^Job \S+ is still running after \d+ s: something was said to you, /, () => t('收到新消息，已停止等待；后台命令仍在运行')],
  [/^Job \S+ is still running after (\d+) s\. (?:It has printed nothing so far\.|The last it printed:\n([\s\S]*))$/, (found) => `${t('后台命令仍在运行，已 {n} 秒', { n: Number(found[1]) })}${found[2] === undefined ? '' : `\n${found[2]}`}`],
  [/^Not waited: timeout is in seconds, /, () => t('调用不完整')],
  [/^No background jobs in this session\.$/, () => t('本会话没有后台命令')],
  [/^No terminals are open in this project\.$/, () => t('当前项目没有打开的终端')],
  [/^Terminal (\d+) comes to the front /, (found) => t('{n} 号终端已移到终端窗口最前', { n: found[1]! })],
  [/^Closed terminal (\d+)[^\n]*\.$/, (found) => t('已关闭 {n} 号终端', { n: found[1]! })],
  [/^Page (\d+) is closed\.(?: No page is open\.| Open: [^\n]*)?$/, (found) => t('已关闭 {n} 号页', { n: found[1]! })],
  [/^Page (\d+) is in front\.(?: (?:The browser window is closed on their side|No window shows it here)[^\n]*)?$/, (found) => t('{n} 号页已移到浏览器最前', { n: found[1]! })],
  [/^Page (\d+) comes to the front in about (\d+) s: [^\n]*$/, (found) => t('{n} 号页约 {s} 秒后移到浏览器最前', { n: found[1]!, s: found[2]! })],
  [/^The person keeps page (\d+) in front[^\n]*$/, (found) => t('浏览器固定在 {n} 号页，未切换', { n: found[1]! })],
  [/^Goal set \([^\n]*\): it begins when this turn ends\.$/, () => t('目标已设定，本轮结束后开始')],
  // What its check printed is under the check's own step.
  [/^Noted: the goal is done(, as this turn ends)?\. Its check passed\.\n/, (found) => (found[1] === undefined ? t('目标已完成，检查已通过') : t('目标已完成，检查已通过；本轮结束时停止'))],
  [/^Noted: the goal is done(, as this turn ends)?\.$/, (found) => (found[1] === undefined ? t('目标已完成') : t('目标已完成，本轮结束时停止'))],
  [/^Noted: the goal waits for the person(, as this turn ends)?\.$/, (found) => (found[1] === undefined ? t('目标无法继续，需要处理') : t('目标无法继续，需要处理；本轮结束时停止'))],
  [/^Not done yet: its check did not pass\.\n/, () => t('目标未完成：检查未通过')],
  [/^Not done yet: its check could not be run\.\n/, () => t('目标未完成：检查未能运行')],
  [/^Not done yet: its check is running already, in \S+\.$/, () => t('目标未完成：检查正在运行')],
  [/^Its check passed, but there is no such goal being worked on now\.\n/, () => t('检查已通过；该目标已不在进行中')],
  [/^Scheduled \S+: /, () => t('定时任务已添加')],
  // A service: that it was connected or changed, then what testing it came to, then what it said itself, as it came.
  [/^Connected as (\S+)\.\n([\s\S]*)$/, (found) => `${t('已接入 {name}', { name: found[1]! })}\n${resultWords(found[2]!)}`],
  [/^Changed (\S+)\.\n([\s\S]*)$/, (found) => `${t('已更改 {name}', { name: found[1]! })}\n${resultWords(found[2]!)}`],
  [/^(\S+) answered in ([\d.]+) s with (\d+) tools; [^\n]*([\s\S]*)$/, (found) => t('{name} 连接正常：{n} 个工具，用时 {s} 秒', { name: found[1]!, n: Number(found[3]), s: found[2]! }) + found[4]!],
  [/^(\S+) does not work: ([^\n]*)\.([\s\S]*)$/, (found) => t('{name} 不可用：{why}', { name: found[1]!, why: found[2]! }) + found[3]!],
  [/^(\S+): the test was stopped\.$/, () => t('已停止')],
  [/^Turned off (\S+)\.$/, (found) => t('已停用 {name}', { name: found[1]! })],
  [/^Removed (\S+): [^\n]*$/, (found) => t('已移除 {name}', { name: found[1]! })],
  [/^(\S+) is as it was at [^\n]* UTC\.$/, (found) => t('技能 {name} 已恢复到之前的版本', { name: found[1]! })],
  [/^(\S+) is that version already\.$/, (found) => t('技能 {name} 当前已是此版本', { name: found[1]! })],
  [/^There is no skill called (.+)\. skill\.list has all of them\.$/, (found) => t('未找到技能 {name}', { name: found[1]! })],
  [/^No schedules\.$/, () => t('没有定时任务')],
  [/^Removed \S+\.$/, () => t('定时任务已删除')],
  [/^Before your next question, your handoff will stand /, () => t('从下一步起，用摘要代替此前的内容')],
  [/^Already noted in [^\n:]+?(?:: ([\s\S]*)|\.)$/, (found) => (found[1] === undefined ? t('已有相同的笔记') : `${t('已有相同的笔记')}\n${found[1]}`)],
  [/^Noted in [^\n]+:\n([\s\S]*)$/, (found) => `${t('已记入 Agent 笔记')}\n${found[1]!}`],
  [/^Let go: no later session is told it\.\n([\s\S]*)$/, (found) => `${t('Agent 笔记已裁剪')}\n${found[1]!}`],
  [/^Nothing found for "/, () => t('没有结果')],
  [/^Member (.+) is not working\.$/, (found) => t('成员 {name} 未在运行', { name: found[1]! })],
  [/^Stopping member (.+); /, (found) => t('正在停止成员 {name}', { name: found[1]! })],
  [/^This session has given no tasks to members\.$/, () => t('本会话没有成员')],
  [/^The new seed is on trial from now: after (\d+) turns /, (found) => t('新的行为准则开始验证，{n} 轮后决定是否保留', { n: found[1]! })],
];

/** A task a member was not given; elsewhere the same words are of a file the browser was not given. */
const NOT_SENT = /^(?:there is (?:already a|no) member |there is no folder |a name is up to |to goes on with |.+ is not inside this project \()/;

const first = (table: readonly Known[], text: string): string | undefined => {
  for (const [shape, said] of table) {
    const found = shape.exec(text);
    if (found !== null) return said(found);
  }
  return undefined;
};

/** Why the lock said no, in the window's words. */
export const refusalWords = (note: string): string => first(WHY, note) ?? note;

/** A tool's answer in the window's words, where it is one of the program's own sentences; as it came where not. */
export function resultWords(text: string): string {
  const whole = first(WHOLE, text);
  if (whole !== undefined) return whole;
  const not = /^(N[a-z]+ [a-z]+(?: set)?)(?:: |\. ?)([\s\S]*)$/.exec(text);
  const what = not === null ? undefined : NOT[not[1]!];
  if (what === undefined) return text;
  const why = not![2]!;
  if (not![1] === 'Not given' && NOT_SENT.test(why)) return t('任务未派出：{why}', { why: first(WHY, why) ?? why });
  return why === '' || why === 'The lock said no.' ? t(what) : t('{what}：{why}', { what: t(what), why: first(WHY, why) ?? why });
}
