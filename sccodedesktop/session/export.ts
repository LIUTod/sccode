/**
 * A session as a person reads it: Markdown of the conversation as it stands — the turns along
 * the branch the record is on, an undone one left out — with the person's and the agent's words, and a line for each
 * step it took: what it called, on what, and what came of it. No thinking, and none of the program's words to the model.
 * The words around them are in the language the person's window is in.
 */

import type { Line } from '@sccode/home/format';

import { commandsOn, type OwnCommand } from './owncommands.ts';
import { transcript, type CallView, type TurnView } from './transcript.ts';
import { answersIn } from './words.ts';

const firstLine = (text: string | undefined): string => (text ?? '').trim().split('\n')[0]?.slice(0, 160) ?? '';

export type ExportLanguage = 'zh' | 'en';

const WORDS = {
  en: {
    untitled: 'Untitled session', project: 'Project', begun: 'Started', id: 'Session', turn: (n: number) => `Turn ${String(n)}`, colon: ': ',
    person: 'User', agent: 'Agent', lead: 'Main session', ran: 'Command run by the user', setAside: 'Handoff summary of earlier content',
    none: 'no result', failed: 'failed', left: (n: number) => `… ${String(n)} lines omitted …`,
    tools: { shell: 'Run command', python: 'Run Python', read: 'Read', write: 'Write', edit: 'Edit', ask: 'Ask the user', todo: 'Update the to-do list', remember: 'Add an Agent note', recall: 'Search earlier sessions', seed: 'Update the working style', member: 'Assign to a member' } as Readonly<Record<string, string>>,
  },
  zh: {
    untitled: '未命名会话', project: '项目', begun: '开始时间', id: '会话编号', turn: (n: number) => `第 ${String(n)} 轮`, colon: '：',
    person: '用户', agent: 'Agent', lead: '主会话', ran: '用户运行的命令', setAside: '较早内容的交接摘要',
    none: '没有结果', failed: '失败', left: (n: number) => `… 省略 ${String(n)} 行 …`,
    tools: { shell: '运行命令', python: '运行 Python', read: '读取', write: '写入', edit: '修改', ask: '向用户提问', todo: '更新待办', remember: '新增 Agent 笔记', recall: '查找以前的会话', seed: '更新工作方式', member: '派给成员' } as Readonly<Record<string, string>>,
  },
} as const;
type Words = (typeof WORDS)[ExportLanguage];

/** Of what came of a step: this many lines of its beginning and of its end, each no longer than that. */
const FIRST = 12;
const LAST = 6;
const WIDE = 400;

