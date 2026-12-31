/**
 * What an exported session (`export.ts`) says around what was said and done in it, in the two languages of the window:
 * its headings, how each step came out, how each turn ended, and why. It is read without the window, and by others:
 * a reason says all of itself in one line.
 */

import type { FailureKind, TurnLeft } from '@sccode/home/format';
import type { Mode } from '@sccode/hands';

import { notWritten } from './cutoff.ts';
import type { How } from './endings.ts';
import type { Hidden } from './private.ts';
import type { CallView, TurnView } from './transcript.ts';
import type { Language } from './words.ts';

/** Before more of a Chinese sentence: a full-width bracket brings the space after it itself. */
const spaced = (label: string): string => (label.endsWith('）') ? label : `${label} `);

const zh = {
  colon: '：', comma: '，', stop: '。', aside: (what: string) => `（${what}）`,
  untitled: '未命名会话',

  version: '版本', system: '系统', model: '模型', mode: '权限', project: '项目', time: '时间', used: '用量', id: '会话编号', from: '来源', hidden: '已隐去',
  memory: (gb: number) => `${String(gb)} GB 内存`, on: (label: string, host: string) => `${spaced(label)}· ${host}`,
  modes: { careful: '默认', ask: '自动', trust: '完全放行', 'read-only': '只读' } as Readonly<Record<Mode, string>>,
  span: (from: string, to: string, long: string) => `${from} – ${to}，共 ${long}`,
  turns: (n: number) => `${String(n)} 轮`, steps: (n: number) => `${String(n)} 步`, tokens: (n: string, near: boolean) => `${near ? '约 ' : ''}${n} token`,
  hit: (share: string) => `缓存命中 ${share}`, undone: (n: number) => `不含已撤销的 ${String(n)} 轮`,
  forked: (session: string, turn: number) => `由会话 ${session} 第 ${String(turn)} 轮继续而来，此前的内容不在此文件中`,
  imported: (app: string) => `从 ${app} 导入，导入的对话不在此文件中`,
  kinds: { key: '密钥', link: '登录链接', ip: 'IP 地址', name: '用户名' } as Readonly<Record<keyof Hidden, string>>,
  places: (what: string, n: number) => `${what} ${String(n)} 处`,
  byForm: '按固定样式识别，可能有遗漏',
  noneHidden: '0 处（已查找密钥、登录链接、公网 IP 地址、用户名；按固定样式识别，可能有遗漏）',

  notDone: '没有完成的', heads: ['位置', '时间', '做什么', '结果', '原因'], noTime: '不明',
  turn: (n: number) => `第 ${String(n)} 轮`, at: (n: number, k: number) => `第 ${String(n)} 轮第 ${String(k)} 步`, whole: '整轮',

  begins: {
    again: (n: number) => `重试第 ${String(n)} 轮`, goesOn: (n: number) => `继续第 ${String(n)} 轮`, atTime: (n: number) => `按设定时间继续第 ${String(n)} 轮`, restarted: (n: number) => `程序重启后继续第 ${String(n)} 轮`,
    goal: (n: number) => `目标的第 ${String(n)} 轮`, schedule: '定时任务', job: '后台命令结束后自动开始', member: (name: string) => `成员 ${name} 结束后自动开始`, itself: '自动开始',
  },
  person: '用户', agent: 'Agent', lead: '主会话', ran: '用户运行的命令', handoff: '较早内容的摘要', goal: '目标', task: '任务',
  omitted: (n: number) => `… 省略 ${String(n)} 行 …`,
  attached: '附件', and: '、', picture: '图片', pasted: (lines: number) => `粘贴的文字 · ${String(lines)} 行`,
  handed: { 'failed checks': '未通过的检查', 'review comments': '评论' } as Readonly<Record<string, string>>,
  element: (what: string, its: string) => (its === '' ? `网页元素 ${what}` : `网页元素「${its}」`),
  switched: (from: string, to: string) => `模型由 ${spaced(from)}改为 ${to}`,
  stoodIn: (of: string, why: string, by: string) => `${spaced(of)}无法使用（${why}），本轮由备用模型 ${spaced(by)}继续`,
  neither: (of: string, why: string, by: string) => `${spaced(of)}无法使用（${why}），备用模型 ${spaced(by)}也未能回复`,
  tools: { shell: '运行命令', python: '运行 Python', read: '读取', write: '写入', edit: '修改', ask: '向用户提问', todo: '更新待办', remember: '新增 Agent 笔记', recall: '查找以前的会话', seed: '更新长期要求', member: '派给成员' } as Readonly<Record<string, string>>,
  cleared: '已清空', skipped: '已跳过', noOne: '无人回答',

  done: '已完成', going: '进行中', failed: '失败', refused: '未批准', stopped: '已停止', cut: '中断', short: '未完成', nothing: '没有结果',
  code: (n: string) => `退出码 ${n}`, signal: (name: string) => `被 ${name} 信号结束`, late: (s: string) => `超过 ${s} 秒时限`, notStarted: '无法运行', unreached: (name: string) => `未运行：无法连接 ${name}`, broke: (name: string) => `与 ${name} 的连接在运行中断开`, walled: (where: string) => `沙箱不允许写入 ${where.replaceAll(' and /', '、/')}`,
  unknown: '是否完成不明', neverRan: '没有运行',
  behind: '在后台运行', movedBehind: (s: string, person: boolean) => (person ? `用户在 ${s} 秒后转到后台` : `${s} 秒后转到后台`), memberBehind: (name: string) => `成员 ${name} 在后台运行`, memberTold: (name: string) => `已补充给成员 ${name}`,
  held: '未运行', heldAfter: '前面的步骤已转到后台', heldPython: 'Python 正在后台运行另一段代码',
  no: { person: '用户拒绝', noOne: '需要批准，当时无人处理', rule: '已保存的规则禁止此操作', readOnly: '当前为只读权限', keys: '不允许读取密钥和浏览器数据', home: '不允许写入 sccode 的数据目录', address: '不支持这种地址', spent: '已达到用量上限' },
  ends: { cut: '回复达到模型的输出上限', person: '用户停止', agent: 'Agent 停止', readOnly: '权限改为只读', app: 'sccode 关闭', budget: '已达到用量上限', lost: '运行时程序停止' },
  lefts: { named: '只说了下一步，没有执行', written: '工具调用写成了文字，没有执行', empty: '没有最终回复', commentary: '只有中途说明，没有最终回复' } as Readonly<Record<TurnLeft, string>>,
  asked: (n: number) => `${String(n)} 次请求`, came: (n: string, near: boolean, share: string | undefined) => `读取${near ? '约' : ''} ${n} token${share === undefined ? '' : `（${share} 来自缓存）`}`, wrote: (n: string, near: boolean) => `写出${near ? '约' : ''} ${n}`,
  failures: { key: '密钥无效', forbidden: '没有权限', quota: '额度已用完', model: '模型不存在', address: '接口地址有误', 'too-large': '发送的内容过大', blocked: '内容被模型服务拦截', rate: '请求过于频繁', overloaded: '模型服务繁忙', service: '模型服务出错', unreachable: '无法连接模型服务', certificate: '证书不受信任', proxy: '代理不可用', request: '请求被拒绝' } as Readonly<Record<Exclude<FailureKind, 'other'>, string>>,
  record: '会话记录无法写入',
};
export type Words = typeof zh;

