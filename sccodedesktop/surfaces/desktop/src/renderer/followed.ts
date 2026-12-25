/** A member's record and what is coming into it, notice by notice (`memberrecord.ts`). Pure. */

import type { Notice } from '@sccode/session/protocol';

import type { Line } from './store.ts';

export interface MemberRecord {
  readonly lines: readonly Line[];
  readonly running: boolean;
  /** The words coming in now; what the model thinks before them is only told of. */
  readonly words: string;
  readonly thinking: boolean;
  /** Why something is missing in it, when it could not be written. */
  readonly unsaved?: string | undefined;
}

/** The record with a notice of its session in it; nothing where a line was missed: it is fetched whole again rather than shown with a hole. */
export function followed(record: MemberRecord, notice: Notice): MemberRecord | undefined {
  if (notice.notice === 'fact') {
    const last = record.lines.at(-1)?.line ?? -1;
    if (notice.line.line <= last) return record;
    if (notice.line.line !== last + 1) return undefined;
    const answered = notice.line.kind === 'said' && (notice.line.who === 'agent' || notice.line.who === 'app');
    return { ...record, lines: [...record.lines, notice.line], ...(answered ? { words: '', thinking: false } : {}) };
  }
  if (notice.notice === 'turn') return { ...record, running: notice.running, ...(notice.running ? {} : { words: '', thinking: false }) };
  if (notice.notice === 'unsaved') return { ...record, unsaved: notice.why };
  if (notice.notice !== 'live') return record;
  if (notice.live.kind === 'retry') return { ...record, words: '', thinking: false };
  if (notice.live.kind !== 'delta') return record;
  if (notice.live.part.type === 'text') return { ...record, words: record.words + notice.live.part.text, thinking: false };
  return record.thinking || record.words !== '' ? record : { ...record, thinking: true };
}
