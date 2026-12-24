/**
 * The words of a commit, or of a request to merge a branch, drafted by a model when the person asks for it: from the
 * changes chosen and, so it reads like the others, the repository's latest messages. One question, no tools; the draft
 * is put before the person, who sends it or not.
 */

import type { Cost, Model } from '@sccode/kernel';

export interface DraftAbout {
  readonly of: 'commit' | 'request';
  /** The changes as text; for a request, the messages of its commits before them. */
  readonly changes: string;
  /** The latest messages of the repository, the newest first. */
  readonly earlier: readonly string[];
  /** The person's own, for a repository with no messages yet. */
  readonly language: 'zh' | 'en';
}

const COMMIT =
  'Write the message of a git commit that holds the changes below. The first line says what the commit does, in at most 72 characters; where the reason or the effect is not plain from that line, a body follows after an empty line. ' +
  'Say only what the changes show. No lines naming an author, a tool or an issue. Answer with the message alone.';
const REQUEST =
  'Write the title and the description of a request to merge the branch whose commits and changes are below. The first line is the title, at most 72 characters; after an empty line the description: what changes for whoever uses or reads the code, and why, as short as it can be. ' +
  'Say only what the commits and changes show; name no test that was run. Answer with these words alone.';

/** Told apart by the fake model of the window's trials. */
export const MESSAGE_ASKED: readonly string[] = [COMMIT, REQUEST];

const LABEL = /^(?:commit message|message|title|提交说明|提交信息|標題|标题)\s*[:：]\s*/i;

/** The message in what a model answered: what it put around it taken off, one empty line after the first; undefined when there is none. */
export function messageIn(answered: string): string | undefined {
  let text = answered.trim();
  text = (/^```[^\n]*\n([\s\S]*?)\n?```$/.exec(text)?.[1] ?? text).trim().replace(LABEL, '').trim();
  if (!text.includes('\n') && /^(["'`]).+\1$/.test(text)) text = text.slice(1, -1).trim();
  const [first = '', ...rest] = text.split('\n').map((line) => line.trimEnd());
  if (first === '') return undefined;
  const body = rest.join('\n').replace(/\n{3,}/g, '\n\n').trim();
  return body === '' ? first : `${first}\n\n${body}`;
}

export async function draftMessage(model: Model, about: DraftAbout, signal: AbortSignal): Promise<{ readonly text?: string; readonly failed?: string; readonly cost: Cost }> {
  const like =
    about.earlier.length === 0
      ? `The repository has no messages yet; the person writes in ${about.language === 'zh' ? 'Simplified Chinese' : 'English'}.`
      : `The repository's latest messages, for their language and their form (prefixes, tense, how much of a body):\n\n${about.earlier.map((message) => `<message>\n${message}\n</message>`).join('\n')}`;
  const text = `${like}\n\nThe changes:\n\n${about.changes}`;
  try {
    const answer = await model.ask({ system: about.of === 'commit' ? COMMIT : REQUEST, tools: [], messages: [{ role: 'user', who: 'app', parts: [{ type: 'text', text }], source: { session: 'message', line: 0 } }] }, signal, () => undefined);
    if ('failure' in answer) return { failed: answer.message, cost: answer.cost ?? {} };
    const draft = messageIn(answer.said.flatMap((part) => (part.type === 'text' ? [part.text] : [])).join(''));
    return { ...(draft === undefined ? { failed: 'the model gave no message' } : { text: draft }), cost: answer.cost };
  } catch (error) {
    return { failed: error instanceof Error ? error.message : String(error), cost: {} };
  }
}
