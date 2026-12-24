/**
 * A note, as one line of a notes file: written and read back here. Its parts are set apart
 * by ` · `, so no part may hold it: what writes a note sees to that. A line in another shape is the person's own.
 */

export const NOTE_KINDS = ['fact', 'decision', 'correction', 'environment'] as const;
export type NoteKind = (typeof NOTE_KINDS)[number];

export interface Note {
  /** `2026-12-16` */
  readonly date: string;
  /** One of `NOTE_KINDS`; another word in a line someone else wrote. */
  readonly kind: string;
  readonly text: string;
  /** The person's words it rests on. */
  readonly quote?: string;
  /** Where it was said: the session, and the turn in it. */
  readonly session?: string;
  readonly turn?: number;
  /** A correction given again: the session and turn of the one before it that says the same. */
  readonly again?: { readonly session: string; readonly turn: number };
  /** The files it rests on, each with the first 8 digits of the SHA-256 of what it held. */
  readonly files?: readonly { readonly path: string; readonly hash: string }[];
  /** Only among those let go: the day a later note in the person's words took its place, and what that one says. */
  readonly replaced?: { readonly date: string; readonly by: string };
  /** Only among those let go: the day the person deleted it. It is there so that it is not noted again from the same words. */
  readonly deleted?: string;
  /** Who kept it: the person by hand, or the review of a session gone quiet; without it, the agent as it worked. */
  readonly by?: 'person' | 'review';
}

const BY = { person: 'by the person', review: 'by review' } as const;

export function writeNote(note: Note): string {
  const parts = [note.date, note.kind, note.text];
  if (note.quote !== undefined) parts.push(`said "${note.quote}"`);
  if (note.session !== undefined) parts.push(`from ${note.session}#${String(note.turn ?? 0)}`);
  if (note.again !== undefined) parts.push(`again ${note.again.session}#${String(note.again.turn)}`);
  if (note.files !== undefined && note.files.length > 0) parts.push(`files: ${note.files.map((file) => `${file.path}@${file.hash}`).join(', ')}`);
  if (note.replaced !== undefined) parts.push(`replaced ${note.replaced.date} by "${note.replaced.by}"`);
  if (note.deleted !== undefined) parts.push(`deleted ${note.deleted}`);
  if (note.by !== undefined) parts.push(BY[note.by]);
  return `- ${parts.join(' · ')}`;
}

/** The note a line holds; undefined when it is not in a note's shape. */
export function readNote(line: string): Note | undefined {
  const match = /^- (\d{4}-\d{2}-\d{2}) · (\w+) · (.+)$/.exec(line.trim());
  if (match === null) return undefined;
  const [text = '', ...fields] = match[3]!.split(' · ');
  const quote = fields.find((field) => field.startsWith('said "'))?.slice('said "'.length).replace(/"$/, '');
  const from = /^from (\S+)#(\d+)$/.exec(fields.find((field) => field.startsWith('from ')) ?? '');
  const again = /^again (\S+)#(\d+)$/.exec(fields.find((field) => field.startsWith('again ')) ?? '');
  const files = (fields.find((field) => field.startsWith('files: ')) ?? '').slice('files: '.length);
  // A name may hold a comma: each ends at its hash.
  const named = [...files.matchAll(/(.+?)@([0-9a-f]{8})(?:, |$)/g)].map((one) => ({ path: one[1]!, hash: one[2]! }));
  const replaced = fields.map((field) => /^replaced (\d{4}-\d{2}-\d{2}) by "(.*)"$/.exec(field)).find((found) => found !== null);
  const deleted = fields.map((field) => /^deleted (\d{4}-\d{2}-\d{2})$/.exec(field)?.[1]).find((day) => day !== undefined);
  const last = fields.at(-1);
  const by = last === BY.person ? 'person' : last === BY.review ? 'review' : undefined;
  return {
    date: match[1]!,
    kind: match[2]!,
    text,
    ...(quote === undefined ? {} : { quote }),
    ...(from === null ? {} : { session: from[1]!, turn: Number(from[2]) }),
    ...(again === null ? {} : { again: { session: again[1]!, turn: Number(again[2]) } }),
    ...(named.length === 0 ? {} : { files: named }),
    ...(replaced === undefined ? {} : { replaced: { date: replaced[1]!, by: replaced[2]! } }),
    ...(deleted === undefined ? {} : { deleted }),
    ...(by === undefined ? {} : { by }),
  };
}
