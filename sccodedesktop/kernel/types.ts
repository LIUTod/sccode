/**
 * What the kernel needs from the world and gives back. The kernel has no memory of its own: what
 * the model sees is rebuilt from the record before every question (`World.context`).
 */

import type { AskedBefore, Change, FailureKind, GateFact, Message, Part, ShownPage, ToolDeclaration, TurnBy, TurnLeft, TurnReason, Unseen, Who } from '@sccode/home/format';

/** What the model is asked with: the system text, the tools it may call, and the conversation so far. */
export interface Request {
  readonly system: string;
  /** What it is told of this project and this conversation: sent before the messages, so that the system text is the same in others. */
  readonly here?: string;
  readonly tools: readonly ToolDeclaration[];
  readonly messages: readonly Message[];
  /** Tokens all of it takes, where the model's service counted the conversation: that, and what came since by its length. */
  readonly tokens?: number;
  /** The conversation it is a question of: for a fork the one it came from, which begins with the same. None where it stands alone. */
  readonly conversation?: string;
  /** How hard this model was asked to think in it until now: each level, from the answer at `from` in `messages` on. */
  readonly thought?: readonly { readonly thinking?: string; readonly from: number }[];
}

export interface Cost {
  readonly provider?: string;
  readonly model?: string;
  readonly in?: number;
  readonly out?: number;
  readonly cacheRead?: number;
  readonly cacheWrite?: number;
  /** The service did not say what it used: `in` and `out` are counted by length. */
  readonly estimated?: true;
  readonly ms?: number;
  /** From the request to the first thing the service streamed back (words, thinking or a call), in ms. */
  readonly firstMs?: number;
  /** How long of `ms` it thought, when the service shows that it does. */
  readonly thinkMs?: number;
  /** How hard it was asked to think, where its service was told. */
  readonly thinking?: string;
  /** The same question asked before this and not answered, and what that used: not in the counts above. */
  readonly before?: AskedBefore;
  /** Pictures of the conversation that did not go with the question. */
  readonly unseen?: readonly Unseen[];
}

/** A call as the model wrote it. The kernel gives it its id; `given`: the one its service gave it, where that is wanted back. */
export interface ProposedCall {
  readonly tool: string;
  readonly args?: unknown;
  /** The arguments as written, when they could not be parsed (cut off, or not JSON). */
  readonly argsText?: string;
  readonly given?: string;
}

/**
 * The model's answer. `stopped`: the person stopped it while it wrote; `said` is what it had written, and calls not
 * complete by then are not included. `heard`: the same, broken off for words of the person's, which `interjections`
 * has: the turn goes on with them.
 */
export interface Answer {
  readonly said: readonly Part[];
  readonly calls: readonly ProposedCall[];
  readonly cost: Cost;
  readonly finish: 'end' | 'calls' | 'cut' | 'stopped' | 'heard';
  /** It ended with a call written out as words, which its service did not read as one: nothing of it ran, and it is not in `said`. */
  readonly written?: true;
}

/** The model could not answer. Retrying a broken connection is the model's side's job; this is after it gave up. */
export interface Failure {
  readonly failure: 'full' | 'refused' | 'unavailable' | 'other';
  /** Why, told apart by what the person can do about it. */
  readonly kind?: FailureKind;
  /** The service's own words. */
  readonly message: string;
  /** Of the kind that may pass if asked again later (rate limits, an overloaded service, a broken network): reported after the model's side has run out of retries. */
  readonly transient?: true;
  /** When the service said it can be asked again, where that is further off than the model's side waits for (a limit of hours). */
  readonly until?: string;
  /** Not reached though it was waited for (`Model.ask`): since when. */
  readonly since?: string;
  /** What had been written when it broke off for good: it was on the screen, and it stays. */
  readonly said?: readonly Part[];
  readonly cost?: Cost;
}

/** While the model answers: the words as they come, the call it writes, and a retry when the connection broke. For people; never recorded. */
export type ModelLive =
  | { readonly kind: 'delta'; readonly part: Part }
  /** A call being written: its tool, how many lines of it so far, and the file it names once that is said. */
  | { readonly kind: 'writing'; readonly tool: string; readonly lines: number; readonly path?: string }
  /**
   * Asked again after `inMs`: the `attempt`-th time of at most `of`; `why`, and the service's own words (`reason`).
   * `since`: it has not been reached, or has been busy, since then, and is waited for, however many times that is.
   */
  | { readonly kind: 'retry'; readonly attempt: number; readonly of?: number; readonly since?: string; readonly inMs: number; readonly why?: FailureKind; readonly reason: string };

export interface Model {
  /**
   * `waiting`: given, each time it waits before asking again, how to end that wait now. Who gives it waits beside the
   * question and can end it: a service that cannot be reached, or is busy, is then waited for much longer than one that fails.
   */
  ask(request: Request, signal: AbortSignal, live: (event: ModelLive) => void, waiting?: (askNow: () => void) => void): Promise<Answer | Failure>;
}

