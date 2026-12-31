/**
 * The facts of a session, one per line of `records.jsonl`.
 *
 * Only add, never change: a new kind or field may be added; what an existing field means never changes.
 */

import type { AskedBefore } from './used.ts';

/** Who said something. Only `person` is the person's own words. */
export type Who = 'person' | 'agent' | 'lead' | 'app';

export type Part =
  /**
   * `name`: text the person brought along (a long paste), not words they typed; what it is called where it is shown.
   * Of an answer, where its service tells: `phase`, what it says these words are (`commentary`: said on the way, more is
   * to come; `final_answer`), and `after`, how many of the answer's calls were written before them. Both go back as they came.
   */
  | { readonly type: 'text'; readonly text: string; readonly name?: string; readonly phase?: string; readonly after?: number }
  /** The model's thinking; `opaque` is provider data handed back unchanged, not shown to people; `field`: what its service calls it, where that is not the usual name: it goes back under the same; `after`: as a text's. */
  | { readonly type: 'think'; readonly text: string; readonly opaque?: string; readonly field?: string; readonly after?: number }
  /** A picture kept in the session's `files/`; `name`: what it was called where the person took it from. */
  | { readonly type: 'image'; readonly path: string; readonly mime?: string; readonly name?: string }
  /** Any other file: kept in the session's `files/`, or a large one by its place on this computer; `bytes`: how large it is, where it was noted. */
  | { readonly type: 'file'; readonly path: string; readonly name?: string; readonly bytes?: number };

export interface ToolDeclaration {
  readonly name: string;
  readonly description: string;
  readonly parameters: Readonly<Record<string, unknown>>;
}

interface At {
  /** When the line was written: UTC, ISO 8601 with milliseconds. Never goes back. */
  readonly at: string;
}

export interface SessionFact extends At {
  readonly kind: 'session';
  readonly format: 1;
  readonly id: string;
  readonly project: string;
  readonly app: string;
  /** A member's session: which session's which call started it, and what that session calls it (older records: no name). */
  readonly parent: { readonly session: string; readonly call: string; readonly name?: string } | null;
  /** Forked from another session after one of its turns (read there, never copied), or imported. */
  readonly from:
    /** `line`: that turn only up to (not including) this line, for a member given a conversation as a turn runs. */
    | { readonly session: string; readonly turn: number; readonly line?: number }
    /** Imported: from where, its title, the conversation kept in `files/`, when something last happened in it there, and which of theirs it is. */
    | { readonly imported: string; readonly title?: string; readonly file?: string; readonly at?: string; readonly source?: string }
    | null;
  /** `project` is a copy of the project `of`, made for a session to work in: its branch, the commit it began from, and what the project had that it has not (`left`: ignored by git, `more` of them besides; `waiting`: files not committed). */
  readonly copy?: { readonly of: string; readonly branch: string; readonly base: string; readonly left?: readonly string[]; readonly more?: number; readonly waiting?: number };
  /** An earlier turn's task done once more in a copy of its project (`project`), to see how it goes: which turn, of which session, and with which skill, by its contents (none: without). */
  readonly again?: { readonly session: string; readonly turn: number; readonly with?: string };
}
/** The project a session belongs to, also when it works in a copy of it. */
export const belongsTo = (head: SessionFact): string => head.copy?.of ?? head.project;

/**
 * A part of what the model was told before the conversation, as the record keeps it, for what is different in it later to
 * be told by itself. Told in a text: how much of it it is. Different since: as it is by then, its words where the next
 * difference is told from them, else a mark to know them by; or `gone`.
 */
export interface ShownPart {
  /** The line it begins with. */
  readonly heading: string;
  /** Told before the conversation, not in the system text. */
  readonly here?: true;
  readonly chars?: number;
  readonly text?: string;
  readonly hash?: string;
  /** For a file of instructions: the file. */
  readonly file?: string;
  /** For the notes: their lines as the files have them, by what they are about. */
  readonly notes?: Readonly<Record<string, readonly string[]>>;
  readonly gone?: true;
}

/** What the model was shown: the whole system text and tools the first time, then only what changed. */
export interface ShownFact extends At {
  readonly kind: 'shown';
  readonly system?: string;
  /** What it was told of this project and this session, before the conversation (before, all was in `system`). */
  readonly here?: string;
  readonly tools?: readonly ToolDeclaration[];
  readonly toolsAdded?: readonly ToolDeclaration[];
  readonly toolsRemoved?: readonly string[];
  /** With `chars`, all of what `system` (after its beginning) and `here` are made of, in order, an empty line between; without, those that are different since, told after the conversation or changed by the model itself. */
  readonly parts?: readonly ShownPart[];
}

