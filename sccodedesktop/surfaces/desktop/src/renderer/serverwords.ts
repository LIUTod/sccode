/** What is said of the person's servers (`servers.ts`): how each stands, what is wrong, what happened, and how a connection goes. Pure. */

import type { DialWhy, NotTaken, ReadingView, ServerComing, ServerNews, ServerNote, ServerReading, ServerStep, ServerView, ServiceNow } from '@sccode/session/requests/servers';

import { bridge } from './bridge.ts';
import { folderNames } from './historyrows.ts';
import { phrase, t } from './i18n.ts';
import { percent } from './meters.ts';
import type { Link } from './servicechain.ts';
import { goneOn } from './stepview.ts';

export const NAMES: Readonly<Record<ServerReading, () => string>> = { cpu: () => 'CPU', memory: () => t('内存'), disk: () => t('磁盘') };
export const share = (of: number): string => `${String(percent(of))}%`;

const UNITS = ['B', 'KB', 'MB', 'GB', 'TB', 'PB'];
/** So many bytes in this unit: `9.3`, `310`. */
const inUnit = (bytes: number, unit: number): string => {
  const n = bytes / 1024 ** unit;
  return n >= 99.95 ? String(Math.round(n)) : n.toFixed(1).replace(/\.0$/, '');
};
const unitOf = (bytes: number): number => Math.min(UNITS.length - 1, Math.max(0, Math.floor(Math.log(Math.max(bytes, 1)) / Math.log(1024) + 1e-9)));
export const sized = (bytes: number): string => `${inUnit(bytes, unitOf(bytes))} ${UNITS[unitOf(bytes)]!}`;
/** `14.9 / 16 GB`: both in the unit of all there is. */
export const ofAll = (used: number, all: number): string => `${inUnit(used, unitOf(all))} / ${inUnit(all, unitOf(all))} ${UNITS[unitOf(all)]!}`;
export const rate = (bytes: number): string => (bytes < 1024 ? '0 KB/s' : `${sized(bytes)}/s`);
/** What a reading comes to: the cores, or how much of how much; which disk, where it is not the system's own. */
export const aboutOf = ({ id, used, all, at }: ReadingView, cores: number | undefined): string =>
  id === 'cpu' ? (cores === undefined ? '' : t('{n} 核', { n: cores })) : used === undefined || all === undefined ? '' : `${id === 'disk' && at !== undefined && at !== '/' ? `${at} · ` : ''}${ofAll(used, all)}`;

const [MINUTE, HOUR, DAY] = [60_000, 3_600_000, 86_400_000];
/** How long something has lasted, by the minute from the first on. */
export function span(ms: number): string {
  if (ms < MINUTE) return goneOn(Math.max(0, ms));
  if (ms < HOUR) return t('{n} 分钟', { n: Math.floor(ms / MINUTE) });
  if (ms < DAY) {
    const [hours, minutes] = [Math.floor(ms / HOUR), Math.floor((ms % HOUR) / MINUTE)];
    return minutes === 0 ? t('{n} 小时', { n: hours }) : t('{h} 小时 {n} 分钟', { h: hours, n: minutes });
  }
  return t('{n} 天', { n: Math.floor(ms / DAY) });
}
export const lasted = (since: string | undefined): string => (since === undefined ? '' : span(Date.now() - Date.parse(since)));

// ---------- what is wrong

/** Why it cannot be reached, in a few words. */
const SHORT: Readonly<Record<DialWhy, string>> = {
  ssh: phrase('未找到 ssh 命令'),
  key: phrase('密钥文件权限过宽'),
  offline: phrase('本机未连接网络'),
  name: phrase('找不到此地址'),
  route: phrase('网络不可达'),
  timeout: phrase('连接超时'),
  refused: phrase('连接被拒绝'),
  closed: phrase('连接被关闭'),
  changed: phrase('指纹已改变'),
  declined: phrase('指纹未确认'),
  denied: phrase('登录被拒绝'),
  lost: phrase('连接中断'),
  silent: phrase('没有响应'),
  other: phrase('无法连接'),
};
export const shortWhy = (why: DialWhy | undefined): string => t(SHORT[why ?? 'other']);
const hostOf = (address: string): string => address.slice(address.lastIndexOf('@') + 1);
/** What keeps a session whose project lies on it from working there now, in a word or two; undefined: nothing does. */
export const keptBy = ({ asks, state, why }: Pick<ServerView, 'asks' | 'state' | 'why'>): { readonly words: string; readonly look: 'wait' | 'bad' } | undefined =>
  asks !== undefined ? { words: askLine(asks.kind), look: 'wait' } : state === 'away' ? { words: shortWhy(why), look: 'bad' } : undefined;