const some = (n: number, what: string): string => `${String(n)} ${what}${n === 1 ? '' : 's'}`;
const en: Words = {
  colon: ': ', comma: ', ', stop: '. ', aside: (what) => ` (${what})`,
  untitled: 'Untitled session',

  version: 'Version', system: 'System', model: 'Model', mode: 'Permission', project: 'Project', time: 'Time', used: 'Usage', id: 'Session', from: 'Origin', hidden: 'Hidden',
  memory: (gb) => `${String(gb)} GB of memory`, on: (label, host) => `${label} · ${host}`,
  modes: { careful: 'Default', ask: 'Auto', trust: 'Full access', 'read-only': 'Read-only' },
  span: (from, to, long) => `${from} – ${to}, ${long} in all`,
  turns: (n) => some(n, 'turn'), steps: (n) => some(n, 'step'), tokens: (n, near) => `${near ? 'about ' : ''}${n} tokens`,
  hit: (share) => `cache hit ${share}`, undone: (n) => `${some(n, 'undone turn')} not included`,
  forked: (session, turn) => `continues session ${session} after turn ${String(turn)}; what came before is not in this file`,
  imported: (app) => `imported from ${app}; the imported conversation is not in this file`,
  kinds: { key: 'keys', link: 'sign-in links', ip: 'IP addresses', name: 'user names' },
  places: (what, n) => `${what} ×${String(n)}`,
  byForm: 'recognized by their form; some may be missed',
  noneHidden: 'nothing (keys, sign-in links, public IP addresses and user names were looked for; they are recognized by their form, and some may be missed)',

  notDone: 'Not completed', heads: ['Where', 'Time', 'What', 'Result', 'Reason'], noTime: 'Not known',
  turn: (n) => `Turn ${String(n)}`, at: (n, k) => `Turn ${String(n)}, step ${String(k)}`, whole: 'The whole turn',

  begins: {
    again: (n) => `retry of turn ${String(n)}`, goesOn: (n) => `continues turn ${String(n)}`, atTime: (n) => `continues turn ${String(n)} at the time set`, restarted: (n) => `continues turn ${String(n)} after a restart`,
    goal: (n) => `turn ${String(n)} of the goal`, schedule: 'scheduled task', job: 'started when a background command ended', member: (name) => `started when member ${name} ended`, itself: 'started automatically',
  },
  person: 'User', agent: 'Agent', lead: 'Main session', ran: 'Command run by the user', handoff: 'Summary of earlier content', goal: 'Goal', task: 'Task',
  omitted: (n) => `… ${some(n, 'line')} omitted …`,
  attached: 'Attachments', and: ', ', picture: 'picture', pasted: (lines) => `pasted text · ${some(lines, 'line')}`,
  handed: { 'failed checks': 'failed checks', 'review comments': 'comments' },
  element: (what, its) => (its === '' ? `page element ${what}` : `page element “${its}”`),
  switched: (from, to) => `Model changed from ${from} to ${to}`,
  stoodIn: (of, why, by) => `${of} was unavailable (${why}); the fallback model ${by} continues this turn`,
  neither: (of, why, by) => `${of} was unavailable (${why}); the fallback model ${by} did not reply either`,
  tools: { shell: 'Run command', python: 'Run Python', read: 'Read', write: 'Write', edit: 'Edit', ask: 'Ask the user', todo: 'Update the to-do list', remember: 'Add an Agent note', recall: 'Search earlier sessions', seed: 'Update the standing instructions', member: 'Assign to a member' },
  cleared: 'cleared', skipped: 'skipped', noOne: 'no one was available to answer',

  done: 'done', going: 'in progress', failed: 'failed', refused: 'not approved', stopped: 'stopped', cut: 'interrupted', short: 'not finished', nothing: 'no result',
  code: (n) => `Exit code ${n}`, signal: (name) => `Ended by ${name}`, late: (s) => `Ran past its limit of ${s} s`, notStarted: 'Could not be run', unreached: (name) => `Not run: ${name} could not be reached`, broke: (name) => `The connection to ${name} was lost while it ran`, walled: (where) => `the sandbox does not allow writing to ${where}`,
  unknown: 'Whether it finished is not known', neverRan: 'It was not run',
  behind: 'Running in the background', movedBehind: (s, person) => `Moved to the background ${person ? 'by the user ' : ''}after ${s} s`, memberBehind: (name) => `Member ${name} is running in the background`, memberTold: (name) => `Added to the work of member ${name}`,
  held: 'not run', heldAfter: 'An earlier step was moved to the background', heldPython: 'Python was running other code in the background',
  no: { person: 'Refused by the user', noOne: 'Approval was needed, but no one was available', rule: 'Blocked by a saved rule', readOnly: 'The permission mode is Read-only', keys: 'API keys and browser data cannot be read', home: 'sccode’s data folder cannot be written to', address: 'This kind of address is not supported', spent: 'The usage limit is reached' },
  ends: { cut: 'The reply reached the model’s output limit', person: 'The user stopped it', agent: 'The agent stopped it', readOnly: 'The permission mode was changed to Read-only', app: 'sccode was closed', budget: 'The usage limit is reached', lost: 'sccode stopped while it ran' },
  lefts: { named: 'Next step named, not carried out', written: 'Tool call written as text, not run', empty: 'No final reply', commentary: 'Only a note on the way, no final reply' },
  asked: (n) => some(n, 'request'), came: (n, near, share) => `${near ? 'about ' : ''}${n} tokens read${share === undefined ? '' : ` (${share} from the cache)`}`, wrote: (n, near) => `${near ? 'about ' : ''}${n} written`,
  failures: { key: 'Invalid API key', forbidden: 'No permission', quota: 'Quota used up', model: 'Model not found', address: 'Incorrect API address', 'too-large': 'Request too large', blocked: 'Content blocked by the model service', rate: 'Too many requests', overloaded: 'Model service overloaded', service: 'Model service error', unreachable: 'The model service could not be reached', certificate: 'Certificate not trusted', proxy: 'Proxy unavailable', request: 'Request rejected' },
  record: 'The session’s record could not be written',
};

