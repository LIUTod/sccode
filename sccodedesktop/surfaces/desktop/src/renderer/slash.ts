/**
 * The input's commands: what can be done, each with a name in the window's language and a command to
 * type (`/compact`). A slash at the very start of the input opens the menu; what follows narrows it, by the command,
 * its other names, the name in the window, or the initials of the Chinese name; words after a space are the command's
 * own (`/goal fix the tests`), completed where there is a list (`/model fast`). People arrive with other tools'
 * commands in their fingers, so each has those names too.
 *
 * Here are the rules only, over what there is: nothing is done here (`commands.ts`), and nothing is drawn
 * (`fnmenu.tsx`). A choice for the agent (a skill, remember, schedule) becomes the person's own sentence, and nothing
 * more is said to the model.
 */

import type { GoalDraft } from './goaldraft.ts';
import { phrase, t } from './i18n.ts';
import type { IconName } from './icons.tsx';

export type FnGroup = 'session' | 'skills' | 'agent' | 'choose' | 'look' | 'add';
/** What a command's words are chosen from. */
export type FnList = 'goal' | 'models' | 'thinking' | 'modes' | 'themes' | 'sessions';

export interface Fn {
  readonly id: string;
  readonly group: FnGroup;
  /** A phrase, translated where shown; a skill's own name otherwise (`own`). */
  readonly name: string;
  readonly hint: string;
  /** Done at once; goes on in the input (words of its own are wanted); handed to the agent as words; opens something. */
  readonly how: 'now' | 'type' | 'agent' | 'open';
  /** What an opening row says on its right (a count, a key). */
  readonly side?: string;
  readonly icon: IconName;
  /** The name and hint are the thing's own words, not phrases. */
  readonly own?: true;
  /** What is typed after the slash. */
  readonly command?: string;
  /** Other names it answers to. */
  readonly also?: readonly string[];
  /** The Chinese name's sound: whole, and its initials. */
  readonly sound?: string;
  /** What may be typed after it, as the menu shows it; `need`: it does nothing without. */
  readonly takes?: { readonly what: string; readonly need?: true };
  readonly list?: FnList;
  /** For a value of a list: the command it is a value of, and what is given to it. */
  readonly of?: { readonly id: string; readonly value: string };
  /** Listed, and not to be chosen now; its hint says why. */
  readonly off?: true;
}

/** What there is around the input: what a command needs to be offered. */
export interface Has {
  /** A session of the person's in front (not a member's, not the workbench). */
  readonly session: boolean;
  /** It has a turn. */
  readonly turns: boolean;
  /** Any session in front, a member's too. */
  readonly open?: boolean;
  readonly running?: boolean;
}

type Needs = 'any' | 'open' | 'session' | 'turns' | 'running';
interface Row extends Fn {
  readonly needs: Needs;
}

