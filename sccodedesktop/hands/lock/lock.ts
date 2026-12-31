/**
 * The lock's decision for one action, before a hand touches the world. The hand records the
 * decision (`gate`) and acts only on a yes.
 *
 * - The walls never open: sccode's home — the record, the notes and seed (they change only through their own hands),
 * the way to the model services. Refused whatever the mode, whoever asks.
 * - The work (the project, the agent's own wall, tool caches), scratch, and every command the operating system shuts
 * in: yes, by rule.
 * - Outside them, a command that must run without the lock, a command that reaches beyond this computer (a push, a
 * publish): the person gives a key, once — or the person's mode says not to ask.
 * - Read-only: nothing of anyone's is written, nothing leaves; scratch still may be. A command runs only if the system
 * shuts it in, or the person says so.
 * - Careful (the window's first tier, 默认): every change in the work, every command, every action on a page or in a
 * program in a terminal and every address reached on the network asks the person first, unless one of their rules
 * answers; reading files and scratch do not ask, nor does a command that only looks (`looks.ts`), which then runs where
 * nothing can be written and the network cannot be reached.
 * - A file that holds keys (`secrets.ts`): reading it, a command that prints it and changing it ask in every mode but
 * trust. A search passes over them.
 * - A command that names something in sccode's home where the system does not shut commands in (`ours.ts`): the same,
 * and no rule answers.
 * - What a command does that cannot be taken back (`danger.ts`), run by itself or entered in a terminal: the person is
 * asked each time, in careful and in ask mode; none of their rules answers for them, and no yes becomes one.
 * - One of the person's servers (`there.ts`): joined to the session, a command that only looks there runs in every mode,
 * and one that changes something is judged as above. One that is not joined is used with their yes, in every mode; the
 * yes joins it.
 * - An outside service's tool that the service says only reads: yes, by rule, whatever the mode, but for what their rules
 * refuse.
 * - A project on a server (`farrun.ts`): its commands run there, where nothing shuts them in. What only looks runs in
 * every mode, and in ask mode what works in the project's folder; what changes more of that machine, or reaches beyond
 * it, asks, and what cannot be taken back asks each time. A rule for this computer does not answer there.
 * - Where the file of the person's rules cannot be read, what they said is never done is not known: every step a rule
 * can speak of asks, whatever the mode, and no yes becomes a rule. It is as it was once the file can be read again.
 *
 * Whatever may change something waits here first for what is kept of how things were before the turn (`ready`): the
 * model is asked and reads meanwhile, and nothing is touched before there is something to go back to.
 */

import { statSync } from 'node:fs';

import { looking, readable, readOnly, real, unlocked, writeVerdict, type Places } from './places.ts';
import type { Confinement } from './confine.ts';
import { dangersIn, outwardIn, saidFromHere, type Danger, type Lookup, type LostIn } from './danger.ts';
import { beyondProject, keysFar, looksFar, type FarGround } from './farrun.ts';
import { looksOnly } from './looks.ts';
import { commandsIn, type Dialect } from './reading.ts';
import { isOwn } from './opened.ts';
import { homeNamed, shutNamed } from './ours.ts';
import { OUTWARD_IN_CODE } from './outward.ts';
import { describeRule, offersFor, onlyCalls, ruling } from './rules.ts';
import { holding, keysNamed, keysUnder, type KeysNamed } from './secrets.ts';
import { farIn, type Far, type LockServer } from './there.ts';
import { standsFor, thereOf, type FarPlace, type Rule } from '@sccode/home/store';

/** How much the person lets through without asking: careful asks each time; ask, only past the work; trust, never. */
export type Mode = 'careful' | 'ask' | 'trust' | 'read-only';

/** What a write would make of a file: for the person who is asked, before anything is touched. */
export interface Proposed {
  /** The text there now; absent for a new file. */
  readonly before?: string;
  readonly after: string;
}