/** Text as it is, in a block no line of it can end; `within`: under a point of a list. */
function block(text: string, words: Words, within: boolean): string {
  const all = text.replace(/\s+$/, '').split('\n');
  const kept = all.length <= FIRST + LAST + 1 ? all : [...all.slice(0, FIRST), words.left(all.length - FIRST - LAST), ...all.slice(-LAST)];
  const fence = '`'.repeat(Math.max(3, ...(text.match(/`{3,}/g) ?? []).map((run) => run.length + 1)));
  return [fence, ...kept.map((line) => (line.length > WIDE ? `${line.slice(0, WIDE)}…` : line)), fence].map((line) => (within && line !== '' ? `  ${line}` : line)).join('\n');
}

/** A few words between marks no backtick in them can end. */
function inline(text: string): string {
  const mark = '`'.repeat(Math.max(0, ...(text.match(/`+/g) ?? []).map((run) => run.length)) + 1);
  return mark.length === 1 ? `\`${text}\`` : `${mark} ${text} ${mark}`;
}

/** What a call was on: a command, a file, code, a task; or its arguments. */
function onWhat(call: CallView): string {
  const args = (call.args ?? {}) as Record<string, unknown>;
  for (const key of ['command', 'path', 'code', 'task', 'query', 'url', 'question']) if (typeof args[key] === 'string') return args[key].trim();
  return call.argsText ?? JSON.stringify(call.args ?? {});
}

/** What came of it; of a question, what was chosen and what was written, as one text. */
function cameOf({ tool, args, result }: CallView): CallView['result'] {
  if (tool !== 'ask' || result?.ok !== true) return result;
  const { chosen, words } = answersIn(result.text ?? '', (args as { readonly options?: unknown } | undefined)?.options);
  return { ...result, text: [...chosen, words].filter((one) => one !== '').join('; ') };
}

/** One line for a step whose result is one line; what is longer, whole or its two ends, in blocks under it. */
function told(what: string, on: string, result: { readonly ok: boolean; readonly text?: string } | undefined, words: Words, listed: boolean): string {
  const long = on.includes('\n') || on.length > WIDE;
  const text = result?.text?.trim() ?? '';
  const short = !text.includes('\n') && text.length <= WIDE;
  const outcome = result === undefined ? words.none : [...(result.ok ? [] : [words.failed]), ...(short && text !== '' ? [text] : [])].join(words.colon);
  const head = `${what}${on === '' ? '' : ` ${inline(long ? firstLine(on) : on)}`}${outcome === '' ? '' : ` — ${outcome}`}`;
  return [head, ...(long ? [block(on, words, listed)] : []), ...(short ? [] : [block(text, words, listed)])].join('\n\n');
}

const step = (call: CallView, words: Words): string => `- ${told(words.tools[call.tool] ?? inline(call.tool), onWhat(call), cameOf(call), words, true)}`;

/** A command the person ran themselves, as the steps are. */
const ran = ({ command, end }: OwnCommand, words: Words): string => told(`**${words.ran}${words.colon.trimEnd()}**`, command.trim(), end, words, false);

const two = (n: number): string => String(n).padStart(2, '0');
/** By the clock of this computer, which is the person's. */
function byTheClock(at: string): string {
  const then = new Date(at);
  return `${String(then.getFullYear())}-${two(then.getMonth() + 1)}-${two(then.getDate())} ${two(then.getHours())}:${two(then.getMinutes())}`;
}

/** The session's record as Markdown; `title`: its title, else the person's first words. */
export function exportMarkdown(lines: readonly Line[], title?: string, language: ExportLanguage = 'en'): string {
  const words = WORDS[language];
  const view = transcript(lines);
  const byNumber = new Map(view.turns.map((turn) => [turn.n, turn]));
  const chain: TurnView[] = [];
  for (let n = view.current; n !== 0; ) {
    const turn = byNumber.get(n);
    if (turn === undefined || chain.includes(turn)) break;
    chain.unshift(turn);
    n = turn.after;
  }
  const head = lines.find((line) => line.kind === 'session');
  const first = chain.flatMap((turn) => turn.items).find((item) => item.kind === 'words' && item.who === 'person');
  const named = title ?? (first?.kind === 'words' ? firstLine(first.parts.flatMap((part) => (part.type === 'text' ? [part.text] : [])).join(' ')) : '') ?? '';
  const out: string[] = [`# ${named === '' ? words.untitled : named}`, ''];
  if (head?.kind === 'session') out.push(`- ${words.project}${words.colon}${inline(head.project)}`, `- ${words.begun}${words.colon}${byTheClock(head.at)}`, `- ${words.id}${words.colon}${head.id}`, '');
  const own = commandsOn(lines);
  const ownOf = (n: number): string[] => own.filter((one) => one.turn === n).flatMap((one) => [ran(one, words), '']);
  out.push(...ownOf(0));
  for (const turn of chain) {
    out.push(`## ${words.turn(turn.n)}`, '');
    for (const item of turn.items) {
      if (item.kind === 'words') {
        if (item.who !== 'person' && item.who !== 'agent' && item.who !== 'lead') continue;
        const text = item.parts.flatMap((part) => (part.type === 'text' ? [part.text] : [])).join('\n').trim();
        if (text === '') continue;
        out.push(`**${words[item.who]}${words.colon.trimEnd()}**${/^(?:#|>|\||```|[*+-] |\d+[.)] )/.test(text) ? '\n\n' : ' '}${text}`, '');
      } else if (item.kind === 'work') {
        out.push(...item.calls.map((call) => step(call, words)), '');
      } else if (item.kind === 'handoff') out.push(`**${words.setAside}${words.colon.trimEnd()}**`, '', ...item.note.trim().split('\n').map((line) => (line === '' ? '>' : `> ${line}`)), '');
    }
    out.push(...ownOf(turn.n));
  }
  return out.join('\n');
}
