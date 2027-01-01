/**
 * What the card that asks for a yes says, worked out: the consequence of a command that cannot be taken
 * back, in one sentence; the command with the parts that matter told apart; how far a row of cards is; and which of
 * those waiting are of the same kind. `approve.tsx` draws it.
 */

import { plainLine } from '@sccode/session/titles';

import { budgetWords } from './amounts.ts';
import { everyIn, everyWords } from './every.ts';
import { shownPath } from './foldername.ts';
import { phrase, t } from './i18n.ts';
import { intoTerminal, keyOf, pageAct, ruleWords, serverIn, unwatched, type KeyWhat, type PageAct, type Unwatched, type Uses } from './keyed.ts';
import { MODES } from './modes.ts';
import type { Line, Question } from './store.ts';

export type Danger = NonNullable<Question['dangers']>[number];

/** What is asked for, in the window's words (`keyed.ts` tells which). */
export const KEY_WHAT: Readonly<Record<KeyWhat, string>> = {
  join: phrase('接入服务器并运行命令'),
  'server-adds': phrase('添加服务器并接入本会话'),
  'server-joins': phrase('接入服务器到本会话'),
  run: phrase('运行命令'),
  unread: phrase('运行终端中未完整显示的命令'),
  read: phrase('读取文件'),
  write: phrase('修改文件'),
  'write-outside': phrase('写入项目外的文件'),
  'write-folder': phrase('写入项目外的文件夹'),
  seed: phrase('修改行为准则中手动编写的内容'),
  note: phrase('裁剪手动添加的笔记或纠正'),
  type: phrase('在终端的程序中输入'),
  outward: phrase('更改本机以外的内容'),
  'outward-there': phrase('更改服务器以外的内容'),
  server: phrase('更改服务器上项目以外的内容'),
  unconfined: phrase('在沙箱外运行'),
  'unconfined-terminal': phrase('打开沙箱外的终端，其中的命令都在沙箱外运行'),
  page: phrase('操作网页'),
  network: phrase('访问网络'),
  unattended: phrase('设置无人值守的任务'),
  'service-adds': phrase('接入 MCP 服务，在所有项目中可用'),
  'service-changes': phrase('更改 MCP 服务'),
  'service-removes': phrase('移除 MCP 服务及其密钥'),
  service: phrase('使用 MCP 服务'),
  services: phrase('启动此项目的 MCP 服务'),
  'services-changed': phrase('启动此项目已更改的 MCP 服务'),
  'read-keys': phrase('读取密钥文件'),
  'write-keys': phrase('修改密钥文件'),
  'print-keys': phrase('运行会读取密钥文件的命令'),
  home: phrase('运行涉及 sccode 数据目录的命令'),
  other: phrase('需要批准'),
};

/** What a thing on a page is, by its role. */
export const ROLES: Readonly<Record<string, string>> = {
  button: phrase('按钮'),
  link: phrase('链接'),
  textbox: phrase('输入框'),
  searchbox: phrase('输入框'),
  checkbox: phrase('复选框'),
  radio: phrase('单选按钮'),
  combobox: phrase('下拉框'),
  listbox: phrase('下拉框'),
  tab: phrase('标签页'),
  menuitem: phrase('菜单项'),
  option: phrase('选择项'),
  switch: phrase('开关'),
};

/** A thing on a page by what it is and its own words, else by its number. */
const thingSaid = ({ ref, role, name }: NonNullable<PageAct['thing']>): string => {
  const what = t(ROLES[role] ?? phrase('元素'));
  return name === '' ? t('{what} {ref}', { what, ref }) : t('{what}「{name}」', { what, name });
};

/** What is to be done on a page, in the window's words. */
export function pageActSaid(act: PageAct): string {
  const thing = act.thing === undefined ? '' : thingSaid(act.thing);
  const its = act.with ?? '';
  switch (act.act) {
    case 'click':
      return t('点击{thing}', { thing });
    case 'hover':
      return t('指向{thing}', { thing });
    case 'drag':
      return t('拖动{thing}', { thing });
    case 'type':
      return t('在{thing}中输入', { thing });
    case 'password':
      return t('在{thing}中输入密码', { thing });
    case 'choose':
      return t('在{thing}中选择 {its}', { thing, its });
    case 'press':
      return t('按键 {its}', { its });
    case 'resend':
      return t('重新加载并再次提交表单');
    case 'accept':
      return t('在对话框中选择「确定」');
    case 'dismiss':
      return t('在对话框中选择「取消」');
    case 'files':
      return t('向网页上传 {n} 个文件', { n: Number(its) });
    case 'script':
      return t('在网页中运行脚本');
  }
}

const whenSaid = (when: string): string => {
  const every = everyIn(when);
  return every === undefined ? when : everyWords(every);
};
const usesSaid = ({ tokens: most, turns, minutes }: Uses): string =>
  [...(most === undefined ? [] : [budgetWords(most)]), ...(turns === undefined ? [] : [t('{n} 轮', { n: turns })]), ...(minutes === undefined ? [] : [t('{n} 分钟', { n: minutes })])].join(t('、')) || t('不限');
