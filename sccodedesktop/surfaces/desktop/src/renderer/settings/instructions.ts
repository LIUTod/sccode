/**
 * The person's own instructions for every agent, as the settings show and change them (`~/.agents/AGENTS.md`; the
 * service's side is `session/personal.ts`). There is nothing to press: what is typed is written when typing rests, when
 * the field is left and when the window goes, and until it is, it is a draft (`filedrafts.ts`), so none of it is lost.
 * Other programs write the same file: a draft goes only over the contents it was begun from; over others, the person
 * decides (`personal.tsx`).
 */

import type { Personal } from '@sccode/session/protocol';
import type { Edited } from '@sccode/session/requests/changes';
import { toEdit } from '@sccode/session/textfile';

import { stands, wholeOf, type FileDraft, type Stands } from '../editing.ts';
import { fileDraft, putFileDraft, typed, useFileDraft } from '../filedrafts.ts';
import { t } from '../i18n.ts';
import { live } from '../live.ts';
import { shortPath } from '../saved.ts';
import { actions } from '../store.ts';

/** Typing rests when nothing came for this long. */
const REST_MS = 800;
/** Drafts are kept by project; this file is of none. */
const NO_PROJECT = '';

interface Own {
  readonly asked: boolean;
  /** The file as it was last read; undefined: not asked yet, or this service knows no folder of the person's. */
  readonly personal?: Personal | undefined;
  readonly busy: boolean;
  /** What was typed here last is written. */
  readonly saved: boolean;
  /** Why it is not. */
  readonly failed?: Edited | undefined;
}
export const own = live<Own>({ asked: false, busy: false, saved: false });

const pathOf = (): string => own.get().personal?.path ?? '';
export const draftOf = (): FileDraft | undefined => fileDraft(NO_PROJECT, pathOf());
export const useDraft = (path: string): FileDraft | undefined => useFileDraft(NO_PROJECT, path);
const put = (draft: FileDraft | undefined): void => putFileDraft(NO_PROJECT, pathOf(), draft);

export const textOf = ({ file }: Personal, draft: FileDraft | undefined): string => draft?.text ?? toEdit(file?.text ?? '');
/** How what was typed stands to the file as it is (`stands`); `gone`: there was a file when it was begun. */
export type Standing = Stands | { readonly is: 'gone' };
export function standing(draft: FileDraft, { file, problem }: Personal): Standing {
  if (problem !== undefined) return { is: 'moved' };
  if (file === undefined) return draft.was === '' ? { is: 'kept', draft } : { is: 'gone' };
  return stands(draft, { ...file, changed: 0 });
}

/** How often it was written from here: an answer asked for before that says what the file was then. */
let writes = 0;
export async function look(): Promise<void> {
  const before = writes;
  const answer = await actions.ask({ kind: 'own-instructions' });
  if (before !== writes) return;
  // While the service is away, what was read last stays. Other contents than those written here: another program's.
  const { personal: had, saved } = own.get();
  own.set('personal' in answer ? { asked: true, personal: answer.personal, saved: saved && answer.personal.file?.hash === had?.file?.hash } : { asked: true });
  const [draft, { personal }] = [draftOf(), own.get()];
  if (draft !== undefined && personal !== undefined && standing(draft, personal).is === 'same') put(undefined);
}

let rest: ReturnType<typeof setTimeout> | undefined;
let composing = false;
/** Written once typing rests; half a word being composed is no rest. */
function wait(): void {
  clearTimeout(rest);
  if (!composing) rest = setTimeout(() => void save(), REST_MS);
}
/** The words are these now; `composes`: with one of them still being composed. */
export function type(text: string, composes = false): void {
  const { personal } = own.get();
  if (personal === undefined) return;
  typed(NO_PROJECT, personal.path, { changed: 0, bytes: 0, text: '', ...personal.file }, text);
  own.set({ failed: undefined });
  composing = composes;
  wait();
}

/**
 * What was typed, as it is to be written over `there` (undefined: there is no file). The field leaves out the end of the
 * last line and the service puts back the one the file had: where it had none, a line just begun would go as that end,
 * and the field would lose it while the person writes on. So it is ended then.
 */
function asWritten(draft: FileDraft, there: string | undefined): string {
  const begun = draft.text.endsWith('\n');
  if (there !== undefined) return begun && !/[\r\n]$/.test(there) ? `${draft.text}\n` : draft.text;
  // A new file ends its last line, as an editor's does; one made again ends as it did.
  return draft.text === '' ? '' : wholeOf({ ...draft, closed: begun || draft.was === '' || draft.closed });
}

/** Writes what was typed over what it was begun from; `over`: over what is there now, which the person was shown and chose to. */
export async function save(over = false): Promise<void> {
  clearTimeout(rest);
  const [draft, { personal, busy }] = [draftOf(), own.get()];
  // One under way goes on with what is typed meanwhile.
  if (draft === undefined || personal === undefined || busy) return;
  const state = standing(draft, personal);
  if (state.is !== 'kept' && !over) return;
  const was = state.is === 'kept' ? state.draft.was : (personal.file?.hash ?? '');
  const text = asWritten(draft, was === '' ? undefined : (personal.file?.text ?? ''));
  writes += 1;
  own.set({ busy: true, failed: undefined });
  const answer = await actions.ask({ kind: 'own-instructions', save: { text, ...(was === '' ? {} : { was }) } });
  const edited: Edited = ('edited' in answer ? answer.edited : undefined) ?? { why: 'refused', said: 'error' in answer ? answer.error : '' };
  const now = draftOf();
  const more = now !== undefined && now.text !== draft.text;
  if (edited.why === undefined && now !== undefined) put(more ? { ...now, was: edited.hash ?? '', base: draft.text } : undefined);
  own.set({ busy: false, ...('personal' in answer ? { personal: answer.personal } : {}), saved: edited.why === undefined && !more, failed: edited.why === 'letters' || edited.why === 'refused' ? edited : undefined });
  if (more) wait();
}

/** The person's changes and those made elsewhere, where they do not meet. */
export async function both(): Promise<void> {
  const [draft, { personal }] = [draftOf(), own.get()];
  const state = draft === undefined || personal === undefined ? undefined : standing(draft, personal);
  if (state?.is !== 'moved' || state.both === undefined || state.theirs === undefined || personal?.file?.hash === undefined) return;
  put({ ...draft!, was: personal.file.hash, base: state.theirs, text: state.both });
  await save();
}

/** The file is as it is there: what was typed is let go, and can be taken back from the message. */
export function discard(): void {
  const [had, path] = [draftOf(), pathOf()];
  if (had === undefined) return;
  put(undefined);
  own.set({ failed: undefined, saved: false });
  actions.done(t('已放弃修改'), { path: shortPath(path), act: { label: t('恢复'), run: () => fileDraft(NO_PROJECT, path) === undefined && putFileDraft(NO_PROJECT, path, had) } });
}

if (typeof window !== 'undefined') window.addEventListener('pagehide', () => void save());