const ROWS: readonly Row[] = [
  { id: 'goal', group: 'session', needs: 'session', command: 'goal', name: phrase('目标'), sound: 'mubiao mb', hint: phrase('设定任务和上限，自动执行到完成'), how: 'type', icon: 'flag', takes: { what: phrase('要完成的任务') }, list: 'goal' },
  { id: 'aside', group: 'session', needs: 'session', command: 'btw', also: ['side', 'aside', 'ask'], name: phrase('单独问'), sound: 'danduwen ddw sbw', hint: phrase('不进入对话，运行中也可提问；回答显示在输入框上方或窗口右侧'), how: 'type', icon: 'aside', takes: { what: phrase('问题'), need: true } },
  { id: 'find', group: 'session', needs: 'open', command: 'find', also: ['search', 'grep'], name: phrase('查找本会话'), sound: 'chazhaobenhuihua czbhh cz', hint: phrase('在当前会话中查找文字，逐处跳转'), how: 'now', icon: 'search', takes: { what: phrase('要查找的文字') } },
  { id: 'compact', group: 'session', needs: 'turns', command: 'compact', also: ['summarize', 'compress'], name: phrase('压缩上下文'), sound: 'yasuoshangxiawen ysxsw yssxw ys', hint: phrase('把此前的内容压缩为摘要；完整记录保留'), how: 'now', icon: 'compress', takes: { what: phrase('要保留的内容') } },
  { id: 'run', group: 'session', needs: 'any', command: 'sh', also: ['bash', 'shell', 'exec', 'cmd'], name: phrase('运行命令'), sound: 'yunxingmingling yxml yx', hint: phrase('在项目文件夹中运行，不经过模型'), how: 'type', icon: 'terminal', side: '!', takes: { what: phrase('命令'), need: true } },
  { id: 'folder', group: 'session', needs: 'session', command: 'add-dir', also: ['folder', 'dir'], name: phrase('添加文件夹'), sound: 'tianjiawenjianjia tjwjj', hint: phrase('本会话同时在另一个文件夹中读写和执行命令'), how: 'open', icon: 'folder' },
  { id: 'fork', group: 'session', needs: 'turns', command: 'fork', also: ['branch'], name: phrase('新会话继续'), sound: 'xinhuihuajixu xhhjx jx lk', hint: phrase('新会话包含到此为止的对话'), how: 'now', icon: 'branch' },
  { id: 'new', group: 'session', needs: 'any', command: 'new', name: phrase('新会话'), sound: 'xinhuihua xhh', hint: phrase('在同一项目中，使用新标签打开'), how: 'now', icon: 'plus' },
  { id: 'clear', group: 'session', needs: 'session', command: 'clear', also: ['reset'], name: phrase('重新开始'), sound: 'chongxinkaishi cxks', hint: phrase('在此标签中开始新会话；原会话保留'), how: 'now', icon: 'refresh' },
  { id: 'resume', group: 'session', needs: 'any', command: 'resume', also: ['sessions', 'history', 'continue'], name: phrase('会话|tabs'), sound: 'huihua hh lishihuihua lshh ls', hint: phrase('打开以前的会话并继续'), how: 'open', icon: 'clock', takes: { what: phrase('会话标题') }, list: 'sessions' },
  { id: 'undo', group: 'session', needs: 'turns', command: 'undo', also: ['rewind', 'checkpoint', 'revert'], name: phrase('回退'), sound: 'huitui ht chexiao cx', hint: phrase('回到某一轮之前，撤销之后的对话和文件改动'), how: 'open', icon: 'undo' },
  { id: 'copy', group: 'session', needs: 'open', command: 'copy', name: phrase('复制上一条回复'), sound: 'fuzhishangyitiaohuifu fzsythf fz', hint: phrase('Markdown 原文'), how: 'now', icon: 'copy' },
  { id: 'export', group: 'session', needs: 'turns', command: 'export', also: ['save'], name: phrase('导出'), sound: 'daochu dc', hint: phrase('将当前对话存为 Markdown'), how: 'now', icon: 'export' },
  { id: 'stop', group: 'session', needs: 'running', command: 'stop', also: ['cancel', 'abort'], name: phrase('停止'), sound: 'tingzhi tz', hint: phrase('停止当前一轮'), how: 'now', icon: 'stop' },

  { id: 'remember', group: 'agent', needs: 'any', command: 'remember', also: ['note', 'memo'], name: phrase('记住…'), sound: 'jizhu jz', hint: phrase('输入要记住的内容，存为 Agent 笔记并附上原文'), how: 'agent', icon: 'book', takes: { what: phrase('要记住的内容'), need: true } },
  { id: 'schedule', group: 'agent', needs: 'any', command: 'schedule', also: ['loop', 'cron', 'every'], name: phrase('定时…'), sound: 'dingshi ds', hint: phrase('输入时间和任务内容，添加为定时任务'), how: 'agent', icon: 'calendar', takes: { what: phrase('时间和任务内容'), need: true } },
  { id: 'init', group: 'agent', needs: 'any', command: 'init', name: phrase('写项目说明'), sound: 'xiexiangmushuoming xxmsm', hint: phrase('在项目中编写 AGENTS.md，每个会话开始时读取'), how: 'agent', icon: 'doc' },

  { id: 'model', group: 'choose', needs: 'any', command: 'model', also: ['models'], name: phrase('模型'), sound: 'moxing mx', hint: phrase('下一步起生效'), how: 'open', icon: 'chip', takes: { what: phrase('模型名称') }, list: 'models' },
  { id: 'thinking', group: 'choose', needs: 'any', command: 'think', also: ['thinking', 'effort', 'reasoning'], name: phrase('思考强度'), sound: 'sikaoqiangdu skqd sk', hint: phrase('下一步起生效'), how: 'open', icon: 'think', takes: { what: phrase('关、低、中、高、极高、最高') }, list: 'thinking' },
  { id: 'mode', group: 'choose', needs: 'any', command: 'permissions', also: ['permission', 'mode', 'approvals', 'allowed-tools', 'yolo'], name: phrase('权限'), sound: 'quanxian qx', hint: phrase('立即生效'), how: 'open', icon: 'shield', takes: { what: phrase('默认、自动、完全放行') }, list: 'modes' },
  { id: 'theme', group: 'choose', needs: 'any', command: 'theme', also: ['color'], name: phrase('主题'), sound: 'zhuti zt', hint: phrase('浅色、深色、跟随系统或跟随壁纸'), how: 'open', icon: 'eye', takes: { what: phrase('浅色、深色、跟随系统、壁纸') }, list: 'themes' },

  { id: 'context', group: 'look', needs: 'open', command: 'context', also: ['ctx', 'budget'], name: phrase('上下文和用量上限'), sound: 'shangxiawenheyongliangshangxian sxwhylsx sxw ys', hint: phrase('上下文的大小、内容和剩余用量'), how: 'open', icon: 'gauge' },
  { id: 'changes', group: 'look', needs: 'open', command: 'diff', also: ['changes', 'review'], name: phrase('本会话的改动'), sound: 'benhuihuadegaidong bhhdgd gd', hint: phrase('每个文件的改动'), how: 'open', icon: 'diff' },
  { id: 'files', group: 'look', needs: 'open', command: 'files', name: phrase('文件'), sound: 'wenjian wj xiangmuwenjian xmwj shengchengdewenjian scdwj', hint: phrase('项目文件，以及会话生成的图片和长输出'), how: 'open', icon: 'files' },
  { id: 'members', group: 'look', needs: 'session', command: 'agents', also: ['members', 'subagents'], name: phrase('成员'), sound: 'chengyuan cy', hint: phrase('并行运行的成员及其进度'), how: 'open', icon: 'members' },
  { id: 'usage', group: 'look', needs: 'any', command: 'usage', also: ['cost', 'stats', 'tokens'], name: phrase('用量'), sound: 'yongliang yl', hint: phrase('按日期和模型统计的 token'), how: 'open', icon: 'bars' },
  { id: 'memory', group: 'look', needs: 'any', command: 'memory', also: ['memories', 'notes'], name: phrase('记忆'), sound: 'jiyi jy', hint: phrase('已保存的 Agent 笔记，可查看、编辑和删除'), how: 'open', icon: 'book' },
  { id: 'skills', group: 'look', needs: 'any', command: 'skills', name: phrase('技能'), sound: 'jineng jn', hint: phrase('已有的技能及其内容'), how: 'open', icon: 'bolt' },
  { id: 'mcp', group: 'look', needs: 'any', command: 'mcp', also: ['services', 'connectors', 'plugins'], name: phrase('MCP 服务'), sound: 'mcpfuwu fuwu fw', hint: phrase('已连接的服务及其工具'), how: 'open', icon: 'external' },
  { id: 'servers', group: 'look', needs: 'any', command: 'servers', also: ['ssh', 'server', 'hosts'], name: phrase('服务器'), sound: 'fuwuqi fwq', hint: phrase('已添加的服务器：状态、记录和终端'), how: 'open', icon: 'server' },
  { id: 'tasks', group: 'look', needs: 'any', command: 'tasks', also: ['schedules', 'crons'], name: phrase('定时任务'), sound: 'dingshirenwu dsrw', hint: phrase('已设置的定时任务'), how: 'open', icon: 'calendar' },
  { id: 'models', group: 'look', needs: 'any', command: 'providers', also: ['login', 'keys', 'connect'], name: phrase('模型和密钥'), sound: 'moxinghemiyao mxhmy my', hint: phrase('模型服务的地址和密钥'), how: 'open', icon: 'chip' },
  { id: 'computer', group: 'look', needs: 'any', command: 'doctor', also: ['status', 'env'], name: phrase('本机环境'), sound: 'benjihuanjing bjhj', hint: phrase('沙箱、git、Python 和代理是否可用'), how: 'open', icon: 'monitor' },
  { id: 'settings', group: 'look', needs: 'any', command: 'settings', also: ['config', 'preferences'], name: phrase('设置'), sound: 'shezhi sz', hint: phrase('外观、语言、通知、权限'), how: 'open', icon: 'sliders' },
  { id: 'keys', group: 'look', needs: 'any', command: 'shortcuts', also: ['keyboard', 'hotkeys', 'keybindings'], name: phrase('快捷键'), sound: 'kuaijiejian kjj', hint: phrase('全部快捷键，包括排队发送和停止'), how: 'open', icon: 'keyboard' },
  { id: 'help', group: 'look', needs: 'any', command: 'help', also: ['?', 'commands'], name: phrase('功能列表'), sound: 'gongnengliebiao gnlb minglingliebiao mllb', hint: phrase('列出可用的功能'), how: 'open', icon: 'question' },
];

