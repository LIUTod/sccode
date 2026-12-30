/**
 * How an MCP server stands: at a glance, in the colour of its line and a few words; and link by link, from sccode to
 * the program behind it, with the break at the link where it is. Only what the host found is said; of what was not
 * looked at, that it was not.
 */

import type { ServiceList, ServiceView, ServiceWhy } from '@sccode/session/protocol';

import type { Doings } from './benchrows.ts';
import { stateWords, whyWords } from './extendwords.ts';
import { phrase, t } from './i18n.ts';
import type { IconName } from './icons.tsx';
import { glyphOf } from './presetwords.ts';

/** One known beforehand, as the list has it. */
export type PresetView = ServiceList['presets'][number];

/** `live`: something goes on with it now; `wait`: the person is asked for; `rest`: not started yet. */
export type Look = 'ok' | 'live' | 'bad' | 'wait' | 'off' | 'rest';

const LOOKS: Readonly<Record<ServiceView['state'], Look>> = { idle: 'rest', starting: 'live', connected: 'ok', ready: 'ok', failed: 'bad', 'sign-in': 'wait', 'signing-in': 'live', asks: 'wait', refused: 'off', off: 'off' };

/** The looks a row says in their colour. */
export const TONE: Readonly<Partial<Record<Look, 'bad' | 'wait' | 'live'>>> = { bad: 'bad', wait: 'wait', live: 'live' };
export const iconOf = ({ preset, address }: Pick<ServiceView, 'preset' | 'address'>): IconName => (preset !== undefined ? glyphOf(preset) : address === undefined ? 'terminal' : 'cloud');

export const isUp = ({ state }: Pick<ServiceView, 'state'>): boolean => state === 'connected' || state === 'ready';
/** It runs, and what is behind it did not answer when it was asked. */
export const isMute = (service: ServiceView): boolean => isUp(service) && service.tried?.ok === false;

/** `calls`: the tool of it that is being called now. */
export const lookOf = (service: ServiceView, calls?: string): Look => (service.covered === true ? 'off' : calls !== undefined ? 'live' : isMute(service) ? 'bad' : LOOKS[service.state]);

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

/** One in a line: of the list, and under its name. */
export function shortLine(service: ServiceView, program?: string, calls?: string): string {
  const { state, why, tools } = service;
  if (service.covered === true) return t('未使用：同名的个人服务优先');
  if (calls !== undefined) return t('正在调用 {tool}', { tool: calls });
  if (isMute(service)) return t('{program} 没有应答', { program: program ?? service.name });
  if (state === 'failed' && why !== undefined) return shortWhy(why);
  if (state === 'idle') return t('未启动');
  if (state === 'signing-in') return t('正在登录…');
  return isUp(service) ? `${stateWords(state)} · ${t('{n} 个工具', { n: tools?.length ?? 0 })}` : stateWords(state);
}

/** The same under its name, where there is room for what follows from it. */
export const headLine = (service: ServiceView, program?: string, calls?: string): string => (service.covered !== true && (service.state === 'idle' || service.state === 'signing-in') ? stateWords(service.state) : shortLine(service, program, calls));

// ---------- what is being called now

/**
 * The tool of each server that is being called now, by the server as the list keys it (`keyOf`): one of the person's
 * by any session, one of a project's by that project's sessions.
 */
export function callsNow(doing: Doings, services: readonly ServiceView[], key: (service: ServiceView) => string, ofProject: (session: string) => boolean): Readonly<Record<string, string>> {
  const now: Record<string, string> = {};
  for (const [session, one] of Object.entries(doing)) {
    if (one.turn === undefined) continue;
    for (const step of one.did?.services?.lately ?? []) {
      const [, called, tool] = /^mcp\.([^.]+)\.(.+)$/.exec(step.tool) ?? [];
      if (step.ok !== undefined || tool === undefined) continue;
      const its = services.find((service) => (service.called ?? service.name) === called && service.covered !== true && (service.project !== true || ofProject(session)));
      if (its !== undefined) now[key(its)] = tool;
    }
  }
  return now;
}

