/**
 * A session at work: the kernel's world, made of a model, the hands, the home's record and
 * the person's hand. Everything that happens is a fact in the record, written as it happens; what the model sees is
 * rebuilt from the record before every question.
 */

import { AsyncLocalStorage } from 'node:async_hooks';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename, join } from 'node:path';
import { isDeepStrictEqual } from 'node:util';

import { along, belongsTo, IN_TURN, rebuild, rebuilding, Unsure, upTo, type Context, type Fact, type Kind, type Line, type Message, type ModelFact, type Part, type StoodIn, thereIn, type ToolDeclaration, type Read, type SessionFact, type ShownPage, type SnapshotFact } from '@sccode/home/format';
import { farAt, homeModels, mend, openHistory, openWriter, readRecord, ruleKept, rulesNow, rulesOfRecord, sessionFolder, sessionId, type History, type Home, type ReadRecord, type Rule, type RulesNow, type Search, type SessionFolder, type Writer, type WriterIo, openSearch } from '@sccode/home/store';
import { holderOf } from '@sccode/home/within';
import { badArguments, browserHands, Browsing, carryingHands, commandLineOf, defaultShell, dialectOf, FarError, farMachine, farWhy, fileHands, findConfinement, fitted, FRONT_MS, jobHands, keep, KEEP_HEAD, KEEP_TAIL, openLibrary, othersIn, ownDisk, personsEnvironment, webFetchHand, webSearchHand, type Library, lockOf, openedTo, placesFor, pythonHand, readOnly, real, type SearchSetup, shellHand, shownAs, temporary, terminalHands, Terminals, usageOf, waitedFor, type Action, type Confinement, type Environment, type Front, type Mode, type JobView, type Answered, type Asking, type Lost, type LostIn, type Way } from '@sccode/hands';
import { cutWords, runTurn, type Answer, type Failure, type Hand, type HandContext, type HandResult, type Live, type Model, type Request, type TurnEnd, type World, type ModelLive } from '@sccode/kernel';
import { withoutWritten } from '@sccode/model/written';

import { aboutHand } from './about.ts';
import { asideNews, judgeSkills, noticeSkills, writtenIn } from './aside.ts';
import { places, Seat, type Places } from './atonce.ts';
import { edgesOf } from './changes.ts';
import { byHandNews, editing, keptChange, type Edit, type EditDone } from './byhand.ts';
import { standingTurns } from './undo.ts';
import { compositionOf, type Composition, type Told } from './composition.ts';
import { openCrew, type Crew, type MemberNow, type MemberOf, type MemberView } from './crew.ts';
import { canWaitUntil, cutOff, goesOnAt, goOnNews, notWritten } from './cutoff.ts';
import { doorsOf, kindOf, within } from './doors.ts';
import { pictureHand, type Draws } from './drawing.ts';
import { earlier, MOST_EARLIER } from './earlier.ts';
import { serverHands, unlistedNews } from './serverhands.ts';
import type { ServerAsked, ServersForSessions, SessionServer, SessionWay } from './servers.ts';
import { cannotAdd, stands as isThere, together, usable, type FolderNow, type FolderWhy } from './folders.ts';
import { foundNews, type Earlier } from './found.ts';
import { accountHand } from './friction.ts';
import { carried, HANDOFF, HANDOFF_ASKED, handoffAsked, HANDOFF_SMALLER, keptFrom, NO_HANDOFF, retold, roomIn, setAsideHere, unanswered } from './handoff.ts';
import { openLater, type LaterWords } from './later.ts';
import { privateIn } from './learning.ts';
import { openLimits, type Limits } from './limits.ts';
import { madeIn } from './made.ts';
import { copyAt, copyFact, copyNews, gitsPlaces, type CopyNote } from './copies.ts';
import { dropHand, droppedIn, notedIn, rememberHand } from './memory.ts';
import { formerly } from './foldersknown.ts';
import { recallHand, type RecallSetup } from './recall.ts';
import { scheduleHands } from './schedule.ts';
import type { Connections } from './connect.ts';
import { serviceHands } from './servicehands.ts';
import type { SkillBook } from './skillbook.ts';
import { skillHands } from './skillhands.ts';
import { sidesSpentSince, type AsideGround } from './side.ts';
import { todoHand } from './todo.ts';
import { give, put } from './give.ts';
import { noticeSeed } from './grow.ts';
import { goalFileIn, goalSaidIn, keepGoalSaid } from './nextgoal.ts';
import { judgeTrial, seedHand, seedNow } from './trial.ts';
import { badBudget, goesByItself, goalHands, goalNews, goalOf, goalStandsNews, MOST_REST_MS, MOST_WAITS, runOut, used, waitBeforeRetry, type Goal, type GoalBudget, type NextGoal, limitsOf, CHECK_SECONDS, checkCame, checkIn, sameGoal, textIn, type Checked, type GoalMeant, restBeside, idleTurns, MOST_IDLE, NO_STEP } from './goal.ts';
import { asTold, changedSections, computerName, foldersTo, gitOf, besideHolds, hereText, inFolder, layersFor, partsShown, partsSince, partsTold, placed, sectionsOf, systemText, type OnServer, type Section, type ToldSection } from './prompt.ts';
import { commandNews } from './owncommands.ts';
import { openOwnRuns } from './ownrun.ts';
import { farGround } from './farground.ts';
import { farPages } from './farpages.ts';
import { restoring, type Otherwise, type Restoring, type StillRunning, type Undone, type UndoPlan } from './restore.ts';
import { openServices, type ServiceNow } from './services.ts';
import { changedBetween, outsideNews, sinceLast, stoppedNews } from './outside.ts';
import { openSnapshots, shared, takenIn, type Snapshots, type Taken } from './snapshot.ts';
import { repositories, type Run } from './repository.ts';
import { openRedo } from './redo.ts';
import { notCommitted, writtenHere } from './standby.ts';
import { patience, turnsTo, type StandIn } from './standin.ts';
import { forSpeaker, modelOf } from './speaker.ts';
import { openSteps, type Steps } from './steps.ts';
import { putBackNews, takingBack, type TakeBack, type TakenBack } from './takeback.ts';
import { countedOf, messageTokens, requestTokens, roughTokens } from './tokens.ts';
import { spokenAfter, type Spoken } from './spoken.ts';
import { partsOf, transcript, type TurnView } from './transcript.ts';
import { spentFor } from './usage.ts';
import { answersSaid, ASK_NO_ONE, ASK_SKIPPED, type Answers } from './words.ts';

export interface SessionSetup {
  readonly home: Home;
  readonly project: string;
  readonly model: Model;
  /** The model's context window in tokens; 128,000 when not known. */
  readonly window?: number;
  /** What the services were found to take, shared by the sessions of a home; this session's own without it. */
  readonly limits?: Limits;
  /** A session to go on with; a new one when absent. */
  readonly id?: string;
  /** How its record is put on disk; given only by tests, to fill the disk. */
  readonly io?: WriterIo;
  readonly app?: string;
  /** How commands are shut in; tried on this machine when not given. */
  readonly confinement?: Confinement;
  /** The person's mode when the record has none yet; `ask` by default. A member's is its lead's, and follows it. */
  readonly mode?: Mode;
  /**
   * A new one's, begun from another session (`from`): the permission it has from the start, whatever that one had at the
   * turn it begins from. Written in its record.
   */
  readonly begins?: { readonly mode: Mode; readonly allowed: readonly Rule[] };
  /**
   * Which model answers, as the person's settings name it (`<connection> (<model>)`): written on the model's words, so
   * that after a switch another model is not handed the thinking this one signed.
   */
  readonly modelName?: string;
  /** How long a goal waits before trying a model service out of reach again, by how many times it has (`goal.ts`). */
  readonly waitBeforeRetry?: (tries: number) => number;
  /** How long at most a goal waits for a job or a member that is to wake it (`goal.ts`), in milliseconds. */
  readonly goalWaits?: number;
  /** The same for a command that may never end (`goal.ts`). */
  readonly restBeside?: typeof restBeside;
  /** How long a goal's check may run (`goal.ts`). */
  readonly checkSeconds?: number;
  /** How many members work at once: this computer's by default (`atonce.ts`). */
  readonly places?: Places;
  /** The file of the person's rules, as it was found each time it is read for a decision. */
  readonly rulesRead?: (now: RulesNow) => void;
  /** A member's: the rules its lead's person said hold for that session, which hold for its work too. */
  readonly leadRules?: () => readonly Rule[];
  /** The models the person has set up, so a member can be given one (`member`'s `model`): which there are, and making one. */
  readonly modelChoices?: {
    readonly list: () => readonly { readonly name: string; readonly model: string; readonly window?: number }[];
    readonly make: (name: string) => { readonly model: Model; readonly window?: number; readonly label: string };
  };
  /** The connection that answers when this one keeps failing (`standin.ts`), made when it is asked for; none when absent. */
  readonly standIn?: () => StandIn | undefined;
  /** Where the person reads the session (`prompt.ts`, `Surroundings.face`); said to the model. */
  readonly face?: 'window';
  /** Asks the person for a key (the lock). Undefined when no one is there to ask. */
  readonly ask?: (question: Asking & { /** The member that asks, by its name; the session itself when absent. */ readonly member?: string }, signal: AbortSignal) => Promise<boolean | Answered | undefined>;
  /**
   * Puts the model's question to the person (the `ask` hand), with the answers it offers; `multiple`: several of them may
   * be chosen, and come back as such. Null when they passed over it; undefined when no one can answer now.
   */
  readonly answer?: (question: string, signal: AbortSignal, more: { readonly options?: readonly string[]; readonly multiple?: true; /** The member that asks, by its name. */ readonly member?: string }) => Promise<string | Answers | null | undefined>;
  /** Puts it to the person that a page asks for proof that they are there (`hands/browser/proof.ts`), until the signal ends it. Null and undefined as for `answer`. */
  readonly person?: (page: ShownPage, signal: AbortSignal, member?: string) => Promise<null | undefined>;
  /** Puts to the person what ssh asks of a server the session adds (`serverhands.ts`), until the signal ends it. What they give goes to ssh, and is written nowhere. Null and undefined as for `answer`. */
  readonly signsIn?: (what: ServerAsked, signal: AbortSignal) => Promise<string | null | undefined>;
  readonly shell?: string;
  readonly env?: Environment;
  readonly now?: () => Date;
  readonly timeZone?: string;
  /** How long at most a question waits for what is looked for beside it (`LOOK_BACK_MS`); a test gives more, however busy its computer is. */
  readonly lookBackMs?: number;
  /** Snapshots of the project for undo; the session's own store by default, `false` for none. */
  readonly snapshots?: Snapshots | false;
  /** A member's: what of the project an undo would not bring back, as its lead's snapshots have it (`hands/lock/danger.ts`). */
  readonly lost?: LostIn;
  /** The home's history of what grows: one for every session of a home (the host shares it). */
  readonly history?: History;
  /** What was said in the home's sessions (the host shares its own); one of this session's own when absent. */
  readonly search?: Search;
  /** The earlier sessions a new one's first words are about, or what `recall` is asked for, as a model reads them (`meant.ts`); only by their words when absent. */
  readonly meant?: RecallSetup['meant'];
  /** The search of the model's own service, for when no search page can be read (`hosted.ts`); without it there is none. */
  readonly hostedSearch?: SearchSetup['hosted'];
  /** The terminals, the person's and the agents' (the host shares one table); the session's own when absent. */
  readonly terminals?: Terminals;
  /** This session is a member's: the call of the lead's session that gave it its task. Members give no tasks themselves. */
  readonly member?: MemberOf;
  /** A new session that carries on from turn `turn` of another (a fork): that record is read, never copied. */
  readonly from?: { readonly session: string; readonly turn: number; readonly line?: number };
  /** A member's: its lead's pages in the browser, among which it opens its own. */
  readonly browsing?: Browsing;
  /** Its pages are opened in a browser apart, which has none of the person's sign-ins: for work no one asked for (its members' too). */
  readonly cleanBrowser?: true;
  /**
   * It learns (`learning.ts`), its members with it: the agent's own skills are written though it is read-only, and no
   * outside service is there. Its commands reach no network: a page is read through the library or not at all, and
   * without `web` not at all. `pages.opened` is set by the first call that could give one: what is made after that waits
   * for the person's yes. `wrote`: a call that can write is over, and what it changed of the skills is in the history.
   * `theirs`: the person has begun a turn in it; what it can reach stays as it was opened, what is made from then on is
   * theirs as in any session.
   */
  readonly learning?: { readonly by: 'app' | 'person'; readonly web: boolean; readonly pages: { opened: boolean }; readonly wrote?: () => void | Promise<void>; readonly theirs?: () => boolean };
  /** The outside services as the person's window has them: what it can do with one, the agent can (`servicehands.ts`). */
  readonly connections?: Connections;
  /** Who on this computer draws pictures (`drawing.ts`); none, and nothing is said of pictures. */
  readonly draws?: Draws;
  /** The skills with their versions, as the window shows them (`skillhands.ts`). */
  readonly book?: SkillBook;
  /**
   * A purse beside its own: a member's is its lead's, a scheduled run's the day's for all of them. Whether anything is
   * left to spend; a sentence instead of false is written into the record, for the model and the person.
   */
  readonly purse?: () => boolean | string;
  /** The person's own folder: their instructions (`~/.agents/AGENTS.md`) and skills for every agent are read from it. Not read when absent. */
  readonly user?: string;
  /** Seconds a command runs, when the model gives no timeout, before it goes on in the background. 120 by default. */
  readonly defaultTimeout?: number;
  /** How long a step that only waits, for commands and members, goes on once the person has spoken (ms); 5 s by default (`steps.ts`). */
  readonly letGoMs?: number;
  /** How long a turn waits for a member, or for a command the model gave a longer timeout, before that goes on in the background (ms); 2 min by default. */
  readonly frontMs?: number;
  /** How long a call waits for an outside service to start; 25 s by default. */
  readonly serviceWaitMs?: number;
  /** Done before a turn can run anything in this project, or in a folder beside it: what has to be known of it as the person left it. */
  readonly before?: (project: string) => Promise<void>;
  /** A task of another session done again, in a copy of its project and with a home of its own that lies in this one, `outer` (`redo.ts`). */
  readonly again?: { readonly of: NonNullable<SessionFact['again']>; readonly outer: string; /** What it is not to find. */ readonly shut: readonly string[]; /** For a session that learns: no page, and its commands reach no network. */ readonly offline?: true };
  /** A new session's: the folders beside its project it begins with (`folders.ts`), as far as they can still be. */
  readonly folders?: readonly string[];
  /** The person's servers (`servers.ts`), of which it works on those it is joined to. */
  readonly servers?: ServersForSessions;
  /** Whether someone is there to be asked. */
  readonly isWatched?: () => boolean;
  /** A new session's: the servers it begins joined to. */
  readonly joins?: readonly string[];
  /** A member's: its lead's servers, which are its own; a yes to one of its commands joins its lead. */
  readonly leadServers?: { readonly joined: () => readonly string[]; readonly join: (names: readonly string[]) => void; readonly route?: SessionWay | undefined };
  /** A member's: the folders its lead works in now, which it works in too. */
  readonly leadFolders?: () => readonly string[];
  /** A member's: what its lead's turn waits for before it touches anything, which a member waits for too. */
  readonly leadReady?: (signal: AbortSignal) => Promise<void>;
  /** A member's: it has the person asked something. What its lead waits for it is not counted until what this returns is called. */
  readonly leadHolds?: () => () => void;
}

/** What a session goes on after, by itself: so many members, so many commands. */
export interface Awaited {
  readonly members: number;
  readonly jobs: number;
}

export type { Edit, Edited } from './byhand.ts';
export type { Undone, UndoPlan } from './restore.ts';

/** What came of a model chosen for a conversation too long for it: taken; another was chosen meanwhile; or it `stays` as it was, no handoff having been written. */
export type ModelChange = 'taken' | 'replaced' | { readonly stays: 'stopped' | 'failed'; readonly error?: string };

export type SessionEvent =
  | { readonly kind: 'fact'; readonly line: Line }
  | { readonly kind: 'live'; readonly event: Live }
  /** `goesOn`: it ended, and something it left at work begins the next when that ends. */
  | { readonly kind: 'turn'; readonly running: boolean; readonly end?: TurnEnd; readonly goesOn?: true }
  /** Background jobs of this session running now: started, one ended, or their end no longer begins a turn. */
  | { readonly kind: 'jobs'; readonly running: number }
  /** An outside service of this session as it stands now: starting, there, or not, with why. */
  | { readonly kind: 'service'; readonly service: ServiceNow }
  /** One of them as it stands: it started, printed (a few times a second at most), or ended. */
  | { readonly kind: 'job'; readonly job: JobView }
  /** The words waiting for after the turn changed (`later.ts`). */
  | { readonly kind: 'later' }
  /** What was said to it and is not in the record yet changed (`spoken`). */
  | { readonly kind: 'spoken'; readonly spoken: readonly Spoken[] }
  /** A goal was set while a turn runs, or it is not waiting for the turn's end any more (`goalNext`). */
  | { readonly kind: 'goal-next'; readonly goal?: NextGoal }
  /** Its record could not be written, and `why`; without it, it can be again (`unsaved`). */
  | { readonly kind: 'unsaved'; readonly why?: string }
  /** The session was joined to a server of the person's, or is no longer (`servers.ts`): their names. */
  | { readonly kind: 'servers'; readonly servers: readonly string[]; /** Those its project works with from now on. */ readonly came?: readonly string[] }
  /** The person added a folder beside the project, or took one away (`folders.ts`). */
  | { readonly kind: 'folders'; readonly folders: readonly FolderNow[] }
  /** One of its members' sessions says something (`crew.ts`). */
  | { readonly kind: 'member'; readonly member: string; readonly event: SessionEvent };

/** The words and what goes with them, as one said line holds them: the text first, then the pictures and files. */
export const withParts = (text: string, parts: readonly Part[] | undefined): { text: string } | { parts: Part[] } =>
  parts === undefined || parts.length === 0 ? { text } : { parts: [...(text === '' ? [] : [{ type: 'text' as const, text }]), ...parts] };