export interface HandResult {
  readonly ok: boolean;
  readonly text?: string;
  readonly parts?: readonly Part[];
  /** The whole output, kept in the session's `files/` when it is long. */
  readonly file?: string;
  /** The files this call changed. */
  readonly changed?: readonly Change[];
  /** A member's session, when the call gave a task to a member. */
  readonly session?: string;
  /** The page of the browser this call showed to the person. */
  readonly shown?: ShownPage;
  /** The person stopped this call alone, and the turn goes on. */
  readonly stopped?: 'person';
}

export interface HandContext {
  readonly signal: AbortSignal;
  /** This call's id, `c<turn>.<k>`. */
  readonly call: string;
  /** The lock's decision for this call. A hand records it at most once, and waits for it before it acts: the decision is safe by then (`World.sure`). */
  gate(decision: Pick<GateFact, 'allow' | 'by'> & Partial<Pick<GateFact, 'rule' | 'note' | 'words' | 'kept' | 'about'>>): Promise<void> | void;
  /** Progress for people watching; not recorded. */
  live(progress: string): void;
}

/** Something the model can do. The lock lives inside: a hand checks before it touches the world. */
export interface Hand extends ToolDeclaration {
  /** May run at the same time as the other calls of its step. */
  readonly concurrent: boolean;
  run(args: unknown, context: HandContext): Promise<HandResult>;
}

export interface Hands {
  /** The hands the model is shown this step. */
  offered(): readonly Hand[];
  /** A hand not shown, called by name (the library). */
  find(name: string): Hand | undefined;
  /** Where a name that is no tool leads, in a sentence for the model; undefined when nowhere. */
  elsewhere?(name: string): string | undefined;
}

/**
 * Words that came while the turn ran: the person's (typed at `typedAt`), or the program's (`who: 'app'`: news of work
 * the model started, such as a background job that ended). Either goes to the model before its next question.
 */
export interface Interjection {
  /** Whose words: the person's (the default), the lead's (to a member), or the program's news. */
  readonly who?: 'person' | 'lead' | 'app';
  readonly text?: string;
  readonly parts?: readonly Part[];
  /** When the person typed it; the program's news has none. */
  readonly typedAt?: string;
}

export interface PersonsHand {
  /** Stop. */
  readonly signal: AbortSignal;
  /** Takes the words that came since the last time: what the person typed, and the program's news. */
  interjections(): readonly Interjection[];
  /** The purse: false when the person's budget is spent. */
  canSpend(): boolean;
}

export type Live = ModelLive | { readonly kind: 'progress'; readonly call: string; readonly text: string };

/** A fact as the kernel hands it over; the time is stamped by the kernel's clock. */
export type { Fact } from '@sccode/home/format';

export interface World {
  readonly model: Model;
  readonly hands: Hands;
  /** What the model should see now: rebuilt from the record by the session. */
  context(): Request;
  /** The session's chance to make room (ask the model for a handoff, write `forgot`): before each question, and when the model said it is full. */
  makeRoom(why: 'soon' | 'full'): Promise<void>;
  /** Whether something at work wakes the model as it ends: a step it names now, it takes then. */
  wakes?(): boolean;
  /**
   * Every fact, in order. The session writes them to `records.jsonl`. Throws when one could not be written, which ends
   * the turn: a result it keeps, and writes before whatever comes next, for the call was made and is not made again.
   * `Unsure` says that the fact is in the record all the same: the turn ends too, and a call among them gets its result.
   * The end of a turn that is there is not thrown for: it ended as that says.
   */
  record(fact: import('@sccode/home/format').Fact): void;
  /**
   * Resolves once every fact recorded so far would outlast a power cut: waited for before a hand acts, before the model
   * is asked, and before the turn ends by itself. Rejects with `Unsure`, which ends the turn as one that could not be
   * written does. Absent where `record` returns only then.
   */
  sure?(): Promise<void>;
  /** For people watching; never recorded. */
  live(event: Live): void;
  readonly person: PersonsHand;
  /** The clock; the kernel never lets time go back in the record. */
  now(): Date;
}

export interface TurnStart {
  readonly n: number;
  readonly after: number;
  readonly by: TurnBy;
  readonly said?: { readonly who: Exclude<Who, 'agent'>; readonly text?: string; readonly parts?: readonly Part[] };
  /** Material the app hands over before those words (an imported conversation): `said app` with its file and source. */
  readonly handed?: { readonly text: string; readonly file: string; readonly imported: { readonly from: string; readonly at?: string } };
  /** The turn this one carries on, when the program stopped in it with no one watching: written as it is, nothing more. */
  readonly continues?: number;
  /** The failed turn the person asks again, from where it stood: written as it is, nothing more. */
  readonly again?: number;
}

export interface TurnEnd {
  readonly reason: TurnReason;
  /** With `done`: what its last answer left undone. */
  readonly left?: TurnLeft;
  readonly error?: string;
  /** With `failed`, when it was the model that could not answer: why. */
  readonly failure?: FailureKind;
}