const GROUP_ORDER: readonly FnGroup[] = ['session', 'skills', 'agent', 'choose', 'look'];

export interface Skill {
  readonly name: string;
  readonly description: string;
}

/** One thing a list offers for a command's words: what is given to it, its name, and more about it. */
export interface Value {
  readonly value: string;
  readonly name: string;
  readonly hint?: string;
  /** Other ways to say it (a Chinese level typed in English). */
  readonly also?: readonly string[];
}
export type Lists = Partial<Readonly<Record<FnList, readonly Value[]>>>;

const usable = (needs: Needs, has: Has): boolean => (needs === 'any' ? true : needs === 'open' ? has.open === true || has.session : needs === 'session' ? has.session : needs === 'running' ? has.running === true && has.session : has.turns);
const nameOf = (item: Fn): string => (item.own === true ? item.name : t(item.name));
const hintOf = (item: Fn): string => (item.own === true ? item.hint : t(item.hint));

/** Everything that can be done here, by group: the session's own, the skills, the agent's, the choices, the windows. */
export function commandsOf(skills: readonly Skill[], has: Has): Fn[] {
  const own = ROWS.filter((row) => usable(row.needs, has)).map(({ needs: _needs, ...item }): Fn => item);
  const taken = new Set(ROWS.flatMap((row) => [row.command ?? '', ...(row.also ?? [])]));
  const theirs = skills.map((skill): Fn => {
    // A skill named like a command of the window's is reached by `/skill:name`; one with a space in it, from the menu.
    const command = /[\s/]/.test(skill.name) ? undefined : taken.has(skill.name.toLowerCase()) ? `skill:${skill.name}` : skill.name;
    return { id: `skill:${skill.name}`, group: 'skills', name: skill.name, hint: skill.description, how: 'agent', icon: 'bolt', own: true, takes: { what: phrase('补充说明') }, ...(command === undefined ? {} : { command, also: [`skill:${skill.name}`] }) };
  });
  return GROUP_ORDER.flatMap((group) => (group === 'skills' ? theirs : own.filter((item) => item.group === group)));
}