/** A goal or a task in the window's words: what is to be done, then a line for each thing that goes with it. Only those lines begin at the edge, whatever the agent wrote. */
export function unwatchedSaid({ kind, project, name, what, uses, check, when, mode, was }: Unwatched): string {
  const line = (of: string, value: string, had = value): string => t('{what}：{why}', { what: of, why: had === value ? value : t('{value}（原为 {was}）', { value, was: had }) }).replaceAll('\n', '\n  ');
  return [
    ...(name === undefined ? [] : [line(t('名称'), name, was?.name)]),
    line(kind === 'goal' ? t('目标') : t('任务'), what),
    ...(was === undefined || was.what === what ? [] : [line(t('原任务'), was.what)]),
    ...(when === undefined ? [] : [line(t('时间'), whenSaid(when), was && whenSaid(was.when))]),
    ...(was?.paused === true ? [line(t('原状态'), t('已暂停'))] : []),
    ...(mode === undefined ? [] : [line(t('权限'), t(MODES[mode].name))]),
    line(kind === 'goal' ? t('用量上限') : t('每次的用量上限'), usesSaid(uses), was && usesSaid(was.uses)),
    ...(check === undefined ? [] : [line(t('完成检查'), check)]),
    line(t('项目|usage'), shownPath(project)),
  ].join('\n');
}

/** What is asked for and to what, as the card shows it: what is typed into a program names its terminal, what is done on a page is in the window's words. */
export function askedFor(why: string): ReturnType<typeof keyOf> & { readonly page?: PageAct } {
  const asked = keyOf(why);
  const page = asked.what === 'page' ? pageAct(asked.subject) : undefined;
  if (page !== undefined) return { what: 'page', subject: pageActSaid(page), page };
  const alone = asked.what === 'unattended' ? unwatched(asked.subject) : undefined;
  if (alone !== undefined) return { what: 'unattended', subject: unwatchedSaid(alone) };
  if (asked.what === 'server-adds') {
    const { address, key } = serverIn(asked.subject);
    return { what: asked.what, subject: key === undefined ? address : `${address}\n${t('密钥文件：{path}', { path: shownPath(key) })}` };
  }
  const typed = asked.what === 'type' ? intoTerminal(asked.subject) : undefined;
  return typed === undefined ? asked : { what: asked.what, subject: t('{n} 号终端 · {program}：{keys}', typed) };
}

const NAMED = 3;
const named = (what: readonly string[]): string => (what.length <= NAMED ? what.join(t('、')) : t('{names} 等 {n} 项', { names: what.slice(0, NAMED).join(t('、')), n: what.length }));

const said = (danger: Danger): string => {
  const what = named(danger.what);
  const none = danger.what.length === 0;
  switch (danger.kind) {
    case 'delete':
      return none ? t('将删除文件，无法撤销；命令中未写明是哪些') : t('将删除 {what}，无法撤销', { what });
    case 'force-push':
      return none ? t('将覆盖远端分支，其上的提交可能丢失') : t('将覆盖远端分支 {what}，其上的提交可能丢失', { what });
    case 'remote':
      return none ? t('将删除远端的内容，无法撤销') : t('将删除远端的 {what}，无法撤销', { what });
    case 'history':
      return none ? t('将改写仓库的历史，无法撤销') : t('将改写仓库的历史（{what}），无法撤销', { what });
    case 'stash':
      return none ? t('将删除 git stash 中的改动，无法撤销') : t('将删除 git stash 中的改动（{what}），无法撤销', { what });
    case 'changes':
      return none ? t('将丢弃未提交的改动，无法撤销') : t('将丢弃 {what} 中未提交的改动，无法撤销', { what });
    case 'database':
      return none ? t('将删除数据库中的数据，无法撤销') : t('将删除数据库中的 {what}，无法撤销', { what });
    case 'volume':
      return none ? t('将删除容器的数据卷，无法撤销') : t('将删除容器的数据卷 {what}，无法撤销', { what });
    case 'publish':
      return none ? t('将公开发布，发布后无法撤回') : t('将公开发布 {what}，发布后无法撤回', { what });
    case 'disk':
      return none ? t('将擦除磁盘，无法撤销') : t('将擦除磁盘 {what}，无法撤销', { what });
  }
};

/** What happens if it is approved, and for a delete why an undo does not bring it back. */
export function consequence(danger: Danger): { readonly said: string; readonly why?: string } {
  const why = danger.why === undefined ? undefined : danger.why === 'ignored' ? t('在 .gitignore 中，撤销时不会还原') : danger.why === 'outside' ? t('在项目之外，撤销时不会还原') : t('没有可还原的备份');
  return { said: said(danger), ...(why === undefined ? {} : { why }) };
}

export interface Piece {
  readonly text: string;
  /** `danger`: cannot be taken back; `asked`: what made the command ask. */
  readonly as?: 'danger' | 'asked';
}

type Place = { readonly start: number; readonly end: number };
type Places = readonly Place[] | undefined;

