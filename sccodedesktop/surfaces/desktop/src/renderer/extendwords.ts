/**
 * What the host says of skills and outside services, in the person's words: a line for each, and for every way one can
 * fail, one sentence with what to do about it. The host gives the kind of trouble and the particulars; the particulars
 * (a command, an error a service printed) stay as they are.
 */

import type { Response, ServiceList, ServiceTool, ServiceView, ServiceWhy, SkillView } from '@sccode/session/protocol';

import { harmWords, trialWords } from './growthwords.ts';
import { phrase, t } from './i18n.ts';
import { causeOf } from './problems.ts';

type Refused = Extract<Response, { refused: unknown }>['refused'];

/** What is wrong with an entry of the settings, in the file's own words (`home/store/services.ts`). */
const SETTINGS: Readonly<Record<string, string>> = {
  'it has neither a command nor an address': phrase('配置中没有 command 或 url。'),
  'an address is http or https': phrase('地址需以 http:// 或 https:// 开头。'),
  'its headers are not all text': phrase('请求头的值必须是文本。'),
  'its arguments are not a list of text': phrase('args 必须是文本列表。'),
  'its variables are not all text': phrase('环境变量的值必须是文本。'),
};
export const settingsWords = (detail: string): string => (SETTINGS[detail] === undefined ? t('配置无法使用：{why}。', { why: detail }) : t(SETTINGS[detail]!));

/** What keeps an address from being reached: the network's own errors say it in English, and to programmers. */
const REACH: readonly (readonly [RegExp, string])[] = [
  [/ECONNREFUSED|connection refused/i, phrase('连接被拒绝')],
  [/ENOTFOUND|EAI_AGAIN|could not resolve host/i, phrase('网络未连接，或地址不存在')],
  [/ECONNRESET|EPIPE|socket hang up|socket disconnected|other side closed|connection (?:was )?reset/i, phrase('连接在建立前中断')],
  [/ETIMEDOUT|EHOSTUNREACH|ENETUNREACH|timed? ?out/i, phrase('连接超时')],
  [/certificate|self[- ]signed|\bCERT_|\bSSL\b/i, phrase('无法验证服务器的证书')],
  [/ answered (\d{3})$/, phrase('地址返回 {status}')],
];
export function reachWords(detail: string): string {
  for (const [pattern, words] of REACH) {
    const found = pattern.exec(detail);
    if (found !== null) return t(words, { status: found[1] ?? '' });
  }
  return detail;
}

/** That changes to skills are not kept, and why. A service from before this version, still running, does not say why. */
export function notKeptWords({ kept, problem = NO_GIT }: { readonly kept: boolean; readonly problem?: string | undefined }): string | undefined {
  if (kept) return undefined;
  return problem === NO_GIT ? t('本机未安装 git，变更不会被记录，无法撤销。') : t('变更记录不可用：{why}', { why: causeOf(problem) });
}
/** As the history has it (`home/store/history.ts`). */
const NO_GIT = 'git is not installed on this computer';

/** What a sign-in came to. */
const signInWords = ({ kind, detail = '' }: ServiceWhy): string => {
  switch (kind) {
    case 'no-sign-in':
      return t('该服务没有可用的登录方式。改用请求头填写密钥。');
    case 'no-client':
      return t('该服务不支持自动注册客户端。在编辑中填写客户端 ID 后重新登录。');
    case 'denied':
      return t('登录未获批准（{why}）。', { why: detail });
    case 'slow':
      return t('未在时限内完成登录，需重新登录。');
    case 'unreachable':
      return t('无法连接登录服务：{why}。检查网络后重试。', { why: reachWords(detail) });
    case 'failed':
      return t('登录未完成：{why}。', { why: causeOf(detail) });
    default:
      return t('使用前需要登录。');
  }
};