/** The `+` menu: pictures and files first, the skills one step further, what is used most, then everything. */
export function plusOf(skills: number, has: Has): Fn[] {
  const often = commandsOf([], has).filter((item) => item.id === 'aside' || item.id === 'goal' || item.id === 'compact').sort((a, b) => ['aside', 'goal', 'compact'].indexOf(a.id) - ['aside', 'goal', 'compact'].indexOf(b.id));
  return [
    { id: 'attach', group: 'add', name: phrase('图片或文件…'), hint: phrase('也可拖入或粘贴截图'), how: 'open', icon: 'image' },
    { id: 'mention', group: 'add', name: phrase('引用文件或会话'), hint: phrase('项目文件、其他会话、Agent 笔记'), how: 'type', side: '@', icon: 'doc' },
    ...(skills === 0 ? [] : [{ id: 'pick-skill', group: 'add', name: phrase('技能'), hint: phrase('使用一个技能'), how: 'open', side: t('{n} 个', { n: skills }), icon: 'bolt' } satisfies Fn]),
    ...often,
    { id: 'all', group: 'add', name: phrase('全部功能'), hint: '', how: 'open', side: '/', icon: 'right' },
  ];
}

/** Folders at the root of a file system: `/tmp is full` is about a folder, not a command. */
const ROOTS: ReadonlySet<string> = new Set(['tmp', 'etc', 'usr', 'var', 'home', 'opt', 'bin', 'sbin', 'dev', 'lib', 'mnt', 'media', 'root', 'proc', 'sys', 'srv', 'boot', 'run', 'private', 'users', 'applications', 'library', 'volumes', 'system']);