/** What it means and what can be done, one or two sentences; `said`: what ssh said last, which has the file it does not use. */
export function whyWords(why: DialWhy | undefined, address: string, said = ''): string {
  const at = hostOf(address);
  switch (why) {
    case 'ssh':
      return t('连接使用系统的 OpenSSH。安装后重试。');
    case 'key': {
      const file = /^Load key "([^"]+)"/m.exec(said)?.[1] ?? '';
      return bridge.platform === 'win32'
        ? t('本机的其他用户可以读取密钥文件 {file}，SSH 因此不使用它。在文件属性的「安全」中移除其他用户后重试。', { file })
        : t('本机的其他用户可以读取密钥文件，SSH 因此不使用它。在终端运行 {command} 后重试。', { command: `chmod 600 "${file}"` });
    }
    case 'offline':
      return t('网络恢复后自动重新连接。');
    case 'name':
      return t('地址 {at} 无法解析。检查拼写和 DNS 设置。', { at });
    case 'route':
      return t('本机网络中没有到 {at} 的路由。需要 VPN 时先连接 VPN。', { at });
    case 'timeout':
      return t('连接 {at} 超时。', { at });
    case 'refused':
      return t('{at} 拒绝连接：SSH 服务未运行，或端口不正确。', { at });
    case 'closed':
      return t('{at} 在登录前关闭了连接。', { at });
    case 'changed':
      return t('{at} 的指纹与本机记录的不一致。服务器重装或更换后会出现；原因不明时可能有人冒充这台服务器。核实后运行 ssh-keygen -R 删除旧记录，再重试。', { at });
    case 'declined':
      return t('指纹确认后才能连接。');
    case 'denied':
      return t('{at} 没有接受本机的密钥或输入的密码。', { at });
    case 'silent':
      return t('已登录，但读取状态没有响应。');
    case 'lost':
      return t('与 {at} 的连接已断开。', { at });
    default:
      return t('连接 {at} 未成功。', { at });
  }
}
/** Those that are tried again by themselves; the others wait for the person. */
export const triesAgain = (why: DialWhy | undefined): boolean => !['ssh', 'key', 'changed', 'declined', 'denied'].includes(why ?? '');
/** One that is there, and whose state cannot be read. */
export const unreadWords = ({ unread, system }: Pick<ServerView, 'unread' | 'system'>): string =>
  unread === 'rights' ? t('登录的账号没有读取系统状态的权限，因此没有读数、阈值和巡检。会话和终端可正常使用。') : t('{system} 的状态无法读取，因此没有阈值和巡检。会话和终端可正常使用。', { system: system ?? '' });
export const notAddedWords = (why: NotTaken): string =>
  why === 'there' ? t('此服务器已添加') : why === 'key' ? t('未找到密钥文件。选择该文件，或输入完整路径。') : t('地址无法识别，格式为 用户@地址，可加 -p 端口、-i 密钥文件、-J 跳板机');

const kindOf = (of: ServiceNow['kind']): string => (of === 'container' ? t('容器') : t('服务'));
/** What is wrong with it, in a line: `内存 93%`, `nginx 异常`. */
export function troubleLine({ trouble, readings }: Pick<ServerView, 'trouble' | 'readings'>): string {
  if (trouble === undefined) return '';
  if (trouble.what === 'service') return t('{name} 异常', { name: trouble.name });
  const reading = readings.find(({ id }) => id === trouble.what);
  return `${NAMES[trouble.what]()} ${reading === undefined ? '' : share(reading.of)}`.trim();
}
export function troubleTitle({ trouble, readings }: Pick<ServerView, 'trouble' | 'readings'>): string {
  if (trouble === undefined) return '';
  const time = lasted(trouble.since);
  if (trouble.what === 'service') return t('{what} {name} 异常，已持续 {time}', { what: kindOf(trouble.of), name: trouble.name, time });
  const reading = readings.find(({ id }) => id === trouble.what);
  // Under its line again, and not for long enough yet to be well.
  if (trouble.under !== undefined && reading !== undefined) return t('{name}超过 {n}，{time}前回落', { name: NAMES[trouble.what](), n: share(reading.line), time: lasted(trouble.under) });
  return t('{name} {now}，已持续 {time}', { name: NAMES[trouble.what](), now: reading === undefined ? '' : share(reading.of), time });
}
export function troubleWords({ trouble, readings }: Pick<ServerView, 'trouble' | 'readings'>): string {
  if (trouble === undefined || trouble.what === 'service') return '';
  const { most, what } = trouble;
  const line = readings.find(({ id }) => id === what)?.line;
  return [...(line === undefined ? [] : [t('阈值 {n}。', { n: share(line) })]), ...(most === undefined ? [] : [t('占用最多：{name}，{n}。', { name: most.name, n: what === 'memory' ? sized(most.of) : share(most.of) })])].join('');
}