/** Why a service is not there, and what to do. */
export function whyWords(why: ServiceWhy, state: ServiceView['state']): string {
  const { kind, detail = '' } = why;
  if (state === 'sign-in') return signInWords(why);
  switch (kind) {
    case 'no-command':
      return t('找不到命令 {command}。安装该命令，或填写完整路径。', { command: detail });
    case 'no-folder':
      return t('工作目录 {folder} 不存在。修改或清空工作目录。', { folder: detail });
    case 'ended':
      return t('进程已退出：{why}。检查参数和环境变量。', { why: detail });
    case 'slow':
    case 'starting':
      return t('启动超时。检查命令或网络后重新测试。');
    case 'unreachable':
      return t('无法连接：{why}。检查地址和网络。', { why: reachWords(detail) });
    case 'status':
      if (detail === '404') return t('地址返回 404。检查路径，多数服务以 /mcp 结尾。');
      if (detail === '403') return t('地址返回 403，没有访问权限。检查请求头中的密钥。');
      return t('服务返回 {status}。稍后重新测试，或检查地址。', { status: detail });
    case 'not-mcp':
      return t('该地址不是 MCP 服务。检查路径，多数服务以 /mcp 结尾。');
    case 'too-long':
      return t('服务发送的一条消息超过 {most}，连接已断开。', { most: detail });
    case 'sign-in':
      return t('服务要求登录，或请求头中的密钥未被接受。');
    case 'variables':
      return t('缺少环境变量 {names}。在系统中设置后重新打开 sccode，或在编辑中直接填写。', { names: detail });
    case 'settings':
      return settingsWords(detail);
    case 'stopped':
      return t('已停止。');
    default:
      return t('启动失败：{why}。', { why: causeOf(detail) });
  }
}

const STATES: Readonly<Record<ServiceView['state'], string>> = {
  idle: phrase('未启动 · 调用时启动'),
  starting: phrase('正在启动…'),
  connected: phrase('已连接'),
  ready: phrase('可用'),
  failed: phrase('启动失败'),
  'sign-in': phrase('需要登录'),
  'signing-in': phrase('正在登录，需在浏览器中完成'),
  asks: phrase('待批准'),
  refused: phrase('已拒绝'),
  off: phrase('已停用'),
};
export const stateWords = (state: ServiceView['state']): string => t(STATES[state]);

/** One service in a line: how it stands, then what matters most about it then. */
export function serviceLine(service: ServiceView, confined: boolean): string {
  const { state, tools, why } = service;
  if (service.covered === true) return t('未使用：同名的个人服务优先');
  if (state === 'failed' && why !== undefined) return why.kind === 'settings' || why.kind === 'variables' ? whyWords(why, state) : t('启动失败：{why}', { why: whyWords(why, state) });
  if (state === 'sign-in' && why !== undefined) return whyWords(why, state);
  if (state === 'off' || state === 'asks' || state === 'refused') return `${stateWords(state)} · ${service.line}`;
  if (state !== 'connected' && state !== 'ready') return stateWords(state);
  const place = service.address !== undefined ? service.line : service.command?.unconfined === true ? t('不在沙箱中运行') : confined ? t('在沙箱中运行') : undefined;
  return [stateWords(state), t('{n} 个工具', { n: tools?.length ?? 0 }), place].filter((part) => part !== undefined).join(' · ');
}

/** Whether a tool is asked about. */
const MAY: Readonly<Record<ServiceTool['may'], string>> = { free: phrase('只读，自动允许'), asks: phrase('需要批准'), allowed: phrase('已允许（规则）'), never: phrase('已禁止（规则）') };
export const mayWords = (may: ServiceTool['may']): string => t(MAY[may]);