export const WORDS: Readonly<Record<Language, Words>> = { zh, en };

/** How something ended, in a word, and why, where there is more to say. */
export interface End {
  readonly what: string;
  readonly why: string;
  /** It has not: it goes on, or did after the step. */
  readonly open?: true;
}
export const endSaid = ({ what, why }: End, words: Words): string => (why === '' ? what : `${what}${words.colon}${why}`);

/** A model as the record names it, `<connection> (<model>) thinking=<level>`, by the first two. */
export function modelSaid(label: string, words: Words): string {
  const [, name, id] = /^(.*?)(?: \((.*)\))?(?: thinking=\S+)?$/.exec(label)!;
  return id === undefined || id === name ? name! : `${name!}${words.aside(id)}`;
}

/** Why a model did not answer; `said`: in its service's own words. */
export function failureSaid(kind: FailureKind | undefined, said: string, words: Words): string {
  // Not the service's doing.
  const what = notWritten(said) ? words.record : kind === undefined || kind === 'other' ? undefined : words.failures[kind];
  return what === undefined ? said : said === '' ? what : `${what}${words.aside(said)}`;
}

/** `goesOn`: the session is at work, so a turn without an end has one to come. `error`: what is said of a failure. */
export function turnEnd({ state, left, failure, endedBy }: TurnView, error: string, words: Words, goesOn: boolean): End {
  switch (state) {
    case 'running':
      return goesOn ? { what: words.going, why: '', open: true } : { what: words.cut, why: words.ends.lost };
    case 'done':
      return left === undefined ? { what: words.done, why: '' } : { what: words.short, why: words.lefts[left] };
    case 'cut':
      return { what: words.short, why: words.ends.cut };
    case 'stopped':
      return endedBy === 'app' ? { what: words.cut, why: words.ends.app } : { what: words.stopped, why: endedBy === undefined ? '' : words.ends.person };
    case 'budget':
      return { what: words.stopped, why: words.ends.budget };
    case 'lost':
      return { what: words.cut, why: words.ends.lost };
    case 'failed':
      return { what: words.failed, why: failureSaid(failure, error, words) };
  }
}