export interface SaidFact extends At {
  readonly kind: 'said';
  readonly who: Who;
  readonly text?: string;
  readonly parts?: readonly Part[];
  /** When the person typed it, or the lead of a member said it, for words said while a turn ran (written when they reached the agent). */
  readonly typedAt?: string;
  /** Cut short by a stop: what had been written by then. */
  readonly stopped?: boolean;
  /** The model's words, broken off for what the person said, which comes next: what had been written by then. The turn goes on. Not in records from before. */
  readonly heard?: true;
  /** Material handed to the agent (an import), kept in `files/`: not anyone's words in this session. */
  readonly file?: string;
  readonly imported?: { readonly from: string; readonly at?: string };
  /** The model's words: which model said them, `<connection> (<model>)`, so another model is not handed its thinking. */
  readonly model?: string;
  /** The program's words: the person's commands (`command`) they tell the model of. */
  readonly commands?: readonly string[];
  /** The program's words in a side question: what went on meanwhile in the conversation it goes on from, told up to (not including) this line of that one's record. Not in records from before. */
  readonly meanwhile?: number;
  /** Of a handoff being written: the program's request, the model's pieces, the words between them. Never sent again: a `forgot` holds it whole, or none came of it. */
  readonly handoff?: true;
}

export interface CallFact extends At {
  readonly kind: 'call';
  /** Unique in the session, given by the program: `c<turn>.<k>`. */
  readonly id: string;
  readonly tool: string;
  readonly args?: unknown;
  /** The arguments as written, when they could not be parsed. */
  readonly argsText?: string;
  /** The id its model's service gave it, where the service wants it back: sent back unchanged to that model, and to no other. Never the one the record knows it by. */
  readonly given?: string;
  /** A nested call: made from inside this call (a script running `sccode call`). Recorded, never part of the context. */
  readonly parent?: string;
}

export interface GateFact extends At {
  readonly kind: 'gate';
  readonly call: string;
  readonly allow: boolean;
  readonly by: 'rule' | 'person' | 'budget' | 'protected';
  readonly rule?: string;
  readonly note?: string;
  /** What the person said with their answer (`by: person`): why not. Their own words. */
  readonly words?: string;
  /** Their yes became a rule, for this session or from now on; absent: a yes for this once. */
  readonly kept?: 'session' | 'always';
  /** What the act was on, where the arguments only number it: a thing on a page, by the page's own words for it. */
  readonly about?: string;
}

/** A file a hand changed: its contents before and after, kept in `files/` (no `before`: it did not exist). */
export interface Change {
  /** The file, as an absolute path. */
  readonly path: string;
  readonly before?: string;
  readonly after?: string;
}

/** A page of the browser as it was when the agent showed it: its number among the session's, its address, its title. */
export interface ShownPage {
  readonly page: number;
  readonly url: string;
  readonly title: string;
}

export interface ResultFact extends At {
  readonly kind: 'result';
  readonly call: string;
  readonly ok: boolean;
  readonly text?: string;
  readonly parts?: readonly Part[];
  /** The whole output, when it is long: a file in `files/`; `text` keeps its start and end. */
  readonly file?: string;
  readonly ms?: number;
  readonly stopped?: 'person' | 'app';
  /** The program stopped while this ran (a crash, power loss): whether it finished is unknown. */
  readonly lost?: boolean;
  /** The files this call changed, so an undo can put them back. */
  readonly changed?: readonly Change[];
  /** The command goes on in the background: the calls made inside it may come, and have their results, after this one, in a later turn or between two. */
  readonly job?: true;
  /** A member's session, when the call gave a task to a member. */
  readonly session?: string;
  /** The page this call showed to the person. */
  readonly shown?: ShownPage;
}

/**
 * A picture of the conversation a question went without, words standing for it: the model takes no pictures; its
 * service refused this one; it is too large; it is gone; it is in no format the services take.
 */
export interface Unseen {
  readonly path: string;
  readonly why: 'model' | 'refused' | 'large' | 'gone' | 'format';
}

/** The connection that answered in place of the session's own (`of`); on its first answer of a turn, what the own one failed with. */
export interface StoodIn {
  readonly by: string;
  readonly of: string;
  readonly why?: FailureKind;
  readonly error?: string;
}

