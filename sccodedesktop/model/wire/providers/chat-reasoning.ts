/**
 * Thinking in a chat message, where the interface has no place for it: services put it in a field of their own, in a
 * list of details with what they signed or sealed, in the text between tags, or in a block of the content. It is told
 * from the text here, and goes back the way it came.
 */

import type { StreamedMessagePart, ThinkPart } from '#/message';

/** The fields it comes in as text, the first with something in it is read. */
const FIELDS = ['reasoning_content', 'reasoning_details', 'reasoning', 'reasoning_text'] as const;
/** The one most services have: it is not noted, and what has none noted goes back in it. */
export const USUAL_FIELD = FIELDS[0];

/** `only`: the one field to look in, set for this connection. */
export function thinkingOf(source: object, only: string | undefined): ThinkPart | undefined {
  const record = source as Record<string, unknown>;
  for (const field of only === undefined ? FIELDS : [only]) {
    const value = record[field];
    if (typeof value === 'string' && value !== '') return { type: 'think', think: value, ...(only !== undefined || field === USUAL_FIELD ? {} : { field }) };
  }
  return undefined;
}

type Detail = Readonly<Record<string, unknown>> & { readonly type: string };
const isDetail = (value: unknown): value is Detail => typeof value === 'object' && value !== null && typeof (value as { type?: unknown }).type === 'string';
const textOf = (value: unknown): string => (typeof value === 'string' ? value : '');
/** The words of a detail, under the name its kind has for them. */
const WORDS: Readonly<Record<string, string>> = { 'reasoning.text': 'text', 'reasoning.summary': 'summary' };
const filled = (detail: Detail): Detail => Object.fromEntries(Object.entries(detail).filter(([, value]) => value !== null && value !== undefined)) as Detail;

/** `reasoning_details`, which come in pieces: the words of one entry one after another, its signature with the last. */
export class ReasoningDetails {
  private readonly _list: Detail[] = [];
  /** Whether the words come in a field of their own too: then they go back in it, and need no details. */
  private _twice = false;

  /** Takes what a message or a piece of one has of them; gives the words that are nowhere else in it (`said`: they are). */
  add(source: object, said: boolean): ThinkPart | undefined {
    const pieces = (source as { reasoning_details?: unknown }).reasoning_details;
    if (!Array.isArray(pieces)) return undefined;
    this._twice ||= said;
    let words = '';
    for (const piece of pieces.filter(isDetail).map(filled)) {
      const name = WORDS[piece.type];
      const last = this._list.at(-1);
      if (name === undefined) {
        this._list.push(piece);
        continue;
      }
      const more = textOf(piece[name]);
      words += more;
      const same = last?.type === piece.type && (last['index'] === undefined || piece['index'] === undefined || last['index'] === piece['index']);
      if (same) this._list[this._list.length - 1] = { ...piece, ...last, [name]: textOf(last[name]) + more };
      else this._list.push({ ...piece, [name]: more });
    }
    return said || words === '' ? undefined : { type: 'think', think: words };
  }

  /** The whole of them for the way back, when there is more in them than words said elsewhere. */
  sealed(): ThinkPart | undefined {
    return this._list.some((detail) => !this._twice || WORDS[detail.type] === undefined || textOf(detail['signature']) !== '') ? { type: 'think', think: '', encrypted: JSON.stringify(this._list) } : undefined;
  }
}

/** The details a part holds. What is signed otherwise is no list, and never begins like one. */
export function detailsIn({ encrypted }: ThinkPart): unknown[] | undefined {
  if (encrypted?.startsWith('[') !== true) return undefined;
  try {
    const list: unknown = JSON.parse(encrypted);
    return Array.isArray(list) ? list : undefined;
  } catch {
    return undefined;
  }
}

