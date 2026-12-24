/**
 * One stretch of a file's changes given back what was there, the rest of the file left as it is. Told
 * from the text alone, so the window can say beforehand whether the stretch is still in the file.
 */

/** Lines end in `\n` here, whatever the file's own ends are; a last line without one has none. */
export interface Stretch {
  /** The line it begins at, from 1. */
  readonly at: number;
  /** What the file has there, the unchanged lines around it too: they say where it is once the file has moved on. */
  readonly now: string;
  readonly was: string;
}

const pieces = (text: string): string[] => text.match(/[^\n]*\n|[^\n]+$/g) ?? [];
const plain = (piece: string): string => piece.replace(/\r\n$/, '\n');

/** The file with the stretch replaced; undefined when the stretch is not there any more, or is there more than once. */
export function replaced(text: string, part: Stretch): string | undefined {
  const file = pieces(text);
  const now = pieces(part.now);
  const was = pieces(part.was);
  const isAt = (at: number): boolean => at >= 0 && at + now.length <= file.length && now.every((piece, i) => piece === plain(file[at + i]!)) && (now.length > 0 || file.length === 0);
  let at = part.at - 1;
  if (!isAt(at)) {
    const places = now.length === 0 ? [] : file.flatMap((_, i) => (isAt(i) ? [i] : []));
    if (places.length !== 1) return undefined;
    at = places[0]!;
  }
  // A line without an end can only be the last one.
  if (was.length > 0 && !was.at(-1)!.endsWith('\n') && at + now.length < file.length) return undefined;
  // Lines both have are not touched: each keeps the end it has.
  let head = 0;
  while (head < now.length && head < was.length && now[head] === was[head]) head += 1;
  let tail = 0;
  while (tail < now.length - head && tail < was.length - head && now[now.length - 1 - tail] === was[was.length - 1 - tail]) tail += 1;
  const crlf = file.some((piece) => piece.endsWith('\r\n')) && (file[at + head] ?? file[at + head - 1] ?? file[0]!).endsWith('\r\n');
  const put = was.slice(head, was.length - tail).map((piece) => (crlf ? piece.replace(/\n$/, '\r\n') : piece));
  return [...file.slice(0, at + head), ...put, ...file.slice(at + now.length - tail)].join('');
}