// ---------- link by link

export interface Link {
  readonly id: string;
  readonly name: string;
  readonly words: string;
  /** More of it, on pointing at it. */
  readonly title?: string;
  readonly glyph: IconName;
  /** `now`: it is being started or reached; `rest`: not looked at, or not in use. */
  readonly is: 'ok' | 'now' | 'bad' | 'wait' | 'rest';
}
type Said = Pick<Link, 'is' | 'words'>;

const nothing: Said = { is: 'rest', words: '' };
const unasked = (): Said => ({ is: 'rest', words: t('未检测') });

/** The program behind a preset, by what the last call to it came to. */
const answered = (service: ServiceView): Said | undefined => (!isUp(service) || service.tried === undefined ? undefined : service.tried.ok ? { is: 'ok', words: t('已应答') } : { is: 'bad', words: t('未应答') });

const command = (line: string): string => line.split(/[\\/]/).at(-1)?.replace(/\.(?:exe|cmd|bat)$/i, '') ?? line;
const host = (url: string): string => {
  try {
    return new URL(url).host;
  } catch {
    return url;
  }
};

/** What went wrong before the server itself was there: at its command, or on the way to its address. */
const AT_FIRST: readonly ServiceWhy['kind'][] = ['no-command', 'no-folder', 'variables', 'unreachable'];
/** What an address says of itself when it was reached all the same. */
const REACHED: readonly ServiceWhy['kind'][] = ['status', 'not-mcp', 'too-long', 'sign-in'];

export function chainOf(service: ServiceView, preset: PresetView | undefined, confined: boolean): readonly Link[] {
  const { state, why, address } = service;
  const up = isUp(service);
  const still = service.covered === true || state === 'off' || state === 'refused' || state === 'asks';
  const failed = state === 'failed' ? why : undefined;
  const first = failed !== undefined && AT_FIRST.includes(failed.kind) ? failed : undefined;

  /** The server itself. */
  const its: Said = still
    ? nothing
    : up
      ? { is: 'ok', words: t('{n} 个工具', { n: service.tools?.length ?? 0 }) }
      : state === 'starting'
        ? { is: 'now', words: t('正在启动…') }
        : failed !== undefined && first === undefined
          ? { is: 'bad', words: shortWhy(failed) }
          : { is: 'rest', words: state === 'idle' ? t('未启动') : '' };
  const server: Link = { id: 'server', name: t('MCP 服务|link'), glyph: 'plug', ...its };
  /** Of the project's, the first link waits for the person. */
  const begins = (said: Said): Said => (service.covered === true ? nothing : state === 'asks' ? { is: 'wait', words: t('待批准') } : state === 'refused' ? { is: 'rest', words: t('已拒绝') } : still ? nothing : said);

  if (address !== undefined) {
    const reached = up || state === 'sign-in' || state === 'signing-in' || (failed !== undefined && REACHED.includes(failed.kind));
    const at: Link = { id: 'address', name: host(address.url), title: service.line, glyph: 'cloud', ...begins(first !== undefined ? { is: 'bad', words: shortWhy(first) } : reached ? { is: 'ok', words: t('已连接') } : unasked()) };
    const signed: Said | undefined = state === 'signing-in' ? { is: 'now', words: t('正在登录…') } : state === 'sign-in' ? { is: 'wait', words: t('未登录') } : service.signedIn !== undefined ? { is: up ? 'ok' : 'rest', words: t('已登录') } : undefined;
    return [at, ...(signed === undefined ? [] : [{ id: 'sign-in', name: t('登录'), glyph: 'key', ...(still ? nothing : signed) } satisfies Link]), server];
  }

  const need = preset?.needs[0];
  if (preset !== undefined && need !== undefined) {
    const found: Said = first?.kind === 'no-command' ? { is: 'bad', words: t('未找到') } : up || need.at !== undefined ? { is: 'ok', words: t('已找到') } : { is: 'rest', words: t('未找到') };
    const { program, part } = preset;
    const spoken = still ? undefined : answered(service);
    return [
      { id: 'need', name: need.name, ...(need.at === undefined ? {} : { title: need.at }), glyph: 'chip', ...begins(found) },
      up && !still ? { ...server, words: preset.version } : server,
      { id: 'part', name: t('{name} 插件', { name: program.name }), title: `${part.name} ${part.version}`, glyph: 'box', ...(still ? nothing : (spoken ?? unasked())) },
      // Which of the two is silent is not known: the break is before the first of them.
      { id: 'program', name: program.name, ...(program.at === undefined ? {} : { title: program.at }), glyph: glyphOf(preset.id), ...(still ? nothing : spoken?.is === 'ok' ? spoken : program.at === undefined ? unasked() : { is: 'rest', words: t('已找到') }) },
    ];
  }

  const line = service.command;
  if (line === undefined) return [server];
  const place = line.unconfined === true ? t('不在沙箱中运行') : confined ? t('在沙箱中运行') : '';
  return [{ id: 'command', name: command(line.command), title: service.line, glyph: 'terminal', ...begins(first !== undefined ? { is: 'bad', words: first.kind === 'no-command' ? t('未找到') : shortWhy(first) } : { is: up || failed !== undefined ? 'ok' : 'rest', words: place }) }, server];
}