export type Action =
  /**
   * `shell`: a command line, where it runs and how it is read; absent for code of another kind (Python). `library`:
   * `sccode` in it is this session's own command, whose every call is asked about by what it does. `typed`: entered in
   * a terminal, or what one is opened with: it runs in the terminal's table, not in one of its own. `also`: what it may
   * be instead, as far as the terminal shows it: each is looked at, and the first that asks is the one asked about.
   * `unread`: the terminal does not show all of it. `opens`: folders outside the project that are open to it, each with
   * a yes of its own (`write`, `folder`). `on`: the server of the person's it runs on, with the project. `agreed`: the terminal it is entered in was opened without the lock by the
   * person's yes, which holds for what is entered there after. `begins`: what a terminal is opened with.
   */
  | { readonly kind: 'run'; readonly command: string; readonly unconfined: boolean; readonly shell?: { readonly cwd: string; readonly dialect?: Dialect }; readonly library?: true; readonly on?: string; readonly typed?: true; readonly also?: readonly string[]; readonly unread?: true; readonly opens?: readonly string[]; readonly agreed?: true; readonly begins?: true }
  /**
   * `proposed`: worked out only when the person is asked; undefined when it cannot be shown as text. `folder`: anything
   * in that folder, for the command it is asked for, or as long as its terminal is open.
   */
  | { readonly kind: 'write'; readonly path: string; readonly proposed?: () => Proposed | undefined; readonly folder?: true }
  | { readonly kind: 'read'; readonly path: string }
  /** Letting go of a note; `theirs`: the person wrote it, or it is a correction of theirs, and they are asked first. */
  | { readonly kind: 'note'; readonly text: string; readonly theirs: boolean }
  /** Putting a new seed on trial; `theirs`: it takes out or rewords a line the person wrote, and they are asked first. */
  | { readonly kind: 'seed'; readonly path: string; readonly theirs: boolean; readonly proposed?: () => Proposed | undefined }
  /** Setting up work that will run when no one is watching (a schedule). */
  | { readonly kind: 'unattended'; readonly what: string }
  /** An outside service's tool that may change things beyond this computer; which service and tool, for the person's rules. `reads`: the service says it only reads there; `looks`: only its name does. */
  | { readonly kind: 'service'; readonly what: string; readonly server?: string; readonly tool?: string; readonly reads?: true; readonly looks?: true }
  /** Starting the outside services a project's own file names: what each would run or reach; `changed`: a yes was for what the file said before. */
  | { readonly kind: 'services'; readonly what: string; readonly changed: boolean }
  /**
   * Connecting an outside service, changing one, or taking one away with its keys: `what`, what it runs then (and until
   * now). `ends`: turning one off, or taking away one that holds no key: what it was can be told and set again.
   * `always`: put to the person whatever the mode: keys they gave would go to another program or address, or it would
   * run with no wall between it and those sccode keeps.
   */
  | { readonly kind: 'connect'; readonly how: 'adds' | 'changes' | 'removes' | 'ends'; readonly what: string; readonly always?: true }
  /**
   * Adding a server to the person's, which joins the session to it, or joining it to one that is there (`joins`):
   * theirs to say in every mode, for it is watched from then on, and commands of the session go there.
   */
  | { readonly kind: 'server'; readonly how: 'adds' | 'joins'; readonly what: string }
  /** Acting on a web page in the browser (a click, a key, typing, a script): read-only does not; otherwise the model's judgment and the floor decide. */
  | { readonly kind: 'browse'; readonly what: string }
  /**
   * Typing into a program the agent runs in a terminal of its own; `program`: what was started there, not given at the
   * shell's prompt, where nothing runs until the line is entered (that is a `run`). The program is in the sandbox it
   * was started in: what is asked about is acting in it, as on a page. `line`: what is entered; a program that ends
   * leaves it to the shell, and one that is an agent itself may do it, so a line that reaches beyond this computer, or
   * that the person's rules refuse, or that cannot be taken back, is held to the same as a command. `unconfined` and
   * `shell`, `also`, `on`: as for a `run`.
   */
  | { readonly kind: 'type'; readonly what: string; readonly program?: string; readonly line?: string; readonly also?: readonly string[]; readonly unconfined?: boolean; readonly on?: string; readonly shell?: { readonly cwd: string; readonly dialect?: Dialect } }
  /** Reaching the network to read an address (a page fetched, a page opened): reading, except that careful asks. */
  | { readonly kind: 'fetch'; readonly url: string };

/** What an address can hold that neither runs nor loads anything: plain text, data, a picture made of dots. */
const STILL = /^data:(?:text\/plain|application\/json|image\/(?:png|jpe?g|gif|webp|bmp|avif))?[;,]/i;

export interface Decision {
  readonly allow: boolean;
  readonly by: 'rule' | 'person' | 'protected';
  readonly rule?: string;
  readonly note?: string;
  /** What the person said with their answer. */
  readonly words?: string;
  /** Their yes became a rule: for this session, or from now on. */
  readonly kept?: 'session' | 'always';
  /** For an allowed run or write: the table it is shut in to. */
  readonly within?: Places;
}

/** The server the project lies on. Its files are known here by what stands for them (`home/store/far.ts`). */
export interface OnServer {
  readonly name: string;
  readonly place: Pick<FarPlace, 'root' | 'folder'>;
  /** The account's own folder there, once that is known. */
  readonly user: () => string | undefined;
  readonly there: Lookup;
  readonly lost?: LostIn;
}

/** What the person is asked: the action, why it has to be asked, and what the lock saw in it. */
export interface Asking {
  readonly action: Action;
  readonly why: string;
  /** What in it cannot be taken back: a yes is for this once, and becomes no rule. */
  readonly dangers?: readonly Danger[];
  /** The parts of a command that made it ask, as places in it. */
  readonly marks?: readonly { readonly start: number; readonly end: number }[];
  /** The rules a yes could become: together they would have answered this question; none for what cannot be taken back. */
  readonly offers?: readonly Rule[];
  /** The person's rules cannot be read, and why: every step is asked about until they can. */
  readonly unread?: string;
  /** Servers of the person's that the session is not joined to: a yes joins it to them. */
  readonly joins?: readonly string[];
  /** The project lies on this server: how a path of the action, or of a rule offered, is called there. */
  readonly on?: { readonly name: string; readonly named: (path: string) => string };
}

/** The person's answer: yes or no; what they said with it, and how long a yes holds. */
export interface Answered {
  readonly yes: boolean;
  readonly words?: string;
  /** The yes became a rule: for this session, or from now on. */
  readonly kept?: 'session' | 'always';
}

/** Asks the person; `undefined` when no one can be asked (a background job, the person away). */
export type Ask = (question: Asking, signal: AbortSignal) => Promise<boolean | Answered | undefined>;

/**
 * Commands whose effects reach beyond this computer, which the system's lock cannot take back. A rule, not a wall: it
 * reads the command's text, so it can be fooled. Shell commands are told by what they run (`danger.ts`, `outwardIn`);
 * these go by the text, for a line that cannot be read; for code of another kind, see `outward.ts`.
 */
export const OUTWARD: readonly RegExp[] = [
  /\bgit\b[^|;&\n]*\spush\b/,
  /\b(?:npm|pnpm|yarn|bun)\b[^|;&\n]*\spublish\b/,
  /\bgh\s+(?:pr\s+(?:create|merge|close|comment|review)|release\s+(?:create|delete|upload)|repo\s+(?:create|delete)|issue\s+(?:create|close|comment)|api\b)/,
  /\bdocker\s+push\b/,
  /\bkubectl\s+(?:apply|delete|scale|rollout|patch|replace)\b/,
  /\bterraform\s+(?:apply|destroy)\b/,
  /\b(?:ssh|scp|rsync|sftp)\b/,
];

export interface Lock {
  /** The table as it is now: what the person's rules keep from being read is out of reach with the keys. */
  readonly places: Places;
  readonly confinement: Confinement;
  check(action: Action, signal: AbortSignal): Promise<Decision>;
}