/** What is typed of a command: its name, and the words after it once there is a space. */
export interface Typed {
  readonly name: string;
  readonly words?: string;
}

/** The command typed at the very start of the input; undefined for any other text, a path among them (`/usr/bin`). */
export function typedCommand(text: string): Typed | undefined {
  const found = /^\/([^\s/]*)(?:\s([\s\S]*))?$/u.exec(text);
  if (found === null) return undefined;
  const name = found[1]!;
  const words = found[2];
  if (name === '' && words !== undefined) return undefined;
  if (/\.\w/.test(name) || ROOTS.has(name.toLowerCase())) return undefined;
  return { name, ...(words === undefined ? {} : { words }) };
}

/** How well a row answers what was typed, 0 the best; undefined: not at all. */
function rankOf(item: Fn, wanted: string): number | undefined {
  const command = item.command?.toLowerCase() ?? '';
  const also = (item.also ?? []).map((name) => name.toLowerCase());
  const names = [nameOf(item).toLowerCase(), item.name.toLowerCase()];
  const sounds = (item.sound ?? '').split(' ').filter((one) => one !== '');
  if (command === wanted) return 0;
  if (also.includes(wanted)) return 1;
  if (command.startsWith(wanted)) return 2;
  if (names.some((name) => name.startsWith(wanted))) return 3;
  if (also.some((name) => name.startsWith(wanted))) return 4;
  if (sounds.some((sound) => sound.startsWith(wanted))) return 5;
  if (names.some((name) => name.includes(wanted))) return 6;
  if (wanted.length > 1 && command.includes(wanted)) return 7;
  // What it says of itself is looked at only when nothing is named so.
  if ([hintOf(item), item.hint].some((text) => text.toLowerCase().includes(wanted))) return 9;
  return undefined;
}

/** The rows for what is typed of a name, the best first; those only said to be so when nothing is named so. */
export function narrowed(items: readonly Fn[], name: string): Fn[] {
  const wanted = name.trim().toLowerCase();
  if (wanted === '') return [...items];
  const ranked = items.flatMap((item, at) => {
    const rank = rankOf(item, wanted);
    return rank === undefined ? [] : [{ item, rank, at }];
  });
  const named = ranked.some((one) => one.rank < 9) ? ranked.filter((one) => one.rank < 9) : ranked;
  return named.sort((a, b) => a.rank - b.rank || a.at - b.at).map((one) => one.item);
}

/** The command of exactly this name (or one of its other names). */
export const commandNamed = (items: readonly Fn[], name: string): Fn | undefined => {
  const wanted = name.toLowerCase();
  return items.find((item) => item.command?.toLowerCase() === wanted) ?? items.find((item) => (item.also ?? []).some((one) => one.toLowerCase() === wanted));
};

/** How many letters apart two names are, a swap of two neighbours counting as one. */
export function apart(a: string, b: string): number {
  const rows = Array.from({ length: a.length + 1 }, (_, i) => Array.from({ length: b.length + 1 }, (_, j) => (i === 0 ? j : j === 0 ? i : 0)));
  for (let i = 1; i <= a.length; i += 1) {
    for (let j = 1; j <= b.length; j += 1) {
      const same = a[i - 1] === b[j - 1] ? 0 : 1;
      rows[i]![j] = Math.min(rows[i - 1]![j]! + 1, rows[i]![j - 1]! + 1, rows[i - 1]![j - 1]! + same);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) rows[i]![j] = Math.min(rows[i]![j]!, rows[i - 2]![j - 2]! + 1);
    }
  }
  return rows[a.length]![b.length]!;
}

/** The command nearest to a name there is none of: a slip or two away, and fewer than half its letters. */
export function nearest(items: readonly Fn[], name: string): Fn | undefined {
  const wanted = name.toLowerCase();
  let best: { readonly item: Fn; readonly far: number } | undefined;
  for (const item of items) {
    for (const one of [item.command ?? '', ...(item.also ?? [])]) {
      if (one === '') continue;
      const far = apart(wanted, one.toLowerCase());
      if (far <= 2 && far * 2 < Math.max(wanted.length, one.length) && (best === undefined || far < best.far)) best = { item, far };
    }
  }
  return best?.item;
}