/** Where a command has the words that the rules of a yes (one a line, as the lock says them) would allow from then on. */
export function keptIn(command: string, rules: string | undefined): Place[] {
  return (rules ?? '').split('\n').flatMap((rule) => {
    const words = ruleWords(rule);
    if (words?.kind !== 'command' || words.subject === '') return [];
    const found = new RegExp(`(?<![\\w./-])${words.subject.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\w-])`).exec(command);
    return found === null ? [] : [{ start: found.index, end: found.index + words.subject.length }];
  });
}

/** The same within one piece of the command, which begins at `from`. */
export const keptParts = (text: string, from: number, kept: readonly Place[]): { readonly text: string; readonly kept: boolean }[] =>
  commandPieces(text, kept.map(({ start, end }) => ({ start: start - from, end: end - from })), undefined).map((part) => ({ text: part.text, kept: part.as !== undefined }));

export function commandPieces(command: string, asked: Places, dangers: Places): Piece[] {
  const inside = (places: Places, at: number): boolean => (places ?? []).some((one) => at >= one.start && at < one.end);
  const as = (at: number): Piece['as'] => (inside(dangers, at) ? 'danger' : inside(asked, at) ? 'asked' : undefined);
  const edges = [...new Set([0, ...[...(asked ?? []), ...(dangers ?? [])].flatMap((one) => [one.start, one.end]), command.length])].filter((at) => at >= 0 && at <= command.length).sort((a, b) => a - b);
  const pieces: { text: string; as?: 'danger' | 'asked' }[] = [];
  edges.slice(0, -1).forEach((from, n) => {
    const text = command.slice(from, edges[n + 1]);
    const kind = as(from);
    const last = pieces.at(-1);
    if (last !== undefined && last.as === kind) last.text += text;
    else pieces.push({ text, ...(kind === undefined ? {} : { as: kind }) });
  });
  return pieces;
}

/** A row of cards that wait at the same time: every one there was, and where the first still waiting stands. */
export interface Row {
  readonly seen: readonly number[];
  readonly at: number;
  readonly of: number;
}

export function countOf(before: Row | undefined, waiting: readonly number[]): Row {
  const seen = waiting.length === 0 ? [] : [...new Set([...(before?.seen ?? []), ...waiting])];
  return { seen, at: seen.length - waiting.length + 1, of: seen.length };
}

/** Where the card shown stands in its row, when the person went on to another of those that wait. */
export const placed = (row: Row, waiting: readonly number[], shown: number): Row => ({ ...row, at: row.at + Math.max(0, waiting.indexOf(shown)) });

/** One of a list answered, of those left the one that stood after it, else the last before it; undefined: neither is there. */
export function follows(listed: readonly number[], gone: number, left: readonly number[]): number | undefined {
  const at = listed.indexOf(gone);
  if (at < 0) return undefined;
  const still = (id: number): boolean => left.includes(id);
  return listed.slice(at + 1).find(still) ?? listed.slice(0, at).findLast(still);
}

const kindOf = (question: Question): KeyWhat | undefined => (question.kind !== 'key' || (question.dangers ?? []).length > 0 ? undefined : keyOf(question.text).what);

/** Those waiting that one yes can answer together with this one: the same kind of thing, nothing that cannot be taken back. */
export function alike(waiting: readonly Question[], question: Question): Question[] {
  const kind = kindOf(question);
  return kind === undefined ? [] : waiting.filter((one) => kindOf(one) === kind);
}

/** So much of what the agent said stands over the thing itself. */
const SAID_WITH = 90;
const CODE = /^[ \t]*(`{3,}|~{3,})[\s\S]*?(?:\n[ \t]*\1[`~]*[ \t]*$|$(?![\s\S]))/gm;
const SENTENCES = /(?<=[\u3002\uff01\uff1f!?])\s*|(?<=\.)\s+(?=[A-Z])/;
/**
 * What the agent said of the step that asks, as plain words: the end of what came in the same answer, where it says what
 * is next. None where that answer was the step alone: what was said before is of other steps.
 */
export function saidWith(lines: readonly Line[] | undefined): string | undefined {
  const line = lines?.findLast((one) => one.kind === 'model' || one.kind === 'turn-start' || (one.kind === 'said' && one.who === 'agent'));
  if (line?.kind !== 'said') return undefined;
  const text = (line.parts ?? []).flatMap((part) => (part.type === 'text' ? [part.text] : [])).join('\n') || (line.text ?? '');
  const last = text.replace(CODE, '\n\n').split(/\n[ \t]*\n/).map((one) => plainLine(one, 2000)).findLast((one) => one !== '');
  if (last === undefined || last.length <= SAID_WITH) return last;
  const sentences = last.split(SENTENCES);
  let said = sentences.pop()!;
  while (sentences.length > 0 && sentences.at(-1)!.length + said.length < SAID_WITH) said = `${sentences.pop()!}${/[\u3002\uff01\uff1f]$/.test(said) ? '' : ' '}${said}`;
  return said;
}