export interface LockSetup {
  /** Read at each decision: a folder the person adds holds from the next one on. */
  readonly places: Places;
  readonly confinement: Confinement;
  readonly mode: () => Mode;
  /** Aborted when the mode is another: what the person is being asked then is decided again, and asked only if it still has to be. */
  readonly turned?: () => AbortSignal;
  readonly ask: Ask;
  readonly outward?: readonly RegExp[];
  /** The person's rules (`rules.ts`): read at each decision, so one made a moment ago holds at once. */
  readonly rules?: () => readonly Rule[];
  /** Why the file of the person's rules could not be read when `rules` was last asked for; undefined: it was. */
  readonly unread?: () => string | undefined;
  /** The project and the folders beside it, and what of them an undo would not bring back: for telling which deletions cannot be taken back. */
  readonly undo?: { readonly project: string; readonly folders?: readonly string[]; readonly lost?: LostIn };
  /** The person's servers, and which the session is joined to; `join`: their yes joined these. */
  readonly servers?: {
    readonly all: () => readonly LockServer[];
    readonly join: (names: readonly string[]) => void;
    /** The files of keys the person gave for them that nothing else is known to use: not read here, by no name and no program but the ssh that goes to theirs. */
    readonly keys?: () => readonly string[];
  };
  /** The project lies on a server, and its commands run there. */
  readonly on?: OnServer;
  /** Done once what goes back to before the turn at work is kept, or it is known that there will be none; or once the signal ends the wait. */
  readonly ready?: (signal: AbortSignal) => Promise<void>;
}

const isFolder = (path: string): boolean => statSync(path, { throwIfNoEntry: false })?.isDirectory() === true;

/** What a rule of the person's can speak of (`RuleKind`), and how it is said where it needs no yes but for their rules not being known; `named`: how a path is told. */
const RULED: Readonly<Partial<Record<Action['kind'], (action: Action, named: (path: string) => string) => string>>> = {
  run: (action) => `run: ${(action as Extract<Action, { kind: 'run' }>).command}`,
  read: (action, named) => `read: ${named((action as Extract<Action, { kind: 'read' }>).path)}`,
  fetch: (action) => `reach the network: ${(action as Extract<Action, { kind: 'fetch' }>).url}`,
  write: (action, named) => `write: ${named((action as Extract<Action, { kind: 'write' }>).path)}`,
  type: (action) => `type into a program: ${(action as Extract<Action, { kind: 'type' }>).what}`,
  service: (action) => `use an outside service: ${(action as Extract<Action, { kind: 'service' }>).what}`,
};

/** What only looks: a file read, an address read, an outside service's tool that only reads. */
const OUT_OF_REACH: Decision = { allow: false, by: 'protected', note: 'sccode keeps its keys and what its browser holds out of reach.' };
const KEY_OF_SERVER: Decision = { allow: false, by: 'protected', note: 'This is the key file of one of the servers, which is not read here. ssh with the name of the server signs in with it by itself.' };

const onlyLooks = (action: Action): boolean => action.kind === 'read' || action.kind === 'fetch' || (action.kind === 'service' && action.reads === true);

/** What cannot be taken back, in words for the model and the record. */
const DANGER_WORDS: Readonly<Record<Danger['kind'], string>> = {
  delete: 'deletes what an undo does not bring back',
  'force-push': 'overwrites a branch on the remote',
  remote: 'deletes something on a remote',
  history: 'rewrites or deletes a repository\'s history',
  stash: 'drops stashed changes',
  changes: 'discards changes that are in no commit',
  database: 'drops or empties a database',
  volume: 'removes data volumes',
  publish: 'publishes',
  disk: 'erases or writes over a disk',
};
export const describeDanger = (danger: Danger): string => `${DANGER_WORDS[danger.kind]}${danger.what.length === 0 ? '' : `: ${danger.what.join(', ')}`}`;

/** For how long a question waits for the steps that came before it to be judged. */
const IN_ORDER_MS = 400;

/** The place of a step among those begun together. `turn`: once those before it are judged or were put to the person, or after a moment; `done`: it holds up nobody any more. */
interface Standing {
  readonly turn: () => Promise<void>;
  readonly done: () => void;
}
/** Steps begun together are judged side by side, each in its own time; the person is asked about them in the order they came. */
function inOrder(): () => Standing {
  let last: Promise<unknown> = Promise.resolve();
  return () => {
    const before = last;
    let done = (): void => undefined;
    const its = new Promise<void>((settle) => (done = settle));
    last = Promise.all([before, its]);
    return {
      done,
      async turn() {
        let timer: NodeJS.Timeout | undefined;
        await Promise.race([before, new Promise((late) => (timer = setTimeout(late, IN_ORDER_MS)))]);
        clearTimeout(timer);
        done();
      },
    };
  };
}

export function lockOf(setup: LockSetup): Lock {
  const once = deciding(setup);
  const stands = inOrder();
  return {
    get places() {
      return once.places;
    },
    confinement: once.confinement,
    async check(asked, signal) {
      for (let again = false; ; ) {
        const turned = setup.turned?.();
        const { turn, done } = stands();
        const decision: Decision = await once.check(asked, turned === undefined ? signal : AbortSignal.any([signal, turned]), again, turn).finally(done);
        // Undecided only because the mode was changed meanwhile: while the person was asked, or before.
        const unanswered = decision.rule === 'no-one-to-ask';
        if ((!unanswered && decision.rule !== 'stopped') || turned?.aborted !== true || signal.aborted) return decision;
        again ||= unanswered;
      }
    },
  };
}

/** Puts a step to the person, or answers by their rule. */
type PutToPerson = (action: Action, why: string, signal: AbortSignal, within?: Places, seen?: Pick<Asking, 'dangers' | 'marks' | 'offers' | 'unread' | 'joins'>) => Promise<Decision>;