/** What an export's words are put together with; `hide`: takes what is the person's alone out of a text (`private.ts`). */
export interface Saying {
  readonly words: Words;
  readonly hide: (text: string) => string;
}

/** What the lock says of a refusal is told to the model, in English. */
function refusalSaid({ by, rule, note = '', words: said = /\nThey said: ([\s\S]*)$/.exec(note)?.[1] }: NonNullable<CallView['gate']>, { words, hide }: Saying): string {
  if (by === 'person') return `${words.no.person}${said === undefined ? '' : words.aside(hide(said).replace(/\s+/g, ' ').trim())}`;
  if (by === 'budget') return words.no.spent;
  if (by === 'protected') return note.startsWith('sccode keeps its keys') ? words.no.keys : words.no.home;
  if (rule === 'no-one-to-ask') return words.no.noOne;
  if (rule === 'yours') return words.no.rule;
  if (rule === 'read-only') return words.no.readOnly;
  if (rule === 'address') return words.no.address;
  return hide(note).split('\n')[0]!;
}

type Noted = readonly [form: RegExp, said: (found: readonly string[], words: Words) => string];
/** The lines a command's and a script's result ends with (`hands/shell.ts`, `hands/python.ts`): how it ended. */
const HOW: readonly Noted[] = [
  [/^\(exit code (\d+)\)$/, ([, code], words) => words.code(code!)],
  [/^\(ended by (\w+)\)$/, ([, name], words) => words.signal(name!)],
  [/^\((?:stopped|interrupted) after ([\d.]+) s: it ran past its time(?:;[^\n]*)?\)$/, ([, s], words) => words.late(s!)],
  [/^\(not run: (\S+) could not be reached\)$/, ([, name], words) => words.unreached(name!)],
  [/^\(the connection to (\S+) broke while it ran:[^\n]*\)$/, ([, name], words) => words.broke(name!)],
  [/^\((?:could not run|Python could not start): ([^\n]*)\)$/, ([, why], words) => `${words.notStarted}${words.aside(why!)}`],
  [/^\(Python ended \((?:exit code (\d+)|by (\w+))\)(?:;[^\n]*)?\)$/, ([, code, name], words) => (code === undefined ? words.signal(name!) : words.code(code))],
];
/** And what is said beside that; of most there is nothing to tell a person. */
const BESIDE: readonly Noted[] = [
  [/^\(the lock lets nothing be written at (.+?)(?:, outside the project)?(?:; writable opens the folders it names)?\)$/, ([, where], words) => words.walled(where!)],
  [/^\((?:stopped(?::[^\n]*|;[^\n]*)?|the shell exited; |it did not stop when interrupted, |Python (?:started again|ended) |the session and its variables are kept|a figure (?:could not be kept: |it left open is in )|no output)[^\n]*\)$/, () => ''],
];
/** What a line has that says what went wrong. */
export const TELLS = /error|fail|denied|not permitted|timed? ?out|refused|not found|no such|cannot|can't|无法|失败|错误|拒绝/i;
/** What runs a script says of it that the script itself has said better. */
export const RUNNER = /^\W*(?:npm (?:ERR!|error)\s*(?:$|A complete log|Lifecycle script|code|errno|syscall|path|workspace|location|command)|ELIFECYCLE|(?:error )?Command failed with exit code|error: script "|make(?:\[\d+\])?: \*\*\*)/i;

/** Why a step failed, by its result: how the command ended, and the last line that says what went wrong; of any other step, its first. */
function whyFailed(tool: string, text: string, words: Words): string {
  const lines = text.split('\n').flatMap((line) => (line.trim() === '' ? [] : [line.trim()]));
  if (tool !== 'shell' && tool !== 'python') return lines[0] ?? '';
  const said = (notes: readonly Noted[]): string | undefined => {
    for (const [form, say] of notes) {
      const found = form.exec(lines.at(-1) ?? '');
      if (found !== null) return say(found, words);
    }
    return undefined;
  };
  let [how, beside] = ['', ''];
  for (; ; lines.pop()) {
    const [ended, besides] = [said(HOW), said(BESIDE)];
    if (ended === undefined && besides === undefined) break;
    how = ended ?? how;
    beside = `${besides === undefined || besides === '' ? '' : words.aside(besides)}${beside}`;
  }
  const own = lines.filter((line) => !RUNNER.test(line));
  const line = own.findLast((one) => TELLS.test(one)) ?? own.at(-1) ?? lines.at(-1) ?? '';
  return `${[how, line].filter((one) => one !== '').join(words.colon)}${beside}`;
}

/** What came of a step: how it ended, where it did not simply do what it was to; and what it gave, to be shown. */
export interface Came {
  readonly end?: End;
  readonly text: string;
}
/**
 * What a step that left its work in the background came back with, by its tool (`hands/shell.ts`, `hands/python.ts`,
 * `crew.ts`): said to the model, and in other words to a person. What it had printed by then stays.
 */
const STARTED: Noted = [/^Running in the background as job \S+\. What it prints goes to [^\n]*(?:\nSo far it printed:(?=\n))?/, (_, words) => words.behind];
const MOVED: Noted = [/(?:^|\n)\((?:still running|(the person) moved it to the background) after ([\d.]+) s: it goes on(?: in the background)? as job [^\n]*\)(?=\n|$)/, ([, person, s], words) => words.movedBehind(s!, person !== undefined)];
const BEHIND: Readonly<Record<string, readonly Noted[]>> = {
  shell: [STARTED, MOVED],
  python: [MOVED],
  member: [
    [/^Member (.+?) (?:is working on it|goes on with it); you are told when it ends\.(?: [^\n]*)?$/, ([, name], words) => words.memberBehind(name!)],
    [/^Member (.+?) is told: it sees it before its next question; you are told when it ends\.$/, ([, name], words) => words.memberTold(name!)],
  ],
};
/** What one came back with that was not begun, for something was at work there (`steps.ts`, `hands/python.ts`). */
const HELD: readonly Noted[] = [
  [/^Not run: it was to come after \S+, which goes on in the background\.$/, (_, words) => words.heldAfter],
  [/^Not run: Python is at work on job /, (_, words) => words.heldPython],
];
function leftAtWork(tool: string, text: string, words: Words): Came | undefined {
  for (const [form, say] of BEHIND[tool] ?? []) {
    const found = form.exec(text);
    if (found === null) continue;
    const printed = `${text.slice(0, found.index)}${text.slice(found.index + found[0].length)}`.replace(/^\n+/, '');
    return { end: { what: say(found, words), why: printed.trim(), open: true }, text: printed };
  }
  return undefined;
}

/** `text`: its result's words, hidden already; `goesOn`: its turn is under way, so one without a result has one to come. */
export function cameOf({ tool, gate, result, nested }: Pick<CallView, 'tool' | 'gate' | 'result' | 'nested'>, text: string, saying: Saying, goesOn: boolean): Came {
  const { words } = saying;
  // Of a command that calls the library, the call within is what was refused.
  const no = gate?.allow === false ? gate : result?.ok === false ? nested.find((one) => one.gate?.allow === false)?.gate : undefined;
  if (no?.rule === 'stopped') return { end: { what: words.stopped, why: words.neverRan }, text: '' };
  if (no !== undefined) return { end: { what: words.refused, why: refusalSaid(no, saying) }, text: no === gate ? '' : text };
  if (result === undefined) return { end: goesOn ? { what: words.going, why: '', open: true } : { what: words.cut, why: words.unknown }, text: '' };
  if (result.ok) return leftAtWork(tool, text, words) ?? { text };
  if (result.lost === true) return { end: { what: words.cut, why: text.startsWith('Not run: ') ? words.neverRan : words.unknown }, text: '' };
  if (result.stopped === true) return { end: { what: words.stopped, why: '' }, text };
  for (const [form, say] of HELD) if (form.test(text)) return { end: { what: words.held, why: say([], words) }, text: '' };
  return { end: { what: words.failed, why: whyFailed(tool, text, words) }, text };
}

/** How what a call left at work in the background ended, told as if its turn had waited for it. `text`: of one that failed, hidden already. */
export function laterSaid(how: How, tool: string, text: string, words: Words): Required<Came> {
  switch (how.end) {
    case 'done':
      return { end: { what: words.done, why: '' }, text: '' };
    case 'failed':
      return { end: { what: words.failed, why: whyFailed(tool, text, words) }, text };
    case 'stopped':
      return { end: { what: words.stopped, why: how.by === undefined ? '' : words.ends[how.by] }, text: '' };
    case 'cut':
      return { end: { what: words.cut, why: how.by === 'unknown' ? words.unknown : words.ends[how.by] }, text: '' };
  }
}