const TAGS = ['<think>', '<thinking>'] as const;
const closing = (tag: string): string => tag.replace('<', '</');
/** Whether a part's field says that it stood in the text, between tags. */
export const inTags = (field: string | undefined): field is string => TAGS.some((tag) => tag === field);
/** The words of one as they stood before the text. */
export const withTags = (tag: string, words: string): string => `${tag}${words}${closing(tag)}\n\n`;

/** How much of the end of a text may be the beginning of `mark`. */
function begunAtEnd(text: string, mark: string): number {
  for (let length = Math.min(mark.length - 1, text.length); length > 0; length -= 1) if (mark.startsWith(text.slice(-length))) return length;
  return 0;
}

/** Tells thinking between tags from the text it comes in, piece by piece: only where the answer begins with it, so that words about a tag stay words. */
export class TaggedThinking {
  private _held = '';
  private _at: 'beginning' | 'thinking' | 'between' | 'text' = 'beginning';
  private _tag = '';
  /** Whether there was anything between the tags but white space. */
  private _some = false;

  take(piece: string): StreamedMessagePart[] {
    if (this._at === 'text') return [{ type: 'text', text: piece }];
    this._held += piece;
    const out: StreamedMessagePart[] = [];
    if (this._at === 'beginning') {
      const text = this._held.trimStart();
      const tag = TAGS.find((one) => text.startsWith(one));
      if (tag === undefined) return TAGS.some((one) => one.startsWith(text)) ? out : this._text();
      this._tag = tag;
      this._at = 'thinking';
      this._held = text.slice(tag.length);
    }
    if (this._at === 'thinking') {
      const end = this._held.indexOf(closing(this._tag));
      this._think(out, end === -1 ? this._held.length - begunAtEnd(this._held, closing(this._tag)) : end);
      if (end === -1) return out;
      this._held = this._held.slice(closing(this._tag).length);
      this._at = 'between';
    }
    const text = this._held.trimStart();
    this._held = text;
    return text === '' ? out : [...out, ...this._text()];
  }

  /** What is still held, at the end of the answer or before a call. */
  rest(): StreamedMessagePart[] {
    const out: StreamedMessagePart[] = [];
    if (this._at === 'thinking') {
      this._think(out, this._held.length);
      this._held = '';
    }
    return this._held === '' ? out : this._text();
  }

  private _text(): StreamedMessagePart[] {
    const text = this._held;
    this._at = 'text';
    this._held = '';
    return [{ type: 'text', text }];
  }

  private _think(out: StreamedMessagePart[], length: number): void {
    const words = this._held.slice(0, length);
    if (!this._some && words.trim() === '') {
      // Nothing yet: kept, for the words that may follow, and gone when none do.
      if (length < this._held.length) this._held = this._held.slice(length);
      return;
    }
    this._some = true;
    if (words !== '') out.push({ type: 'think', think: words, field: this._tag });
    this._held = this._held.slice(length);
  }
}

/** What the field of a part says that came as a block of the content, beside the blocks of text. */
export const BLOCK = 'thinking';
/** The words of one as a block of the content again. */
export const asBlock = (words: string): object => ({ type: BLOCK, [BLOCK]: [{ type: 'text', text: words }] });

/** What the content of a message or of a piece of one says: a text, or a list of blocks. */
export function saidIn(content: unknown, tags: TaggedThinking): StreamedMessagePart[] {
  if (typeof content === 'string') return content === '' ? [] : tags.take(content);
  if (!Array.isArray(content)) return [];
  return (content as readonly ({ readonly type?: unknown; readonly text?: unknown; readonly thinking?: unknown } | null)[]).flatMap((block): StreamedMessagePart[] => {
    if (block?.type !== BLOCK) return saidIn(textOf(block?.text), tags);
    const words = Array.isArray(block.thinking) ? (block.thinking as readonly ({ readonly text?: unknown } | null)[]).map((one) => textOf(one?.text)).join('') : textOf(block.thinking);
    return words === '' ? [] : [{ type: 'think', think: words, field: BLOCK }];
  });
}
