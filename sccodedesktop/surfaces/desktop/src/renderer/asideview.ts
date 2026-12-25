/**
 * A side question as its card shows it, from what the host tells of it: its record fact by fact, and
 * its words as they come. `asides.ts` keeps one for each session.
 */

import type { Notice } from '@sccode/session/protocol';
import { tokensOf, transcript, type CallView } from '@sccode/session/transcript';

export type AsideNotice = Extract<Notice, { notice: 'aside' }>;

type Line = NonNullable<AsideNotice['line']>;

export interface Talk {
  /** The host's name for it, once it is known. */
  readonly id?: string | undefined;
  /** The one before it: what is still told of that is not this one's. */
  readonly past?: string | undefined;
  readonly lines: readonly Line[];
  readonly live: string;
  readonly thought: string;
  /** What was asked, until the record has it. */
  readonly asked: readonly string[];
  /** Why the last could not be asked at all, or that its record could not be written; until the next is asked. */
  readonly problem?: string | undefined;
  /** The service does not have it any more: the next question is one of its own. */
  readonly gone?: boolean;
  readonly open: boolean;
}
export const NO_TALK: Talk = { lines: [], live: '', thought: '', asked: [], open: true };

/** What the record does not have yet, when it has these words: one question, or several told as one (`session/side.ts`). */
function notYet(asked: readonly string[], text: string): readonly string[] {
  for (let from = 0; from < asked.length; from += 1) for (let to = from + 1; to <= asked.length; to += 1) if (asked.slice(from, to).join('\n\n') === text) return [...asked.slice(0, from), ...asked.slice(to)];
  return asked.slice(1);
}

/** The question with one more thing told of it. */
export function heardAside(talk: Talk, notice: AsideNotice): Talk {
  if (talk.id === undefined ? notice.aside === talk.past || talk.asked.length === 0 : notice.aside !== talk.id) return talk;
  const now = { ...talk, id: notice.aside };
  const { line } = notice;
  if (line !== undefined) {
    if (now.lines.some((had) => had.line === line.line)) return talk;
    const spoken = line.kind === 'said' && line.who === 'agent';
    return { ...now, lines: [...now.lines, line], ...(spoken || line.kind === 'turn-end' ? { live: '', thought: '' } : {}), ...(line.kind === 'said' && line.who === 'person' ? { asked: notYet(now.asked, line.text ?? '') } : {}), ...(line.kind === 'turn-start' ? { problem: undefined } : {}) };
  }
  if (notice.problem !== undefined) return { ...now, problem: notice.problem };
  if (notice.live?.kind !== 'delta') return now;
  const { part } = notice.live;
  return part.type === 'text' ? { ...now, live: now.live + part.text } : part.type === 'think' ? { ...now, thought: now.thought + part.text } : now;
}

export interface AsideView {
  readonly questions: readonly {
    readonly key: string;
    readonly text: string;
    readonly answer: string;
    readonly calls: readonly CallView[];
    readonly state: string;
    readonly error?: string;
  }[];
  readonly running: boolean;
  /** Tokens it took, all in. */
  readonly spent: number;
  /** Files it read. */
  readonly files: number;
}

export function asideView(talk: Talk): AsideView {
  const questions: { key: string; text: string; answer: string; calls: CallView[]; state: string; error?: string }[] = [];
  for (const turn of transcript(talk.lines).turns) {
    let at: (typeof questions)[number] | undefined;
    const begin = (text: string): void => {
      // A question that came while the last one was being answered is answered from there on.
      if (at !== undefined) at.state = 'done';
      at = { key: `${String(turn.n)}.${String(questions.length)}`, text, answer: '', calls: [], state: turn.state, ...(turn.error === undefined ? {} : { error: turn.error }) };
      questions.push(at);
    };
    for (const item of turn.items) {
      const text = item.kind === 'words' ? item.parts.flatMap((part) => (part.type === 'text' ? [part.text] : [])).join('\n\n') : '';
      if (item.kind === 'words' && item.who === 'person') begin(text);
      else if (item.kind === 'words' && item.who === 'agent' && text !== '') at!.answer += `${at!.answer === '' ? '' : '\n\n'}${text}`;
      else if (item.kind === 'work') at!.calls.push(...item.calls);
    }
    if (at === undefined && turn.state === 'running' && turn.by === 'person') begin('');
  }
  const last = questions.at(-1);
  // Asked, and not in the record yet: under what is there, or in the place of a turn just begun.
  if (last?.state === 'running' && last.text === '') last.text = talk.asked.join('\n\n');
  else for (const text of talk.asked) questions.push({ key: `asked.${String(questions.length)}`, text, answer: '', calls: [], state: talk.problem === undefined ? 'running' : 'failed', ...(talk.problem === undefined ? {} : { error: talk.problem }) });
  if (last?.state === 'running' && talk.live !== '') last.answer += `${last.answer === '' ? '' : '\n\n'}${talk.live}`;
  // Its end may not be in the record: that could not be written.
  if (last?.state === 'running' && talk.problem !== undefined) Object.assign(last, { state: 'failed', error: talk.problem });
  let spent = 0;
  const files = new Set<string>();
  for (const line of talk.lines) {
    if (line.kind === 'model') spent += tokensOf(line);
    if (line.kind === 'call' && line.tool === 'read') files.add(String((line.args as { readonly path?: unknown } | undefined)?.path ?? line.id));
  }
  return { questions, running: questions.at(-1)?.state === 'running', spent, files: files.size };
}
