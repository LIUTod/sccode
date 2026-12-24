/**
 * The model's thinking in the conversation: while it thinks, the
 * seconds so far and the last thing thought; afterwards, how long it took, opened on a click.
 */

/** How long it thought, in the seconds worth saying: none when it is not known, or less than one. */
export const thoughtSeconds = (ms: number | undefined): number | undefined => (ms === undefined || ms < 1000 ? undefined : Math.round(ms / 1000));

/** The last line is looked for in this much of the end: a long thought is read again for each piece that comes. */
const LAST = 2000;

/** The last line thought, as plain words: Markdown's markers left out. */
export function lastThought(text: string): string {
  const lines = text.slice(-LAST).split('\n').map((line) => line.trim()).filter((line) => line !== '');
  const last = lines.at(-1) ?? '';
  return last.replace(/^(#{1,6}\s+|[-*+]\s+|\d+[.)]\s+|>\s*)/, '').replace(/[*_`~]/g, '').trim();
}