// ---------- what is wrong

export interface Trouble {
  readonly title: string;
  readonly words: string;
  /** As it came: what the program printed or answered. */
  readonly said?: string;
  /** What is missing on this computer, and where it comes from. */
  readonly lacks: readonly { readonly name: string; readonly page: string }[];
}

export function troubleOf(service: ServiceView, preset?: PresetView): Trouble | undefined {
  const { state, why, tried } = service;
  if (service.covered === true) return undefined;
  if (isMute(service)) {
    const program = preset?.program.name ?? service.name;
    return {
      title: t('{program} 没有应答', { program }),
      words: preset === undefined ? t('MCP 服务已启动，但测试调用没有成功。') : t('MCP 服务已启动。使用时 {program} 需处于打开状态，并已启用插件 {part}。', { program, part: preset.part.name }),
      ...(tried === undefined || tried.text === '' ? {} : { said: tried.text }),
      lacks: preset === undefined || preset.program.at !== undefined ? [] : [preset.program],
    };
  }
  if (state !== 'failed' || why === undefined) return undefined;
  const lacks = why.kind === 'no-command' || why.kind === 'ended' ? (preset?.needs.filter((need) => need.at === undefined) ?? []) : [];
  return {
    title: service.address === undefined ? t('启动失败') : t('连接失败'),
    words:
      lacks.length > 0
        ? t('本机未找到 {names}，MCP 服务无法启动。', { names: lacks.map((need) => need.name).join(t('、')) })
        : // Its command and what it is given are the preset's own: there is nothing of the person's to look through.
          why.kind === 'ended' && preset !== undefined
          ? t('MCP 服务的进程已退出。')
          : whyWords(why, state),
    ...(why.said !== undefined && why.said !== '' ? { said: why.said } : why.kind === 'ended' && preset !== undefined && why.detail !== undefined ? { said: why.detail } : {}),
    lacks,
  };
}

/** What the agent is told when the person hands it over: which one, and what is wrong. The rest it can look up itself. */
export function handOver(service: ServiceView, trouble: Trouble): string {
  const which = service.project === true ? t('项目的 MCP 服务 {name}', { name: service.name }) : t('MCP 服务 {name}', { name: service.name });
  return t('{which} 不可用。{what}查明原因并修复，然后重新测试连接。', { which, what: isMute(service) ? t('{title}。', { title: trouble.title }) : trouble.words });
}
