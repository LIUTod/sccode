import type { ReactNode } from 'react';

import { pieces } from './notesrows.ts';

/**
 * The words of a note, a correction or the way of working, wherever they are shown: what stands between backticks is
 * drawn as code, the words looked for are marked. Nothing else of Markdown is read: they are lines, not documents.
 */
export function Told({ text, words = [] }: { readonly text: string; readonly words?: readonly string[] }): ReactNode {
  const drawn: { readonly code: boolean; readonly inside: ReactNode[] }[] = [];
  for (const [at, piece] of pieces(text, words).entries()) {
    const code = piece.code === true;
    // One stretch of code stays one, marks in it or not.
    if (drawn.at(-1)?.code !== code) drawn.push({ code, inside: [] });
    drawn.at(-1)!.inside.push(piece.mark === true ? <mark key={at} className="told">{piece.text}</mark> : <span key={at}>{piece.text}</span>);
  }
  return drawn.map(({ code, inside }, at) => (code ? <code key={at} className="told">{inside}</code> : <span key={at}>{inside}</span>));
}
