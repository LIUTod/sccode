/**
 * Comments the person writes on lines of a change. They gather until the next words go, and go with them as words of
 * the person's own: each with its file, its lines and the code it is about, plain enough for the agent to act on and
 * regular enough to be read back, so the conversation shows them as a card instead of a page of code.
 */

import { languageOf } from './colour.ts';
import { EN, phrase, t } from './i18n.ts';

export interface Comment {
  /** Inside the project where it is in it, with `/`. */
  readonly path: string;
  /** Lines of the file as it is after the change, or (`old`) as it was before. */
  readonly side: 'old' | 'new';
  readonly from: number;
  readonly to: number;
  /** Those lines. */
  readonly code: string;
  /** What the person says of them. */
  readonly words: string;
}

/** The most lines of code one comment carries; the file holds the rest. */
const MOST_LINES = 40;
const HEAD = phrase('对改动的意见（{n} 条）：');
const BEFORE = phrase('（修改前）');
/** A conversation is read back in either language, whichever it was written in. */
const literal = (words: string): string => words.replace(/[\\^$.*+?()[\]{}|]/g, '\\$&');
const eitherWay = (zh: string): string[] => [zh, EN[zh] ?? zh].map(literal);
const HEADS = eitherWay(HEAD).map((words) => new RegExp(`^${words.replace('\\{n\\}', '(\\d+)')}$`, 'u'));
const PLACE = new RegExp(`^(\\d+)\\. \`(.+?):(\\d+)(?:-(\\d+))?\`(${eitherWay(BEFORE).join('|')})?$`, 'u');

/** A fence longer than any in the code. */
const fenceFor = (code: string): string => '`'.repeat(Math.max(3, ...[...code.matchAll(/`{3,}/g)].map(([run]) => run.length + 1)));

/** The person's words with the comments after them. */
export function addComments(typed: string, comments: readonly Comment[]): string {
  if (comments.length === 0) return typed;
  const parts = comments.map((comment, at) => {
    const lines = comment.code.split('\n');
    const code = lines.length <= MOST_LINES ? comment.code : [...lines.slice(0, MOST_LINES), `… ${String(lines.length - MOST_LINES)} more lines`].join('\n');
    const fence = fenceFor(code);
    const ending = comment.path.split('.').at(-1) ?? '';
    const place = `${comment.path}:${String(comment.from)}${comment.to === comment.from ? '' : `-${String(comment.to)}`}`;
    return `${String(at + 1)}. \`${place}\`${comment.side === 'old' ? t(BEFORE) : ''}\n${fence}${languageOf(comment.path) === undefined ? '' : ending}\n${code}\n${fence}\n${comment.words.trim()}`;
  });
  return [...(typed.trim() === '' ? [] : [typed.trim()]), t(HEAD, { n: comments.length }), ...parts].join('\n\n');
}

/** The comments in words the person sent, and the words before them; undefined when there are none in the form above. */
export function readComments(text: string): { readonly typed: string; readonly comments: readonly Comment[] } | undefined {
  const lines = text.split('\n');
  const head = lines.findIndex((line) => HEADS.some((form) => form.test(line)));
  if (head < 0) return undefined;
  const said = Number(HEADS.map((form) => form.exec(lines[head]!)?.[1]).find((count) => count !== undefined));
  const comments: Comment[] = [];
  let at = head + 1;
  while (at < lines.length) {
    if (lines[at] === '') {
      at += 1;
      continue;
    }
    const place = PLACE.exec(lines[at]!);
    const fence = /^(`{3,})/.exec(lines[at + 1] ?? '')?.[1];
    if (place === null || fence === undefined || Number(place[1]) !== comments.length + 1) return undefined;
    const close = lines.indexOf(fence, at + 2);
    if (close < 0) return undefined;
    // Its words go on to the next comment, or to the end.
    let end = close + 1;
    while (end < lines.length && !(lines[end] === '' && startsComment(lines, end + 1, comments.length + 2))) end += 1;
    comments.push({ path: place[2]!, side: place[5] === undefined ? 'new' : 'old', from: Number(place[3]), to: Number(place[4] ?? place[3]), code: lines.slice(at + 2, close).join('\n'), words: lines.slice(close + 1, end).join('\n').trim() });
    at = end;
  }
  return comments.length === said ? { typed: lines.slice(0, head).join('\n').trim(), comments } : undefined;
}

const startsComment = (lines: readonly string[], at: number, number: number): boolean => PLACE.exec(lines[at] ?? '')?.[1] === String(number) && /^`{3,}/.test(lines[at + 1] ?? '');