/** What the menu shows for what is typed. */
export type Menu =
  /** The commands that answer to it, the best first; `query`: marked in their names. */
  | { readonly kind: 'commands'; readonly query: string; readonly items: readonly Fn[] }
  /** A command and the words given to it. */
  | { readonly kind: 'words'; readonly items: readonly [Fn]; readonly words: string }
  /** A command and what its words can be; none: nothing there is called that. */
  | { readonly kind: 'values'; readonly command: Fn; readonly query: string; readonly items: readonly Fn[] }
  /** No command is called that: the nearest one, and sending it as text. Nothing is chosen until the person does. */
  | { readonly kind: 'unknown'; readonly name: string; readonly items: readonly Fn[] };

const AS_TEXT: Fn = { id: 'as-text', group: 'add', name: phrase('作为文字发送'), hint: phrase('交给 Agent，不执行功能'), how: 'now', icon: 'send' };

function valuesOf(command: Fn, values: readonly Value[], typed: string): Fn[] {
  const wanted = typed.trim().toLowerCase();
  const rank = (one: Value): number | undefined => {
    const names = [one.value, one.name, ...(one.also ?? [])].map((name) => name.toLowerCase());
    if (wanted === '' || names.includes(wanted)) return 0;
    if (names.some((name) => name.startsWith(wanted))) return 1;
    return names.some((name) => name.includes(wanted)) || (one.hint ?? '').toLowerCase().includes(wanted) ? 2 : undefined;
  };
  return values
    .flatMap((one, at) => ((r) => (r === undefined ? [] : [{ one, r, at }]))(rank(one)))
    .sort((a, b) => a.r - b.r || a.at - b.at)
    .map(({ one }): Fn => ({ id: `${command.id}=${one.value}`, group: command.group, name: one.name, hint: one.hint ?? '', how: 'now', icon: command.icon, own: true, of: { id: command.id, value: one.value } }));
}

export function menuFor(typed: Typed, items: readonly Fn[], lists: Lists): Menu {
  const exact = commandNamed(items, typed.name);
  if (typed.words !== undefined && exact !== undefined) {
    const values = exact.list === undefined ? undefined : lists[exact.list];
    if (values !== undefined) {
      const found = valuesOf(exact, values, typed.words);
      // A goal's words are its own unless they are one of the few it knows (`pause`).
      if (exact.id !== 'goal' || (typed.words.trim() !== '' && found.some((one) => one.of?.value === typed.words!.trim().toLowerCase()))) return { kind: 'values', command: exact, query: typed.words.trim(), items: exact.id === 'goal' ? found.slice(0, 1) : found };
    }
    return { kind: 'words', items: [exact], words: typed.words.trim() };
  }
  const found = typed.words === undefined ? narrowed(items, typed.name) : [];
  if (found.length > 0) return { kind: 'commands', query: typed.name, items: found };
  const near = nearest(items, typed.name);
  return { kind: 'unknown', name: typed.name, items: [...(near === undefined ? [] : [near]), AS_TEXT] };
}

/** What Tab leaves in the input for a row: the command and a space, or the value it stands for. */
export function completed(menu: Menu, item: Fn): string | undefined {
  if (item.of !== undefined) return menu.kind === 'values' && menu.command.command !== undefined ? `/${menu.command.command} ${item.own === true && item.of.id === 'resume' ? item.name : item.of.value}` : undefined;
  return item.command === undefined ? undefined : `/${item.command} `;
}

/** A mark in the input: a skill, remember, schedule, a question asked aside, or a goal with its budget. */
export interface Chip {
  readonly kind: 'skill' | 'remember' | 'schedule' | 'aside' | 'goal';
  readonly name: string;
  readonly goal?: GoalDraft;
}

/** The mark and the words typed after it, as the sentence the person sends. */
export function chipWords(chip: Chip, rest: string): string {
  const words = rest.trim();
  if (chip.kind === 'aside' || chip.kind === 'goal') return words;
  if (chip.kind === 'skill') return words === '' ? t('使用技能 {name}', { name: chip.name }) : t('使用技能 {name}：{words}', { name: chip.name, words });
  if (chip.kind === 'remember') return t('记住：{words}', { words });
  return t('添加定时任务：{words}', { words });
}