/** One decision under the mode as it is then. `again`: the person was being asked about it when the mode changed; `turn`: awaited before they are asked. */
function deciding(setup: LockSetup): Omit<Lock, 'check'> & { check(action: Action, signal: AbortSignal, again: boolean, turn: () => Promise<void>): Promise<Decision> } {
  const { confinement, on } = setup;
  /** A path as it is told: where the project lies on a server, as it is called there. */
  const named = (path: string): string => (on === undefined ? path : (thereOf(on.place, path) ?? path));
  const ruleSaid = (rule: Rule): string => describeRule(rule.path === undefined ? rule : { ...rule, path: named(rule.path) });
  const serverKeys = (): readonly string[] => (setup.servers?.keys?.() ?? []).map(real);
  /** `but`: the keys of servers this one step may use. */
  const placesNow = (rules = setup.rules?.() ?? [], but: readonly string[] = []): Places => {
    const never = (what: 'read' | 'write'): string[] => rules.flatMap((rule) => (rule.deny === what && rule.path !== undefined ? [real(rule.path)] : []));
    const [read, written] = [[...serverKeys().filter((path) => !but.includes(path)), ...never('read')], never('write')];
    if (read.length + written.length === 0) return setup.places;
    return { ...setup.places, unreadable: [...setup.places.unreadable, ...read], ...(written.length === 0 ? {} : { forbidden: [...(setup.places.forbidden ?? []), ...written] }) };
  };

  /** The table a command is shut in to: with the folders opened to it, and those a rule of the person's opens to all. Python keeps the one it began with, and what it holds. */
  const opening = (places: Places, action: Extract<Action, { kind: 'run' }>): Places => {
    const theirs = (setup.rules?.() ?? []).flatMap((rule) => (rule.allow === 'write' && rule.opens === true && rule.path !== undefined && isFolder(rule.path) && isOwn(rule.path) ? [real(rule.path)] : []));
    if (action.shell === undefined) return places;
    const opened = [...new Set([...theirs, ...(action.opens ?? [])])].filter((path) => writeVerdict(path, places) === 'outside');
    return opened.length === 0 ? places : { ...places, opened };
  };

  /** Where a command reaches beyond this computer; none when it does not. */
  const outward = (action: Extract<Action, { kind: 'run' }>): readonly { readonly start: number; readonly end: number }[] => {
    const read = setup.outward === undefined && action.shell !== undefined ? outwardIn(action.command, action.shell.dialect) : undefined;
    if (read !== undefined) return read;
    return (setup.outward ?? (action.shell === undefined ? OUTWARD_IN_CODE : OUTWARD)).flatMap((pattern) => {
      const found = pattern.exec(action.command);
      return found === null ? [] : [{ start: found.index, end: found.index + found[0].length }];
    });
  };

  /** Where a command of the project's on its server stands; undefined for one of this computer. */
  const groundOf = (action: Extract<Action, { kind: 'run' }>): (FarGround & { readonly server: OnServer }) | undefined => {
    if (on === undefined || action.on === undefined) return undefined;
    const user = on.user();
    return { server: on, project: on.place.folder, cwd: action.shell?.cwd ?? on.place.folder, ...(user === undefined ? {} : { user }) };
  };

  /** What a shell command does that cannot be taken back. */
  const irreversible = async (action: Extract<Action, { kind: 'run' }>): Promise<readonly Danger[]> => {
    const ground = groundOf(action);
    if (ground !== undefined) return dangersIn(action.command, { ...ground, places: setup.places, confined: false, there: ground.server.there, ...(ground.server.lost === undefined ? {} : { lost: ground.server.lost }) });
    return irreversibleHere(action);
  };
  const irreversibleHere = async (action: Extract<Action, { kind: 'run' }>): Promise<readonly Danger[]> =>
    action.shell === undefined || setup.undo === undefined ? [] : dangersIn(action.command, { ...setup.undo, ...action.shell, places: opening(setup.places, action), confined: confinement.working && !action.unconfined });

  /** Where a command names something in sccode's home that nothing would keep it from; none where the system does. What the library is asked for asks by itself. */
  const openHome = (action: Extract<Action, { kind: 'run' }>): readonly { readonly start: number; readonly end: number }[] =>
    action.on !== undefined || confinement.working || (action.library === true && onlyCalls(action.command, action.shell?.dialect)) ? [] : homeNamed(action.command, action.shell, placesNow());
  const HOME_OPEN = "names sccode's own folder, and nothing would stop it there";

  /** Of what a line entered in a terminal may be: one that is never done, else the first that cannot be done unasked, else the line itself. */
  const asRead = async <T extends Extract<Action, { kind: 'run' }>>(action: T, rules: readonly Rule[]): Promise<T> => {
    const all = action.also === undefined ? [] : [action.command, ...action.also].map((command) => ({ ...action, command }));
    const never = all.find((one) => ruling(rules, one)?.effect === 'deny');
    if (never !== undefined) return never;
    for (const one of all) if ((await irreversible(one)).length > 0 || openHome(one).length > 0 || outward(one).length > 0 || keysIn(one).length > 0) return one;
    const ground = groundOf(action);
    // There one that only looks is not asked about: it is that only when it looks whatever it is.
    if (ground !== undefined) return all.find(({ command }) => looksFar(command, ground) === undefined && beyondProject(command, ground).length > 0) ?? all.find(({ command }) => looksFar(command, ground) === undefined) ?? action;
    return action;
  };
  /** What the person said is never done, on this computer or there. */
  const forbidden = (rules: readonly Rule[], action: Action): Rule | undefined =>
    [action, ...(action.kind === 'run' && action.on !== undefined ? [{ ...action, command: saidFromHere(`ssh ${action.on}`, action.command) }] : [])].map((one) => ruling(rules, one)).find((one) => one?.effect === 'deny')?.rules[0];

  /** The files holding keys that a command names and would print, but for those a rule of the person's, for the very file, lets be read. */
  const keysIn = (action: Extract<Action, { kind: 'run' }>): readonly KeysNamed[] => {
    const ground = groundOf(action);
    const named = ground !== undefined ? keysFar(action.command, ground).map((one) => ({ ...one, path: standsFor(ground.server.place, one.path) })) : action.shell === undefined ? [] : keysNamed(action.command, action.shell);
    const may = named.length === 0 ? [] : (setup.rules?.() ?? []).flatMap((rule) => (rule.allow === 'read' && rule.path !== undefined ? [real(rule.path)] : []));
    return named.filter(({ path }) => !may.includes(path));
  };

  /**
   * For a command that only looks: the files holding keys it could come upon without naming them, to be kept out of its
   * sight. Undefined when it does more than look, or there is too much there to know them all.
   */
  const comesUpon = async (action: Extract<Action, { kind: 'run' }>): Promise<readonly string[] | undefined> => {
    const seen = action.shell === undefined || action.typed === true ? undefined : looksOnly(action.command, action.shell);
    if (seen === undefined) return undefined;
    const under = await Promise.all(seen.unnamed.map((folder) => keysUnder(real(folder))));
    return under.includes(undefined) ? undefined : [...new Set((under as (readonly string[])[]).flat())];
  };

  /** A key from the person, or no; when no one can be asked, no. Their rule may answer for them, but not for what cannot be taken back, nor where `seen` has offers of its own. */
  const puttingToPerson = (turn: () => Promise<void>): PutToPerson => async (action, why, signal, within, seen = {}) => {
    const dangers = seen.dangers ?? [];
    const rules = dangers.length === 0 && seen.offers === undefined ? (setup.rules?.() ?? []) : [];
    const ruled = ruling(rules, action);
    if (ruled?.effect === 'allow') return { allow: true, by: 'rule', rule: 'yours', note: `the person's rule${ruled.rules.length === 1 ? '' : 's'}: ${ruled.rules.map(ruleSaid).join('; ')}`, ...(within === undefined ? {} : { within }) };
    const { offers: own, ...rest } = seen;
    const offers = own ?? (dangers.length === 0 ? offersFor(action, rules, action.kind === 'write' && writeVerdict(action.path, setup.places) === 'outside') : []);
    await turn();
    const answer = await setup.ask({ action, why, ...rest, ...(offers.length === 0 ? {} : { offers }), ...(on === undefined ? {} : { on: { name: on.name, named } }) }, signal);
    // The model is told what made it a question of its own, so it knows why no rule answered.
    const known = dangers.length === 0 ? why : `${why}\nIt cannot be taken back (${dangers.map(describeDanger).join('; ')}): the person is asked about each such command, and no rule answers for them.`;
    const said = seen.unread === undefined ? known : `${known}\nThe person's rules cannot be read (${seen.unread}): every step is asked about until they can.`;
    if (answer === undefined) return { allow: false, by: 'rule', rule: 'no-one-to-ask', note: `Needs the person's yes, and no one can be asked now: ${said}` };
    const { yes, words, kept }: Answered = typeof answer === 'boolean' ? { yes: answer } : answer;
    const with_ = words === undefined || words.trim() === '' ? undefined : words.trim();
    if (!yes) return { allow: false, by: 'person', note: `The person said no: ${said}${with_ === undefined ? '' : `\nThey said: ${with_}`}`, ...(with_ === undefined ? {} : { words: with_ }) };
    return { allow: true, by: 'person', note: why, ...(with_ === undefined ? {} : { words: with_ }), ...(kept === undefined || dangers.length > 0 ? {} : { kept }), ...(within === undefined ? {} : { within }) };
  };

  /** The person's servers a command goes to, by all it may be: one that may go to another is taken to. */
  const farOf = (action: Extract<Action, { kind: 'run' }>): Far | undefined => {
    const servers = setup.servers?.all() ?? [];
    if (servers.length === 0) return undefined;
    const all = [action.command, ...(action.also ?? [])].map((command) => ({ command, far: farIn(command, servers, action.shell) }));
    const some = all.filter(({ far }) => far !== undefined);
    if (some.length === 0) return undefined;
    // What is entered behind an ssh in a terminal is read here when that has ended: there it only looks as well.
    const looks = all.every(({ command, far }) => far?.looks ?? looksOnly(command, action.shell ?? { cwd: '/' })?.unnamed.length === 0);
    return { servers: [...new Set(some.flatMap(({ far }) => far!.servers))], looks, marks: farIn(action.command, servers, action.shell)?.marks ?? [] };
  };
  /** Whether a command, by any of what it may be, names the file of a server's key. */
  const namesKey = (action: Extract<Action, { kind: 'run' }>, whole: Extract<Action, { kind: 'run' }> = action): boolean => {
    const keys = serverKeys();
    return keys.length > 0 && [action.command, ...(whole.also ?? [])].some((command) => shutNamed(command, action.shell, keys));
  };
  /** The keys of servers a command may use: of those it goes to, where no connection that is open takes it; all of them without the lock, which the person let it run without. */
  const keysFor = (action: Action): readonly string[] =>
    action.kind !== 'run' || serverKeys().length === 0 ? [] : action.unconfined ? serverKeys() : (farOf(action)?.servers ?? []).flatMap(({ key }) => (key === undefined ? [] : [real(key)]));
  /** One that goes to a server the session is not joined to: put to the person, unless a rule of theirs is about it; undefined when it goes to none. */
  const joining = async (action: Extract<Action, { kind: 'run' }>, far: Far | undefined, mode: Mode, rules: readonly Rule[], signal: AbortSignal, within: Places | undefined, key: PutToPerson): Promise<Decision | undefined> => {
    const apart = (far?.servers ?? []).filter(({ joined }) => !joined).map(({ name }) => name);
    if (apart.length === 0 || ruling(rules, action)?.effect === 'allow') return undefined;
    if (mode === 'read-only') return { allow: false, by: 'rule', rule: 'read-only', note: `Read-only: this session is not joined to ${apart.join(', ')}, and is joined to no server now.` };
    const dangers = await irreversible(action);
    const decision = await key(action, `use a server this session is not joined to (${apart.join(', ')}): ${action.command}`, signal, within, { joins: apart, offers: [], marks: dangers.length > 0 ? dangers : far!.marks, ...(dangers.length === 0 ? {} : { dangers }) });
    if (decision.allow) setup.servers!.join(apart);
    return decision;
  };

  /** A command of the project's on its server: nothing shuts it in there, so it goes by what it does. */
  const there = async (ground: NonNullable<ReturnType<typeof groundOf>>, action: Extract<Action, { kind: 'run' }>, mode: Mode, signal: AbortSignal, again: boolean, key: PutToPerson): Promise<Decision> => {
    if (mode === 'read-only' && action.typed === true) return { allow: false, by: 'rule', rule: 'read-only', note: 'Read-only: terminals are only read now.' };
    const seen = looksFar(action.command, ground);
    // One that goes through folders may come upon keys: whoever has each step put to them is asked.
    if (seen !== undefined && action.unread !== true && (mode !== 'careful' || !seen.through)) return { allow: true, by: 'rule', rule: 'looks' };
    const dangers = mode === 'trust' && !again ? [] : await irreversible(action);
    if (mode === 'trust' && dangers.length === 0) return { allow: true, by: 'rule', rule: 'trust' };
    if (mode === 'read-only') return key(action, `run while read-only, and nothing would stop it writing: ${action.command}`, signal, undefined, dangers.length === 0 ? {} : { dangers, marks: dangers });
    if (dangers.length > 0) return key(action, `cannot be taken back: ${action.command}`, signal, undefined, { dangers, marks: dangers });
    const beyond = beyondProject(action.command, ground);
    const changes = beyond.filter(({ keys }) => keys !== true);
    if (changes.length > 0) return key(action, `changes more of the server than the project: ${action.command}`, signal, undefined, { marks: changes.map(({ start, end }) => ({ start, end })), ...(changes.some(({ fetched }) => fetched === true) ? { offers: [] } : {}) });
    const marks = outward(action);
    if (marks.length > 0) return key(action, `reaches beyond the server: ${action.command}`, signal, undefined, { marks });
    const printed = keysIn(action);
    // Named by a variable, or in a line for a shell of its own, the file is known to no rule.
    const byPath = keysFar(action.command, ground);
    const untold = beyond.filter((mark) => mark.keys === true && !byPath.some(({ start, end }) => start >= mark.start && end <= mark.end));
    if (untold.length > 0) return key(action, `print a file that holds keys: ${action.command}`, signal, undefined, { marks: untold.map(({ start, end }) => ({ start, end })), offers: [] });
    if (printed.length > 0) return key(action, `print a file that holds keys: ${action.command}`, signal, undefined, { marks: printed.map(({ start, end }) => ({ start, end })), offers: printed.some(({ path }) => /[*?[]/.test(named(path))) ? [] : [...new Set(printed.map(({ path }) => path))].map((path): Rule => ({ allow: 'read', path })) });
    // A rule of theirs is about a command that is known.
    if (action.unread === true) return key(action, `run in a terminal, whose line does not show all that was typed: ${action.command}`, signal, undefined, { offers: [] });
    return mode === 'careful' ? key(action, `run: ${action.command}`, signal) : { allow: true, by: 'rule', rule: 'in-the-project' };
  };

  /** What the mode makes of an action none of the person's rules forbids; `rules`: as they were read for that; `key`: puts it to them. */
  const decided = async (action: Action, mode: Mode, rules: readonly Rule[], places: Places, signal: AbortSignal, again: boolean, key: PutToPerson, asked?: Extract<Action, { kind: 'run' }>): Promise<Decision> => {
    switch (action.kind) {
      case 'read':
        if (serverKeys().includes(real(action.path))) return KEY_OF_SERVER;
        if (!readable(action.path, places)) return OUT_OF_REACH;
        if (mode !== 'trust' && holding(action.path)) return key(action, `read a file that holds keys: ${named(action.path)}`, signal);
        return { allow: true, by: 'rule', rule: 'reads' };
      case 'write': {
        const verdict = writeVerdict(action.path, places);
        if (verdict === 'wall') return { allow: false, by: 'protected', note: 'No tool writes here: in sccode\'s home remember adds a note, note.drop takes one out, seed changes the seed and service.add and service.change the outside services; all else there (settings, models, the record) only the person changes, in the window (`sccode call about` says where).' };
        if (verdict === 'scratch') return { allow: true, by: 'rule', rule: 'scratch', within: mode === 'read-only' ? readOnly(places) : places };
        if (mode === 'read-only') {
          const its = readOnly(places);
          if (writeVerdict(action.path, its) === 'writable' && !holding(action.path)) return { allow: true, by: 'rule', rule: 'writable', within: its };
          return { allow: false, by: 'rule', rule: 'read-only', note: 'Read-only: nothing is written now.' };
        }
        if (verdict === 'writable') {
          if (mode === 'careful') return key(action, `write: ${named(action.path)}`, signal, places);
          if (mode !== 'trust' && action.folder !== true && holding(action.path)) return key(action, `write a file that holds keys: ${named(action.path)}`, signal, places);
          return { allow: true, by: 'rule', rule: 'writable', within: places };
        }
        if (mode === 'trust') return { allow: true, by: 'rule', rule: 'trust', within: unlocked(places) };
        return key(action, `${action.folder === true ? 'write in a folder outside the project' : 'write outside the project'}: ${named(action.path)}`, signal, unlocked(places));
      }
      case 'service':
        if (action.reads === true) return { allow: true, by: 'rule', rule: 'reads' };
        if (mode === 'read-only') return { allow: false, by: 'rule', rule: 'read-only', note: 'Read-only: nothing leaves this computer now.' };
        if (mode === 'trust') return { allow: true, by: 'rule', rule: 'trust' };
        if (mode === 'ask' && action.looks === true) return { allow: true, by: 'rule', rule: 'reads' };
        return key(action, `use an outside service, which may change things beyond this computer: ${action.what}`, signal);
      case 'services':
        // A repository's commands on this computer: the person's to say, once for what the file holds, trust or not.
        if (mode === 'read-only') return { allow: false, by: 'rule', rule: 'read-only', note: 'Read-only: the outside services a project names are not started now.' };
        return key(action, `start the outside services this project's .mcp.json names${action.changed ? ', changed since the person said yes' : ''}: ${action.what}`, signal);
      case 'connect':
        if (mode === 'read-only') return { allow: false, by: 'rule', rule: 'read-only', note: 'Read-only: no outside service is connected or changed now.' };
        if (action.how === 'ends') return { allow: true, by: 'rule', rule: 'removes' };
        if (mode === 'trust' && action.always !== true) return { allow: true, by: 'rule', rule: 'trust' };
        return key(action, `${action.how === 'adds' ? 'connect an outside service' : action.how === 'changes' ? 'change an outside service' : 'remove an outside service with its keys'}: ${action.what}`, signal);
      case 'server':
        if (mode === 'read-only') return { allow: false, by: 'rule', rule: 'read-only', note: 'Read-only: no server is added or joined now.' };
        return key(action, `${action.how === 'adds' ? 'add a server and join this session to it' : 'join this session to a server'}: ${action.what}`, signal);
      case 'browse':
        if (mode === 'read-only') return { allow: false, by: 'rule', rule: 'read-only', note: 'Read-only: nothing is done on pages now.' };
        if (mode === 'careful') return key(action, `act on a page: ${action.what}`, signal);
        return { allow: true, by: 'rule', rule: 'browses' };
      case 'type': {
        if (mode === 'read-only') return { allow: false, by: 'rule', rule: 'read-only', note: 'Read-only: terminals are only read now.' };
        const { line } = action;
        if (line !== undefined) {
          const entered = await asRead({ kind: 'run', command: line, unconfined: action.unconfined === true, ...(action.shell === undefined ? {} : { shell: action.shell }), ...(action.also === undefined ? {} : { also: action.also }), ...(action.on === undefined ? {} : { on: action.on }) }, rules);
          const never = forbidden(rules, entered);
          if (never !== undefined) return { allow: false, by: 'rule', rule: 'yours', note: `the person's rule: never ${ruleSaid(never)}` };
          const ground = groundOf(entered);
          if (ground === undefined && namesKey(entered)) return KEY_OF_SERVER;
          const far = ground !== undefined ? undefined : farOf({ ...entered, command: line, ...(action.also === undefined ? {} : { also: action.also }) });
          const joined = await joining(entered, far, mode, rules, signal, undefined, key);
          if (joined !== undefined) return joined;
          if (far?.looks === true) return { allow: true, by: 'rule', rule: 'looks' };
          if (mode !== 'trust' || again) {
            const dangers = await irreversible(entered);
            if (dangers.length > 0) return key(entered, `cannot be taken back: ${entered.command}`, signal, undefined, { dangers, marks: dangers });
          }
          if (mode !== 'trust') {
            const home = openHome(entered);
            if (home.length > 0) return key(entered, `${HOME_OPEN}: ${entered.command}`, signal, undefined, { marks: home, offers: [] });
            // The program that takes it is not shut in either; words that are no command line are for it alone.
            const beyond = ground === undefined || commandsIn(entered.command) === undefined ? [] : beyondProject(entered.command, ground);
            if (beyond.length > 0) return key(entered, `${beyond.every(({ keys }) => keys === true) ? 'print a file that holds keys' : 'changes more of the server than the project'}: ${entered.command}`, signal, undefined, { marks: beyond.map(({ start, end }) => ({ start, end })) });
            const marks = outward(entered);
            if (marks.length > 0) return key(entered, `reaches beyond ${ground === undefined ? 'this computer' : 'the server'}: ${entered.command}`, signal, undefined, { marks });
          }
        }
        if (mode === 'careful' && action.program !== undefined) return key(action, `type into a program: ${action.what}`, signal);
        return { allow: true, by: 'rule', rule: 'types' };
      }
      case 'fetch':
        // An address that holds a page holds its scripts and its forms, too: written by whoever opens it, it can act as they like.
        if (mode === 'read-only' && /^data:/i.test(action.url) && !STILL.test(action.url)) return { allow: false, by: 'rule', rule: 'read-only', note: 'Read-only: an address that holds a page of its own is not opened: it can run and send.' };
        // An address can carry what it is sent with; careful asks before anything goes out.
        if (mode === 'careful') return key(action, `reach the network: ${action.url}`, signal);
        return { allow: true, by: 'rule', rule: 'reads' };
      case 'seed':
        if (mode === 'read-only') return { allow: false, by: 'rule', rule: 'read-only', note: 'Read-only: nothing is written now.' };
        return action.theirs ? key(action, `change lines of your seed that the person wrote: ${action.path}`, signal) : { allow: true, by: 'rule', rule: 'trial' };
      case 'note':
        if (mode === 'read-only' && places.grows === undefined) return { allow: false, by: 'rule', rule: 'read-only', note: 'Read-only: nothing is written now.' };
        return action.theirs && mode !== 'trust' ? key(action, `let go of a note that is the person's: ${action.text}`, signal) : { allow: true, by: 'rule', rule: 'retires' };
      case 'unattended':
        if (mode === 'read-only') return { allow: false, by: 'rule', rule: 'read-only', note: 'Read-only: nothing is set up to run later.' };
        if (mode === 'trust') return { allow: true, by: 'rule', rule: 'trust' };
        return key(action, `set up work that runs when no one is watching: ${action.what}`, signal);
      case 'run': {
        const ground = groundOf(action);
        if (ground !== undefined) return there(ground, action, mode, signal, again, key);
        if (namesKey(action, asked)) return KEY_OF_SERVER;
        const { shut = [] } = places;
        if (shut.length > 0 && [action.command, ...((asked ?? action).also ?? [])].some((command) => shutNamed(command, action.shell, shut))) return OUT_OF_REACH;
        const far = farOf(asked ?? action);
        const joined = await joining(action, far, mode, rules, signal, action.unconfined ? unlocked(places) : opening(places, action), key);
        if (joined !== undefined) return joined;
        // On a server it is joined to; what goes with it here can write nothing, and what holds keys is left to be asked about.
        if (far?.looks === true && action.unconfined === false && !(mode === 'read-only' && action.typed === true)) return { allow: true, by: 'rule', rule: 'looks', within: mode === 'trust' ? opening(places, action) : readOnly(places) };
        const marks = outward(action);
        const reaches = marks.length > 0;
        const printed = mode === 'trust' ? [] : keysIn(action);
        const printing = (within: Places): Promise<Decision> => key(action, `print a file that holds keys: ${action.command}`, signal, within, { marks: printed.map(({ start, end }) => ({ start, end })), offers: [...new Set(printed.map(({ path }) => path))].map((path) => ({ allow: 'read', path })) });
        const without = (table: Places, hidden: readonly string[] | undefined): Places => (hidden === undefined || hidden.length === 0 ? table : { ...table, unreadable: [...table.unreadable, ...hidden] });
        if (mode === 'read-only') {
          if (action.typed === true) return { allow: false, by: 'rule', rule: 'read-only', note: 'Read-only: terminals are only read now.' };
          if (reaches) return { allow: false, by: 'rule', rule: 'read-only', note: 'Read-only: nothing leaves this computer now.' };
          if (!action.unconfined && confinement.working) return printed.length > 0 ? printing(readOnly(places)) : { allow: true, by: 'rule', rule: 'read-only', within: without(readOnly(places), await comesUpon(action)) };
          // A session that learns has no one to ask. Nothing but calls of the library: the hand behind each asks by its own rules, read-only as this is.
          if (places.grows !== undefined && !action.unconfined && action.library === true && onlyCalls(action.command, action.shell?.dialect)) return { allow: true, by: 'rule', rule: 'library', within: readOnly(places) };
          const dangers = await irreversible(action);
          const home = dangers.length > 0 ? [] : openHome(action);
          if (home.length > 0) return key(action, `${HOME_OPEN}: ${action.command}`, signal, readOnly(places), { marks: home, offers: [] });
          return key(action, `run while read-only, and nothing would stop it writing: ${action.command}`, signal, action.unconfined ? unlocked(places) : readOnly(places), dangers.length === 0 ? {} : { dangers, marks: dangers });
        }
        const within = action.unconfined ? unlocked(places) : opening(places, action);
        // What cannot be taken back and waits for an answer goes on waiting for it: letting all through is for what comes after.
        const dangers = mode === 'trust' && !again ? [] : await irreversible(action);
        if (mode === 'trust' && dangers.length === 0) return { allow: true, by: 'rule', rule: 'trust', within };
        if (dangers.length > 0) return key(action, `cannot be taken back: ${action.command}`, signal, within, { dangers, marks: dangers });
        const home = openHome(action);
        if (home.length > 0) return key(action, `${HOME_OPEN}: ${action.command}`, signal, within, { marks: home, offers: [] });
        if (reaches) return key(action, `reaches beyond this computer: ${action.command}`, signal, within, { marks });
        if (action.unconfined && !(action.agreed === true && mode === 'ask')) return key(action, `${action.begins === true ? 'open a terminal' : 'run'} without the lock: ${action.command}`, signal, within);
        if (printed.length > 0) return printing(within);
        // A rule of theirs is about a command that is known.
        if (action.unread === true) return key(action, `run in a terminal, whose line does not show all that was typed: ${action.command}`, signal, within, { offers: [] });
        const hidden = confinement.working ? await comesUpon(action) : undefined;
        if (mode === 'careful') {
          if (hidden !== undefined && confinement.offline === true) return { allow: true, by: 'rule', rule: 'looks', within: looking(places, hidden) };
          // Nothing but calls of the library: the hand behind each asks by its own rules.
          if (action.library === true && onlyCalls(action.command, action.shell?.dialect)) return { allow: true, by: 'rule', rule: 'library', within };
          return key(action, `run: ${action.command}`, signal, within);
        }
        return { allow: true, by: 'rule', rule: confinement.working ? 'confined' : 'not-confined-here', within: without(within, hidden) };
      }
    }
  };

  return {
    get places() {
      return placesNow();
    },
    confinement,
    async check(asked, signal, again, turn) {
      const putToPerson = puttingToPerson(turn);
      if (!onlyLooks(asked)) {
        await setup.ready?.(signal);
        if (signal.aborted) return { allow: false, by: 'rule', rule: 'stopped', note: 'Stopped before it began.' };
      }
      const action = asked.kind === 'run' ? await asRead(asked, setup.rules?.() ?? []) : asked;
      /** With all it may be, of which `action` is the one asked about. */
      const whole = asked.kind === 'run' ? asked : undefined;
      const rules = setup.rules?.() ?? [];
      const unread = setup.unread?.();
      const places = placesNow(rules, keysFor(asked));
      // What the person said is never done is not, whatever the mode.
      const never = forbidden(rules, action);
      if (never !== undefined) return { allow: false, by: 'rule', rule: 'yours', note: `the person's rule: never ${ruleSaid(never)}` };
      if (unread === undefined) return decided(action, setup.mode(), rules, places, signal, again, putToPerson, whole);
      const asking: PutToPerson = (what, why, stopping, within, seen) => putToPerson(what, why, stopping, within, { ...seen, offers: [], unread });
      const mode = setup.mode();
      const decision = await decided(action, mode === 'read-only' ? mode : 'careful', rules, places, signal, again, asking, whole);
      const words = decision.allow && decision.by === 'rule' ? RULED[action.kind]?.(action, named) : undefined;
      return words === undefined ? decision : asking(action, words, signal, decision.within);
    },
  };
}