export interface Session {
  readonly id: string;
  /** The project it belongs to, also where it works in a copy of it. */
  readonly belongs: string;
  readonly folder: SessionFolder;
  /** The record so far. */
  lines(): readonly Line[];
  /** The snapshots of its project (`snapshot.ts`); undefined when it takes none (a member's: its lead does). */
  snapshots(): Snapshots | undefined;
  /** It is one that sccode learns in, and who began that: `app`, sccode by itself. A member of its is none, nor is it one once the person has begun a turn in it. */
  readonly learns?: 'app' | 'person' | undefined;
  /** Its project lies on a server: there are no snapshots of it, and what its members changed there is in their records (`changedByAll`). */
  readonly elsewhere?: () => readonly { readonly session: string; readonly lines: readonly Line[] }[];
  /** Every fact as it is written, what the model writes as it comes, a turn beginning and ending. Returns: stop listening. */
  on(listener: (event: SessionEvent) => void): () => void;
  /**
   * The person speaks: a new turn, or words added to the one running (given to the model before its next question).
   * `parts`: what goes with the words (pictures, files kept in the session's `files/`). To a member, the words are its
   * lead's, unless `who` says the person spoke to it.
   */
  send(text: string, parts?: readonly Part[], who?: 'person'): Promise<TurnEnd>;
  /**
   * What was said and is not in the record yet, in order: words that join a turn wait for its next question, and those
   * that begin one for the picture of the project taken first. Shown meanwhile, so that no one takes them for lost.
   */
  spoken(): readonly Spoken[];
  /** The person takes back words of theirs that join the turn at work, by when they were said (`Spoken.at`); undefined, and nothing done, once the model has them or is being given them. */
  unsay(at: string): { readonly text: string; readonly parts?: readonly Part[] } | undefined;
  /**
   * The words that wait for the next question are read now: the model's answer is broken off where it is, and stands so
   * far; a step that only waits, for commands and members, is let go of. `step`: what runs cannot be half done, and is
   * waited for. Nothing is done when no words wait.
   */
  hearNow(): 'step' | undefined;
  /**
   * Why the record could not be written, when something of the session is missing in it: a turn that could not begin or
   * whose end is not there, the end of a command. What is missing is written before the next that can be; words the
   * person said that it could not take wait with those set for later.
   */
  unsaved(): string | undefined;
  /**
   * A turn begun by sccode itself (a schedule), with words of the program's: no one typed them now. `continues`: the
   * turn it carries on, cut off when the program stopped with no one watching.
   */
  run(text: string, by: 'schedule' | 'app', continues?: number): Promise<TurnEnd>;
  /** Stops the turn that is running. */
  stop(): void;
  /** The same, and waits until it has ended. */
  halt(): Promise<void>;
  /** One running step under the person's hand: stopped alone, or its command moved to the background (`steps.ts`). */
  readonly steps: Steps;
  /**
   * The person asks the last turn again, when it failed or was cut off: a turn that goes on from where that one stood,
   * with no words of theirs repeated. Rejects, saying why, when there is nothing to ask again.
   */
  again(): Promise<TurnEnd>;
  /**
   * The person has the last turn go on, cut off with no one having stopped it (`cutoff.ts`): a turn of the program's own,
   * which tells the model that it was, when, by what, and which calls have no result. Rejects, saying why, when it was not.
   */
  goOn(): Promise<TurnEnd>;
  /** The same not now but by itself, at the time the model service gave (`Failure.until`); false: no longer. Throws when it gave none. */
  goOnLater(yes: boolean): void;
  /** When a turn cut off goes on by itself, set so by the person. */
  goesOnAt(): string | undefined;
  /** Ends a wait before the model service is asked again: it is asked now. False when it is not waiting. */
  askNow(): boolean;
  /**
   * The person sets the working memory aside now: the model writes a handoff that stands for everything before it.
   * Between turns, a turn of its own; while one runs, before its next question (undefined then). Undefined, and
   * nothing done, when nothing has come since the last handoff. `words`: what the person said to keep.
   */
  compact(words?: string): Promise<TurnEnd | undefined>;
  /** Words waiting for after the turn at work (`later.ts`), in order. */
  later(): readonly LaterWords[];
  /** Words for after the turn at work; with none running, said at once. */
  sayLater(text: string, parts?: readonly Part[]): void;
  /** Takes waiting words back, or (`say`) says them now; undefined when they have gone already. */
  takeLater(n: number, say?: boolean): LaterWords | undefined;
  readonly running: boolean;
  /** A member's: its turn waits for one of the others to end (`atonce.ts`). */
  readonly inLine: boolean;
  /** Where a side question starts from: the conversation as it stands now, a turn at work included (`side.ts`). */
  aside(): AsideGround;
  /** Background jobs running now. */
  jobs(): number;
  /** Between turns: the members and the background commands at work whose end begins the next one by itself. Undefined when a turn runs, or nothing is to begin one. */
  awaits(): Awaited | undefined;
  /** The outside services it has begun, as they stand. */
  services(): readonly ServiceNow[];
  /** The settings of outside services were changed: those it has that are gone or set otherwise end. */
  servicesChanged(): void;
  /** Every one of them, running and ended, oldest first: those from before sccode last started included. */
  jobList(): readonly JobView[];
  /** The person stops one, and everything it started. False when it is not running. */
  stopJob(id: string): boolean;
  /** Ends one and waits until it has; its end begins no turn, whatever was asked when it started. False: it goes on. */
  endJob(id: string): Promise<boolean>;
  /** The person runs a command themselves, beside the turns (`ownrun.ts`); its name in the record. */
  runOwn(command: string): string;
  /** They stop one of theirs, and everything it started. False when it is not running. */
  stopOwn(id: string): boolean;
  /** What one of theirs that runs has printed so far, its end; undefined when it is not running. */
  ownPrinted(id: string): string | undefined;
  /** This session, or one of its members' while it is open. */
  at(id: string): Session | undefined;
  /** Its members, as a face shows them (`crew.ts`); none for a member's session. */
  members(): readonly MemberView[];
  /** What the model's context is made of, by kind (`composition.ts`); undefined before the first question. */
  composition(): Composition | undefined;
  /** What the model is given besides the conversation, word for word (`composition.ts`); undefined before the first question. */
  told(): Told | undefined;
  /** Tokens spent since the budget was set (ever, without one); `beside`: of those, what is not in its own record, its members' and its side questions'; `limit`: the budget. */
  spent(): { readonly all: number; readonly beside: number; readonly limit?: number };
  /** Tokens its members spent from a moment on, by the member's session: those that spent any. */
  membersSpent(at: string): Readonly<Record<string, number>>;
  /** A member's record as it stands and whether it works now; undefined when it is not one of this session's. */
  member(id: string): MemberNow | undefined;
  /** The person speaks to a member: into the turn it is at, or a new one; this session's model is told when it ends. */
  tellMember(id: string, text: string, parts?: readonly Part[]): void | Promise<void>;
  /** They take words of theirs back that a member has not read (`unsay`). */
  unsayMember(id: string, at: string): ReturnType<Session['unsay']>;
  stopMember(id: string): void;
  /** Its pages in the browser, and the person beside them (`hands/browser/browsing.ts`); a member's are its lead's. */
  readonly browser: Browsing;
  /** The person stepped away, or came back: while a turn runs, the model is told before its next question. */
  presence(away: boolean): void;
  mode(): Mode;
  /** Changes the person's mode now; read-only also ends what commands left running. */
  setMode(mode: Mode): void;
  /** Tokens this session may still spend from now on; undefined: no limit. */
  setBudget(tokens: number | undefined): void;
  /** The folders it works in beside its project (`folders.ts`), as they stand. */
  folders(): readonly FolderNow[];
  /** The person adds one: it counts from the next step on, a member's too. Recorded between turns; not added, why. */
  addFolder(path: string): Promise<FolderWhy | undefined>;
  /** They take one away, there or not: from the next step on it is outside again. False: it was none of them. */
  removeFolder(path: string): boolean;
  /** The servers it is joined to (`servers.ts`), by name; one that is gone since is among them. */
  servers(): readonly string[];
  /** The person joins it to one of theirs, from the next step on. False: there is none of that name. */
  joinServer(name: string, /** This session alone, not its project. */ only?: boolean): boolean;
  leaveServer(name: string): void;
  /** A rule the person said holds for this session (`set allowed`): their members' work too. */
  allow(rule: Rule): void;
  /** The rules said to hold for this session, as they stand now. */
  allowed(): readonly Rule[];
  /** Takes one back: from the next step on it is asked again, in the members' work too. False: it was not there. */
  disallow(rule: Rule): boolean;
  /** The goal, if any (`goal.ts`). */
  goal(): Goal | undefined;
  /** The one set while a turn runs, which begins when that ends; what is said of the goal till then is said of it. */
  goalNext(): NextGoal | undefined;
  /** What the goal has used (tokens with its members'), and which turns are its own (`used`); none without one. */
  goalUse(): ReturnType<typeof used> | undefined;
  /**
   * Sets a goal and its budget: begun at once when no turn runs, else when this one ends. `auto`: where the person is
   * asked each time (`careful`), the session is in `ask` while the goal is worked on, and back in `careful` after.
   * `check`: a command that passes when it is reached.
   */
  setGoal(text: string, budget: GoalBudget, auto?: boolean, check?: string): void;
  /** Pauses the goal, sets it going again (at once when no turn runs), or ends it; `why`: sccode did it, not the person. */
  goalState(state: 'active' | 'paused' | 'ended', why?: string): void;
  /**
   * No turn of the goal begins from here on, nor one the person set for later: the one at work ends as it would, and the
   * goal stays in the record as it is, so the session opened again goes on with it (`Host.carryOn`). `false`: it goes on
   * here, at once when it is due.
   */
  restGoal(rests: boolean): void;
  /** Another model from the next question on (`label` names it in the record). `by`: the person, unless the program did it. */
  setModel(model: Model, label: string, window?: number, by?: 'person' | 'app'): void;
  /**
   * The person's choice of another. Where the conversation takes more of its window than is left before a handoff, the
   * model at work writes one first, now or before its next question, and the change comes after it: then a promise of
   * how it went. When none could be written the model stays; the same chosen again is taken as it is, and writes the
   * handoff itself, of the conversation in short; so is it when the one before is `gone`, removed from the settings.
   * Undefined: taken, as by `setModel`. One that waits is in the record (`set model-next`) until a `set model` after it,
   * or null: none waits any more. `later`: it waits as the record has it from before; no turn is begun for it, and the
   * next that asks the model writes the handoff first.
   */
  changeModel(model: Model, label: string, window?: number, gone?: boolean, later?: boolean): Promise<ModelChange> | undefined;
  /** The one that waits, by its name in the record. */
  modelNext(): string | undefined;
  /** None waits any more, the one that did having been taken away. */
  dropModelNext(): void;
  /** The context window of the model in use, in tokens (128,000 when the model does not say). */
  window(): number;
  /**
   * Carry on from after turn `to` (any turn, on any branch; 0 is the start), putting back the files the hands changed.
   * A file changed by someone else is left as it is and listed in `kept`, unless the person names it in `force`; `keep`
   * names files to leave all the same. A running turn is stopped first, and so are the background commands in `stop`;
   * one that does not end is a refusal, before any file is touched.
   */
  undo(to: number, force?: readonly string[], more?: Pick<Otherwise, 'keep'> & { readonly stop?: readonly Pick<StillRunning, 'session' | 'job'>[] }): Promise<Undone>;
  /** The same worked out and not done (`restore.ts`): each file, what putting it back does, which would be left and why. */
  planUndo(to: number): Promise<UndoPlan>;
  /** Less than an undo: one file, or a stretch of one, put back as it was (`takeback.ts`). Between turns only. */
  takeBack(what: TakeBack): Promise<TakenBack>;
  /**
   * The person changes a file of the project themselves (`byhand.ts`), while a turn runs too: written, recorded, and told
   * to the model before its next question. `change`: what was written, for others at work in the same project.
   */
  edit(what: Edit): Promise<EditDone>;
  /** The person changed a file through another session while this one works in the same place: recorded and told here too. */
  edited(change: NonNullable<EditDone['change']>): void;
  /** The copy it works in was brought to the project, or taken away (`copies.ts`): recorded, and told to the model before its next question. */
  ofCopy(note: CopyNote): void;
  close(): Promise<void>;
}

export const DEFAULT_WINDOW = 128_000;
/** Of what a model has room for, so much is filled with the conversation told in short: how long that is, is an estimate. */
const IN_SHORT = 0.8;
/** After a request for a handoff that came to nothing, the next is made once the conversation has grown by this share of the window; where the service failed, also in the next turn. */
const AGAIN = 0.05;
/** And by so many tokens at least: of a small window a share is one short step. */
const AGAIN_TOKENS = 2_000;
/** How full a window may be for a question already asked to go to the model that stands in: tokens are counted differently there. */
const FITS = 0.95;

/** Whether a failure is about the request as it was made, so that another, shorter one may do. */
const ofTheRequest = ({ failure, kind }: Failure): boolean => failure === 'full' || kind === 'too-large' || kind === 'request' || kind === 'blocked';

/** The result of a library call still running when the call it runs inside ends. */
export const ENDED_INSIDE = 'Ended: the call it ran inside ended first.';

/** The longest a session's first words wait for the index of earlier sessions to be brought up to date, and for the names of the instructions below the project (ms). */
const LOOK_BACK_MS = 300;
/** How often a wait for a model service looks at the clock. */
const WAKE_LOOK_MS = 60_000;

/** Why a goal waits that the person stopped (`goalview.ts` has the window's words for it). */
const STOPPED = 'the person stopped it';
/** The model's own call that one was made inside, or is. */
const outerOf = (call: string): string => call.split('.').slice(0, 2).join('.');
/** The call, and each it was made inside, from the model's own on. */
const callsOf = (call: string | undefined): readonly string[] => (call === undefined ? [] : call.split('.').flatMap((_, n, parts) => (n === 0 ? [] : [parts.slice(0, n + 1).join('.')])));
/** The turn it was made in. */
const turnOf = (call: string): number => Number(/^c(\d+)/.exec(call)?.[1]);
/** Pictures that come with one command's output, at most: each takes about as much room as a page of words. */
const PICTURES_WITH = 4;

/** The handoff requests, where tests and faces have always found them. */
export { HANDOFF, HANDOFF_ASKED };

type Draft = Fact extends infer F ? (F extends Fact ? Omit<F, 'at'> : never) : never;

/** The facts a turn writes itself. */
const OF_TURN: ReadonlySet<Kind> = new Set<Kind>([...IN_TURN, 'turn-start', 'turn-end', 'snapshot', 'made']);

const declaration = (hand: Hand): ToolDeclaration => ({ name: hand.name, description: hand.description, parameters: hand.parameters });
const tokensOf = (line: { readonly in?: number; readonly out?: number; readonly cacheRead?: number; readonly cacheWrite?: number; readonly before?: object }): number => (line.in ?? 0) + (line.out ?? 0) + (line.cacheRead ?? 0) + (line.cacheWrite ?? 0) + (line.before === undefined ? 0 : tokensOf(line.before));
const quietly = async (work: Promise<unknown>): Promise<void> => {
  try {
    await work;
  } catch {
    // What follows a turn (snapshots, history, the seed's trial) never keeps the session from going on.
  }
};
/** Each of a list as `make` gives it: of one that goes on from the last it was given, only what is new is made. */
const onwards = <A, B>(make: (one: A) => B): ((list: readonly A[]) => readonly B[]) => {
  let [was, its]: [readonly A[], readonly B[]] = [[], []];
  return (list) => {
    let same = 0;
    while (same < was.length && was[same] === list[same]) same += 1;
    if (same < was.length || same < list.length) [was, its] = [list, [...its.slice(0, same), ...list.slice(same).map((one) => make(one))]];
    return its;
  };
};
/** What the questions of a record took: after each, all of them so far. */
const spending = along<{ readonly line: number; readonly sum: number }[]>(
  () => [],
  (all, line) => {
    if (line.kind === 'model') all.push({ line: line.line, sum: (all.at(-1)?.sum ?? 0) + tokensOf(line) });
  },
);
/** The library call a line is of; undefined for any other line. */
const insideCall = (line: Line): string | undefined => {
  const call = line.kind === 'call' ? line.id : line.kind === 'gate' || line.kind === 'result' ? line.call : undefined;
  return call !== undefined && call.split('.').length > 2 ? call : undefined;
};
const messageOf = (error: unknown): string => (error instanceof Error ? error.message : String(error));
/** What its lead calls the member whose record begins with this line. */
const nameOf = (head: Line | undefined): string | undefined => (head?.kind === 'session' ? head.parent?.name : undefined);
/** The background commands of one session that still run. */
const stillRunning = (session: string, jobs: readonly JobView[], member?: string): StillRunning[] =>
  jobs.flatMap((job) => (job.ended === undefined ? [{ session, job: job.id, command: job.command, began: job.began, ...(member === undefined ? {} : { member }) }] : []));
const sameTool = (a: ToolDeclaration, b: ToolDeclaration): boolean => JSON.stringify(a) === JSON.stringify(b);
/** The argument of a call that goes out to the web as it is. */
const SENT: Readonly<Record<string, string>> = { 'web.search': 'query', 'web.fetch': 'url', 'browser.open': 'url' };
/** The model's hands not in the library: code is what runs shell and python; seed changes the model itself; todo is what it shows the person. */
const NOT_FROM_CODE: ReadonlySet<string> = new Set(['shell', 'python', 'seed', 'todo']);
/** The hands that touch nothing before their decision is in the record. For any other, the call itself is made sure of first. */
const DECIDES_FIRST: ReadonlySet<string> = new Set(['shell', 'python', 'read', 'write', 'edit']);
/** The hands that change files. */
const WRITES: ReadonlySet<string> = new Set(['shell', 'python', 'write', 'edit']);