/** How they stand together; `needs`: so many call for the person. That all are well is said once each was read. */
export const togetherWords = (list: readonly Pick<ServerView, 'state' | 'unread'>[], needs: number): string =>
  list.length === 0
    ? t('暂无服务器')
    : [t('{n} 台服务器', { n: list.length }), ...(needs > 0 ? [t('{n} 台需要处理', { n: needs })] : list.every(({ state, unread }) => state === 'ok' && unread === undefined) ? [t('全部正常')] : [])].join(' · ');

/** The projects that work with it, by name, the one that did last first. */
export const projectNames = ({ projects }: Pick<ServerView, 'projects'>): string => [...folderNames(projects).values()].join(t('、'));
/** The address it is known by, and what it is reached by where that is another: `203.0.113.12 · deploy@web-1.example`. */
export const reachedAt = ({ address, ip }: Pick<ServerView, 'address' | 'ip'>): string => (ip === undefined || address.includes(ip) ? address : `${ip} · ${address}`);

/** One line of it, for the list: what is going on, else the address it is known by. `at`: a session runs something there. */
export function lineOf(one: ServerView, at = false): string {
  if (one.asks !== undefined) return askLine(one.asks.kind);
  if (one.state === 'comes') return t('正在连接');
  if (one.state === 'away') return t('{why} · {time}', { why: shortWhy(one.why), time: lasted(one.since) });
  if (one.state === 'off') return t('已暂停监测');
  if (one.state === 'over') return troubleLine(one);
  if (at) return t('会话正在使用');
  if (one.ip !== undefined && one.ip !== one.name) return one.ip;
  if (one.unread !== undefined) return t('已连接，状态不可读取');
  const [cpu, memory] = [one.readings.find(({ id }) => id === 'cpu'), one.readings.find(({ id }) => id === 'memory')];
  return cpu === undefined || memory === undefined ? t('正在读取') : `CPU ${share(cpu.of)} · ${t('内存|line')} ${share(memory.of)}`;
}

type Tone = 'ok' | 'wait' | 'bad' | 'off';
export function serviceWords({ kind, is, up, again }: ServiceNow): { readonly words: string; readonly look: Tone } {
  const words = [...(kind === 'container' ? [t('容器')] : []), ...(is === 'bad' ? [t('异常')] : is === 'wait' ? [t('正在启动')] : up === undefined ? [] : [span(up * 1000)]), ...(again === undefined || again === 0 ? [] : [t('重启 {n} 次', { n: again })])];
  return { words: words.join(' · ') || t('正常'), look: is };
}

/** Something that happened with it. */
export function noteWords(note: ServerNote): { readonly words: string; readonly look: Tone } {
  switch (note.kind) {
    case 'added':
      return { words: t('已添加'), look: 'ok' };
    case 'over':
      return { words: t('{name}超过 {n}', { name: NAMES[note.what](), n: share(note.line) }), look: 'wait' };
    case 'back':
      return { words: t('{name}超过 {n}，{time}后恢复', { name: NAMES[note.what](), n: share(note.line), time: span(note.ms) }), look: 'ok' };
    case 'failed':
      return { words: t('{what} {name} 异常', { what: kindOf(note.of), name: note.name }), look: 'bad' };
    case 'well':
      return { words: t('{what} {name} 已恢复', { what: kindOf(note.of), name: note.name }), look: 'ok' };
    case 'away':
      return { words: t('连接中断'), look: 'bad' };
    case 'again':
      return { words: t('连接中断，{time}后恢复', { time: span(note.ms) }), look: 'ok' };
    case 'unwatched':
      return { words: note.paused === true ? t('监测暂停了 {time}', { time: span(note.ms) }) : t('{time}未监测：sccode 未运行或本机睡眠', { time: span(note.ms) }), look: 'off' };
    case 'patrol':
      return note.needs === 0 ? { words: t('巡检：正常'), look: 'ok' } : { words: t('巡检：{n} 项需要处理', { n: note.needs }), look: 'wait' };
    case 'check':
      return { words: t('检查原因'), look: 'off' };
  }
}
/** The same for a notification of the system's, under the server's name. */
export const newsWords = (news: ServerNews): string => noteWords(news).words;

/** Under what is asked for there. */
export const thereWords = (joins: boolean): string => `${joins ? t('批准后，此会话可以继续使用该服务器。') : ''}${t('服务器上的更改不能用「回退」还原。')}`;

// ---------- the way in