export interface ModelFact extends At {
  readonly kind: 'model';
  readonly provider?: string;
  /** What the service called the model that answered. */
  readonly model?: string;
  /** The session's own model as the question was asked of it, `<connection> (<model>)`, as `said` names it; not with `standIn`, which names both. */
  readonly asked?: string;
  readonly in?: number;
  readonly out?: number;
  readonly cacheRead?: number;
  readonly cacheWrite?: number;
  /** The service did not say what it used: `in` and `out` are counted by length. */
  readonly estimated?: true;
  readonly ms?: number;
  /** Until the first thing streamed back. */
  readonly firstMs?: number;
  /** How long of `ms` it thought, when the service shows that it does. */
  readonly thinkMs?: number;
  /** How hard it was asked to think, as its service was told it. Not there: nothing was said of it, or the record is from before. */
  readonly thinking?: string;
  /** The same question asked before this and not answered, and what that used: not in the counts above. */
  readonly before?: AskedBefore;
  readonly finish?: string;
  /** Pictures it went without that no earlier question to this model did. */
  readonly unseen?: readonly Unseen[];
  /** Asked for a handoff, maybe over the conversation told in short: how much it read is not how large the conversation is. */
  readonly handoff?: true;
  /** With `handoff`, when it was not answered: why, as at the end of a turn. */
  readonly failure?: FailureKind;
  /** Answered, or failed, by the connection named to stand in when the session's own keeps failing. */
  readonly standIn?: StoodIn;
  /** The session's own failed, and the one named to stand in was not asked: the conversation (`used` tokens) does not fit its window. */
  readonly noStandIn?: { readonly by: string; readonly used: number; readonly window: number };
}

export type TurnBy = 'person' | 'app' | 'schedule' | 'lead';
export type TurnReason = 'done' | 'cut' | 'stopped' | 'failed' | 'budget' | 'lost';

export interface TurnStartFact extends At {
  readonly kind: 'turn-start';
  readonly n: number;
  /** The turn this one continues from; `0` is the start of the session. Turns form a tree. */
  readonly after: number;
  readonly by: TurnBy;
  /** With `by: app`: the turn this one carries on, cut off when the program stopped with no one watching. */
  readonly continues?: number;
  /** With `by: person`: the turn that failed or was cut off, asked again from where it stood; no words of theirs. */
  readonly again?: number;
}

/**
 * Why the model could not answer, told apart by what a person can do about it: the key is wrong; the key may not do
 * this; the account is out of money or quota; there is no such model; there is nothing at the address; the request is
 * too large; the service withheld it; too many requests; it is overloaded; it failed by itself; it cannot be reached;
 * its certificate is not trusted; the proxy does not let it through; it does not accept the request; none of these.
 */
export type FailureKind = 'key' | 'forbidden' | 'quota' | 'model' | 'address' | 'too-large' | 'blocked' | 'rate' | 'overloaded' | 'service' | 'unreachable' | 'certificate' | 'proxy' | 'request' | 'other';

/**
 * What the last answer of a turn left undone, as far as its form tells (`kernel/noend.ts`): it named a next step, held
 * a call written as words, had no words at all, or none but words on the way, as its service marks them (`Part.phase`).
 */
export type TurnLeft = 'named' | 'written' | 'empty' | 'commentary';

export interface TurnEndFact extends At {
  readonly kind: 'turn-end';
  readonly n: number;
  readonly reason: TurnReason;
  readonly by?: 'person' | 'app';
  /** With `done`: its last answer was no end, and it had been asked on often enough. Not in records from before. */
  readonly left?: TurnLeft;
  readonly error?: string;
  /** With `failed`, when it was the model that could not answer: why (`error` keeps the service's own words). */
  readonly failure?: FailureKind;
  /** With `failure`: when the service said it can be asked again, where that is further off than a minute (a limit of hours). */
  readonly until?: string;
  /** With `failure`: since when it could not be reached, though it was waited for. */
  readonly since?: string;
}

export interface SetFact extends At {
  readonly kind: 'set';
  readonly what: string;
  readonly to: unknown;
  readonly by: 'person' | 'app';
}

/** Working memory was full: before line `keep_from` (of this file), the context is this note. */
export interface ForgotFact extends At {
  readonly kind: 'forgot';
  readonly keep_from: number;
  readonly note: string;
  readonly by: 'agent' | 'app';
  /** Results of the calls kept that were set aside all the same, there being no room for them; `note`: what stands in the place of each. */
  readonly without?: readonly { readonly call: string; readonly note: string }[];
}

/** The person said: carry on from after turn `to`. An absolute turn, never "the last N". */
export interface UndoFact extends At {
  readonly kind: 'undo';
  readonly to: number;
  readonly by: 'person';
  readonly restored?: readonly string[];
  /**
   * Files left as they were, each with why: it was changed since, it was gone, nothing of the session's that could have
   * written it ran then (`others`), whether the session wrote it cannot be told (`unclear`), the person said to leave
   * it (`asked`), or the system refused.
   */
  readonly kept?: readonly { readonly path: string; readonly why: 'changed' | 'gone' | 'others' | 'unclear' | 'asked' | 'refused' }[];
}