const COUNTED: Readonly<Record<ServiceTool['may'], string>> = { free: phrase('{n} 个只读'), asks: phrase('{n} 个需要批准'), allowed: phrase('{n} 个已允许'), never: phrase('{n} 个已禁止') };
/** The tools not shown yet, counted. */
export function restOfTools(tools: readonly ServiceTool[]): string {
  const counted = (['free', 'asks', 'allowed', 'never'] as const).map((may) => ({ may, n: tools.filter((tool) => tool.may === may).length })).filter(({ n }) => n > 0);
  return t('另有 {n} 个工具：{kinds}', { n: tools.length, kinds: counted.map(({ may, n }) => t(COUNTED[may], { n })).join(t('，')) });
}

/** What more there is to know of how a service is started (`session/services.ts`, `startsIn`), a part each. */
const PARTS: readonly (readonly [RegExp, (names: string) => string])[] = [
  [/^sets (.+)$/, (names) => t('设置环境变量 {names}', { names })],
  [/^sends (.+)$/, (names) => t('发送请求头 {names}', { names })],
  [/^reads (.+) from the environment$/, (names) => t('读取环境变量 {names}', { names })],
  [/^starts in (.+)$/, (names) => t('在 {names} 中启动', { names })],
  [/^writes in (.+)$/, (names) => t('可写入 {names}', { names })],
  [/^runs without the lock$/, () => t('不在沙箱中运行')],
];

/** What the lock says would be started, a line each: of a project's file, or of one connected or changed, and then what it was until now. */
export const startsOf = (subject: string): string =>
  subject
    .replace(/ \(((?:sets|sends|reads|starts in|writes in|runs without) .*)\)$/gm, (whole, parts: string) => {
      // A value with a space, a `;` or a quote in it stands in quotes.
      const said = (parts.match(/(?:"(?:[^"\\]|\\.)*"|;(?! )|[^;])+/g) ?? []).map((one) => one.trim()).map((part) => {
        const [known, words] = PARTS.find(([like]) => like.test(part)) ?? [];
        return words?.(known!.exec(part)![1] ?? '');
      });
      return said.includes(undefined) ? whole : t('（{said}）', { said: said.join(t('；')) });
    })
    .replace(/^the keys it has go to it: (.*)$/gm, (_whole, names: string) => t('已保存的密钥将一并交给它：{names}', { names: names.replace('one in its arguments', t('启动参数中的密钥')).replace('its client secret', t('客户端密钥')).replaceAll(', ', t('，')) }))
    .replace(/^until now its settings cannot be used \((.*)\); what they hold is gone then$/gm, (_whole, why: string) => t('更改前的配置无法使用（{why}），其中的内容不再保留', { why }))
    .replace(/^([\w-]+): its settings cannot be used \((.*)\), and may hold keys$/gm, (_whole, name: string, why: string) => t('{name}：配置无法使用（{why}），其中可能有密钥', { name, why }))
    .replace(/^until now (off, )?(.*)$/gm, (_whole, off: string | undefined, line: string) => (off === undefined ? t('更改前：{line}', { line }) : t('更改前（已停用）：{line}', { line })));