/** `had`: its record, when it was read just before. Not in the setup, which stays as long as the session does. */
export function openSession(setup: SessionSetup, had?: ReadRecord): Session {
  const clock = setup.now ?? (() => new Date());
  const { lookBackMs = LOOK_BACK_MS } = setup;
  // A new session gets an id no session has yet (two begun in the same second must not share a record).
  let id = setup.id ?? sessionId(clock());
  while (setup.id === undefined && existsSync(sessionFolder(setup.home, id).records)) id = sessionId(clock());
  const project = real(setup.project);
  const app = setup.app ?? 'sccode';
  // A copy of the project (`copies.ts`): it works there, and what it learns is about the project itself.
  const copy = copyAt(setup.home, project);
  const writer: Writer = openWriter(setup.home, id, { kind: 'session', at: clock().toISOString(), format: 1, id, project, ...(copy === undefined ? {} : { copy: copyFact(copy) }), ...(setup.again === undefined ? {} : { again: setup.again.of }), app, parent: setup.member === undefined ? null : { session: setup.member.session, call: setup.member.call, name: setup.member.name }, from: setup.from ?? null }, setup.io, had);
  const folder = writer.folder;
  // The project may lie on a server: its files and commands are there then (`farground.ts`), all else of the session here.
  const place = farAt(setup.home, project);
  const far =
    place === undefined
      ? undefined
      : farGround({ place, folder: thereIn(project) ?? place.folder, machine: setup.servers?.machine(place) ?? farMachine(place.server, () => Promise.reject(new FarError('gone', 'there are no servers here'))), lines: () => writer.lines() });
  const pagesThere = far === undefined ? undefined : farPages({ home: setup.home, place: far.place, ports: far.machine.ports, names: () => setup.servers?.itself(far.place) ?? [far.place.server], ...(setup.env === undefined ? {} : { env: setup.env }) });
  // Whose member it is: as it is opened, or as its record says when a face opens a member's session on its own.
  const head = writer.lines()[0];
  const parent = head?.kind === 'session' ? head.parent : null;
  const belongs = head?.kind === 'session' ? belongsTo(head) : project;
  const memberOf: MemberOf | undefined = setup.member ?? (parent === null ? undefined : { session: parent.session, call: parent.call, name: parent.name ?? 'member' });
  /** The other members at work as this one begins: read once, so what it is told does not change under it. */
  let others: readonly { readonly name: string; readonly task: string }[] | undefined;
  const listeners = new Set<(event: SessionEvent) => void>();
  const emit = (event: SessionEvent): void => {
    for (const listener of listeners) listener(event);
  };

  /** The clock the record sees: it never goes back, whoever writes. */
  let last = writer.lines().reduce((latest, line) => (line.at > latest ? line.at : latest), '');
  const now = (): Date => {
    const time = clock();
    if (time.toISOString() < last) return new Date(last);
    last = time.toISOString();
    return time;
  };
  /** Said, and not in the record yet (`Session.spoken`). */
  let spoken: readonly Spoken[] = [];
  /** What words that join the turn at work wait for now. */
  let holds: Spoken['waits'];
  const speak = ({ who, text, typedAt: at, parts }: { readonly who: Spoken['who']; readonly text: string; readonly typedAt: string; readonly parts?: readonly Part[] }, joins: boolean): void => {
    spoken = [...spoken, { parts: partsOf(withParts(text, parts)), who, at, joins, ...(joins && holds !== undefined ? { waits: holds } : {}) }];
    emit({ kind: 'spoken', spoken });
  };
  const waitFor = (now: Spoken['waits']): void => {
    if (holds === now) return;
    holds = now;
    if (!spoken.some((one) => one.joins)) return;
    spoken = spoken.map(({ waits: _waits, ...one }) => ({ ...one, ...(one.joins && now !== undefined ? { waits: now } : {}) }));
    emit({ kind: 'spoken', spoken });
  };
  /** The moment words are said at: another for each that is on its way, for it is what they are known by. */
  const saidAt = (): string => {
    let at = clock().getTime();
    while (spoken.some((one) => Date.parse(one.at) === at)) at += 1;
    return new Date(at).toISOString();
  };
  /** The record has some of them. */
  const written = (line: Line): void => {
    const still = spokenAfter(spoken, line);
    if (still === spoken) return;
    spoken = still;
    emit({ kind: 'spoken', spoken });
  };
  /** Why the record did not take the last fact it did not take; all such reasons since the turn at work began; and why something is missing in it (`Session.unsaved`). */
  let refused: string | undefined;
  const refusals = new Set<string>();
  let unsaved: string | undefined;
  /** Ends that came while it could not be written, to be written first. */
  const owed: Fact[] = [];
  /** What calls came to, until the record has it: before whatever comes after it, or the turn does not go on. */
  const results: Fact[] = [];
  /** What of the last turn is among it: all of it, from its beginning, or its end. */
  let gap: 'turn' | 'end' | undefined;
  const missing = (why: string | undefined): void => {
    if (why === undefined) gap = undefined;
    if (unsaved === why) return;
    unsaved = why;
    emit({ kind: 'unsaved', ...(why === undefined ? {} : { why }) });
  };
  let settling = false;
  /** Writes what is missing in the record; throws while it still cannot be. Of a turn that never began there is nothing to write: whether it can be, the next fact shows (`record`). */
  const settle = (): void => {
    if (unsaved === undefined || settling) return;
    const { length } = writer.lines();
    settling = true;
    try {
      give(results, put(append));
      give(owed, put(append));
      mend(writer.lines(), now(), { why: unsaved, atWork: (id) => inside.has(id) || ownRuns.printed(id) !== undefined }).forEach(put(record));
      writeSettings();
    } finally {
      settling = false;
    }
    if (gap !== 'turn' || writer.lines().length > length) missing(undefined);
  };
  const record = (fact: Fact): Line => {
    // A call's own library calls end with it, given their results before its own; a turn's
    // with the turn; those inside a command that goes on in the background, with that.
    if (fact.kind === 'result') {
      if (goesOn(fact.call)) fact = { ...fact, job: true };
      else endInside(fact.call);
      results.push(fact);
    }
    if (fact.kind === 'turn-end') endInside(undefined);
    // A turn left open there is closed before anything is written after it.
    if (unsaved !== undefined && running === undefined) settle();
    give(results, append);
    if (fact.kind === 'result') return writer.lines().at(-1)!;
    if (fact.kind === 'turn-end') {
      // A turn is stopped by whoever stopped it: the loop takes it to be the person, and only here is it known that sccode closed.
      if (fact.reason === 'stopped' && cutByClosing) fact = { ...fact, by: 'app' };
      if (fact.reason === 'failed' && fact.failure !== undefined) {
        const { until, since } = lastFailure ?? {};
        fact = { ...fact, ...(until === undefined ? {} : { until }), ...(since === undefined ? {} : { since }) };
      }
    }
    // A path that stands for one on the server is told as it is there.
    if (far !== undefined && fact.kind === 'said' && fact.who === 'app' && fact.text !== undefined) fact = { ...fact, text: far.said(fact.text) };
    // The model's words say which model said them.
    if (fact.kind === 'said' && fact.who === 'agent' && fact.model === undefined && speaking !== undefined) fact = { ...fact, model: speaking };
    if (fact.kind === 'model') fact = whoAnswered(fact.unseen === undefined ? fact : unseenOnce(fact));
    return append(fact);
  };
  const append = (fact: Fact): Line => {
    // A fact made a moment ago may come after facts written since: the record's clock never goes back.
    const at = fact.at < last ? last : fact.at;
    try {
      const its = at === fact.at ? fact : ({ ...fact, at } as Fact);
      return taken(ofTurn(its) ? writer.add(its) : writer.append(its));
    } catch (error) {
      refuse(error);
      // A line like the others.
      if (error instanceof Unsure) taken(error.line);
      throw error;
    }
  };
  const refuse = (error: unknown): void => {
    refused = messageOf(error);
    refusals.add(refused);
  };
  /**
   * What a turn writes itself is made sure of before anything is done on it (`sure`), many lines at once. Words said to
   * it, and what a person set or did, are on the disk as they are written: they are not kept anywhere else then.
   */
  const ofTurn = (fact: Fact): boolean => OF_TURN.has(fact.kind) && (fact.kind !== 'said' || fact.who === 'agent' || fact.who === 'app');
  /** From which line on the turn at work has not been told whether the disk has what it wrote. */
  let untold = 0;
  /** Resolves once the disk has all that is written. Rejects when that failed for something of the turn at work it was not told of; a library call (`call`) hears of its own alone. */
  const sure = async (call?: string): Promise<void> => {
    try {
      await writer.sure(call === undefined ? untold : 0, (line) => insideCall(line) === call);
    } catch (error) {
      refuse(error);
      throw error;
    }
  };
  /** The record has this line. */
  const taken = (line: Line): Line => {
    if (line.at > last) last = line.at;
    if (gap === 'turn' && !settling) missing(undefined);
    if (line.kind === 'said' && line.who !== 'agent' && line.who !== 'app') later.said([line.text ?? '', ...(line.parts ?? []).map((part) => (part.type === 'text' ? part.text : ''))].join('\n'), line.parts);
    if (line.kind === 'said' && line.who === 'app') {
      const at = handing.findIndex((one) => one.text === line.text);
      if (at >= 0) handing.splice(at, 1);
    }
    // It is told the last that was said, so nothing is left to tell.
    if (line.kind === 'set' && line.what === 'goal') keepGoalSaid(goalFile, {}, line.line);
    // A member's result: from now on its spending is read from its record.
    emit({ kind: 'fact', line });
    written(line);
    return line;
  };
  /** The pictures a question went without, as the record holds them: by their place in `files/`, and only those not said before. */
  const unseenOnce = ({ unseen: all, ...fact }: ModelFact): ModelFact => {
    const fresh = all!.map((one) => ({ ...one, path: /[\\/]files[\\/][^\\/]+$/.exec(one.path)?.[0].slice(1).replaceAll('\\', '/') ?? one.path })).filter((one) => !unseen.has(one.path));
    for (const { path } of fresh) unseen.add(path);
    return fresh.length === 0 ? fact : { ...fact, unseen: fresh };
  };
  const write = (draft: Draft): Line => record({ ...draft, at: now().toISOString() } as Fact);
  const own = () => ({ lines: writer.lines(), torn: false, unknown: [], broken: [] });
  /** The context as the record gives it; a fork's goes on into the session it came from. */
  const standing = rebuilding((other) => (existsSync(sessionFolder(setup.home, other).records) ? readRecord(sessionFolder(setup.home, other)) : undefined));
  const rebuildNow = (): Context => standing(writer.lines());

  const settings = rebuildNow().settings;
  const kept = settings['permission'] as Mode | undefined;
  // A member's is its lead's as it is now, not as it was when the member last worked.
  let mode: Mode = (setup.member === undefined ? undefined : setup.mode) ?? kept ?? setup.mode ?? 'ask';
  if (kept !== undefined && kept !== mode) write({ kind: 'set', what: 'permission', to: mode, by: 'app' });
  /** Ends when the mode is another (`changeMode`); one more begins then. */
  let turning = new AbortController();
  /** Its place among the members at work; none for the session itself, nor for a member the person spoke to. */
  let seat: Seat | undefined;
  const awaited = <T>(answer: Promise<T> | undefined): Promise<T | undefined> => (answer === undefined ? Promise.resolve(undefined) : seat === undefined ? still(answer) : seat.asks(still(answer)));
  /** Which call a library call runs inside, in all that comes of it. */
  const insideOf = new AsyncLocalStorage<string>();
  const holding = <T>(answer: Promise<T>, holds: readonly (() => void)[]): Promise<T> => (holds.length === 0 ? answer : answer.finally(() => holds.forEach((goOn) => goOn())));
  /** An answer of the person's: until it is there, the clocks of the command that has them asked stand still, and so do those of what waits for this member. */
  const still = <T>(answer: Promise<T>): Promise<T> => {
    // Of a goal's check, the one that asked for it is inside another.
    return holding(answer, [...callsOf(insideOf.getStore()).flatMap((call) => [shell.hold(call), python.hold(call)]), ...(setup.leadHolds === undefined ? [] : [setup.leadHolds()])]);
  };
  /** A picture being drawn: it does not use up the time the model gave the command that has it drawn. The turn waits for that command no longer than for any other. */
  const spared = <T>(drawn: Promise<T>): Promise<T> => holding(drawn, callsOf(insideOf.getStore()).flatMap((call) => [shell.spare(call), python.spare(call)]));
  /** The model answering now, without the thinking level a `set model` adds: who the model's words are written as. */
  let speaking: string | undefined = setup.modelName ?? modelOf(settings['model']);
  /** The model as it was last chosen, with its thinking level: the one the record says is in use. */
  let chosen: string | undefined = typeof settings['model'] === 'string' ? settings['model'] : undefined;
  /** Pictures the record already says did not go to the model answering now: said once, not with every question. One chosen in a turn is in it before the answer that was on its way from the other. */
  let unseen = new Set<string>(writer.lines().slice(writer.lines().findLastIndex((line) => line.kind === 'set' && line.what === 'model') + 1).flatMap((line) => (line.kind === 'model' && line.standIn === undefined && (line.asked ?? speaking) === speaking ? (line.unseen ?? []) : []).map((one) => one.path)));
  let budget = (settings['budget'] ?? undefined) as { tokens: number; from: number } | undefined;
  /** Rules the person said hold for this session ("for this session"), kept in the record (`set allowed`). */
  let allowed: readonly Rule[] = rulesOfRecord(settings['allowed']);
  if (setup.begins !== undefined) {
    ({ mode, allowed } = setup.begins);
    write({ kind: 'set', what: 'permission', to: mode, by: 'person' });
    write({ kind: 'set', what: 'allowed', to: allowed.map(ruleKept), by: 'person' });
  }
  /** The goal (`goal.ts`), if any; one set while a turn runs, begun when it ends; the model's word on it, written then. */
  let goal: Goal | undefined = goalOf(settings['goal']);
  const goalFile = goalFileIn(folder.dir);
  /** Said of them in a turn sccode stopped in (`nextgoal.ts`). */
  const goalSaid = memberOf === undefined ? goalSaidIn(goalFile, writer.lines()) : undefined;
  let goalSoon: NextGoal | undefined = goalSaid?.next;
  /** What the record does not have of the two is in the file, both at once. */
  const keepGoal = (): void => {
    const owes = unwritten.find((one) => one.what === 'goal');
    keepGoalSaid(goalFile, { ...(owes === undefined ? {} : { goal: owes.to as Goal, by: owes.by }), ...(goalSoon === undefined ? {} : { next: goalSoon }) }, writer.lines().at(-1)!.line);
  };
  const nextGoal = (next: NextGoal): void => {
    goalSoon = next;
    keepGoal();
    emit({ kind: 'goal-next', goal: next });
  };
  /** No other is to follow any more. `also`: what is said of the one there is at the same time; the file has both at once. */
  const noNext = (also: () => void): void => {
    const was = goalSoon;
    goalSoon = undefined;
    also();
    if (was === undefined) return;
    keepGoal();
    emit({ kind: 'goal-next' });
  };
  let verdict: { readonly of: GoalMeant; readonly state: 'done' | 'blocked'; readonly why: string } | undefined;
  /** Whether what the model said of this goal holds: it is worked on or is to be, or the program paused it since, not a word of the person's on it. */
  const wordHolds = (of: GoalMeant): boolean =>
    sameGoal(goalSoon, of) ? goalSoon.held !== true || goalSoon.why !== undefined : sameGoal(goal, of) && (goal.state === 'active' || ((goal.state === 'paused' || goal.state === 'out') && goal.why !== undefined));
  /** The goal's check while it runs, and the call it runs inside. */
  let checking: { readonly of: GoalMeant; readonly call: string } | undefined;
  /** What came of it, kept with the goal: said of it, not by the person nor about how it stands. */
  const keepChecked = (of: GoalMeant, how: Checked['how']): void => {
    const after = <G extends { readonly checked?: Checked }>(one: G): G => ({ ...one, checked: { how, times: (one.checked?.times ?? 0) + (how === 'not-run' ? 0 : 1), at: now().toISOString() } });
    if (closing) return;
    if (sameGoal(goalSoon, of)) nextGoal(after(goalSoon));
    else if (sameGoal(goal, of) && goal.state !== 'ended') setGoalTo(after(goal), unwritten.find((one) => one.what === 'goal')?.by ?? 'app');
  };
  /** Settings the record could not take, and what was said of a goal while a turn ran: written when it has ended. */
  const unwritten: { what: string; to: unknown; by: 'person' | 'app' }[] = [];
  /**
   * Written at once, while a turn runs too: it holds where sccode stops before that has ended. But for a goal, which has
   * a file for that (`nextgoal.ts`): what it has used is counted by the turns between the lines that set it.
   */
  const set = (what: string, to: unknown, by: 'person' | 'app' = 'person'): void => {
    // Of what waits, the record is told the last that was said, and that once; and of no model waited for before the one in use was set.
    for (let at = unwritten.length - 1; at >= 0; at -= 1) if (unwritten[at]!.what === what || (what === 'model' && unwritten[at]!.what === 'model-next')) unwritten.splice(at, 1);
    const owe = (): void => {
      unwritten.push({ what, to, by });
      if (what === 'goal') keepGoal();
    };
    if (what === 'goal' && (running !== undefined || goalSoon !== undefined)) return owe();
    try {
      write({ kind: 'set', what, to, by });
    } catch {
      // It holds all the same, and is written when it can be.
      owe();
      missing(refused);
    }
  };
  const writeSettings = (): void => {
    for (let at = 0; at < unwritten.length; ) {
      // A goal another is to take the place of is not told of any more: the other is, as it does.
      if (unwritten[at]!.what === 'goal' && goalSoon !== undefined) at += 1;
      else {
        write({ kind: 'set', ...unwritten[at]! });
        unwritten.splice(at, 1);
      }
    }
  };

  const confinedBy = setup.confinement ?? findConfinement();
  // One that learns has its commands shut off from the network, or, where that cannot be had, runs none but calls of the library.
  const confinement: Confinement = setup.learning === undefined || !confinedBy.working || confinedBy.offline === true ? confinedBy : { kind: 'none', working: false, why: 'the network cannot be taken away here', wrap: (argv) => [...argv] };
  /** Commands cannot write the seed and the notes. */
  const shutIn = confinement.working;
  /** Why the file of the person's rules could not be read, when last it was. */
  let unread: string | undefined;
  /** The person's rules from the home, read at each decision. */
  const homeRules = (): readonly Rule[] => {
    const now = rulesNow(setup.home);
    unread = now.problem;
    setup.rulesRead?.(now);
    return now.rules;
  };
  /** What a folder beside the project is judged by. */
  const ground = { project, ...(copy === undefined ? {} : { of: copy.of }), home: setup.home.root, person: homedir() };
  /** The folders the person added beside the project (`folders.ts`), as the record says them; a member's are its lead's. */
  let added: readonly string[] = Array.isArray(settings['folders']) ? (settings['folders'] as unknown[]).filter((path) => typeof path === 'string') : [];
  if (setup.id === undefined && setup.from === undefined && memberOf === undefined) {
    // Beside a project on a server there is none yet.
    added = far === undefined ? usable(setup.folders ?? [], ground) : [];
    if (added.length > 0) write({ kind: 'set', what: 'folders', to: added, by: 'app' });
  }
  /** The servers it is joined to (`servers.ts`), by name, as the record says them; a member's are its lead's. */
  let joined: readonly string[] = Array.isArray(settings['servers']) ? (settings['servers'] as unknown[]).filter((name) => typeof name === 'string') : [];
  /** When that was last said, or it went on from another session: a server added since is another, also under the name of one that was taken away. */
  let joinedAt = Date.parse((writer.lines().findLast((line) => line.kind === 'set' && line.what === 'servers') ?? writer.lines()[0])?.at ?? '');
  /** The one its project lies on: the session is joined to it for as long as it is. */
  const holdsIt = (one: SessionServer): boolean => far !== undefined && one.name === far.place.server && (one.added === far.place.added || one.address === shownAs(far.place));
  const isIts = (name: string, added: string): boolean => far !== undefined && name === far.place.server && (setup.servers?.all() ?? []).some((one) => one.name === name && one.added === added && holdsIt(one));
  const isJoined = ({ name, added }: Pick<SessionServer, 'name' | 'added'>): boolean => isIts(name, added) || (joined.includes(name) && !(Date.parse(added) > joinedAt));
  /** Never before one of them was added, by a clock that was ahead then. */
  const joinsAt = (at: number): number => Math.max(at, ...(setup.servers?.all() ?? []).flatMap(({ name, added }) => (joined.includes(name) ? [Date.parse(added) || 0] : [])));
  const joinedNow = (): readonly string[] => {
    const all = joined.length === 0 && far === undefined ? [] : (setup.servers?.all() ?? []);
    return [...new Set([...all.filter(holdsIt).map(({ name }) => name), ...joined])].filter((name) => all.every((one) => one.name !== name || isJoined(one)));
  };
  if (setup.id === undefined && setup.from === undefined && memberOf === undefined && (setup.joins ?? []).length > 0) {
    joined = [...new Set(setup.joins)];
    joinedAt = joinsAt(Date.parse(write({ kind: 'set', what: 'servers', to: joined, by: 'app' }).at));
  }
  /** Those of the person's there are now. */
  const serversNow = (): readonly SessionServer[] => {
    const its = new Set(setup.leadServers?.joined() ?? joinedNow());
    return its.size === 0 ? [] : (setup.servers?.all() ?? []).filter(({ name }) => its.has(name));
  };
  /** Those its project works with and it does not: told where someone is there to be asked. */
  const serversNear = (): readonly SessionServer[] => (memberOf !== undefined || setup.isWatched?.() === false ? [] : (setup.servers?.all() ?? []).filter(({ name, projects }) => projects?.includes(belongs) === true && !joinedNow().includes(name)));
  /** The others of the person's: only which there are. */
  const serversElse = (): readonly string[] => (memberOf !== undefined || learning !== undefined || far !== undefined || setup.isWatched?.() === false ? [] : (setup.servers?.all() ?? []).filter(({ name, projects }) => projects?.includes(belongs) !== true && !joinedNow().includes(name)).map(({ name }) => name));
  const route = setup.leadServers === undefined ? setup.servers?.wayFor(isJoined) : setup.leadServers.route;
  const way = (): Way | undefined => (serversNow().length === 0 ? undefined : route?.way());
  /** Those worked in now: one that is not there, or that something has taken the place of, waits until it is back. */
  const folders = (): readonly string[] => (memberOf === undefined ? added.filter(isThere) : usable(setup.leadFolders?.() ?? [], ground));
  const { learning } = setup;
  /** While it learns: until the person begins a turn in it. */
  const learns = (): typeof learning => (learning?.theirs?.() === true ? undefined : learning);
  const table = {
    ...(learning === undefined && setup.again?.offline === undefined ? {} : { offline: 'here' as const }),
    ...placesFor({ project, home: setup.home.root, ...(setup.again === undefined ? {} : { outer: setup.again.outer, shut: setup.again.shut }), ...(learning === undefined ? {} : { learns: true as const }), ...(far === undefined ? {} : { far: far.place.root }), ...(copy === undefined ? {} : { alsoWritable: gitsPlaces(copy) }) }),
  };
  /** What is kept of how things were before the turn at work: its snapshot, and what the person changed in the home. Begun with the turn; it never fails. */
  let ready: Promise<unknown> = Promise.resolve();
  const untilReady = async (signal: AbortSignal): Promise<void> => {
    if (signal.aborted) return;
    let stop!: () => void;
    const stopped = new Promise<void>((done) => (stop = done));
    signal.addEventListener('abort', stop, { once: true });
    await Promise.race([Promise.all([ready, setup.leadReady?.(signal)]), stopped]);
    signal.removeEventListener('abort', stop);
  };
  const serversForLock = () => {
    const its = new Set(setup.leadServers?.joined() ?? joinedNow());
    return (setup.servers?.all() ?? []).map(({ name, hosts, port, key, windows }) => ({ name, hosts, ...(port === undefined ? {} : { port }), ...(key === undefined ? {} : { key }), joined: its.has(name), ...(windows === undefined ? {} : { windows }) }));
  };
  const lock = lockOf({
    ready: untilReady,
    get places() {
      const its = folders();
      return its.length === 0 ? table : { ...table, writable: [project, ...its, ...table.writable.slice(1)] };
    },
    confinement,
    mode: () => mode,
    turned: () => turning.signal,
    ask: (question, signal) => awaited(setup.ask?.(question, signal)),
    rules: () => [...homeRules(), ...(setup.leadRules?.() ?? []), ...allowed],
    unread: () => unread,
    ...(setup.servers === undefined
      ? {}
      : {
          servers: {
            all: serversForLock,
            keys: () => setup.servers!.keys(),
            join: (names) => (setup.leadServers === undefined ? setServers([...joinedNow(), ...names]) : setup.leadServers.join(names)),
          },
        }),
    ...(far === undefined ? {} : { on: far.on }),
    get undo() {
      return { project, folders: folders(), lost: (paths: readonly string[]) => lost(paths) };
    },
  });
  const timeZone = setup.timeZone ?? Intl.DateTimeFormat().resolvedOptions().timeZone;
  const env = setup.env === undefined ? {} : { env: setup.env };
  /** The browser's folders: closed to commands, left out of copies, and cleared with all that is within them. */
  const clean = setup.cleanBrowser === undefined ? [] : ['clean'];
  const profile = join(setup.home.root, 'browser', ...clean);
  const profileThere = pagesThere === undefined ? profile : join(pagesThere.profile, ...clean);
  /** Pages no one is shown: what is looked for and read by the way. Those of a project on a server are reached from there. */
  const pagesUnseen = new Browsing({ profile, ...env });
  const pagesUnseenThere = pagesThere === undefined ? pagesUnseen : new Browsing({ profile: profileThere, through: pagesThere.through, ...env });
  // The library: hands that live in sccode, called from code through the sccode command (`hands/library.ts`).
  const libraryHands: Hand[] = [
    webFetchHand({ files: folder.files, lock, browsing: pagesUnseenThere, ...(pagesThere === undefined ? {} : { fetch: pagesThere.fetch }) }),
    ...scheduleHands({ home: setup.home, project: belongs, lock, now, ...(setup.timeZone === undefined ? {} : { timeZone: setup.timeZone }) }),
    // A goal is the person's, on the session they work with: a member's turns are part of its lead's.
    // The person asks the session they work with what sccode can do, not a member.
    ...(memberOf === undefined ? [aboutHand({ home: setup.home, mode: () => mode }), accountHand({ home: setup.home, project: belongs, now, zone: timeZone })] : []),
    ...(memberOf !== undefined
      ? []
      : goalHands({
          lock,
          project,
          // One of the person's that is to follow the model does not know of yet.
          current: () => (goalSoon?.asked === true ? (goalSoon.held === true ? undefined : goalSoon) : goal?.state === 'active' ? goal : undefined),
          set: (text, budget, check) => {
            nextGoal({ text, budget, asked: true, ...(check === undefined ? {} : { check }) });
          },
          // A command like any other: the same lock, a step of its own under the call that asked for it.
          check: async (of, ctx) => {
            if (checking !== undefined && sameGoal(checking.of, of)) return outerOf(checking.call);
            const mine = { of, call: ctx.call };
            checking = mine;
            try {
              const result = await handler.call(ctx.call, 'shell', { command: of.check, timeout: setup.checkSeconds ?? CHECK_SECONDS }, () => undefined, { hand: checked(line), signal: ctx.signal });
              const came = typeof result === 'string' ? { how: 'not-run' as const, text: result } : { how: checkCame(result), text: textIn(result) };
              keepChecked(of, came.how);
              return came;
            } finally {
              if (checking === mine) checking = undefined;
            }
          },
          // The command it was said in may have gone to the background, and its turn have ended: then no turn's end is to write it.
          verdict: (of, state, why) => {
            if (!wordHolds(of)) return undefined;
            if (running === undefined) {
              endGoal(state, why);
              return 'now';
            }
            verdict = { of, state, why };
            return 'later';
          },
        })),
  ];
  let library: Library | undefined;
  const shellPath = setup.shell ?? defaultShell();
  /** Each call's own stop, for the person (`steps.ts`). */
  const steps = openSteps((call) => shell.background(call) || crew?.background(call) === true, (call) => shell.letGo(call) ?? python.letGo(call) ?? crew?.letGo(call), setup.letGoMs);
  const front: Front = { ms: setup.frontMs ?? FRONT_MS, over: () => steps.timeUp() };
  const onIts = far === undefined ? undefined : { machine: far.machine, folder: far.folder };
  const shell = shellHand({ lock, project, files: folder.files, ...env, shell: shellPath, ...(onIts === undefined ? {} : { far: onIts }), library: () => library, front, ...(setup.defaultTimeout === undefined ? {} : { defaultTimeout: setup.defaultTimeout }) });
  libraryHands.push(...jobHands(shell.jobs));
  /** The commands the person runs themselves. */
  const ownRuns = openOwnRuns({ project, files: folder.files, shell: shellPath, ...env, ...(onIts === undefined ? {} : { far: onIts }), way, lines: () => writer.lines(), write: (fact) => void write(fact), owed: (fact) => (owed.push({ ...fact, at: now().toISOString() }), missing(refused)), heard: (id, text) => emit({ kind: 'live', event: { kind: 'progress', call: id, text } }) });
  // The browser (this computer's Chrome): pages of this session's own, its profile in the home so sign-ins stay. A
  // member's pages are among its lead's, where the person sees them.
  const browser = browserHands({
    lock,
    files: folder.files,
    profile: profileThere,
    ...(pagesThere === undefined ? {} : { through: pagesThere.through }),
    window: setup.face === 'window',
    ...(setup.env === undefined ? {} : { env: setup.env }),
    ...(memberOf === undefined ? {} : { name: memberOf.name }),
    ...(setup.browsing === undefined ? {} : { browsing: setup.browsing }),
    ...(setup.person === undefined ? {} : { person: setup.person }),
    still,
    // The person gave the pages back: news, or a turn of its own when it was turned away meanwhile and has ended.
    tell(told, wake) {
      if (!closing) tell(told, wake && memberOf === undefined);
    },
  });
  libraryHands.push(...browser.hands);
  // Looked for in the same browser, on pages apart from the session's.
  libraryHands.push(webSearchHand({ lock, files: folder.files, profile, browsing: pagesUnseen, ...(setup.hostedSearch === undefined ? {} : { hosted: setup.hostedSearch }), ...env }).hand);
  // Terminals (`hands/terminal/`): this session's own, and the person's to read. A member reads them, and opens none.
  const terminals = setup.terminals ?? new Terminals();
  // One opened before a server is joined goes there as well once it is.
  libraryHands.push(...terminalHands({ lock, terminals, project, session: id, shell: shellPath, ...env, ...(far === undefined ? {} : { far: { machine: far.machine, folder: far.folder } }), way: () => route?.way(), place: join(setup.home.root, 'run', 'shell'), ...(memberOf === undefined ? {} : { reads: true }) }));
  const python = pythonHand({ lock, project, files: folder.files, ...env, library: () => library, background: { front, jobs: shell.jobs } });
  /** What the model was told of by its path on this computer: what sccode keeps, and what the person handed over. */
  const isHere = (path: string): boolean => holderOf(path, [setup.home.root, real(setup.home.root), ...(setup.user === undefined ? [] : [join(setup.user, '.agents')])]) !== undefined || writer.lines().some((line) => line.kind === 'said' && line.who === 'person' && (line.parts ?? []).some((part) => part.type === 'file' && part.path === path));
  const disk = ((here) => (far === undefined ? here : far.disk(here, isHere)))(ownDisk({ lock, project }));
  if (far !== undefined) libraryHands.push(...carryingHands({ lock, on: far.place.server, disk, own: ownDisk({ lock, project }), files: folder.files, still: spared }));
  const { read: readHand, write: writeHand, edit, forget: forgetFiles } = fileHands({ lock, project, disk, files: folder.files, shown: (text) => inFront(text) });
  const ask: Hand = {
    name: 'ask',
    description: 'Ask the person one question and wait for the answer; questions asked in one step are put to them together. Says so when no one can answer.',
    parameters: {
      type: 'object',
      properties: {
        question: { type: 'string', description: 'The question, as the person will read it.' },
        options: { type: 'array', items: { type: 'string' }, maxItems: 6, description: 'Up to six short answers to choose from; the person may also write their own.' },
        multiple: { type: 'boolean', description: 'Several of them may be chosen.' },
      },
      required: ['question'],
      additionalProperties: false,
    },
    concurrent: true,
    async run(raw, ctx): Promise<HandResult> {
      const { question, options, multiple } = raw as { question?: unknown; options?: unknown; multiple?: unknown };
      if (typeof question !== 'string' || question.trim() === '') return { ok: false, text: 'Give the question.' };
      if (options !== undefined && (!Array.isArray(options) || options.length > 6 || options.some((one) => typeof one !== 'string' || one.trim() === '' || one.length > 80))) {
        return { ok: false, text: 'Options are up to six short answers (each 1 to 80 characters), or none.' };
      }
      const offered = [...new Set((options ?? []) as readonly string[])];
      const answer = await awaited(setup.answer?.(question, ctx.signal, offered.length === 0 ? {} : { options: offered, ...(multiple === true ? { multiple } : {}) }));
      if (ctx.signal.aborted) return { ok: false, text: 'Not answered: stopped.' };
      if (answer === undefined) return { ok: false, text: ASK_NO_ONE };
      const text = answer === null || typeof answer === 'string' ? answer : answersSaid({ chosen: offered.filter((one) => answer.chosen.includes(one)), words: answer.words.trim() });
      return { ok: true, text: text === null || text === '' ? ASK_SKIPPED : text };
    },
  };
  const environment = async (): Promise<Environment> => setup.env ?? (await personsEnvironment());
  if (setup.draws !== undefined) libraryHands.push(pictureHand({ draws: setup.draws, lock, disk, files: folder.files, environment, still: spared }));
  const keeper = setup.history ?? openHistory(setup.home, environment);
  let apart = false;
  const history: History =
    learning === undefined
      ? keeper
      : {
          ...keeper,
          // What there was before a page was asked for is what is put back: the first change after that does not go on with it.
          async keep(message, goesOn) {
            const { opened } = learning.pages;
            const change = await keeper.keep(message, goesOn === true && (!opened || apart));
            apart ||= opened && change !== undefined;
            return change;
          },
        };
  const today = (): string => new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(now());
  const shut = (): string | undefined => (learns()?.pages.opened === true ? "a page was asked for in this session. What is made after that waits for the person's yes, which a skill can and a note cannot." : undefined);
  const remember = rememberHand({ shut, home: setup.home, project, session: id, lines: () => writer.lines(), today, history, places: lock.places, ...(far === undefined ? {} : { disk }), ready: untilReady });
  if (memberOf === undefined) libraryHands.push(dropHand({ shut, home: setup.home, project, history, now, lock, ready: untilReady }));
  // It opens nothing until it is asked (`home/store/search.ts`).
  const search = setup.search ?? openSearch(setup.home, { now: clock });
  const recall = recallHand({ home: setup.home, project: belongs, session: id, lines: () => writer.lines(), search, ...(setup.meant === undefined ? {} : { meant: setup.meant }) });
  const seed = seedHand({ home: setup.home, history, now, session: id, lines: () => writer.lines(), lock });

  /** The model in use, and its window: the person may change them between questions. */
  let model: Model = setup.model;
  let window = setup.window ?? DEFAULT_WINDOW;
  /**
   * Another, chosen while a turn runs: the question at work, its answer and what it cost are the one's it was asked of,
   * and the next question goes to this one.
   */
  let following: { readonly model: Model; readonly window: number; readonly speaking: string | undefined } | undefined;
  const limits = setup.limits ?? openLimits();
  /** The window to go by: the model's, or what its service was found to take. */
  const windowNow = (): number => limits.of(speaking, window);
  /** One the person chose that waits for a handoff to be written by the one at work. */
  let wanted: { readonly model: Model; readonly label: string; readonly window: number; readonly done: (change: ModelChange) => void } | undefined;
  /** Said again after a `set model` it outlasts. */
  const waitsOn = (): void => {
    if (wanted !== undefined) set('model-next', wanted.label);
  };
  /** The turn at work is there only for the handoff it needs. */
  let changing = false;
  /** The one no handoff could be written for, by its name in the record. */
  let notReached: string | undefined;
  /** The one at work has never counted this conversation, which is too long for it. */
  let tooLong = false;
  /** Whom the next question goes to. */
  const next = (): NonNullable<typeof following> => following ?? { model, window, speaking };
  const takeUp = (): void => {
    if (following === undefined) return;
    ({ model, window, speaking } = following);
    unseen = new Set();
    relieved = undefined;
    following = undefined;
    askAnew();
  };
  /** Ends the wait before the model is asked again, while it waits. */
  let askNow: (() => void) | undefined;
  /** Asks the model; a wait before it is asked again can be ended by the person meanwhile. */
  const askNamed = async (named: Model, request: Request, signal: AbortSignal, live: (event: ModelLive) => void): Promise<Answer | Failure> => {
    await sure();
    if (signal.aborted) return { said: [], calls: [], cost: {}, finish: 'stopped' };
    try {
      return await named.ask(request, signal, (event) => {
        if (event.kind !== 'retry') askNow = undefined;
        live(event);
      }, (now) => (askNow = now));
    } finally {
      askNow = undefined;
    }
  };
  /** The session's own model, while another stands in for it: taken up again as the next turn begins. */
  let relieved: { readonly model: Model; readonly window: number; readonly speaking: string | undefined; readonly unseen: Set<string> } | undefined;
  /** What the record's next `model` line says besides: why another answered, or why none did. */
  let answering: Pick<StoodIn, 'why' | 'error'> | undefined;
  let notAsked: ModelFact['noStandIn'];
  const whoAnswered = (fact: ModelFact): ModelFact => {
    const said: ModelFact = { ...fact, ...(relieved !== undefined ? { standIn: { by: speaking ?? '', of: relieved.speaking ?? '', ...answering } } : speaking === undefined ? {} : { asked: speaking }), ...(notAsked === undefined ? {} : { noStandIn: notAsked }) };
    answering = undefined;
    notAsked = undefined;
    return said;
  };
  const ownAgain = (): void => {
    if (relieved === undefined) return;
    ({ model, window, speaking, unseen } = relieved);
    relieved = undefined;
  };
  /**
   * Asks the model. One that keeps failing (`standin.ts`) is left for the one the person named, with the same question,
   * until the turn ends; not when the conversation does not fit that one's window, which the record says (`noStandIn`),
   * nor when that one is out of reach as well: the network is away then, and it is the session's own that is waited for.
   * `messages`: the conversation as the one answering by then is to see it. `beside`: what the record says of a
   * question that is not the work's own.
   */
  const askModel = async (request: Request, signal: AbortSignal, live: (event: ModelLive) => void, messages = messagesNow, beside: { readonly handoff?: true } = {}): Promise<Answer | Failure> => {
    const other = relieved === undefined ? setup.standIn?.() : undefined;
    if (other === undefined || other.label === speaking) {
      const outcome = await askNamed(model, request, signal, live);
      return relieved === undefined || !('failure' in outcome) ? outcome : { ...outcome, message: `${speaking ?? ''}: ${outcome.message}` };
    }
    const size = limits.of(other.label, other.window ?? DEFAULT_WINDOW);
    const used = estimate();
    const fits = used < size * FITS;
    const enough = new AbortController();
    const outlasted = patience();
    let given: Failure | undefined;
    const outcome = await askNamed(model, request, AbortSignal.any([signal, enough.signal]), (event) => {
      if (!fits || event.kind !== 'retry' || !outlasted(event)) return live(event);
      given = { failure: 'other', message: event.reason, transient: true, ...(event.why === undefined ? {} : { kind: event.why }) };
      enough.abort();
    });
    if (signal.aborted) return outcome;
    const failed = given !== undefined ? { ...given, ...(outcome.cost === undefined ? {} : { cost: outcome.cost }) } : 'failure' in outcome && turnsTo(outcome) ? outcome : undefined;
    if (failed === undefined) return outcome;
    const tooLong = (): Failure => {
      notAsked = { by: other.label, used, window: size };
      return failed;
    };
    if (!fits) return tooLong();
    // What it had begun to write is not kept: the next to answer starts anew.
    live({ kind: 'retry', attempt: 1, inMs: 0, reason: failed.message, ...(failed.kind === undefined ? {} : { why: failed.kind }) });
    write({ kind: 'model', ...failed.cost, finish: failed.failure, ...beside });
    relieved = { model, window, speaking, unseen };
    [model, window, speaking, unseen] = [other.model, size, other.label, new Set()];
    answering = { error: failed.message, ...(failed.kind === undefined ? {} : { why: failed.kind }) };
    const neither = new AbortController();
    const outOfReach = patience();
    // Not with what the other's service counted, nor how hard that one was to think: this one counts by its own measure.
    const { tokens: _tokens, thought: _thought, ...anew } = request;
    const its = await askNamed(model, { ...anew, messages: messages() }, AbortSignal.any([signal, neither.signal]), (event) => {
      if (failed.transient !== true || event.kind !== 'retry' || event.since === undefined || !outOfReach(event)) return live(event);
      neither.abort();
    });
    if (neither.signal.aborted && !signal.aborted) {
      write({ kind: 'model', ...its.cost, finish: 'other', ...beside });
      ownAgain();
      return askNamed(model, request, signal, live);
    }
    if (!('failure' in its) || signal.aborted) return its;
    if (its.failure === 'full') {
      // Counted differently there, it does not fit after all: not a reason to set anything aside for the session's own.
      write({ kind: 'model', ...its.cost, finish: its.failure, ...beside });
      limits.refused(other.label, size, sizeOf(its, used), its.message);
      ownAgain();
      return tooLong();
    }
    const { transient: _transient, ...first } = failed;
    return { ...first, ...(failed.transient === true || its.transient === true ? { transient: true as const } : {}), ...(its.cost === undefined ? {} : { cost: its.cost }), message: `${failed.message}; ${other.label}: ${its.message}` };
  };
  /** How many tokens a question was that did not fit, thought to be so many: as its service counted them where it did, for it counts by its own measure. */
  const sizeOf = ({ cost }: Failure, thought: number): number => Math.min(thought, tokensOf(cost ?? {}) || thought);
  /** The whole conversation was refused as too long: what its service takes is known from here on. */
  const tookLess = (outcome: Answer | Failure): void => {
    if ('failure' in outcome && outcome.failure === 'full') limits.refused(speaking, window, sizeOf(outcome, estimate()), outcome.message);
  };
  /** The person asked for the working memory to be set aside while a turn ran: done before its next question. */
  let roomAsked = false;
  let roomWords: string | undefined;
  /** Words for after the turn at work. */
  const later = openLater(join(folder.dir, 'later.json'), () => emit({ kind: 'later' }));
  /** What it started that is at work now, beside its turns: with the calls that began it set aside, a handoff alone would have to say so. */
  const besideNow = (): string | undefined => {
    const jobs = shell.jobs.list().filter((job) => job.ended === undefined && stands(job.id)).map((job) => `- background command ${job.id}: ${commandLineOf(job.command)} (output: ${job.output})`);
    const members = (crew?.sessions() ?? []).filter((one) => one.running).map((one) => `- member ${nameOf(one.lines()[0]) ?? one.id}`);
    const open = terminals.list(project).map((one) => one.view()).filter((view) => view.session === id && view.by === 'agent').map((view) => `- terminal ${String(view.n)}: ${view.name}`);
    const all = [...jobs, ...members, ...open];
    return all.length === 0 ? undefined : `Started by you and still there:\n${all.join('\n')}`;
  };
  /** After memory was set aside: what the person said, and what the turn is about, from the record (`handoff.ts`). */
  const carryOver = (): void => {
    const forgot = writer.lines().findLast((line) => line.kind === 'forgot');
    const parts = [carried(writer.lines(), forgot?.kind === 'forgot' ? forgot.keep_from : 0, windowNow()), besideNow()].filter((part) => part !== undefined);
    if (parts.length > 0) write({ kind: 'said', who: 'app', text: parts.join('\n\n') });
  };
  /** Aborted as the session closes: what was asked beside its turns is not waited for. */
  const ended = new AbortController();
  /** Found and not told yet, and the sessions told of. */
  let found: readonly Earlier[] = [];
  const toldOf = new Set<string>();
  /** The words looked back for; none once they are undone. */
  let lookedFor: string | undefined;
  /**
   * The earlier sessions these first words go on from (`earlier.ts`, `meant.ts`), told before the first question when
   * found by then. Only a session the person begins afresh looks: a member has its task, a fork or an import the
   * conversation it carries.
   */
  const lookBack = async (text: string): Promise<void> => {
    if (memberOf !== undefined || head?.kind !== 'session' || head.from !== null || readdirSync(setup.home.sessions).length < 2) return;
    lookedFor = text;
    const where = { project: [belongs, ...formerly(setup.home, belongs)], session: id };
    /** What was meant stands before what only shares the words. */
    const bring = (more: readonly Earlier[]): void => {
      if (lookedFor !== text) return;
      const all = new Map([...more, ...found].map((one) => [one.session, one]));
      found = [...all.values()].filter((one) => !toldOf.has(one.session)).slice(0, MOST_EARLIER);
    };
    // What other programs of this home wrote is read first. The first question does not wait long for it: a home not
    // read through by then is asked as far as it is, and again once it is, for the question after.
    const read = search.refresh();
    const late = await Promise.race([read.then(() => false), new Promise<boolean>((done) => setTimeout(() => done(true), lookBackMs).unref())]);
    bring(earlier(search, text, where));
    // Nor does it wait for a model: what that finds comes before a later question, of this turn or the next.
    void quietly(
      read.then(async () => {
        if (late) bring(earlier(search, text, where));
        if (setup.meant !== undefined && lookedFor === text) bring(await setup.meant(search, text, where, ended.signal));
      }),
    );
  };
  /** This session's members; a member gives no tasks itself. */
  const crew: Crew | undefined =
    memberOf !== undefined
      ? undefined
      : openCrew({
          home: setup.home,
          id,
          project,
          folders,
          ...(far === undefined
            ? {}
            : {
                far: async (asked) => {
                  try {
                    const path = await disk.at(asked);
                    if (holderOf(path, [project]) === undefined) return `${disk.named(path)} is not inside this project (${far.folder}).`;
                    const found = await disk.entries(path);
                    return found === undefined || found === 'file' ? `there is no folder ${disk.named(path)}.` : { path };
                  } catch (error) {
                    return `${far.place.server} cannot be reached: ${farWhy(error)}.`;
                  }
                },
              }),
          lines: () => writer.lines(),
          now,
          models: () => setup.modelChoices?.list() ?? [],
          open(opening) {
            // One of the models set up, or the one in use now, which may not be the one the session began with.
            const now = next();
            let given: { model: Model; window: number; label?: string } = { model: now.model, window: now.window, ...(now.speaking === undefined ? {} : { label: now.speaking }) };
            if (opening.model !== undefined) {
              const made = setup.modelChoices!.make(opening.model);
              given = { model: made.model, window: made.window ?? DEFAULT_WINDOW, label: made.label.replace(/ thinking=\S+$/, '') };
            }
            const { id: _id, member: _member, snapshots: _snapshots, from: _from, purse: _purse, modelName: _modelName, folders: _folders, joins: _joins, ...rest } = setup;
            // Under this session's mode as it is now (and as the person changes it, below), and spending from this
            // session's purse: members working at the same time share it.
            return openSession({
              ...rest,
              ...(opening.id === undefined ? {} : { id: opening.id }),
              ...(opening.from === undefined ? {} : { from: opening.from }),
              leadRules: () => [...(setup.leadRules?.() ?? []), ...allowed],
              leadFolders: folders,
              leadServers: { joined: joinedNow, join: (names) => setServers([...joinedNow(), ...names]), route },
              leadReady: untilReady,
              leadHolds: () => crew?.hold(opening.member.name) ?? ((): void => undefined),
              project: opening.project,
              model: given.model,
              window: given.window,
              ...(given.label === undefined ? {} : { modelName: given.label }),
              mode,
              member: opening.member,
              ...(setup.ask === undefined ? {} : { ask: (question, signal) => still(setup.ask!({ ...question, member: opening.member.name }, signal)) }),
              ...(setup.answer === undefined ? {} : { answer: (question, signal, more) => still(setup.answer!(question, signal, { ...more, member: opening.member.name })) }),
              ...(setup.person === undefined ? {} : { person: (page, signal) => still(setup.person!(page, signal, opening.member.name)) }),
              snapshots: false,
              lost,
              history,
              search,
              browsing: browser.browsing,
              purse: () => canSpend(),
              terminals,
            });
          },
          label: (name) => (name === undefined ? next().speaking : `${name} (${setup.modelChoices?.list().find((one) => one.name === name)?.model ?? name})`),
          front,
          tell: (told, wake, call) => tell(told, wake && mayBegin(), call),
          heard: (member, event) => emit({ kind: 'member', member, event }),
        });
  /**
   * A picture taken inside a command (`sccode call browser.screenshot`) comes with the command's output where the
   * output names it: what was printed is what is to be seen. One that a script kept to itself stays its own, and
   * beyond the first few of many each is seen by reading the file it names.
   */
  const pictures = new Map<string, Extract<Part, { type: 'image' }>[]>();
  /** The machines it was told of that are none of the person's servers. */
  const unlisted = new Set<string>();
  /**
   * A result, with word of a machine the command signs in to that is not among the person's servers: what sccode has for
   * one is not known by a command that goes there by itself. Said once for each, and not of a command that was not run.
   */
  const withUnlisted = (command: unknown, result: HandResult): HandResult => {
    if (!addsServers || typeof command !== 'string' || result.parts !== undefined || (!result.ok && /^Not (?:run|started|opened|typed)\b/.test(result.text ?? ''))) return result;
    const its = othersIn(command, serversForLock(), { dialect: dialectOf(shellPath) }).filter((one) => !unlisted.has(one));
    if (its.length === 0) return result;
    for (const one of its) unlisted.add(one);
    return { ...result, text: `${(result.text ?? '').trimEnd()}\n\n${unlistedNews(its)}`.trimStart() };
  };
  const line: Hand = {
    ...shell,
    async run(args, ctx) {
      const result = withUnlisted((args as { readonly command?: unknown }).command, await shell.run(args, ctx));
      const taken = pictures.get(ctx.call) ?? [];
      pictures.delete(ctx.call);
      const { text = '', ...rest } = result;
      const named = [...new Map(taken.map((part) => [part.path, part])).values()].filter((part) => text.includes(join(folder.dir, part.path))).slice(0, PICTURES_WITH);
      return named.length === 0 || result.parts !== undefined ? result : { ...rest, parts: [{ type: 'text', text }, ...named] };
    },
  };
  const hands: readonly Hand[] = crew !== undefined ? [line, python, readHand, writeHand, edit, ask, todoHand, remember, recall, seed, crew.hand] : [line, python, readHand, writeHand, edit, ask, remember, recall];

  /** A call's arguments as the hand takes them, or what is wrong with them: nothing given is passed over in silence. */
  const checked = (hand: Hand): Hand => ({
    ...hand,
    async run(raw, ctx) {
      const args = fitted(hand, raw);
      const wrong = badArguments(hand, args, true);
      if (wrong !== undefined) return { ok: false, text: `Not run: ${wrong}.` };
      const unsure = DECIDES_FIRST.has(hand.name) ? undefined : await sure().then(() => undefined, notRun);
      if (unsure !== undefined) return { ok: false, text: unsure };
      return ctx.signal.aborted ? { ok: false, text: 'Not run: stopped.' } : writing(hand, args, ctx);
    },
  });
  const notRun = (error: unknown): string => `Not run: ${messageOf(error)}`;
  /**
   * What a call writes in the home's skills is kept as it ends, as the turn's own: whose a version is, is known then, and
   * what was there before is never gone without a trace. A call that names no skills is looked at only in a session that
   * learns, and what is found then is not said to be its own.
   */
  const writingSkills = new Set<string>();
  const inWriting = (call: string): boolean => [...writingSkills].some((one) => call.startsWith(`${one}.`));
  const writing = async (hand: Hand, args: unknown, ctx: HandContext): Promise<HandResult> => {
    const turn = /^c(\d+)\./.exec(ctx.call)?.[1];
    if (!WRITES.has(hand.name) || turn === undefined) return hand.run(args, ctx);
    const named = JSON.stringify(args).includes(basename(setup.home.skills));
    if (!named && learns() === undefined) return hand.run(args, ctx);
    const found = `changes found during turn ${turn} of session ${id}`;
    await quietly(history.keep(found));
    // What others changed since its last call is told apart from what this one writes.
    await quietly(Promise.resolve(learns()?.wrote?.()));
    if (named) writingSkills.add(ctx.call);
    try {
      return await hand.run(args, ctx);
    } finally {
      writingSkills.delete(ctx.call);
      await quietly(history.keep(named ? writtenIn(turn, id) : found, named).then((change) => (change === undefined ? undefined : noticeSkills(setup.home, history, now))));
      // Another keeper may have come first: what was written is there all the same.
      await quietly(Promise.resolve(learns()?.wrote?.()));
    }
  };
  const stoppable = hands.map((hand) => steps.under(checked(hand)));

  if (crew !== undefined) libraryHands.push(...crew.library);
  /** Earlier tasks done again to try a skill; not by a member, nor in a run of one. */
  const redo =
    memberOf !== undefined || setup.again !== undefined
      ? undefined
      : openRedo({
          home: setup.home,
          session: id,
          project,
          lock,
          now,
          run: repositories({ env: environment }).run,
          ...(setup.user === undefined ? {} : { person: setup.user }),
          model: next,
          canSpend: () => canSpend(),
          ...(learning === undefined ? {} : { unasked: true as const }),
          open({ home, by, project, outer, shut, again }) {
            const { app, limits, places, modelChoices, face, shell, env, timeZone, user, defaultTimeout, letGoMs, frontMs } = setup;
            const same = Object.fromEntries(Object.entries({ app, limits, places, modelChoices, face, shell, env, timeZone, user, defaultTimeout, letGoMs, frontMs }).filter(([, value]) => value !== undefined));
            // No one to ask, no snapshots: in the copy nothing deleted is a loss.
            return openSession({ ...same, home, project, again: { of: again, outer, shut, ...(learning === undefined ? {} : { offline: true as const }) }, model: by.model, window: by.window, ...(by.speaking === undefined ? {} : { modelName: by.speaking }), confinement, now: clock, mode: 'ask', snapshots: false, lost: async () => [], purse: () => canSpend() });
          },
        });
  if (redo !== undefined) libraryHands.push(redo.hand);

  // The folders a service's settings open to it are opened as any folder is: the home's walls stand.
  const confineService = (argv: readonly string[], writes: readonly string[]): string[] => lock.confinement.wrap(argv, mode === 'read-only' ? readOnly(lock.places) : openedTo(lock.places, writes));
  // Outside services, the person's and the project's (`services.ts`): each started when code first asks for it.
  const services = openServices({
    home: setup.home,
    project,
    folders: () => foldersTo(project),
    files: folder.files,
    lock,
    confine: confineService,
    now,
    ...env,
    ...(setup.serviceWaitMs === undefined ? {} : { waitMs: setup.serviceWaitMs }),
    changed: (service) => emit({ kind: 'service', service }),
  });
  /** None for one that learns, its members and a run it has an earlier task done again in, whether pages are open to it or not: a service is reached with the person's sign-in, and what it says is on no page they could be shown. */
  const served = learning === undefined && setup.again?.offline !== true;
  const UNSERVED = 'this session reaches no outside service';
  if (setup.book !== undefined) libraryHands.push(...skillHands({ home: setup.home, book: setup.book, project, session: id, lock, history, now, writes: inWriting }));
  /** Adding a server is between the person and the session they work with; one whose project lies on a server reaches others from there. */
  const addsServers = memberOf === undefined && learning === undefined && setup.again === undefined && far === undefined && setup.servers !== undefined;
  if (addsServers) libraryHands.push(...serverHands({ servers: setup.servers!, lock, joined: joinedNow, join: (name) => setServers([...joinedNow(), name]), ask: (what, signal) => awaited(setup.signsIn?.(what, signal)) }));
  if (setup.connections !== undefined) libraryHands.push(...serviceHands({ connections: setup.connections, project, lock, confine: confineService, again: (name) => services.again(name) }));
  /**
   * The model's own hands, called from code too: the same lock, the same record, without filling its context (a script
   * gives twenty tasks to members and gathers the answers). Not shell and python (code is what runs them), nor
   * seed (it changes the model itself).
   */
  // Of what was put together above, what a session that learns has not.
  if (learning !== undefined) {
    const { web, pages } = learning;
    /** What of the person's stands in what a call would send out, each kind in words. */
    const holdsTheirs = (name: string, args: unknown): string[] => {
      const text = ((args ?? {}) as Readonly<Record<string, unknown>>)[SENT[name] ?? ''];
      if (typeof text !== 'string') return [];
      let keys: string[] = [];
      try {
        keys = Object.values(homeModels(setup.home).models).flatMap(({ key }) => key ?? []);
      } catch {
        // Settings that cannot be read name no key; one is still told by its form.
      }
      return privateIn(text, { folders: [setup.project, project, ...(copy === undefined ? [] : [copy.of]), setup.user ?? homedir(), setup.home.root], keys });
    };
    const left = libraryHands.flatMap((hand): Hand[] => {
      if (!/^(?:web|browser)\./.test(hand.name)) return hand.name.startsWith('service.') ? [] : [hand];
      if (!web) return [];
      const run: Hand['run'] = async (raw, ctx) => {
        const theirs = learns() === undefined ? [] : holdsTheirs(hand.name, raw);
        if (theirs.length > 0) return { ok: false, text: `Not sent: it holds ${theirs.join(' and ')}. From a session that learns no path of the project or of a person's folder, email address, key or sign-in link goes to the web.` };
        if (!pages.opened) {
          // All there is until now is from before a page: what the call this one runs in wrote so far too.
          const turn = /^c(\d+)\./.exec(ctx.call)?.[1] ?? '0';
          const own = inWriting(ctx.call);
          await quietly(history.keep(own ? writtenIn(turn, id) : `changes found during turn ${turn} of session ${id}`, own));
          await quietly(Promise.resolve(learns()?.wrote?.()));
          pages.opened = true;
        }
        return hand.run(raw, ctx);
      };
      return [{ ...hand, run }];
    });
    libraryHands.splice(0, libraryHands.length, ...left);
  } else if (setup.again?.offline === true) libraryHands.splice(0, libraryHands.length, ...libraryHands.filter(({ name }) => !/^(?:web|browser)\./.test(name)));
  const fromCode = (): readonly Hand[] => hands.filter((hand) => !NOT_FROM_CODE.has(hand.name));
  const ownLibrary = (): readonly Hand[] => [...libraryHands, ...fromCode()];
  /**
   * A nested call's result as the record holds it: a long one by its beginning and its end, whole in `files/`;
   * without what is only for the script (`data`). The script is given all of it.
   */
  const recorded = (result: HandResult): Omit<HandResult, 'parts'> & { readonly parts?: Part[] } => {
    const { parts, data: _data, ...rest } = result as HandResult & { readonly data?: unknown };
    let file: string | undefined;
    const short = (text: string): string => {
      if (text.length <= KEEP_HEAD + KEEP_TAIL) return text;
      const kept = keep(folder.files, text, '.txt');
      file = kept.path;
      return `${text.slice(0, KEEP_HEAD)}\n\n[… ${String(text.length - KEEP_HEAD - KEEP_TAIL)} characters in between; the whole is in ${kept.absolute} …]\n\n${text.slice(-KEEP_TAIL)}`;
    };
    const text = rest.text === undefined ? {} : { text: short(rest.text) };
    const shown = parts === undefined ? {} : { parts: parts.map((part) => (part.type === 'text' ? { ...part, text: short(part.text) } : part)) };
    return { ...rest, ...text, ...shown, ...(file === undefined ? {} : { file }) };
  };

  /** The result as the script is given it: a file it names (a picture of a page) by its whole path, which read and any program find. */
  const forScript = (result: HandResult): HandResult =>
    result.parts === undefined ? result : { ...result, parts: result.parts.map((part) => ('path' in part && part.path.startsWith('files/') ? { ...part, path: join(folder.dir, part.path) } : part)) };

  /** The model's own calls that were given what else a kind of thing can do: a script's second page does not bring it again. */
  const rested = new Set<string>();
  /**
   * The first page or terminal a script is given comes with all that can be done with one (`doors.ts`), unless that
   * stands in front of the model already: a script that did not print it gets it again, and so does the model after
   * its working memory was set aside. It is no part of what the entry said, so the record of the call is without it.
   */
  const withRest = (parent: string, name: string, result: HandResult): HandResult => {
    if (result.text === undefined) return result;
    const rest = within(name, libraryHands.map(declaration));
    const key = `${outerOf(parent)} ${String(kindOf(name))}`;
    if (rest === undefined || rested.has(key) || inFront(rest)) return result;
    rested.add(key);
    return { ...result, text: `${result.text.trimEnd()}\n\n${rest}` };
  };

  /** Calls a script made from inside a call: numbered under it, gated, recorded, never part of the model's context. */
  const nested = new Map<string, number>();
  /** Library calls running now, by id: each ends at the latest with the call it runs inside, or with the command that call left in the background. */
  const inside = new Map<string, { readonly stop: AbortController; readonly end: () => void; readonly started: number }>();
  /** Set off when the person stops the session, goes back, or it closes: whatever the library does ends, in the background too. */
  let halted = new AbortController();
  const haltInside = (): void => {
    halted.abort();
    halted = new AbortController();
  };
  /** Whether the command this call ran is at work in the background. */
  function goesOn(call: string): boolean {
    return shell.jobs.list().some((job) => job.id === call && job.ended === undefined);
  }
  const loose = (call: string): boolean => shell.jobs.list().some((job) => job.ended === undefined && call.startsWith(`${job.id}.`));
  /** Ends the library calls still running inside `call` (when undefined every one, but for those inside a command in the background), deepest first, each with a result to be written (`results`). */
  function endInside(call: string | undefined, all = false): void {
    const ending = [...inside.keys()].filter((one) => all || (call === undefined ? !loose(one) : one.startsWith(`${call}.`))).sort((a, b) => b.split('.').length - a.split('.').length);
    for (const one of ending) {
      const entry = inside.get(one);
      if (entry === undefined) continue;
      inside.delete(one);
      entry.stop.abort();
      entry.end();
      results.push({ kind: 'result', at: now().toISOString(), call: one, ok: false, text: ENDED_INSIDE, ms: Date.now() - entry.started });
    }
  }
  /** What one of them came to. The command that called it has it whether or not the record does: there it waits for the next that can be written (`results`). */
  const noted = (result: Draft): void => {
    try {
      write(result);
    } catch {
      // Refused again with the command's own result, the turn ends there.
    }
  };
  /** What code reaches. `own`: a call of the program's, to a hand code does not reach, which ends with this signal too. */
  const handler = {
    list: async (which?: string) => [
      ...ownLibrary().map(declaration),
      ...(served ? await services.list(which, halted.signal) : which?.startsWith('mcp') === true ? [{ name: `${which.replace(/[.*]+$/, '')}.*`, description: UNSERVED, parameters: { type: 'object' } }] : []),
    ],
    async call(parent: string, name: string, given: unknown, live: (text: string) => void, own?: { readonly hand: Hand; readonly signal: AbortSignal }): Promise<HandResult | string> {
      const halting = halted.signal;
      const running = (): boolean => {
        const lines = writer.lines();
        if (closing || halting.aborted || !lines.some((line) => line.kind === 'call' && line.id === parent)) return false;
        return lines.some((line) => line.kind === 'result' && line.call === parent) ? goesOn(parent) && stands(parent) : controller !== undefined || inside.has(parent);
      };
      const over = `the call ${parent === '' ? 'this runs inside' : parent} is not running`;
      if (!running()) return over;
      // An outside service is started only when it is the one called: nothing else waits for it.
      const hand = own?.hand ?? (name.startsWith('mcp.') ? (served ? await services.find(name, halting) : `Not called: ${UNSERVED}.`) : ownLibrary().find((entry) => entry.name === name));
      if (typeof hand === 'string') return hand;
      if (hand === undefined) return `there is nothing called ${name}; there is: ${ownLibrary().map((entry) => entry.name).join(', ')}${served ? ', and mcp.<service>.<tool> of the outside services (sccode list mcp)' : ''}`;
      if (!running()) return over;
      const k = (nested.get(parent) ?? 0) + 1;
      nested.set(parent, k);
      const call = `${parent}.${String(k)}`;
      write({ kind: 'call', id: call, tool: name, args: given, parent });
      let gated: Promise<void> | undefined;
      /** The decision could not be written, or not be made sure of: it is not made. */
      let broke = false;
      const breaks = (error: unknown): never => {
        broke = true;
        throw error;
      };
      // Arguments that do not fit are answered with how it is called: a guess costs a step, not a search.
      const args = fitted(declaration(hand), given);
      const wrong = badArguments(declaration(hand), args);
      if (wrong !== undefined) {
        const text = `Not called: ${wrong}.\n\n${usageOf(declaration(hand))}`;
        noted({ kind: 'result', call, ok: false, text, ms: 0 });
        return { ok: false, text };
      }
      const started = Date.now();
      // Stopped with the session; ended, its result written for it, when the call it runs inside ends first.
      const stop = new AbortController();
      const stopWithAll = (): void => stop.abort();
      const stops = own === undefined ? [halting] : [halting, own.signal];
      for (const one of stops) one.addEventListener('abort', stopWithAll, { once: true });
      if (own?.signal.aborted === true) stop.abort();
      let end!: () => void;
      const ended = new Promise<HandResult>((done) => (end = () => done({ ok: false, text: ENDED_INSIDE })));
      inside.set(call, { stop, end, started });
      const ran = insideOf.run(parent, async () => {
        if (!DECIDES_FIRST.has(name)) await sure(call).catch(breaks);
        if (stop.signal.aborted) return { ok: false, text: 'Not run: stopped.' };
        return steps.under(hand, true).run(args, {
          signal: stop.signal,
          call,
          gate: (decision) => {
            if (gated !== undefined || !inside.has(call)) return gated;
            gated = Promise.resolve();
            try {
              write({ kind: 'gate', call, ...decision });
            } catch (error) {
              breaks(error);
            }
            if (decision.allow) gated = sure(call).catch(breaks);
            return gated;
          },
          live: (text) => {
            if (!inside.has(call)) return;
            live(text);
            emit({ kind: 'live', event: { kind: 'progress', call, text } });
          },
        });
      }).catch((error: unknown): HandResult => ({ ok: false, text: broke ? notRun(error) : `The tool failed: ${messageOf(error)}` }));
      const result = await Promise.race([ran, ended]);
      for (const one of stops) one.removeEventListener('abort', stopWithAll);
      if (!inside.delete(call)) return result;
      noted({ kind: 'result', call, ...recorded(result), ms: Date.now() - started });
      const shown = result.parts?.flatMap((part) => (part.type === 'image' ? [part] : [])) ?? [];
      if (shown.length > 0 && !goesOn(parent) && writer.lines().some((one) => one.kind === 'call' && one.id === parent && one.tool === 'shell')) pictures.set(parent, [...(pictures.get(parent) ?? []), ...shown]);
      // The script goes on from it; unsure or not, it is what the call came to.
      await sure(call).catch(() => undefined);
      const { command, text } = (args ?? {}) as { readonly command?: unknown; readonly text?: unknown };
      return forScript(withUnlisted(name === 'terminal.open' ? command : name === 'terminal.type' ? text : undefined, withRest(parent, name, result)));
    },
  };
  // The command and its channel live in the home, which no command may write (`hands/library.ts`).
  const opening = openLibrary(handler, { place: join(setup.home.root, 'run'), way }).then(
    (opened) => {
      library = opened;
      return opened;
    },
    () => undefined,
  );

  const snapshots = setup.snapshots === false || far !== undefined ? undefined : (setup.snapshots ?? openSnapshots(join(folder.dir, 'snapshots'), project, { folders, env: environment }));
  let gitRuns_: Run | undefined;
  const gitRuns: Run = (...args) => (gitRuns_ ??= repositories({ env: environment }).run)(...args);
  /** What the turn at work began from: its snapshot, once it is there. */
  const beganFrom = (): { readonly turn: boolean; readonly snapshot?: SnapshotFact } => {
    const now = writer.lines().findLast((line) => line.kind === 'turn-start' || line.kind === 'turn-end');
    const began = writer.lines().findLast((line) => line.kind === 'snapshot' && line.edge === 'start' && (now === undefined || now.kind === 'turn-end' || line.turn === now.n));
    return { turn: now?.kind === 'turn-start', ...(began?.kind === 'snapshot' ? { snapshot: began } : {}) };
  };
  /**
   * What an undo would not bring back: as the snapshots say; without any, all of it. So is what the turn at work has no
   * picture of from its beginning: a folder added since, say, or everything when none could be taken in time. Of that,
   * what the project's own repository holds is not lost, nor what this session wrote itself (`standby.ts`).
   */
  const lost: LostIn = async (paths) => {
    const bare = (some: readonly string[]): Lost[] => some.map((path) => ({ path, why: 'not-kept' }));
    const said = async (): Promise<readonly Lost[]> => {
      if (snapshots === undefined) return (await setup.lost?.(paths)) ?? bare(paths);
      const { turn, snapshot } = beganFrom();
      const pictured = new Set(snapshot !== undefined ? [project, ...(snapshot.also ?? []).map((one) => one.folder)] : turn ? [] : [project]);
      const seen = paths.filter((path) => ((root) => root !== undefined && pictured.has(root))(holderOf(path, [project, ...folders()])));
      return [...(seen.length === 0 ? [] : await snapshots.lost(seen, turn && snapshot !== undefined ? takenIn(snapshot) : undefined)), ...bare(paths.filter((path) => !seen.includes(path)))];
    };
    const found = await said();
    const mine = writtenHere(writer.lines());
    const left = found.filter((one) => one.why !== 'not-kept' || one.own === true || !mine(one.path));
    const asked = left.filter((one) => one.why === 'not-kept' && one.own !== true);
    if (asked.length === 0) return left;
    const byRoot = new Map<string, string[]>();
    for (const { path } of asked) {
      const root = holderOf(path, [project, ...folders()]);
      if (root !== undefined) byRoot.set(root, [...(byRoot.get(root) ?? []), path]);
    }
    const its = await Promise.all([...byRoot].map(async ([root, some]) => (await notCommitted(gitRuns, root, some)) ?? bare(some)));
    return [...left.filter((one) => !asked.includes(one)), ...its.flat(), ...asked.filter(({ path }) => holderOf(path, [project, ...folders()]) === undefined)];
  };
  // A new session's first one now, so git has looked at every file before the first turn: turns then take only what
  // changed. After the session is handed over: starting git holds whoever opened it (tens of milliseconds on a busy
  // computer).
  const early = setImmediate(() => void (writer.lines().some((line) => line.kind === 'snapshot') ? undefined : snapshots?.take()));
  /** `since`: at a turn's end, when it began, in milliseconds. */
  const snapshot = async (turn: number, edge: 'start' | 'end', since?: number): Promise<void> => {
    const taken = await snapshots?.take();
    if (since !== undefined) await quietly(noteMade(turn, since, taken));
    if (taken !== undefined) write({ kind: 'snapshot', turn, edge, ...takenIn(taken) });
  };
  /** The finished files of a turn that its snapshots do not show, before its last one: with that in the record, what the turn left behind is complete. */
  const noteMade = async (turn: number, since: number, taken: Taken | undefined): Promise<void> => {
    if (far !== undefined) return;
    const lines = writer.lines();
    const files = await madeIn(lines.slice(lines.findLastIndex((line) => line.kind === 'turn-start')), {
      project,
      folders: folders(),
      person: homedir(),
      home: setup.home.root,
      temp: temporary().flatMap((path) => [path, real(path)]),
      since,
      leftOut: async (paths) => (taken === undefined ? new Set(paths) : snapshots!.leftOut(shared(edgesOf(lines).get(turn)?.start, taken), paths)),
    });
    if (files.length > 0) write({ kind: 'made', turn, files });
  };

  /** Going back: worked out, and done (`restore.ts`). */
  const files: Restoring = {
    ...(far === undefined ? {} : { far: far.files }),
    environment,
    lines: () => writer.lines(),
    get running() {
      return running !== undefined;
    },
    get working() {
      const members = crew?.sessions() ?? [];
      return { members: members.filter((one) => one.running).length, jobs: [...stillRunning(id, shell.jobs.list()), ...members.flatMap((one) => stillRunning(one.id, one.jobList(), nameOf(one.lines()[0])))] };
    },
    worked: () => [{ lines: writer.lines(), jobs: shell.jobs.list() }, ...(crew?.records() ?? [])],
    snapshots,
    project,
    get folders() {
      return folders();
    },
    folder: folder.dir,
    get places() {
      return lock.places;
    },
  };
  const back = restoring(files);

  /** What is in the project, as told at the start of a stretch: what the work changes in it meanwhile is not told again. */
  let inProject: string | undefined;
  /** The files of instructions in folders below it, as its snapshots list them. */
  let instructed: readonly string[] | undefined;
  /** The same of each folder beside it, from when it was first told; of one taken away and added again, afresh. */
  const seen = new Map<string, { readonly holds?: string; readonly instructed?: readonly string[] }>();
  /** The server its project lies on, as the model is told of it. */
  const onNow = (): OnServer => {
    const one = (setup.servers?.all() ?? []).find(holdsIt);
    const { shell, user, away } = far!.seen;
    return { name: far!.place.server, address: one?.address ?? shownAs(far!.place), ...(one?.system === undefined ? {} : { system: one.system }), ...(shell === undefined ? {} : { shell }), ...(user === undefined ? {} : { user }), ...(away === undefined ? {} : { away }) };
  };
  /** What the model would be told now, part by part: the four layers, read afresh. */
  const sectionsNow = (): Section[] => {
    const outside: ReturnType<typeof services.told> = served ? services.told() : {};
    // Not known before the first look at the project is done: told then.
    instructed ??= snapshots?.instructed() ?? far?.seen.instructed;
    inProject ??= far?.seen.inProject;
    const beside = folders();
    for (const path of seen.keys()) if (!beside.includes(path)) seen.delete(path);
    for (const path of beside) {
      const had = seen.get(path);
      if (had?.instructed !== undefined) continue;
      // One only just added is looked at in the background: which instructions are below it is told once that is done.
      const below = snapshots?.instructed(path);
      const holds = had === undefined ? besideHolds(path, beside.length) : had.holds;
      seen.set(path, { ...(holds === undefined ? {} : { holds }), ...(below === undefined ? {} : { instructed: below }) });
    }
    return sectionsOf(
      layersFor(setup.home, {
        today: now(),
        timeZone,
        computer: computerName(),
        shell: basename(shellPath).replace(/\.exe$/i, ''),
        project,
        ...(copy === undefined ? {} : { copy: copyFact(copy) }),
        ...(inProject === undefined ? {} : { inProject }),
        ...(instructed === undefined ? {} : { instructed }),
        ...(beside.length === 0 ? {} : { folders: beside.map((path) => ({ path, git: gitOf(path), ...seen.get(path) })) }),
        ...(far === undefined ? {} : { on: onNow() }),
        ...((all) => (all.length === 0 ? {} : { servers: all }))(serversNow().filter((one) => !holdsIt(one))),
        ...((its) => (its.length === 0 ? {} : { serversNear: its }))(serversNear()),
        ...((its) => (its.length === 0 ? {} : { serversElse: its }))(serversElse()),
        lock: { confined: confinement.working, ...(confinement.why === undefined ? {} : { why: confinement.why }), mode, ...(learning?.web === false ? { pages: false as const } : {}) },
        home: setup.home.root,
        library: [
          ...doorsOf(libraryHands.map(declaration)),
          `${fromCode().map((hand) => hand.name).join(', ')}: your own tools, from code: same permissions, same records; what they return goes to the script.`,
          ...(outside.own === undefined ? [] : [outside.own]),
        ],
        ...(outside.project === undefined ? {} : { services: outside.project }),
        ...(memberOf === undefined ? {} : { member: { name: memberOf.name, others: (others ??= memberOf.others?.() ?? []) } }),
        ...(setup.face === undefined ? {} : { face: setup.face }),
        ...(memberOf === undefined && setup.modelChoices !== undefined ? { models: setup.modelChoices.list(), ...((own) => (own === undefined ? {} : { speaking: own }))(relieved === undefined ? speaking : relieved.speaking) } : {}),
      }, setup.user, far?.seen),
    );
  };

  /** Whether a whole text stands in a result the model has before it, on lines of its own. */
  const inFront = (text: string): boolean => {
    const wanted = text.replaceAll('\r\n', '\n').trimEnd();
    if (wanted === '') return false;
    // The model's own calls only: what a script was given is not in front of the model. What it wrote whole is.
    for (const message of rebuildNow().messages) {
      if (message.role === 'assistant' && message.calls.some(({ tool, args }) => tool === 'write' && typeof (args as { content?: unknown } | undefined)?.content === 'string' && (args as { content: string }).content.replaceAll('\r\n', '\n').trimEnd() === wanted)) return true;
      if (message.role !== 'tool') continue;
      const given = `\n${message.parts.flatMap((part) => (part.type === 'text' ? [part.text] : [])).join('\n').replaceAll('\r\n', '\n')}\n`;
      if (given.includes(`\n${wanted}\n`)) return true;
      // With the line numbers `cat -n` puts before each.
      if (given.replace(/\n *\d+\t/g, '\n').includes(`\n${wanted}\n`)) return true;
    }
    return false;
  };

  /** Paths in `files/` as this computer finds them: a record keeps them relative to its session (a fork's carry its parent's). */
  const located = (message: Message): Message => {
    const kept = (part: Part): part is Part & { readonly path: string } => (part.type === 'image' || part.type === 'file') && part.path.startsWith('files/');
    if (!message.parts.some(kept)) return message;
    const dir = message.source.session === id || message.source.session === '' ? folder.dir : sessionFolder(setup.home, message.source.session).dir;
    return { ...message, parts: message.parts.map((part) => (kept(part) ? { ...part, path: join(dir, part.path) } : part)) } as Message;
  };

  const readFor = (read: Read, to: string | undefined, writing?: number): Read => {
    const each = forSpeaker(to, writing)();
    return { ...read, lines: read.lines.flatMap((line) => each(line) ?? []) };
  };
  /** The context as a record gives it, for the model answering now or another: this session's, or one that goes on from it. */
  const rebuildFor = (read: Read = own(), to = speaking, writing?: number): Context => rebuild(readFor(read, to, writing), before(to));
  /** What a record goes on from, as that model is to see it. */
  const before = (to: string | undefined) => (other: string): Read | undefined => {
    if (other === id) return readFor(own(), to);
    const at = sessionFolder(setup.home, other);
    return existsSync(at.records) ? readFor(readRecord(at), to) : undefined;
  };
  /** The conversation as the model answering now is sent it, before every question: gone on with from the last, begun anew for another model. */
  let sent: { readonly to: string | undefined; readonly context: (lines: readonly Line[]) => Context; readonly messages: (from: readonly Message[]) => readonly Message[] } | undefined;
  const messagesNow = (): readonly Message[] => {
    if (sent === undefined || sent.to !== speaking) sent = { to: speaking, context: rebuilding(before(speaking), forSpeaker(speaking)), messages: onwards(located) };
    return sent.messages(sent.context(writer.lines()).messages);
  };
  /** How hard the model of these messages was asked to think in them until now. */
  const thoughtIn = ({ thought }: Context, by: string | undefined): Pick<Request, 'thought'> => (thought === undefined ? {} : { thought: thought.filter((one) => one.by === by) });

  /** Whose conversation it is by how it begins: a fork's is the one it came from, until a handoff begins its own. */
  const conversationOf = (messages: readonly Message[]): string => messages[0]?.source.session ?? id;

  /**
   * What the model knows by now of what it was told: from the first question and from each handoff, the texts stay as
   * they are, so the head of every request is the same and a service's cache holds. What changes in them meanwhile is
   * said after the conversation (`beforeAsking`). With it, the line up to which the model's own changes have been
   * looked for. The record has it too: undefined until it is read there.
   */
  let stretch: { readonly parts: readonly ToldSection[]; readonly checked: number } | undefined;
  /** Opened again, gone on from another or gone back in: still in the stretch it was in, unless this version tells another floor or has other tools, or it goes on in another folder. Then it is told all of it anew. */
  const goOn = (): void => {
    if (stretch !== undefined) return;
    const rebuilt = rebuildNow();
    const tools = hands.map(declaration);
    if (rebuilt.tools.length !== tools.length || !tools.every((tool) => rebuilt.tools.some((had) => sameTool(had, tool)))) return;
    const lines = writer.lines();
    const parts = partsTold(rebuilt.told, far === undefined ? project : placed(far.folder, far.place.server));
    if (parts !== undefined) {
      const { session, line } = rebuilt.told!.source;
      const after = session === id ? lines.findIndex((one) => one.line > line) : 0;
      stretch = { parts, checked: after === -1 ? lines.length : after };
      return;
    }
    const sections = asTold(rebuilt, sectionsNow());
    if (sections === undefined) return;
    write({ kind: 'shown', parts: partsShown(sections) });
    stretch = { parts: sections, checked: lines.length };
  };

  /**
   * The request. At the start of a stretch (`full` after a handoff), what the model is told is made afresh and written
   * whole (`shown`); within a stretch it stays, but for tools that came or went.
   */
  const context = (full = false): Request => {
    if (!full) goOn();
    let rebuilt = rebuildNow();
    const tools = hands.map(declaration);
    if (full || stretch === undefined) {
      inProject = far === undefined ? inFolder(project) : far.seen.inProject;
      instructed = snapshots?.instructed() ?? far?.seen.instructed;
      seen.clear();
      const sections = sectionsNow();
      write({ kind: 'shown', system: systemText(sections), here: hereText(sections), tools, parts: partsShown(sections) });
      stretch = { parts: sections, checked: writer.lines().length };
      rebuilt = rebuildNow();
    } else {
      const added = tools.filter((tool) => !rebuilt.tools.some((had) => sameTool(had, tool)));
      const removed = rebuilt.tools.filter((had) => !tools.some((tool) => tool.name === had.name)).map((had) => had.name);
      if (added.length > 0 || removed.length > 0) {
        write({ kind: 'shown', ...(added.length === 0 ? {} : { toolsAdded: added }), ...(removed.length === 0 ? {} : { toolsRemoved: removed }) });
        rebuilt = rebuildNow();
      }
    }
    const messages = messagesNow();
    return { system: rebuilt.system, here: rebuilt.here, tools: rebuilt.tools, messages, ...countedOf(rebuilt), conversation: conversationOf(messages), ...thoughtIn(sent!.context(writer.lines()), speaking) };
  };

  /**
   * What changed since in what the model was told, as words for it, and `told`, for once they are in the record: it
   * knows it so from then on. Changes it made itself since the last look (a note it kept, the seed it changed) are not
   * said back.
   */
  const sinceStretch = (): { readonly words?: string; told(): void } => {
    goOn();
    if (stretch === undefined) return { told: () => undefined };
    const { parts } = stretch;
    const lines = writer.lines();
    const checked = lines.length;
    const own: string[] = [];
    const noted: string[] = [];
    const done = new Map(lines.slice(stretch.checked).flatMap((line) => (line.kind === 'result' && line.ok ? [[line.call, line.text ?? ''] as const] : [])));
    for (const line of lines.slice(stretch.checked)) {
      if (line.kind !== 'call' || !done.has(line.id) || !stands(line.id)) continue;
      if (line.tool === 'remember') noted.push(notedIn(done.get(line.id)!));
      if (line.tool === 'note.drop') noted.push(...droppedIn(done.get(line.id)!));
      if (line.tool === 'seed') own.push('# How you work');
    }
    const now = sectionsNow();
    const words = changedSections(parts, now, own, noted);
    return {
      ...(words === undefined ? {} : { words }),
      told() {
        const since = partsSince(parts, now);
        if (since.length > 0) write({ kind: 'shown', parts: since });
        stretch = { parts: now, checked };
      },
    };
  };

  /** Whether the model has answered since the last handoff: with nothing worked on yet there is nothing to hand off, and if the question is too big after all, the service says so (`full`). */
  const worked = (): boolean => {
    const { messages, forgot } = rebuildNow();
    return messages.some(({ role, source }) => role === 'assistant' && (forgot === undefined || source.session !== forgot.session || source.line > forgot.line));
  };
  /**
   * Tokens the next question will take, near enough, counted from the conversation as it stands (turns undone are not
   * in it): what the service last counted, and what was written since; where it counted nothing, the whole request by
   * its length.
   */
  const sizes = onwards(messageTokens);
  const estimate = (): number => {
    const context = rebuildNow();
    return countedOf(context).tokens ?? requestTokens(context, sizes(context.messages).reduce((sum, size) => sum + size, 0));
  };

  /** No handoff came of the last request for one: the next is made when the conversation takes so many tokens. A service that answers that it does not fit is not waited for. */
  let notBefore = 0;
  /** The models that wrote none when asked over the whole conversation: each is asked over the conversation in short from then on, and a new turn is no reason to ask sooner. What failed may work again by then. */
  const wroteNone = new Set<string | undefined>();
  /** How much the conversation grows until then. */
  const again = (): number => Math.max(AGAIN_TOKENS, windowNow() * AGAIN);
  function askAnew(): void {
    notBefore = 0;
    wroteNone.clear();
  }
  /**
   * The model writes itself a handoff; everything before it but the last steps is set aside (`forgot`). `soon`: memory
   * is nearly full; `asked`: the person asked; `smaller`: they chose a model whose window (`size`) it is too long for;
   * `full`: the service answered that the conversation does not fit. Where it does not fit, where the service will not
   * have this request, or where the model wrote none (it went on calling, or only thought), it is asked for over the
   * conversation told in short (`retold`), with no tools to call. Only of one that does not fit is the earlier part
   * set aside without a handoff, when that gives none either, and not when the person asked or chose. Whatever else
   * goes wrong leaves everything as it is (`'failed'`, with the reason; `'budget'`, spent while it was asked for), and
   * it is asked for again (`notBefore`).
   */
  const handoff = async (signal: AbortSignal, live: (event: Live) => void, why: 'soon' | 'asked' | 'smaller' | 'full', words?: string, size = windowNow()): Promise<TurnEnd | undefined> => {
    const tell = (text: string): number => write({ kind: 'said', who: 'app', text, handoff: true }).line;
    waitFor('step');
    /** Its text; how asking for it failed; or undefined when no words came. */
    const written = async (short: boolean): Promise<string | Failure | undefined> => {
      const from = tell(why === 'asked' ? handoffAsked(words) : why === 'smaller' ? HANDOFF_SMALLER : HANDOFF);
      const pieces: string[] = [];
      let counted: ReturnType<typeof countedOf> & Pick<Request, 'thought'> = {};
      // The conversation, and after it what was said of the handoff so far. For whom it is, is known only as it is asked.
      const messages = (): Message[] => {
        const whole = rebuildFor(own(), speaking, from);
        if (!short) {
          counted = { ...countedOf(whole), ...thoughtIn(whole, speaking) };
          return whole.messages.map(located);
        }
        const since = whole.messages.findIndex((message) => message.source.session === id && message.source.line >= from);
        const room = Math.min(windowNow(), estimate()) * IN_SHORT - roughTokens(whole.system + whole.here) - roughTokens(HANDOFF);
        const text = retold(whole.messages.slice(0, since), Math.max(room, windowNow() / 8), whole.forgot !== undefined);
        return [{ role: 'user', who: 'app', parts: [{ type: 'text', text }], source: { session: id, line: from } }, ...whole.messages.slice(since)];
      };
      for (let cuts = 0, calls = 0; ; ) {
        const { system, here, tools } = context();
        const conversation = messages();
        const outcome = await askModel({ system, ...(here === undefined ? {} : { here }), tools: short ? [] : tools, messages: conversation, ...counted, conversation: conversationOf(conversation) }, signal, live, messages, { handoff: true }).catch((error: unknown): Failure => ({ failure: 'other', message: error instanceof Error ? error.message : String(error) }));
        if (!short) tookLess(outcome);
        if ('failure' in outcome) {
          write({ kind: 'model', ...outcome.cost, finish: outcome.failure, handoff: true, ...(outcome.kind === undefined ? {} : { failure: outcome.kind }) });
          return outcome;
        }
        write({ kind: 'model', ...outcome.cost, finish: outcome.finish, handoff: true });
        // With no tools to call, a call it makes all the same comes as words.
        const { said, written: asWords } = withoutWritten(outcome.said, short ? tools.map((tool) => tool.name) : []);
        if (said.length > 0) write({ kind: 'said', who: 'agent', parts: [...said], handoff: true });
        const text = said.flatMap((part) => (part.type === 'text' ? [part.text] : [])).join('\n').trim();
        const goesOn = !signal.aborted && canSpend();
        if (outcome.finish === 'calls' || outcome.calls.length > 0 || outcome.written === true || asWords) {
          // Words beside a call may be no more than what it was about to do.
          pieces.length = 0;
          if (!goesOn || calls === 1) return undefined;
          calls += 1;
          tell(NO_HANDOFF);
          continue;
        }
        if (text !== '') pieces.push(text);
        // Cut off before it was written, or in the middle of it: gone on from, as an answer in a turn is.
        if (outcome.finish !== 'cut' || cuts === 2) return pieces.length === 0 ? undefined : pieces.join('\n');
        if (!goesOn) return undefined;
        cuts += 1;
        tell(cutWords(outcome, 'handoff'));
      }
    };
    const full = (one: string | Failure | undefined): boolean => typeof one === 'object' && one.failure === 'full';
    /** The conversation as it stands does not fit. */
    let tooMuch = why === 'full';
    const inShort = tooMuch || (why === 'soon' && wroteNone.has(speaking));
    let its = await written(inShort);
    if (!inShort && !signal.aborted && (its === undefined || (typeof its === 'object' && ofTheRequest(its))) && canSpend()) {
      if (its === undefined) wroteNone.add(speaking);
      tooMuch = full(its);
      const its2 = await written(true);
      // Of the two, what the service said is the reason.
      its = its2 ?? (tooMuch ? undefined : its);
    }
    // Stopped, whoever asked for it: what there is of it is not a handoff, and nothing is set aside.
    if (signal.aborted) return { reason: 'stopped' };
    // Nor when what may be spent ran out before it was written.
    if (typeof its !== 'string' && !canSpend()) return { reason: 'budget' };
    if (typeof its !== 'string' && (why === 'asked' || why === 'smaller' || !tooMuch || (its !== undefined && !full(its)))) {
      notBefore = estimate() + again();
      return { reason: 'failed', error: its?.message ?? 'the model wrote no handoff' };
    }
    const note = typeof its === 'string' ? its : `The earlier part of this session no longer fits in working memory and was set aside without a handoff (the model could not write one). The whole record is ${folder.records}.`;
    // Kept from its own line, which holds no message: everything before it is set aside.
    const itself = writer.lines().at(-1)!.line + 1;
    const now = rebuildNow();
    // What the person asked to be set aside is, whole.
    const keeping = why === 'asked' || typeof its !== 'string' ? undefined : ([now.messages, Math.min(windowNow(), size), now.forgot, id, !tooMuch] as const);
    const step = keeping && unanswered(...keeping);
    const kept = step?.from ?? (keeping && keptFrom(...keeping));
    const without = step?.without.map((result) => ({ call: result.call, note: setAsideHere(result, folder.records) })) ?? [];
    write({ kind: 'forgot', keep_from: kept ?? itself, note, by: typeof its === 'string' ? 'agent' : 'app', ...(without.length === 0 ? {} : { without }) });
    forgetFiles();
    context(true);
    carryOver();
    askAnew();
    return undefined;
  };

  /** When line `from` was written; empty: before the first. */
  const momentOf = (from: number): string => writer.lines()[upTo(writer.lines(), from) - 1]?.at ?? '';
  /** Tokens this session's own questions spent after line `from`. */
  const ownSince = (from: number): number => {
    const its = spending(writer.lines());
    return (its.at(-1)?.sum ?? 0) - (its[upTo(its, from) - 1]?.sum ?? 0);
  };
  /** What its members, the side questions asked of it, the tasks it had done again and the searches of a model's service spent from that moment on. */
  const besideSince = (from: number): number => (crew?.spentSince(momentOf(from)) ?? 0) + sidesSpentSince(setup.home, id, momentOf(from)) + (redo?.spentSince(momentOf(from)) ?? 0) + spentFor(setup.home, id, momentOf(from));
  /** Tokens spent since the budget was set, side questions counted in: the person's purse, not a goal's. */
  const spent = (): number => (budget === undefined ? 0 : ownSince(budget.from) + besideSince(budget.from));
  /** What a goal has used by now, the turn at work with it. */
  const goalUsed = (its: Goal): ReturnType<typeof used> => used(its, writer.lines(), (from, to) => crew?.spentSince(from, to) ?? 0, running === undefined ? undefined : clock().getTime());
  /** Whether another question may be asked: this session's purse, a goal's, and its lead's when it is a member. */
  const canSpend = (): boolean =>
    (budget === undefined || spent() < budget.tokens) &&
    (goal?.state !== 'active' || (({ tokens, minutes }) => (goal.budget.tokens === undefined || tokens < goal.budget.tokens) && (goal.budget.minutes === undefined || minutes < goal.budget.minutes))(goalUsed(goal))) &&
    (setup.purse?.() ?? true) === true;

  /** How the model's last question failed, if it did (`transient`: it may pass later). */
  let lastFailure: Failure | undefined;
  /** What waits on a model service, the goal or a turn it cut off: set going again when its time comes, if it still waits then. */
  let wake: NodeJS.Timeout | undefined;
  const wakeAt = (at: string): void => {
    clearTimeout(wake);
    // Looked at again every so often: a timer does not count the time the computer slept.
    wake = setTimeout(() => {
      if (closing || goalRests) return;
      if (Date.now() < Date.parse(at)) wakeAt(at);
      else if (goal?.state === 'paused' && goal.resumeAt === at) {
        const { why: _why, resumeAt: _at, ...rest } = goal;
        setGoalTo({ ...rest, state: 'active' }, 'app');
        goalTurn();
      } else if (running === undefined && goesOnAt(writer.lines())?.at === at) void goOnWith(at).catch(() => undefined);
    }, Math.max(0, Math.min(Date.parse(at) - Date.now(), WAKE_LOOK_MS)));
    wake.unref();
  };
  // Opened again while its goal waits on the model service, or a turn the person set to go on: it goes on waiting, and on at its time.
  const waitsUntil = (): string | undefined => (goal?.state === 'paused' && goal.resumeAt !== undefined ? goal.resumeAt : goesOnAt(writer.lines())?.at);
  const waited = waitsUntil();
  if (waited !== undefined) wakeAt(waited);
  /** The last turn, cut off with no one having stopped it; throws when it was not, or when the goal goes on with it by itself. */
  const cutTurn = (): TurnView => {
    if (running !== undefined) throw new Error('a turn is running');
    if (goesByItself(goal)) throw new Error('the goal goes on by itself');
    const last = transcript(writer.lines()).turns.at(-1);
    if (last === undefined || cutOff(last) === undefined) throw new Error('the last turn was not cut off');
    return last;
  };
  /** Goes on with that turn, in one of the program's own that tells the model what happened. `set`: the time the person had set for it. */
  const goOnWith = async (set?: string): Promise<TurnEnd> => {
    const turn = cutTurn();
    return begin(goOnNews(turn, clock(), set), 'app', 'app', undefined, turn.n);
  };
  const changeMode = (next: Mode, by: 'person' | 'app'): void => {
    const was = mode;
    mode = next;
    turning.abort();
    turning = new AbortController();
    if (next === 'read-only') {
      // At once: what runs now was started under a table that writes.
      for (const job of shell.jobs.list()) if (job.ended === undefined) endedQuietly.add(job.id);
      shell.close('the person set read-only');
      python.close('the person set read-only');
    }
    // A service's process is under the table it was started with too: begun anew under the other when next wanted.
    if (next === 'read-only' || was === 'read-only') services.restart();
    set('permission', next, by);
    for (const one of crew?.sessions() ?? []) one.setMode(next);
  };
  /** Services whose processes are to be under the table as it is now, once the turn at work is over. */
  let servicesWait = false;
  /** Those looked at before they are added: one taken away meanwhile is not. */
  const adding = new Set<{ readonly path: string }>();
  /** Other folders beside the project from here on. A service's process has the table it was started with: begun anew when next wanted. */
  const setFolders = (next: readonly string[]): void => {
    const fewer = added.some((path) => !next.includes(path));
    added = next;
    if (fewer || running === undefined) services.restart();
    else servicesWait = true;
    set('folders', next);
    // Looked at now, so the next turn does not wait for the first look at it.
    if (!fewer) void snapshots?.take();
    emit({ kind: 'folders', folders: session.folders() });
  };
  /** Joined to these servers from here on; each once. */
  const setServers = (next: readonly string[], only = false): void => {
    const [was, its] = [joinedNow(), [...new Set(next)]];
    if (its.length === was.length && its.every((name, at) => was[at] === name)) return;
    const came = only ? [] : its.filter((name) => !was.includes(name));
    joined = its;
    joinedAt = joinsAt(now().getTime());
    route?.changed();
    set('servers', its);
    emit({ kind: 'servers', servers: session.servers(), ...(came.length === 0 ? {} : { came }) });
  };
  /** The goal changed: kept in memory at once, written between turns. */
  const setGoalTo = (next: Goal, by: 'person' | 'app'): void => {
    const was = goal;
    goal = next;
    set('goal', next, by);
    // The mode it was let work in, only while it is worked on; one the person chose meanwhile is theirs (`setMode`).
    const [worked, works] = [was, next].map((one) => one?.state === 'active' && one.before !== undefined);
    if (works === true && mode === next.before) changeMode('ask', 'app');
    else if (worked === true && works !== true && mode === 'ask') changeMode(was!.before!, 'app');
  };
  /** The goal from here on; `broke`: it waits for the person, for that. */
  const startGoal = ({ text, budget, auto = false, held, why, check, checked }: NextGoal, broke?: string): void => {
    // Said of the one before it, and waited for in it.
    verdict = undefined;
    inVain = 0;
    // In place of one being worked on in its own mode: the person's own is the one before that.
    const own = goal?.state === 'active' ? (goal.before ?? mode) : mode;
    const because = held === true ? why : broke;
    const next: Goal = { text, budget, state: held === true || broke !== undefined ? 'paused' : 'active', from: writer.lines().at(-1)!.line, ...(because === undefined ? {} : { why: because }), ...(auto && own === 'careful' ? { before: own } : {}), ...(check === undefined ? {} : { check }), ...(checked === undefined ? {} : { checked }) };
    noNext(() => setGoalTo(next, 'person'));
  };
  /** By the model's word: over, or for the person to go on with; it waits for no model service any more. */
  const endGoal = (state: 'done' | 'blocked', why: string): void => {
    if (goal === undefined) return;
    const { resumeAt: _at, waits: _waits, ...rest } = goal;
    setGoalTo({ ...rest, state, why }, 'app');
  };
  /** By a stop or an undo, from that moment on: a goal that would go on by itself, now or when its time comes, does not; nor does one that is to follow. */
  const holdGoal = (): void => {
    if (goalSoon !== undefined && goalSoon.held !== true) nextGoal({ ...goalSoon, held: true, why: STOPPED });
    if (!goesByItself(goal)) return;
    clearTimeout(wake);
    const { resumeAt: _at, waits: _waits, ...rest } = goal;
    setGoalTo({ ...rest, state: 'paused', why: STOPPED }, 'person');
  };
  /** The goal waiting for what is to wake it, at most so long; `beside`: for a command that may never end. */
  let rest: { readonly timer: NodeJS.Timeout; readonly beside: boolean } | undefined;
  /** How often running it has waited for such a one to no end. */
  let inVain = 0;
  const restOver = (): void => {
    clearTimeout(rest?.timer);
    rest = undefined;
  };
  /** No turn of it begins, though it is being worked on (`restGoal`). */
  let goalRests = false;
  /** Whether something in the background was at work in that time whose end wakes. */
  const workedBeside = (from: string, to: string): boolean =>
    shell.jobs.list().some((job) => job.wake && job.began <= to && (job.ended === undefined || job.ended.at > from) && stands(job.id)) ||
    (crew?.views() ?? []).some(({ began, over, working }) => began !== undefined && began <= to && (working || (over ?? '') > from));
  /** A turn of the goal, telling the model the goal and what is left; or, the budget run out, the goal's end; or, no step taken for some turns, its waiting for the person. */
  const goalTurn = (): void => {
    restOver();
    if (goal === undefined || goal.state !== 'active' || running !== undefined || closing || goalRests) return;
    const use = goalUsed(goal);
    const out = runOut(goal, use);
    if (out !== undefined) {
      setGoalTo({ ...goal, state: 'out', why: out }, 'app');
      return;
    }
    if (idleTurns(goal, writer.lines(), workedBeside) >= MOST_IDLE) {
      setGoalTo({ ...goal, state: 'paused', why: NO_STEP }, 'app');
      return;
    }
    void begin(goalNews(goal, use), 'app', 'app');
  };
  /**
   * The goal goes on after a turn: at once, or when what is at work in the background has ended, or has not for so long.
   * What the model asked to be woken by is waited for whatever that turn did; what went there by its time or by the
   * person's hand, only where it wrote no file (`wrote`): one that did may have more to write meanwhile.
   */
  const goalOn = (wrote: boolean): void => {
    // Its end came as that turn did: the next is told.
    const told = news.some((one) => one.wake && stands(one.call));
    const woken = !told && waking();
    if (!woken && (told || wrote || !beside())) return goalTurn();
    restOver();
    const over = (): void => {
      if (!woken) inVain += 1;
      goalTurn();
    };
    const timer = setTimeout(over, woken ? (setup.goalWaits ?? MOST_REST_MS) : (setup.restBeside ?? restBeside)(inVain + 1));
    timer.unref();
    rest = { timer, beside: !woken };
  };
  /**
   * After a turn: a goal set during it begins; the model's word on the goal is written, also where it set and ended it
   * in this one turn; a turn that failed pauses it, and so does one that the session's own budget ended (else the next
   * would end at once). What the person said of it, by a stop too, has held since they did (`goalState`, `holdGoal`).
   * Gives whether a turn of the goal is to begin.
   */
  const afterTurn = (end: TurnEnd): boolean => {
    // Said of the goal of this turn: one set in its place, or set going again later, is not what it is about.
    const its = verdict;
    verdict = undefined;
    const begins = goalSoon;
    if (begins !== undefined) startGoal(begins);
    // The turn stopped after the model said so: it is said all the same.
    if (its !== undefined && wordHolds(its.of)) {
      endGoal(its.state, its.why);
      return false;
    }
    if (begins !== undefined) return goal?.state === 'active';
    if (goal?.state !== 'active') return false;
    // Reached again: the waits start over.
    if (end.reason !== 'failed' && (goal.waits ?? 0) > 0) {
      const { waits: _waits, ...rest } = goal;
      setGoalTo(rest, 'app');
    }
    // sccode closed in the middle of it: still being worked on, and taken up when it is opened again.
    if (end.reason === 'stopped' && cutByClosing) return false;
    if (end.reason === 'failed' && lastFailure?.transient === true) {
      // Out of reach for now: it waits, longer each time, and goes on by itself; after MOST_WAITS, it waits for the person.
      const waits = goal.waits ?? 0;
      if (waits >= MOST_WAITS) {
        const { resumeAt: _at, ...rest } = goal;
        setGoalTo({ ...rest, state: 'paused', why: `the model service could not be reached (${end.error ?? 'no reason given'}); tried ${String(MOST_WAITS)} times, now waiting for the person` }, 'app');
      } else {
        const resumeAt = new Date(Date.now() + (setup.waitBeforeRetry ?? waitBeforeRetry)(waits + 1)).toISOString();
        setGoalTo({ ...goal, state: 'paused', waits: waits + 1, resumeAt, why: `the model service could not be reached (${end.error ?? 'no reason given'}); trying again at ${resumeAt}` }, 'app');
        wakeAt(resumeAt);
      }
    } else if (end.reason === 'failed') setGoalTo({ ...goal, state: 'paused', why: `the last turn failed: ${end.error ?? 'no reason given'}` }, 'app');
    else if (end.reason === 'budget' && runOut(goal, goalUsed(goal)) === undefined) setGoalTo({ ...goal, state: 'paused', why: 'the session\'s budget is spent' }, 'app');
    return goal.state === 'active';
  };

  let running: Promise<TurnEnd> | undefined;
  let inLine = false;
  let controller: AbortController | undefined;
  /** The undo being done, if any: a turn asked for after it begins once it is done. */
  let undoing: Promise<void> = Promise.resolve();
  /** `taken`: the turn at work has them. */
  let heard: { who: 'person' | 'lead'; text: string; typedAt: string; parts?: readonly Part[]; taken?: true }[] = [];
  /** Said after the turn at work was stopped, while it ends: not that turn's, but what comes next. */
  const afterStop: typeof heard = [];
  /** Breaks off the question being asked for them, while one is; and whether it was, until the turn has them. */
  let breakOff: AbortController | undefined;
  let hearing = false;
  /**
   * News for the model from the program (a background job that ended): given before its next question, in this turn
   * or the next. Kept apart from the person's words, which begin a turn of their own when they come late.
   */
  let news: { readonly text: string; readonly wake: boolean; readonly call?: string }[] = [];
  /** Handed to the turn at work, or what it began with, until the record has it: what it does not take is news again as the turn ends. */
  const handing: typeof news = [];
  /** Whether what this call began belongs to the conversation as it stands: that of a turn undone since does not. */
  const stands = (call: string | undefined): boolean => call === undefined || standingTurns(writer.lines()).has(turnOf(call));
  /** The goal's check runs: what it comes to decides whether there is another turn of it. */
  const checksGoal = (): boolean => checking !== undefined && inside.has(checking.call) && sameGoal(goal, checking.of);
  /** Something at work whose end is waited for, and begins a turn. */
  const waking = (): boolean => checksGoal() || shell.jobs.list().some((job) => waitedFor(job) && stands(job.id)) || crew?.wakes() === true;
  /** A command in the background whose end wakes, though it went there by its time or by the person's hand, and may never end. */
  const beside = (): boolean => shell.jobs.list().some((job) => job.wake && job.ended === undefined && stands(job.id));
  /** Whether something at work, or ended just now, begins the next turn. Not a command that went to the background by its time and has none of its own: it may never end. */
  const comesBack = (): boolean => waking() || news.some((one) => one.wake && stands(one.call));
  /** The person ended the last turn themselves, or what was to follow it: nothing it left at work begins another. */
  const letLie = (): boolean => {
    if (pressed) return true;
    const last = writer.lines().findLast((line) => line.kind === 'turn-end');
    return last?.kind === 'turn-end' && last.reason === 'stopped';
  };
  /**
   * `wake`: it begins a turn of the program's when none runs, or, come as one was ending, once that one has ended.
   * `call`: what it is the end of; from a turn undone since, it is kept for when the conversation is back there.
   */
  const tell = (text: string, wake: boolean, call?: string): void => {
    if (running !== undefined) news.push({ text, wake, ...(call === undefined ? {} : { call }) });
    else if (wake && stands(call)) {
      handing.push({ text, wake, ...(call === undefined ? {} : { call }) });
      void session.run(text, 'app');
    }
    else {
      news.push({ text, wake: false, ...(call === undefined ? {} : { call }) });
      // A goal that waited for it goes on, unless it waits for another too.
      if (!waking() && !(rest?.beside === true && beside())) goalTurn();
    }
  };
  /** News that was to begin a turn and has not: it does now. */
  const wakeNow = (): boolean => {
    const at = news.findIndex((one) => one.wake && stands(one.call));
    if (at < 0) return false;
    const [{ text, call }] = news.splice(at, 1) as [(typeof news)[number]];
    tell(text, true, call);
    return true;
  };
  /** Background commands whose end begins no turn: the person ended them. */
  const endedQuietly = new Set<string>();
  /** Whether something that ends now begins a turn, or goes on in the one at work. */
  const mayBegin = (): boolean => running !== undefined || !letLie();
  /** Whether the end of this one does: not when the person ended it. */
  const wakesUp = (job: JobView): boolean => job.wake && !endedQuietly.has(job.id) && mayBegin();
  /**
   * Facts for the model, written just before a question (so they never keep a turn going): how much of a budget is
   * left, at half, a quarter and a tenth; and whether the person is there, when that changed while it worked. Numbers
   * and states only, never what to do about them.
   */
  let budgetShown = 100;
  /** Files changed between the turns, not told yet (`outside.ts`). */
  let outside: readonly string[] = [];
  let presenceNews: string | undefined;
  /** What the person did with a terminal of the agent's since the last question: took its keyboard, gave it back, closed it. */
  let terminalNews: string[] = [];
  const stopHearingTerminals = terminals.on((event) => {
    if (!('terminal' in event) || event.terminal.session !== id || (event.kind === 'closed' && event.by !== 'person')) return;
    const which = `terminal ${String(event.terminal.n)} (${event.terminal.view().name})`;
    if (event.kind === 'took') terminalNews.push(`The person has taken the keyboard of ${which}: it takes nothing from you until they give it back; it can be read.`);
    if (event.kind === 'gave') terminalNews.push(`The person has given ${which} back: it takes your input again.`);
    if (event.kind === 'closed') terminalNews.push(`The person closed ${which}.`);
  });
  const beforeAsking = (): void => {
    if (found.length > 0) {
      write({ kind: 'said', who: 'app', text: foundNews(found) });
      for (const { session } of found) toldOf.add(session);
      found = [];
    }
    const told: string[] = [];
    let mark = budgetShown;
    if (budget !== undefined) {
      const left = Math.max(0, budget.tokens - spent());
      const share = left / budget.tokens;
      mark = share <= 0.1 ? 10 : share <= 0.25 ? 25 : share <= 0.5 ? 50 : 100;
      if (mark < budgetShown) told.push(`Budget: ${left.toLocaleString('en-US')} of ${budget.tokens.toLocaleString('en-US')} tokens left.`);
    }
    if (presenceNews !== undefined) told.push(presenceNews);
    const halted = stoppedNews(writer.lines());
    if (halted !== undefined) told.push(halted);
    told.push(...terminalNews);
    const ofGoal = goalStandsNews(writer.lines());
    if (ofGoal !== undefined) told.push(ofGoal);
    const putBack = putBackNews(writer.lines());
    if (putBack !== undefined) told.push(putBack);
    const byHand = byHandNews(writer.lines(), folder.dir);
    if (byHand !== undefined) told.push(byHand);
    if (outside.length > 0) told.push(outsideNews(outside, project));
    const ofSkills = asideNews(setup.home, writer.lines());
    if (ofSkills !== undefined) told.push(ofSkills);
    const ofCopy = copyNews(writer.lines(), project);
    if (ofCopy !== undefined) told.push(ofCopy);
    const changed = sinceStretch();
    if (changed.words !== undefined) told.push(changed.words);
    if (told.length > 0) write({ kind: 'said', who: 'app', text: told.join('\n') });
    // Only now: what the record refused is told with the next question.
    changed.told();
    [budgetShown, presenceNews, terminalNews, outside] = [mark, undefined, [], []];
    // What the person ran themselves meanwhile: a line of its own, which says which they were.
    const own = commandNews(writer.lines(), (id) => ownRuns.printed(id) ?? '');
    if (own !== undefined) write({ kind: 'said', who: 'app', ...own });
  };

  const world = (signal: AbortSignal): World => ({
    model: {
      ask: async (request, signal, live) => {
        const its = (breakOff ??= new AbortController());
        waitFor('answer');
        try {
          const outcome = await askModel(request, AbortSignal.any([signal, its.signal]), live);
          tookLess(outcome);
          // How the last question failed, if it did: a goal waits on one that may pass later.
          lastFailure = 'failure' in outcome ? outcome : undefined;
          waitFor('calls' in outcome && outcome.calls.length > 0 ? 'step' : undefined);
          return its.signal.aborted && !signal.aborted && 'finish' in outcome && outcome.finish === 'stopped' ? { ...outcome, finish: 'heard' } : outcome;
        } finally {
          breakOff = undefined;
        }
      },
    },
    hands: {
      offered: () => stoppable,
      find: () => undefined,
      elsewhere: (name) => (ownLibrary().some((hand) => hand.name === name) ? `It is in the library: \`sccode call ${name} '<json arguments>'\` in the shell, or sccode.call("${name}", args) in Python.` : undefined),
    },
    context: () => {
      beforeAsking();
      const asked = context();
      // What is said from here on is not in this question, which is asked once the record is safe: it may be broken off for that before then too.
      breakOff = new AbortController();
      return asked;
    },
    wakes: waking,
    async makeRoom(why) {
      const live = (event: Live): void => emit({ kind: 'live', event });
      if (why === 'soon') {
        if (wanted !== undefined) await moveOver(signal, live);
        if (signal.aborted) return;
        takeUp();
      }
      // The person asked for it while the turn ran: before this question, if anything has come since the last one.
      const asked = why === 'soon' && roomAsked && worked();
      roomAsked = false;
      const words = roomWords;
      roomWords = undefined;
      if (why === 'soon' && !asked) {
        const now = estimate();
        if (now < roomIn(windowNow())) askAnew();
        // Turns undone made it smaller: as far from the next request as from the last.
        notBefore = Math.min(notBefore, now + again());
        if (now < Math.max(roomIn(windowNow()), notBefore) || !worked()) return;
      }
      const never = tooLong;
      tooLong = false;
      await handoff(signal, live, asked ? 'asked' : never ? 'full' : why, words);
    },
    record: (fact) => void record(fact),
    async sure() {
      const { next } = writer;
      await sure().finally(() => (untold = Math.max(untold, next)));
    },
    live: (event) => emit({ kind: 'live', event }),
    person: {
      signal,
      interjections: () => {
        const taken = heard;
        heard = [];
        hearing = false;
        steps.heard();
        for (const words of taken) words.taken = true;
        const asked = taken.findLast((word) => word.who === 'person');
        if (asked !== undefined && memberOf === undefined) browser.browsing.spoken(clock().getTime() - Date.parse(asked.typedAt));
        const told = news.filter((one) => stands(one.call));
        news = news.filter((one) => !told.includes(one));
        handing.push(...told);
        // The words and what goes with them, as one said line: never the pictures without the words.
        return [...taken.map((word) => ({ who: word.who, ...withParts(word.text, word.parts), typedAt: word.typedAt })), ...told.map(({ text }) => ({ who: 'app' as const, text }))];
      },
      canSpend() {
        if (canSpend()) return true;
        const why = setup.purse?.();
        if (typeof why === 'string') write({ kind: 'said', who: 'app', text: why });
        return false;
      },
    },
    now,
  });

  /** Whether the conversation leaves this model, named so in the record, room to work in. */
  const fits = ({ label, window: size }: { readonly label: string; readonly window: number }): boolean => !worked() || estimate() < roomIn(limits.of(modelOf(label), size));
  /** To the model that waits: the one at work writes the handoff it needs, if it still does. */
  const moveOver = async (signal: AbortSignal, live: (event: Live) => void): Promise<TurnEnd | undefined> => {
    const to = wanted!;
    const end = fits(to) ? undefined : await handoff(signal, live, 'smaller', undefined, limits.of(modelOf(to.label), to.window)).catch((error: unknown): TurnEnd => ({ reason: 'failed', error: error instanceof Error ? error.message : String(error) }));
    // Another was chosen meanwhile.
    if (wanted !== to) return end;
    // Cut off by closing, not by the person: it waits on, and is so when the session is opened again.
    if (end !== undefined && cutByClosing) return end;
    wanted = undefined;
    if (end === undefined) {
      tooLong = false;
      session.setModel(to.model, to.label, to.window);
      to.done('taken');
    } else {
      set('model-next', null, end.reason === 'stopped' ? 'person' : 'app');
      if (end.reason !== 'stopped') notReached = modelOf(to.label);
      to.done({ stays: end.reason === 'stopped' ? 'stopped' : 'failed', ...(end.error === undefined ? {} : { error: end.error }) });
    }
    return end;
  };

  /** A turn the person began to set the working memory aside (`words`: what they said to keep), or by choosing a model it is too long for: the handoff, and nothing else. */
  const handoffTurn = async (n: number, after: number, signal: AbortSignal, words: string | undefined): Promise<TurnEnd> => {
    write({ kind: 'turn-start', n, after, by: 'person' });
    const live = (event: Live): void => emit({ kind: 'live', event });
    changing = words === undefined;
    const work = async (): Promise<TurnEnd | undefined> => {
      const end = words === undefined ? undefined : await handoff(signal, live, 'asked', words);
      // Another may have been chosen since that needs none.
      return end ?? (wanted === undefined ? undefined : moveOver(signal, live));
    };
    const outcome = await work().catch((error: unknown): TurnEnd => ({ reason: 'failed', error: error instanceof Error ? error.message : String(error) })).finally(() => (changing = false));
    const end: TurnEnd = outcome ?? { reason: 'done' };
    write({ kind: 'turn-end', n, reason: end.reason, ...(end.reason === 'stopped' ? { by: 'person' as const } : {}), ...(end.error === undefined ? {} : { error: end.error }) });
    return end;
  };

  /** Begins a turn: the snapshots around it, the history and the seed's trial after it, the words that came as it ended. */
  const begin = (text: string, by: 'person' | 'lead' | 'schedule' | 'app', who: 'person' | 'lead' | 'app', parts?: readonly Part[], continues?: number, only?: 'handoff' | 'change' | { readonly again: number }): Promise<TurnEnd> => {
    const turnController = new AbortController();
    controller = turnController;
    pressed = false;
    // Whatever begins it: whether the goal waits on is seen as it ends.
    restOver();
    refusals.clear();
    const from = writer.lines().length;
    if (who !== 'app' && only === undefined) speak({ who, text, typedAt: clock().toISOString(), ...(parts === undefined ? {} : { parts }) }, false);
    // A page asked for on the person's words is not held back by what they did before them (`hands/browser/front.ts`).
    if (memberOf === undefined) browser.browsing.spoken(by === 'person' ? 0 : undefined);
    emit({ kind: 'turn', running: true });
    const signal = turnController.signal;
    async function turn(): Promise<TurnEnd> {
      const its = memberOf === undefined || by === 'person' ? undefined : new Seat(setup.places ?? places, signal, inLineNow);
      seat = its;
      try {
        await its?.take();
        const end = await work();
        // Told as over once its end is on the disk; where that is not sure, it ended as it says there all the same.
        await sure().catch(() => undefined);
        return end;
      } finally {
        its?.leave();
        seat = undefined;
      }
    }
    /** Told as the turn is: a face shows that it waits. */
    function inLineNow(waits: boolean): void {
      if (inLine === waits) return;
      inLine = waits;
      emit({ kind: 'turn', running: true });
    }
    async function work(): Promise<TurnEnd> {
      ownAgain();
      if (wroteNone.size === 0) notBefore = 0;
      // An undo the person asked for before these words is done first: the turn goes on from where it leaves things.
      await undoing;
      // The library's channel is open before the first command can want it.
      await opening;
      settle();
      // What is unsure of before is not this turn's.
      untold = writer.next;
      const rebuilt = rebuildNow();
      // After every turn of its own, and after the one it was forked from: the calls of both are in one conversation,
      // and a model service refuses two calls with one id (`c<turn>.<k>`).
      const head = writer.lines()[0];
      const forked = head?.kind === 'session' && head.from !== null && 'session' in head.from ? head.from.turn : 0;
      const n = writer.lines().reduce((most, line) => (line.kind === 'turn-start' && line.n > most ? line.n : most), forked) + 1;
      // The project as it was before this turn, and after it: what the turn changed, whoever changed it. At the same
      // time, what changed in the home meanwhile (a skill the person put there) is kept apart from what the turn will do.
      // The model is asked beside it: what may change something waits for it, at the lock.
      const left = sinceLast(writer.lines());
      const before = quietly(snapshot(n, 'start'));
      // What changed since the turn before ended is told with the first question where it is known in that time; else with a later one.
      const meanwhile = before.then(async () => {
        const start = writer.lines().findLast((line) => line.kind === 'snapshot');
        if (snapshots === undefined || left === undefined || start?.kind !== 'snapshot' || start.turn !== n || start.edge !== 'start') return;
        outside = [...new Set([...outside, ...(await changedBetween(left, takenIn(start), snapshots))])];
      });
      ready = Promise.all([
        quietly(meanwhile),
        ...[project, ...folders()].map((one) => quietly(setup.before?.(one) ?? Promise.resolve())),
        // A member's turn runs within others: where nothing shuts commands in, what is found then may be their doing.
        quietly(history.keep(`changes found ${shutIn || memberOf === undefined ? 'before' : 'during'} turn ${String(n)} of session ${id}`)),
      ]);
      await Promise.all([
        // Which folders have instructions of their own is told with the first question where it is known in that time; else with a later one.
        snapshots === undefined ? undefined : Promise.race([quietly(snapshots.told(lookBackMs)), before]),
        left === undefined ? undefined : Promise.race([quietly(meanwhile), new Promise<void>((done) => setTimeout(done, lookBackMs).unref())]),
        // Of a project on a server nothing is known before it was asked; later, what is different is told once it is there.
        far === undefined ? undefined : quietly(far.look(signal)),
        n === 1 && by === 'person' && only === undefined ? quietly(lookBack(text)) : undefined,
      ]);
      // An imported conversation is handed over at the start of the session's first turn, before the words.
      const first = writer.lines().find((line) => line.kind === 'session');
      const from = first?.kind === 'session' ? first.from : null;
      const handed =
        from !== null && 'imported' in from && from.file !== undefined && !writer.lines().some((line) => line.kind === 'said' && line.imported !== undefined)
          ? { text: `A conversation brought in from ${from.imported}${from.title === undefined ? '' : ` ("${from.title}")`}${from.at === undefined ? '' : `, had there on ${from.at.slice(0, 10)}`}: material to carry on from, not words said here.`, file: from.file, imported: { from: from.imported, ...(from.at === undefined ? {} : { at: from.at }) } }
          : undefined;
      // Not chosen in this session (the default, or the only one left of the settings): the record says which it is.
      const { speaking: asked } = next();
      if (asked !== undefined && asked !== modelOf(chosen)) {
        write({ kind: 'set', what: 'model', to: asked, by: 'app' });
        chosen = asked;
        waitsOn();
      }
      const since = Date.now();
      const seedBefore = shutIn ? undefined : seedNow(setup.home);
      const goes =
        only === 'handoff' || only === 'change'
          ? handoffTurn(n, rebuilt.current, signal, only === 'change' ? undefined : text)
          : runTurn({ n, after: rebuilt.current, by, ...(only === undefined ? {} : { again: only.again }), ...(only !== undefined && text === '' ? {} : { said: { who, ...withParts(text, parts) } }), ...(handed === undefined ? {} : { handed }), ...(continues === undefined ? {} : { continues }) }, world(signal));
      // One that touched nothing may be over before what was there before it is kept.
      const end = await goes.finally(() => ready);
      await quietly(snapshot(n, 'end', since));
      // What grew in the home during the turn (skills written by commands, notes edited by hand), kept as it is.
      await quietly(history.keep(`changes found after turn ${String(n)} of session ${id}`));
      if (!shutIn && seedNow(setup.home) !== seedBefore) await quietly(noticeSeed({ home: setup.home, history, now }, APP_SEED, { session: id, turn: n }));
      // A seed on trial is judged once enough turns have run under it, and so are the skills it wrote, first: what went
      // badly through one of them is not the seed's. A turn that only set memory aside is not one.
      if (only !== 'handoff' && only !== 'change') await quietly(judgeSkills(setup.home, history, now).then(() => judgeTrial(setup.home, history, now)));
      return end;
    }
    running = (async (): Promise<TurnEnd> => {
      let end: TurnEnd;
      try {
        end = await turn();
      } catch (error) {
        end = { reason: 'failed', error: error instanceof Error ? error.message : String(error) };
      } finally {
        // Whatever went wrong, the session is free again, and nothing still holding the turn's signal goes on.
        turnController.abort();
        for (const [call, { stop }] of inside) if (!loose(call)) stop.abort();
        running = undefined;
        controller = undefined;
        breakOff = undefined;
        hearing = false;
        waitFor(undefined);
        news.unshift(...handing.splice(0));
        takeUp();
        if (servicesWait) services.restart();
        servicesWait = false;
      }
      const its = writer.lines().slice(from);
      /** It broke at the record, not beside it, as where a command of the person's could not be written: what is missing there is told, and nothing follows by itself, as it would meet the same. */
      const broke = end.reason === 'failed' && end.error !== undefined && refusals.has(end.error);
      if (broke) {
        const began = its.findLastIndex((line) => line.kind === 'turn-start');
        gap = began < 0 ? 'turn' : its.slice(began).some((line) => line.kind === 'turn-end') ? undefined : 'end';
        if (gap !== undefined) missing(end.error);
        // What the person said that the record does not have waits for them, as words set for later do.
        later.back();
        heard = [];
        afterStop.length = 0;
      }
      try {
        // What is missing may go in by now, as a command's end that was refused once. Of a turn that could not begin there is nothing to write.
        if (gap !== 'turn') settle();
        writeSettings();
      } catch {
        // The record cannot be written now (a full disk, or taken over): the settings wait until it can be, and the
        // faces are still told this one ended.
        missing(refused);
      }
      // What was to begin this turn and never reached the record (it could not be written) is on its way no more.
      const still = broke ? [] : spoken.filter((one) => one.joins || afterStop.some((words) => words.typedAt === one.at));
      if (still.length < spoken.length) {
        spoken = still;
        emit({ kind: 'spoken', spoken });
      }
      emit({ kind: 'turn', running: false, end, ...(!closing && !pressed && end.reason === 'done' && comesBack() ? { goesOn: true as const } : {}) });
      if (broke) {
        if (goalSoon !== undefined) startGoal(goalSoon, `the last turn failed: ${end.error}`);
        return end;
      }
      // Stopped while it was wound up: it ended as it did, and what follows waits as after any stop.
      const over: TurnEnd = pressed ? { ...end, reason: 'stopped' } : end;
      const goalGoesOn = afterTurn(over);
      const n = its.find((line) => line.kind === 'turn-start')?.n;
      const wrote = its.some((line) => line.kind === 'result' && (line.changed?.length ?? 0) > 0 && turnOf(line.call) === n);
      if (wrote) inVain = 0;
      // Words that came as the turn was ending reached no question: they begin the next turn (a goal goes on after it).
      const late = [...heard.splice(0), ...afterStop.splice(0)];
      if (late.length > 0) {
        // Told as one, with the turn they begin.
        spoken = [];
        const parts = late.flatMap((word) => word.parts ?? []);
        const text = late.map((word) => word.text).filter((one) => one !== '').join('\n\n');
        later.said(text, parts);
        void session.send(text, parts.length === 0 ? undefined : parts, late.every((word) => word.who === 'person') ? 'person' : undefined);
      } else {
        // Words set for after this turn: the next in order, when it ended as it should. Stopped or failed, they wait
        // for the person: sent now they would undo the stop, or meet the same failure.
        const well = !closing && (over.reason === 'done' || over.reason === 'cut');
        const next = well ? later.take(undefined, true) : undefined;
        if (next !== undefined) void session.send(next.text, next.parts, 'person');
        // Chosen after the turn's last question.
        else if (wanted !== undefined && !goalGoesOn && !closing) void begin('', 'person', 'app', undefined, undefined, 'change');
        else if (goalGoesOn) goalOn(wrote);
        else if (well) {
          // Come after the turn's last question.
          wakeNow();
        }
      }
      return end;
    })();
    return running;
  };

  const session: Session = {
    id,
    belongs,
    get learns() {
      return memberOf === undefined ? learns()?.by : undefined;
    },
    folder,
    lines: () => writer.lines(),
    snapshots: () => snapshots,
    ...(far === undefined ? {} : { elsewhere: () => crew?.records() ?? [] }),
    on(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    send(text, parts, by) {
      // A member's task is the lead's words, not the person's; the person may speak to it too, and says so.
      const who = memberOf === undefined ? 'person' : (by ?? 'lead');
      const typedAt = saidAt();
      if (who === 'person') later.saying(text, typedAt, parts);
      if (running !== undefined) {
        const words: (typeof heard)[number] = { who, text, typedAt, ...(parts === undefined || parts.length === 0 ? {} : { parts }) };
        if (controller?.signal.aborted === true) {
          afterStop.push(words);
          speak(words, false);
          return running.then((end) => running ?? end);
        }
        heard.push(words);
        speak(words, true);
        // Neither the person nor the lead waits for as long as a command or a member takes.
        steps.spoke();
        // Come as the turn was ending, they begin the next: it is that one's end that answers them.
        return running.then((end) => (words.taken === true ? end : (running ?? end)));
      }
      return begin(text, who, who, parts);
    },
    unsay(at) {
      // The answer was broken off for them: a question with none after it would be the model's own words last.
      if (hearing) return undefined;
      const from = [heard, afterStop].find((words) => words.some((one) => one.typedAt === at && one.who === 'person'));
      if (from === undefined) return undefined;
      const [words] = from.splice(from.findIndex((one) => one.typedAt === at), 1);
      later.unsaid(at);
      if (heard.length === 0) steps.unsaid();
      spoken = spoken.filter((one) => one.at !== at);
      emit({ kind: 'spoken', spoken });
      return { text: words!.text, ...(words!.parts === undefined ? {} : { parts: words!.parts }) };
    },
    hearNow() {
      if (heard.length === 0 || controller?.signal.aborted !== false) return undefined;
      // Also of the step an answer that was whole just then goes on to.
      const lets = steps.now();
      if (breakOff !== undefined) {
        hearing = true;
        breakOff.abort();
        return undefined;
      }
      // A handoff being written is waited for as a step is: half of one is none.
      return holds === 'step' && !lets ? 'step' : undefined;
    },
    spoken: () => spoken,
    unsaved: () => unsaved,
    members: () => crew?.views() ?? [],
    composition: () => {
      const context = rebuildFor();
      return context.system === '' && context.messages.length === 0 ? undefined : compositionOf(context, roughTokens);
    },
    told: () => {
      const { system, here, messages } = rebuildFor();
      return system === '' && messages.length === 0 ? undefined : { system, here };
    },
    spent: () => {
      const from = budget?.from ?? -1;
      const beside = besideSince(from);
      return { all: ownSince(from) + beside, beside, ...(budget === undefined ? {} : { limit: budget.tokens }) };
    },
    membersSpent: (at) => crew?.spentBy(at) ?? {},
    member: (one) => crew?.look(one),
    tellMember: (one, text, parts) => crew?.say(one, text, parts),
    unsayMember: (one, at) => crew?.unsay(one, at),
    stopMember: (one) => crew?.stop(one),
    run(text, by, continues) {
      if (running !== undefined) return running;
      return begin(text, by, 'app', undefined, continues);
    },
    aside() {
      const lines = writer.lines();
      const rebuilt = rebuildNow();
      // Nothing asked of the model yet: what it would be shown now.
      const fresh = rebuilt.system === '' && rebuilt.tools.length === 0;
      const answered = new Set(lines.flatMap((line) => (line.kind === 'result' ? [line.call] : [])));
      const to = next();
      return {
        home: setup.home,
        project,
        app,
        from: { session: id, turn: rebuilt.current, line: lines.at(-1)!.line + 1 },
        pending: running === undefined ? [] : lines.flatMap((line) => (line.kind === 'call' && line.parent === undefined && !answered.has(line.id) ? [line.id] : [])),
        ...(fresh ? { shown: ((sections) => ({ system: systemText(sections), here: hereText(sections), tools: hands.map(declaration), parts: partsShown(sections) }))(sectionsNow()) } : {}),
        request(read) {
          const rebuilt = rebuildFor(read, to.speaking);
          const { system, here, tools, messages } = rebuilt;
          return { system, here, tools, messages: messages.map(located), ...countedOf(rebuilt), conversation: conversationOf(messages), ...thoughtIn(rebuilt, to.speaking) };
        },
        model: to.model,
        window: limits.of(to.speaking, to.window),
        ...(to.speaking === undefined ? {} : { speaking: to.speaking }),
        ...((label) => (label === undefined ? {} : { label }))(chosen ?? to.speaking),
        places: lock.places,
        confinement: lock.confinement,
        rules: homeRules,
        unread: () => unread,
        shell: shellPath,
        search,
        ...(setup.meant === undefined ? {} : { meant: setup.meant }),
        ...((about) => (about === undefined ? {} : { about }))(libraryHands.find((hand) => hand.name === 'about')),
        lines: () => writer.lines(),
        ...env,
      };
    },
    later: () => later.list(),
    sayLater(text, parts) {
      if (running === undefined) void session.send(text, parts, 'person');
      else later.add(text, parts);
    },
    takeLater(n, say) {
      const taken = later.take(n, say);
      if (taken !== undefined && say === true) void session.send(taken.text, taken.parts, 'person');
      return taken;
    },
    async compact(words) {
      if (running !== undefined) {
        roomAsked = true;
        roomWords = words;
        return undefined;
      }
      // Nothing has come since the last handoff (or the session's start): there is nothing to set aside.
      if (!worked()) return undefined;
      return begin(words ?? '', 'person', 'person', undefined, undefined, 'handoff');
    },
    steps,
    async again() {
      if (running !== undefined) throw new Error('a turn is running');
      const [was, whose] = [unsaved, gap];
      settle();
      const last = transcript(writer.lines()).turns.at(-1);
      // Its words never reached the record: they are what is asked again.
      if (whose === 'turn' || (last !== undefined && last.by === 'person' && last.again === undefined && notWritten(last.error) && !last.items.some((item) => item.kind === 'words' && item.who === 'person'))) {
        const said = later.take(undefined, true);
        if (said !== undefined) return session.send(said.text, said.parts, 'person');
        if (was === undefined) throw new Error('the words of the last turn are not there any more');
      }
      // No turn has to be asked again: what was missing is in the record now, and a goal goes on.
      if (was !== undefined && whose !== 'end') {
        if (!wakeNow()) goalTurn();
        return running ?? { reason: 'done' };
      }
      if (last === undefined || (last.state !== 'failed' && last.state !== 'lost')) throw new Error('the last turn did not fail');
      // A turn that failed left the conversation at a question to ask, unless words of the answer had come by then; one
      // cut off may have ended anywhere. The model is told what happened: its own words last would be no question.
      const told = last.state === 'lost' ? `sccode stopped during turn ${String(last.n)} (last seen at ${last.ended ?? last.started}) and runs again; the person asks you to go on from there.` : rebuildNow().messages.at(-1)?.role === 'assistant' ? `Your answer in turn ${String(last.n)} was broken off: ${last.failure === undefined && last.error !== undefined ? last.error : 'the model service failed'}. The person asks you to go on from there.` : '';
      return begin(told, 'person', 'app', undefined, undefined, { again: last.n });
    },
    goOn: () => goOnWith(),
    goesOnAt: () => (running === undefined ? goesOnAt(writer.lines())?.at : undefined),
    goOnLater(yes) {
      if (!yes) {
        if (goesOnAt(writer.lines()) === undefined) return;
        clearTimeout(wake);
        set('resume', null);
        return;
      }
      const turn = cutTurn();
      const at = canWaitUntil(turn);
      if (at === undefined) throw new Error('the model service gave no time to go on at');
      set('resume', { turn: turn.n, at });
      wakeAt(at);
    },
    askNow() {
      const now = askNow;
      askNow = undefined;
      now?.();
      return now !== undefined;
    },
    stop() {
      const wentOn = session.awaits() !== undefined;
      controller?.abort();
      haltInside();
      pressed = true;
      // Between its turns there is no turn to stop, but what goes on is the goal.
      holdGoal();
      if (running === undefined) session.goOnLater(false);
      // Members spend from this session's purse: a stop stops them too.
      crew?.stop();
      // What is at work is as it was, but its end begins nothing any more: that is told too.
      if (wentOn) emit({ kind: 'jobs', running: shell.jobs.running() });
    },
    async halt() {
      const turn = running;
      controller?.abort();
      haltInside();
      await turn;
    },
    get running() {
      return running !== undefined;
    },
    get inLine() {
      return inLine;
    },
    jobs: () => shell.jobs.running(),
    awaits() {
      if (running !== undefined || closing || letLie()) return undefined;
      const jobs = shell.jobs.list().filter((job) => job.ended === undefined && wakesUp(job) && stands(job.id)).length;
      const members = crew?.awaited(stands) ?? 0;
      // With nothing left to spend, the turn that begins ends before it asks the model anything.
      return jobs + members === 0 || !canSpend() ? undefined : { members, jobs };
    },
    services: () => services.now(),
    servicesChanged: () => services.settle(),
    jobList: () => shell.jobs.list(),
    stopJob(one) {
      endedQuietly.add(one);
      return shell.jobs.stop(one, 'by the person') === 'stopping';
    },
    endJob(one) {
      endedQuietly.add(one);
      return shell.jobs.end(one, 'by the person');
    },
    runOwn: (command) => ownRuns.run(command),
    stopOwn: (one) => ownRuns.stop(one),
    ownPrinted: (one) => ownRuns.printed(one),
    at: (one) => (one === id ? session : crew?.sessions().find((member) => member.id === one)),
    browser: browser.browsing,
    presence(away) {
      // No window is left to look at the pages: no picture is made, and pages in the person's hands go back after a while.
      if (away && memberOf === undefined) browser.browsing.unwatched();
      // Between turns it is no news: the next turn begins with the person's words, or runs unwatched and is told so.
      if (running === undefined) return;
      presenceNews = away ? 'The person has stepped away: questions to them are not answered until they are back.' : 'The person is back.';
    },
    mode: () => mode,
    setMode(next) {
      if (next === mode) return;
      changeMode(next, 'person');
      // Their choice holds from here on: the goal gives no other back.
      if (goal?.before !== undefined) {
        const { before: _before, ...rest } = goal;
        goal = rest;
        set('goal', rest);
      }
    },
    setModel(another, label, itsWindow, by) {
      following = { model: another, window: itsWindow ?? DEFAULT_WINDOW, speaking: modelOf(label) };
      chosen = label;
      if (running === undefined) takeUp();
      // The one it goes on from may be waited for up to ten minutes: the question is asked of this one instead.
      else if (askNow !== undefined) breakOff?.abort();
      set('model', label, by);
      waitsOn();
    },
    changeModel(another, label, itsWindow, gone = false, later = false) {
      wanted?.done('replaced');
      wanted = undefined;
      const to = { model: another, label, window: itsWindow ?? DEFAULT_WINDOW };
      const again = gone || notReached === modelOf(label);
      notReached = undefined;
      if (again || fits(to) || modelOf(label) === next().speaking) {
        tooLong = again && !fits(to);
        // The handoff being written for the one chosen before is not needed any more.
        if (changing) controller?.abort();
        session.setModel(another, label, itsWindow);
        return undefined;
      }
      const change = new Promise<ModelChange>((done) => (wanted = { ...to, done }));
      if (later) return change;
      waitsOn();
      if (running === undefined) void begin('', 'person', 'app', undefined, undefined, 'change');
      return change;
    },
    modelNext: () => wanted?.label,
    dropModelNext() {
      wanted?.done('replaced');
      wanted = undefined;
      set('model-next', null, 'app');
    },
    window: () => limits.of(next().speaking, next().window),
    goal: () => goal,
    goalNext: () => goalSoon,
    goalUse: () => (goal === undefined ? undefined : goalUsed(goal)),
    setGoal(text, budget, auto, given) {
      const bad = badBudget(budget);
      if (bad !== undefined) throw new Error(bad);
      const check = checkIn(given);
      const next: NextGoal = { text, budget: limitsOf(budget), ...(auto === undefined ? {} : { auto }), ...(check === undefined ? {} : { check }) };
      if (running !== undefined) {
        nextGoal(next);
        return;
      }
      startGoal(next);
      goalTurn();
    },
    goalState(state, because) {
      // The turn it waited for is over: sccode stopped in it.
      if (goalSoon !== undefined && running === undefined) startGoal(goalSoon);
      if (goalSoon !== undefined && state !== 'ended') {
        // Not begun yet, it is the one meant.
        const { held: _held, why: _why, ...next } = goalSoon;
        nextGoal(state === 'paused' ? { ...next, held: true } : next);
        return;
      }
      // Ended, neither the one to follow goes on nor the one it was to take the place of.
      noNext(() => {
        if (goal === undefined || (state === goal.state && goal.resumeAt === undefined)) return;
        // The person's word: any waiting on the model service is over, and its count starts again.
        clearTimeout(wake);
        const { why: _why, resumeAt: _at, waits: _waits, ...rest } = goal;
        setGoalTo({ ...rest, state, ...(because === undefined ? {} : { why: because }) }, because === undefined ? 'person' : 'app');
      });
      if (state !== 'active') return;
      inVain = 0;
      goalTurn();
    },
    restGoal(rests) {
      goalRests = rests;
      if (rests) return;
      const at = waitsUntil();
      if (at !== undefined) wakeAt(at);
      // What is to wake it still runs: its end does, as before.
      else if (!waking()) goalTurn();
    },
    folders: () => (memberOf === undefined ? added : folders()).map((path) => (isThere(path) ? { path } : { path, gone: true })),
    servers: () => (memberOf === undefined ? joinedNow() : (setup.leadServers?.joined() ?? [])),
    joinServer(name, only) {
      if (memberOf !== undefined || setup.servers?.all().some((one) => one.name === name) !== true) return false;
      setServers([...joinedNow(), name], only);
      return true;
    },
    leaveServer: (name) => (name === far?.place.server ? undefined : setServers(joinedNow().filter((one) => one !== name))),
    async addFolder(path) {
      const why = (): FolderWhy | undefined => cannotAdd(path, { ...ground, folders: added });
      if (why() !== undefined) return why();
      const mine = { path: real(path) };
      adding.add(mine);
      // What its repository names now is the person's: nothing has run there for them yet.
      await quietly(setup.before?.(mine.path) ?? Promise.resolve());
      if (!adding.delete(mine)) return undefined;
      const now = why();
      if (now === undefined) setFolders(together(added, real(path)));
      return now;
    },
    removeFolder(path) {
      const coming = [...adding].filter((one) => one.path === path);
      for (const one of coming) adding.delete(one);
      const left = added.filter((one) => one !== path);
      if (left.length === added.length) return coming.length > 0;
      setFolders(left);
      return true;
    },
    allow(rule) {
      allowed = [...allowed, rule];
      set('allowed', allowed.map(ruleKept));
    },
    allowed: () => allowed,
    disallow(rule) {
      const left = allowed.filter((one) => !isDeepStrictEqual(one, rule));
      if (left.length === allowed.length) return false;
      allowed = left;
      set('allowed', allowed.map(ruleKept));
      return true;
    },
    setBudget(tokens) {
      // Counted from the line the setting is written on.
      const from = writer.lines().at(-1)!.line + (running === undefined ? 1 : 0);
      budget = tokens === undefined ? undefined : { tokens, from };
      budgetShown = 100;
      set('budget', budget ?? null);
    },
    async undo(to, force = [], { keep = [], stop = [] } = {}) {
      // The turn running when the person asks is stopped; a turn asked for after this undo waits for it (`begin`).
      const turn = running;
      if (turn !== undefined) controller?.abort();
      haltInside();
      // Nothing is to begin by itself on what is taken back: not a goal, nor one asked for in the turn at work.
      if (goalSoon?.asked === true) noNext(holdGoal);
      else holdGoal();
      // What the model said of it in the turn at work is taken back with that turn.
      verdict = undefined;
      const before = undoing;
      let done!: () => void;
      undoing = new Promise<void>((resolve) => (done = resolve));
      try {
        await before;
        // Members it does not wait for as well: at work still, they would write into what is put back.
        await Promise.all([turn, crew?.halt()]);
        const ended = await Promise.all(stop.map(async ({ session: of, job }) => (await session.at(of)?.endJob(job)) ?? true));
        const on = stop.filter((_, at) => !ended[at]).map(({ job }) => job);
        if (on.length > 0) throw new Error(`these background commands were told to end and still run: ${on.join(', ')}; no file was changed`);
        const undone = await back.apply(to, { force, keep });
        // Before the record goes back: what is still at work inside a command in the background is of what was.
        endInside(undefined, true);
        // Nor is what was read in the turns undone in front of the model.
        forgetFiles();
        outside = [];
        // What was found for words now undone is not told of others.
        lookedFor = undefined;
        found = [];
        write({ kind: 'undo', to, by: 'person', ...(undone.restored.length === 0 ? {} : { restored: undone.restored }), ...(undone.kept.length === 0 ? {} : { kept: undone.kept.map((file) => ({ path: file.path, why: file.reason })) }) });
        // What the model was told by then is read from the record: said after it, it has to be said again.
        stretch = undefined;
        budgetShown = 100;
        // What went badly under a seed or with a skill on trial counts at once: the session opened next is not to begin under it.
        await quietly(judgeSkills(setup.home, history, now).then(() => judgeTrial(setup.home, history, now)));
        return undone;
      } finally {
        done();
      }
    },
    planUndo: (to) => back.plan(to),
    async takeBack(what) {
      if (running !== undefined) throw new Error('a turn is running');
      // One after another, and before a turn asked for meanwhile, as undos are.
      const before = undoing;
      let done!: () => void;
      undoing = new Promise<void>((resolve) => (done = resolve));
      try {
        await before;
        const { changed, part, ...said } = await takingBack(files)(what);
        if (changed.length === 0) return said;
        write({ kind: 'restore', by: 'person', changed, ...(part === undefined ? {} : { part }) });
        return { ...said, line: writer.lines().at(-1)!.line };
      } finally {
        done();
      }
    },
    async edit(what) {
      // One after another, and never while an undo or a restore is at the files.
      const before = undoing;
      let done!: () => void;
      undoing = new Promise<void>((resolve) => (done = resolve));
      try {
        await before;
        const result = await editing(files, what);
        if (result.change !== undefined) session.edited(result.change);
        return result;
      } finally {
        done();
      }
    },
    ofCopy: (note) => void write({ kind: 'set', what: 'copy', to: note, by: 'person' }),
    edited: (change) => void write({ kind: 'edit', by: 'person', changed: [keptChange(folder.dir, change)] }),
    async close() {
      clearImmediate(early);
      closing = true;
      ended.abort();
      haltInside();
      clearTimeout(wake);
      restOver();
      // Words that came as a turn ended begin one more, which is ended too: they are in the record. A turn just over is
      // not `running` any more while what follows from it is still written, in the same step: hence the wait first.
      await Promise.resolve();
      while (running !== undefined) {
        if (controller?.signal.aborted === false) cutByClosing = true;
        controller?.abort();
        await running;
      }
      // An undo or an edit at the files: cut off here, some would be changed and the record would not say so.
      await undoing;
      try {
        endInside(undefined, true);
        settle();
        give(results, put(append));
      } catch {
        // The record cannot be written now: a later opening says of them that they were lost.
      }
      await crew?.close();
      await redo?.close();
      await snapshots?.close();
      python.close();
      shell.close();
      await ownRuns.close();
      await Promise.all([pagesUnseen, pagesUnseenThere].map((pages) => pages.end()));
      await browser.close();
      services.close();
      stopHearingTerminals();
      await (setup.terminals === undefined ? terminals.closeAll() : terminals.endOf(id));
      await (await opening)?.close();
      if (setup.leadServers === undefined) route?.close();
      if (setup.search === undefined) await search.close();
      writer.close();
    },
  };

  // A background job's end is news for the model, before its next question; when the job asked to wake it and no turn
  // runs, a turn of the program's begins to tell it. Of one started in a turn undone since, it is told once that is back.
  let closing = false;
  /** The turn under way was ended by closing, not by the person. */
  let cutByClosing = false;
  /** The person has stopped it since its last turn began, whether or not that had ended by then. */
  let pressed = false;
  shell.jobs.onChange(() => emit({ kind: 'jobs', running: shell.jobs.running() }));
  shell.jobs.onJob((job) => emit({ kind: 'job', job }));
  // Those that ended with sccode, or whose end the model was never told of (sccode stopped first): news for it now.
  for (const job of shell.jobs.list()) {
    const told = shell.jobs.news(job.id);
    if (told !== undefined && !writer.lines().some((line) => line.kind === 'said' && line.who === 'app' && line.text?.includes(`Background job ${job.id} `) === true)) news.push({ text: told, wake: false, call: job.id });
  }
  for (const one of crew?.untold() ?? []) news.push({ ...one, wake: false });
  // What was said of the goal in the turn sccode stopped in holds. One that is to follow and go on begins once that turn has been gone on with, or is not to be (`Host.carryOn`).
  if (goalSaid?.goal !== undefined) setGoalTo(goalSaid.goal, goalSaid.by ?? 'person');
  if (goalSoon?.held === true) startGoal(goalSoon);
  shell.jobs.onEnd((job, told) => {
    if (job.wake) inVain = 0;
    try {
      endInside(job.id);
      give(results, put(append));
    } catch {
      // The record cannot be written now: they were ended all the same, and it is written with the next that can be.
    }
    if (!closing) tell(told, wakesUp(job), job.id);
  });

  return session;
}

/** The app's seed, copied into a new home. */
export const APP_SEED = readFileSync(new URL('./seed.md', import.meta.url), 'utf8');