/**
 * The person put a file back as it was, or a stretch of one: between turns, the conversation left where it stands.
 * `changed`: each file as it was just before and as it is since, kept in `files/`; the names may end in `+x` (it can be
 * run) or `+link` (a link: its contents are where it leads), as a snapshot's do.
 */
export interface RestoreFact extends At {
  readonly kind: 'restore';
  readonly by: 'person';
  readonly changed: readonly Change[];
  /** Only a stretch of the file. */
  readonly part?: true;
}

/**
 * The person changed files themselves, in sccode: at any moment, while a turn runs too. `changed`: each file as it was
 * just before and as they left it, kept in `files/`. A turn's snapshots hold what was changed meanwhile, so this line is
 * what tells the person's hand from the agent's.
 */
export interface EditFact extends At {
  readonly kind: 'edit';
  readonly by: 'person';
  readonly changed: readonly Change[];
}

/**
 * The project's files as they were when turn `turn` began (`start`) or ended (`end`, written after its turn-end): a tree
 * in the session's own snapshot store. A turn's changes, whoever made them, are the difference between its two. The
 * `start` is written once it is taken: just before the turn-start, within the turn before anything is touched, or just
 * after a turn that touched nothing.
 */
export interface SnapshotFact extends At {
  readonly kind: 'snapshot';
  readonly turn: number;
  readonly edge: 'start' | 'end';
  readonly tree: string;
  /**
   * What was there but left out (the project's `.gitignore`, folders that can be made again): a blob in the same
   * store listing those paths. A file hidden at a turn's start that shows up at its end was there all along.
   */
  readonly hidden?: string;
  /**
   * The folders worked in beside the project (`set folders`), each the same way, in the same store. One that is in only
   * one of a turn's two says nothing about what the turn did there.
   */
  readonly also?: readonly { readonly folder: string; readonly tree: string; readonly hidden?: string }[];
}

/**
 * Finished files turn `turn` made that no snapshot shows (outside the project, or ignored in it): documents, tables,
 * slides, pictures it named and that were written while it ran. Written after its turn-end, before its last snapshot.
 */
export interface MadeFact extends At {
  readonly kind: 'made';
  readonly turn: number;
  /** Absolute paths. */
  readonly files: readonly string[];
}

/**
 * A command the person ran themselves, from the input: written as it begins, in a turn or between two. It is theirs, as
 * one in their own terminal: no gate, and not a `call`, which is the model's.
 */
export interface CommandFact extends At {
  readonly kind: 'command';
  /** Unique in the session: `p<k>`. */
  readonly id: string;
  readonly command: string;
  /** The folder it ran in. */
  readonly cwd: string;
  readonly by: 'person';
}

/** How a `command` ended and what it printed; the fields mean what a `result`'s do. */
export interface CommandEndFact extends At {
  readonly kind: 'command-end';
  readonly id: string;
  readonly ok: boolean;
  readonly text?: string;
  readonly file?: string;
  readonly ms?: number;
  readonly stopped?: 'person' | 'app';
  readonly lost?: boolean;
}

export type Fact =
  | SessionFact
  | ShownFact
  | SaidFact
  | CallFact
  | GateFact
  | ResultFact
  | ModelFact
  | TurnStartFact
  | TurnEndFact
  | SetFact
  | ForgotFact
  | UndoFact
  | RestoreFact
  | EditFact
  | SnapshotFact
  | MadeFact
  | CommandFact
  | CommandEndFact;

export type Kind = Fact['kind'];

/** Written as a record was opened again, to mend what a crash left in it: its time is that of the opening, not of the work. */
export const mends = (fact: Fact): boolean => ((fact.kind === 'result' || fact.kind === 'command-end') && fact.lost === true) || (fact.kind === 'turn-end' && fact.reason === 'lost');

export const KINDS: readonly Kind[] = ['session', 'shown', 'said', 'call', 'gate', 'result', 'model', 'turn-start', 'turn-end', 'set', 'forgot', 'undo', 'restore', 'edit', 'snapshot', 'made', 'command', 'command-end'];

/** Kinds written only between a `turn-start` and its `turn-end`; but for the calls inside a command that went on in the background (`ResultFact.job`), with their gates and results. */
export const IN_TURN: ReadonlySet<Kind> = new Set<Kind>(['shown', 'said', 'call', 'gate', 'result', 'model', 'forgot']);