/** A path by its last folder and name, which say more than how it begins; an address is left whole. */
export function tail(path: string): string {
  if (/^[a-z][\w+.-]+:\/\//i.test(path)) return path;
  const parts = path.split(/(?=[\\/])/);
  return parts.length <= 3 ? path : `…${parts.slice(-2).join('')}`;
}

/** The project's own file, when nothing in it can be used. */
export const projectProblem = (project: NonNullable<ServiceList['project']>): string | undefined => (project.problem === undefined ? undefined : project.problem.includes('is not valid JSON') ? t('{path} 不是有效的 JSON，其中的服务未启用。', { path: project.path }) : t('{path} 无法使用：需要 mcpServers。', { path: project.path }));

/** Why something the person asked for was not done, and what to do. */
export function refusedWords({ kind, detail }: Refused): string {
  switch (kind) {
    case 'name':
      return t('名称只能使用英文字母、数字、- 和 _，最多 64 个字符。');
    case 'command':
      return t('填写启动命令。');
    case 'there':
      return t('已有同名的 {name}。更换名称，或选择替换。', { name: detail });
    case 'gone':
      return t('{name} 已不存在，需重新打开此窗口。', { name: detail });
    case 'empty':
      return t('粘贴 JSON 配置或服务地址。');
    case 'not-json':
      return t('内容不是有效的 JSON。检查括号和引号是否完整。');
    case 'nothing':
      return t('未找到 MCP 服务。每项配置需包含 command 或 url。');
    case 'changed':
      return t('.mcp.json 刚刚发生变化，需重新查看后批准。');
    case 'asks':
      return t('需要先批准此项目的 MCP 服务。');
    case 'address':
      return t('地址无法使用。填写以 https:// 开头的完整地址。');
    case 'no-git':
      return t('本机未安装 git，无法从仓库获取。改用压缩包的链接，或先安装 git。');
    case 'timeout':
      return t('下载超时。检查网络后重试。');
    case 'not-archive':
      return t('无法识别的文件。支持包含 SKILL.md 的文件夹、.zip 和 .skill。');
    case 'unsafe':
      return t('压缩包中有指向外部的路径（{path}），未安装。', { path: detail });
    case 'too-big':
      return t('内容过大：最多 2,000 个文件，共 50 MB。');
    case 'no-skill':
      return t('其中没有技能：需要包含 SKILL.md。');
    case 'unreachable':
      // git asks for a name when an address is not there, or not to be seen by everyone.
      return /could not read Username|not found|Authentication failed/i.test(detail) ? t('找不到该地址，或仓库不公开。') : t('无法连接：{why}。检查地址和网络。', { why: reachWords(detail) });
    case 'stopped':
      return t('已停止。');
    case 'failed':
      return t('未完成：{why}。', { why: causeOf(detail) });
    case 'no-sign-in':
    case 'no-client':
    case 'denied':
    case 'slow':
      return signInWords({ kind, detail });
  }
}

const SKILL_PROBLEMS: readonly (readonly [RegExp, string])[] = [
  [/^it has no description$/, phrase('SKILL.md 中没有 description。')],
  [/^it is empty$/, phrase('SKILL.md 是空文件。')],
  [/^it does not begin with a line of three dashes/, phrase('SKILL.md 没有以 --- 开头的说明部分。')],
  [/^the line of three dashes \(---\) that ends/, phrase('SKILL.md 的说明部分缺少结尾的 ---。')],
  [/^the quotation mark that begins (.*) is not closed$/, phrase('SKILL.md 中的引号没有闭合：{why}。')],
  [/^it cannot be read: (.*)$/, phrase('SKILL.md 无法读取（{why}）。')],
];
export function skillProblem(problem: string): string {
  for (const [pattern, words] of SKILL_PROBLEMS) {
    const found = pattern.exec(problem);
    if (found !== null) return t(words, { why: causeOf(found[1] ?? '') });
  }
  return problem;
}

/** One skill in a line: why it is not used, or what it is for; of a shared one, where it is, as there are several places. */
export function skillLine(skill: SkillView): string {
  if (skill.problem !== undefined) return t('无法使用：{why}', { why: skillProblem(skill.problem) });
  if (skill.coveredBy !== undefined) return t('未使用：同名技能 {where} 优先', { where: skill.coveredBy });
  const { harm, trial } = skill;
  const its = harm !== undefined ? (harm.former === undefined ? t('已自动停用：{why}', { why: harmWords(harm) }) : t('已恢复到之前的版本：{why}', { why: harmWords(harm) })) : skill.aside !== undefined ? t('已自动停用') : trial === undefined ? undefined : trialWords(trial);
  return [skill.off !== undefined ? t('已停用') : its, skill.named === true ? t('仅在指定名称时使用') : undefined, skill.description, skill.place === 'shared' ? skill.where : undefined].filter((part) => part !== undefined).join(' · ');
}