export const ASKED: Readonly<Record<NonNullable<ServerComing['asks']>['kind'], { readonly title: string; readonly label: string }>> = {
  print: { title: phrase('确认服务器指纹'), label: phrase('指纹') },
  password: { title: phrase('需要密码'), label: phrase('密码') },
  phrase: { title: phrase('需要密钥口令'), label: phrase('密钥口令') },
  code: { title: phrase('需要验证'), label: phrase('验证码') },
};
const hostIn = (address: string): string => address.slice(address.lastIndexOf('@') + 1).replace(/^\[(.+)\](?::\d+)?$/, '$1').replace(/^([^:]+):\d+$/, '$1').toLowerCase();
/** The machine that asks, as ssh names it, where it is not the one of this address: one on the way there has a key and a password of its own. */
export function otherAsking(text: string, address: string): string | undefined {
  const named = /authenticity of host '([^' ]+)/i.exec(text)?.[1] ?? /^\s*\(\S+@([^@\s()]+)\)/.exec(text)?.[1] ?? /^\s*(?:\S+@)?([^@\s()]+)'s password/i.exec(text)?.[1];
  return named === undefined || hostIn(named) === hostIn(address) ? undefined : named;
}
/** The same in a line of its own, where the server is named beside it. */
export function serverSays({ kind, text, again }: NonNullable<ServerComing['asks']>, address: string): string {
  const at = otherAsking(text, address);
  if (kind === 'print') return at === undefined ? t('首次连接此服务器，需要确认指纹') : t('首次连接 {at}，需要确认指纹', { at });
  if (again === true) return at === undefined ? t('上次输入的内容未被接受') : t('{at}：上次输入的内容未被接受', { at });
  if (kind === 'code') return text;
  return kind === 'phrase' ? t('登录此服务器需要密钥口令') : at === undefined ? t('登录此服务器需要密码') : t('登录 {at} 需要密码', { at });
}
export const askLine = (kind: keyof typeof ASKED): string => (kind === 'print' ? t('待确认指纹') : t(ASKED[kind].title));

const STEPS: readonly ServerStep[] = ['net', 'print', 'login', 'read'];
const LINK: Readonly<Record<ServerStep, Pick<Link, 'name' | 'glyph'>>> = {
  net: { name: phrase('网络'), glyph: 'cloud' },
  print: { name: phrase('服务器指纹'), glyph: 'key' },
  login: { name: phrase('登录'), glyph: 'shield' },
  read: { name: phrase('读取状态'), glyph: 'server' },
};
const NOW: Readonly<Record<ServerStep, string>> = { net: phrase('正在连接'), print: phrase('正在核对'), login: phrase('正在登录'), read: phrase('正在读取') };
const byWords = (by: string | undefined): string => (by === 'publickey' ? t('使用密钥') : by === 'password' ? t('使用密码') : by?.startsWith('keyboard') === true ? t('使用验证码') : t('已登录'));
/** What stands between sccode and one, a link for each step, as far as its connection is. */
export function linksOf({ step, by, system, asks, why }: Pick<ServerView, 'step' | 'by' | 'system' | 'asks' | 'why'>): readonly Link[] {
  // Asked about its key or for a password, it stands at that link, whatever was heard of last.
  const at = STEPS.indexOf(asks === undefined ? (step ?? 'net') : asks.kind === 'print' ? 'print' : 'login');
  return STEPS.map((id, n): Link => {
    const { name, glyph } = LINK[id];
    const its = { id, name: t(name), glyph };
    if (n > at) return { ...its, is: 'rest', words: '' };
    if (n === at) return asks !== undefined ? { ...its, is: 'wait', words: id === 'print' ? t('待确认') : t('待输入') } : why !== undefined ? { ...its, is: 'bad', words: shortWhy(why) } : { ...its, is: 'now', words: t(NOW[id]) };
    return { ...its, is: 'ok', words: id === 'net' ? t('已连接') : id === 'print' ? t('已确认') : id === 'login' ? byWords(by) : (system ?? '') };
  });
}

/** What the agent is told, when it is to look into one. */
export function askedToLook(one: ServerView): string {
  const at = [one.address, ...(one.system === undefined ? [] : [one.system])].join(t('，'));
  const what = one.state === 'away' ? t('{why}，已持续 {time}', { why: shortWhy(one.why), time: lasted(one.since) }) : [troubleTitle(one), troubleWords(one)].filter((part) => part !== '').join(t('。|end')).trimEnd().replace(ENDS, '');
  return t('服务器 {name}（{at}）：{what}。查明原因。需要更改服务器时，先说明原因和处理方法。', { name: one.name, at, what });
}
const ENDS = /[.\u3002]$/;
