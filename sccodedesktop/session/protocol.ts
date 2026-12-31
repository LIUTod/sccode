/**
 * What a face (the desktop, later the service, a phone) and the host of sessions say to each other. Plain data, so
 * any transport carries it: a message port today, a local socket when the host runs on its own.
 *
 * The face asks (`Request`, with an id) and is answered once (`Response`, with the same id); the host also tells
 * (`Notice`) as things happen: every fact as it is written, the model's words as they come, turns beginning and
 * ending, and questions for the person.
 */

import type { Line, ShownPage, TurnBy, TurnLeft, TurnReason } from '@sccode/home/format';
import type { Live, TurnEnd } from '@sccode/kernel';
import type { Mode } from '@sccode/hands';
import type { BadRule, Rule } from '@sccode/home/store';

import type { AskedAbout } from './asking.ts';
import type { MemberView } from './crew.ts';
import type { ServerAsked } from './servers.ts';

export type { MemberView } from './crew.ts';
export type { PlanModel, PlanView } from './plan.ts';
export type { PlanLimit, PlanQuota, QuotaRead } from './planquota.ts';
export type { FoundView, LearningView, LearntView, LimbDetail, LimbKind, LimbProof, LimbSource, LimbState, LimbView, RedoneTask, RunCount, WatchView } from './requests/learning.ts';
export type { AgainstView, AsideView, GrowthStep, GrowthView, MarkView, OfferView, SkillTrialView, TrialView, Words } from './grown.ts';
export type { NoteAbout, NotedReview, NoteEntry, NotesPage, NotesView } from './notebook.ts';
export type { Personal } from './personal.ts';
import type { Goal, GoalBudget, GoalUse, NextGoal } from './goal.ts';
import type { FolderNow } from './folders.ts';
import type { Spoken } from './spoken.ts';
import type { AreaAnswer, AreaNotice, AreaRequest } from './requests/index.ts';
import type { TidyOutcome } from './tidy.ts';
import type { CatalogProvider } from '@sccode/model';
import type { ThinkingEffort } from '@sccode/model/thinking';
import type { Away } from './report.ts';
import type { ScheduleView } from './schedule.ts';

export type { Balance, Money } from './balance.ts';
export type { ScheduleView } from './schedule.ts';
export type { ImportEntry, ImportFailed, ImportOffer, ImportOffers, ImportSaid, ImportSource } from './requests/import.ts';
export type { Looked, LookedSkill, ServiceEdit, ServiceKey, ServiceList, ServicesRead, ServiceTested, ServiceTool, ServiceView, ServiceWhy, SkillFile, SkillFrom, SkillGone, SkillVersionView, SkillView } from './requests/extend.ts';

/** How hard the model thinks, chosen per session (the settings may give each model its own); each model has some of these (`SettingsView`, `levels`). */
export { LEVELS as THINKING, nearestOf } from '@sccode/model/thinking';
export type Thinking = ThinkingEffort;

/** What goes with the words: a file the person chose (its path; a large one stays where it is, and only that goes), a picture pasted in (its bytes, as base64), a long text pasted in, or what a session was sent before, by the copy it keeps (`files/…`). */
export type Attachment = { readonly path: string } | { readonly name: string; readonly session: string; readonly kept: string } | { readonly name: string; readonly base64: string } | { readonly name: string; readonly text: string };

/** Of an answer under way: its words and its thinking up to now. */
export interface WordsSoFar {
  readonly text: string;
  readonly thought: string;
}

export interface SessionSummary {
  readonly id: string;
  readonly project: string;
  /** The project it belongs to, when `project` is a copy of that made for it (`copies.ts`). */
  readonly belongs?: string;
  /** The person's first words in it, cut short; of a fork nothing was said in yet, the title of the one it came from; else empty. */
  readonly title: string;
  /** When its record last grew. */
  readonly updated: string;
  readonly running: boolean;
  /** Where it came from: carried on from a turn of another session, or brought in from another agent (its title there, when it last went on there). */
  readonly from?: { readonly session: string; readonly turn: number } | { readonly imported: string; readonly title?: string; readonly at?: string };
  /** Who gave it its title, when it does not go by the person's first words. `fork`: the one it came from. `learning`: it is one that sccode learns in. */
  readonly titleBy?: 'person' | 'model' | 'schedule' | 'learning' | 'fork';
  /** sccode learnt in it (its turn is begun as a schedule's is); so it stays, whatever the person calls it. */
  readonly learning?: true;
  /** Since when, as the person set it (`shelf.json`). */
  readonly pinned?: string;
  readonly archived?: string;
  /** The turn the conversation stands at: where a session carrying it on would begin. */
  readonly turn: number;
  /** What the agent said last in it, as one plain line, cut short. */
  readonly said?: string;
  /** Its last turn: who began it, how it ended and what its last answer left undone, when it began or ended. */
  readonly last?: { readonly n: number; readonly by: TurnBy; readonly state: TurnReason | 'running'; readonly left?: TurnLeft; readonly at: string; readonly error?: string };
  /** How its goal stands, when it has one that has not ended. */
  readonly goal?: { readonly text: string; readonly state: string; readonly why?: string; readonly resumeAt?: string };
}

/** The model settings as a face may show them: every field, and for keys only whether one is set, its last four letters (`keyMask`), and which other connections go by the same one (`keyWith`). */
export interface SettingsView {
  readonly default: string;
  /** Which does the small work in the background; absent: the default. */
  readonly background?: string;
  /** Which answers when the one in use keeps failing; absent: none. */
  readonly fallback?: string;
  /**
   * `service` to `ways`: what the public catalogue said of it when it was chosen there. `levels`: how hard it can be
   * told to think, from the least to the most, empty when it does not think and absent when that is not known;
   * `usual`: the level it goes by when none was chosen. `keeps`: what its service has read holds when the level is
   * changed; absent when it may not. `sees`: whether it takes pictures, by its settings, the catalogue, or what its
   * service answered since the program started; absent when not known.
   */
  readonly models: Readonly<Record<string, { readonly protocol: string; readonly model: string; readonly baseUrl?: string; readonly window?: number; readonly thinking?: string; readonly service?: string; readonly plan?: 'chatgpt'; readonly output?: number; readonly pictures?: boolean; readonly thinks?: boolean; readonly ways?: unknown; readonly levels?: readonly Thinking[]; readonly usual?: Thinking; readonly like?: string; readonly refused?: true; readonly keeps?: true; readonly sees?: boolean; readonly hasKey: boolean; readonly keyMask?: string; readonly keyWith?: readonly string[] }>>;
  /** Why the settings cannot be used yet, when they cannot. */
  readonly problem?: string;
}

/** What this computer gives sccode, each with what it means when it is missing. */
export interface ComputerView {
  /** Commands shut in by the system, or why not. */
  /** `needs`: what it would take on Linux: bwrap, or, it being installed, an AppArmor profile that lets it. */
  readonly sandbox: { readonly working: boolean; readonly kind: string; readonly why?: string; readonly needs?: 'bwrap' | 'profile' };
  /** Snapshots for undo and the history of what grows need it. */
  readonly git: boolean;
  /** The python hand needs it. */
  readonly python?: string;
  /** The browser the pages are opened in, by its name; none when none is found. */
  readonly browser?: string;
  readonly shell: string;
  readonly models: { readonly ready: boolean; readonly problem?: string };
  /** The proxy model calls and web pages go through, when one is set. */
  readonly proxy?: string;
  /** What goes through it when not everything does, as the system's own list has it: hosts of model services, `*` for every other address. */
  readonly proxyFor?: readonly string[];
  /** The system names one of a kind that cannot be used (SOCKS): what it is for is reached directly. */
  readonly proxyUnusable?: string;
}

/** One day's tokens: read anew, written, read from the cache, written to it, and all of them; and the turns begun. */
export interface UsageDay {
  readonly day: string;
  readonly tokens: number;
  readonly read: number;
  readonly written: number;
  readonly cached: number;
  readonly kept: number;
  readonly turns: number;
}

/** Tokens spent, as the records say, over so many days (`span`, 14 unless asked for more) up to today or the day asked for (`until`): by day (the person's days), by model, project and session; and the last of the days. */
export interface UsageView {
  readonly days: readonly UsageDay[];
  readonly total: Omit<UsageDay, 'day'>;
  readonly models: readonly { readonly model: string; readonly tokens: number }[];
  readonly projects: readonly { readonly project: string; readonly tokens: number }[];
  /** Those that spent the most, the most first. */
  readonly sessions: readonly UsageSession[];
  /** What sccode asked a model on its own, outside any session, by what it was for (`look`, `message`, `growth`, `review`, `tidy`, `title`), the most first. */
  readonly own: readonly { readonly what: string; readonly tokens: number }[];
  readonly today: { readonly tokens: number; readonly turns: number; readonly sessions: readonly UsageSession[] };
  /** Questions whose service did not say what they used: in none of the sums. */
  readonly unsaid?: number;
  /** Questions whose service did not say it, counted by length: in the sums. */
  readonly estimated?: number;
}
export interface UsageSession {
  readonly id: string;
  readonly title: string;
  readonly project: string;
  readonly tokens: number;
}

/** What it knows, as files a person can open: the text, and where it is. */
export interface MemoryView {
  readonly seed: { readonly path: string; readonly text: string };
  readonly person?: { readonly path: string; readonly text: string };
  readonly self?: { readonly path: string; readonly text: string };
  readonly project?: { readonly path: string; readonly text: string };
  /** A new way of working on trial (`session/trial.ts`): why, since when, how many of its turns have run of how many. */
  readonly trial?: { readonly started: string; readonly why: string; readonly turns: number; readonly of: number };
  /** The skills in use (`skills.ts`): the home's, the project's when one is given, the person's shared ones. */
  readonly skills: readonly { readonly name: string; readonly description: string; readonly path: string }[];
  /**
   * The memory's ruler (`ruler/memory.ts`): corrections in the notes, how many said again what an earlier one said, and
   * that share (the aim is none); the repeats, each with the one it repeats.
   */
  readonly corrections: { readonly total: number; readonly share: number; readonly repeated: readonly { readonly earlier: string; readonly later: string }[] };
}

/**
 * A question waiting for the person. For a key, with what the lock saw (`asking.ts`): the parts of a command that made
 * it ask, what in it cannot be taken back (then `rule` is absent and a yes is for this once), a file's change.
 */
export interface Asked extends AskedAbout {
  readonly question: number;
  /** Since when it waits; an older service does not say. */
  readonly at?: string;
  readonly session: string;
  /**
   * A yes for something held back, an answer in words, proof to a page that a person is there (given on the page itself,
   * null passes over it), or what ssh asks of a server the session adds (`server`): what is given goes to ssh, a yes to
   * its key being any word; null gives the way in up.
   */
  readonly kind: 'key' | 'answer' | 'page' | 'server';
  readonly text: string;
  /** For `page`: which it is. */
  readonly page?: ShownPage;
  /** For `server`: which it is, and what is asked. */
  readonly server?: ServerAsked;
  /** The rules a yes would keep, one a line, when it can be kept. */
  readonly rule?: string;
  readonly options?: readonly string[];
  /** Several of the options may be chosen. */
  readonly multiple?: true;
  /** The member of that session that asks, by its name. */
  readonly member?: string;
}

/**
 * What of the file of the person's rules (`path`) cannot be used: the entries that hold nothing, by their place in it
 * (`bad`); or why none of it can be read (`problem`): then every step is asked about, whatever the mode.
 */
export interface RulesWrong {
  readonly path?: string;
  readonly bad?: readonly BadRule[];
  readonly problem?: string;
}

/** What the person gave: a yes or a no to a key; to a question their answer, or the options they chose where several may be; null: they passed over it. */
export type GivenAnswer = boolean | string | readonly string[] | null;

/** A record a fork carries on from: whose, the turn it stands at for the fork, its title, its lines. */
export interface Carried {
  readonly session: string;
  readonly turn: number;
  readonly title: string;
  readonly lines: readonly Line[];
}

export type Request =
  /** An area's request (`requests/`). */
  | ({ readonly id: number } & AreaRequest)
  | { readonly id: number; readonly kind: 'sessions' }
  /**
   * `inParts`: one with a long record may be answered by a `glance` of its end; its record is then asked for a part at a
   * time (`record`), and it is opened with `had`, the lines the window has: the answer has those after them.
   */
  | { readonly id: number; readonly kind: 'open'; readonly session?: string; readonly project?: string; readonly inParts?: true; readonly had?: number }
  | { readonly id: number; readonly kind: 'record'; readonly session: string; readonly part: number }
  | { readonly id: number; readonly kind: 'send'; readonly session: string; readonly text: string; readonly attachments?: readonly Attachment[] }
  | { readonly id: number; readonly kind: 'stop'; readonly session: string }
  /** The members a session gave tasks (`crew.ts`); told again as a notice when one of them changes. */
  | { readonly id: number; readonly kind: 'members'; readonly session: string }
  /** The person sets the session's working memory aside now (`session.ts`, `compact`); `words`: what they said to keep. */
  | { readonly id: number; readonly kind: 'compact'; readonly session: string; readonly words?: string }
  /**
   * `force`: files put back though the plan leaves them; `keep`: files left though it puts them back; `stop`: background
   * commands ended first.
   */
  | { readonly id: number; readonly kind: 'undo'; readonly session: string; readonly to: number; readonly force?: readonly string[]; readonly keep?: readonly string[]; readonly stop?: readonly { readonly session: string; readonly job: string }[] }
  | { readonly id: number; readonly kind: 'mode'; readonly session: string; readonly mode: Mode }
  | { readonly id: number; readonly kind: 'budget'; readonly session: string; readonly tokens: number | null }
  /** The public model catalogue as this computer has it, at once (`catalogue.ts`); `refresh`: pulled anew now, for the face to ask when the one it has is more than a day old. */
  | { readonly id: number; readonly kind: 'catalog'; readonly refresh?: boolean }
  /** A goal (`goal.ts`): set one with its budget, or pause it, set it going again, end it. Answered with the goal as it stands. */
  | { readonly id: number; readonly kind: 'goal'; readonly session: string; readonly set?: { readonly text: string; readonly budget: GoalBudget; /** Worked on in `ask` where the person is asked each time (`careful`); back to that after. */ readonly auto?: boolean; /** A command that passes when it is reached. */ readonly check?: string }; readonly state?: 'active' | 'paused' | 'ended' }
  /** Another of the settings' models, from the session's next question on. */
  | { readonly id: number; readonly kind: 'model'; readonly session: string; readonly name: string }
  /** How hard the model thinks in this session, from its next question on; null: as the settings say. */
  | { readonly id: number; readonly kind: 'thinking'; readonly session: string; readonly level: Thinking | null }
  | { readonly id: number; readonly kind: 'close'; readonly session: string }
  /**
   * `remember` with a yes: the rule the question offered holds for this session, or from now on (`rules.json`).
   * `words`: what the person said with it (to a key why not, to a question what they wrote beside the options they
   * chose), told to the model with the answer.
   */
  | { readonly id: number; readonly kind: 'answer'; readonly question: number; readonly value: GivenAnswer; readonly remember?: 'session' | 'always'; readonly words?: string }
  /** A session as a person reads it (`export.ts`): Markdown of the conversation as it stands, with its headings in their language. */
  | { readonly id: number; readonly kind: 'export'; readonly session: string; readonly language?: 'zh' | 'en' }
  /** The notes tidied now (`tidy.ts`): a draft from the default model, checked, applied whole or not at all. */
  | { readonly id: number; readonly kind: 'tidy' }
  /** The person's rules (`rules.json`); `remove`: the one in that place taken away first. */
  | { readonly id: number; readonly kind: 'rules'; readonly remove?: number }
  /**
   * The person is away (or back). While away, no question waits: each is settled at once as "no one can be asked",
   * so the lock refuses what needs a yes (recorded) and the work goes on with what it allows. Questions waiting when
   * the person leaves are settled the same way.
   */
  | { readonly id: number; readonly kind: 'presence'; readonly away: boolean }
  | { readonly id: number; readonly kind: 'schedules' }
  /** What grew and why: the history of the seed, notes and skills, newest first. */
  | { readonly id: number; readonly kind: 'history'; readonly limit?: number }
  /** One change in the history (a note, the seed, a skill) taken back by the person, as a change of its own. */
  | { readonly id: number; readonly kind: 'revert'; readonly change: string }
  /** A new session that carries on from turn `turn` of another, reading its record, never copying it. */
  | { readonly id: number; readonly kind: 'fork'; readonly session: string; readonly turn: number }
  /** Brings the earlier scream-code's notes and skills in (the same formats): no line twice, no skill replaced. */
  | { readonly id: number; readonly kind: 'import-grown' }
  /** What this computer gives sccode: the sandbox, git, Python, the shell, models, a proxy. */
  | { readonly id: number; readonly kind: 'computer' }
  /** Tokens spent over the last `span` days (14 without it), by day, model, project and session; with `until` (`2026-12-17`), over so many days up to that one. */
  | { readonly id: number; readonly kind: 'usage'; readonly span?: number; readonly until?: string }
  /** The questions waiting for the person now (a face that connects late was not told them). */
  | { readonly id: number; readonly kind: 'questions' }
  /** What happened since a moment (the person left, the app was last opened): every session that moved since. */
  | { readonly id: number; readonly kind: 'report'; readonly since: string }
  | { readonly id: number; readonly kind: 'remove-schedule'; readonly schedule: string }
  | { readonly id: number; readonly kind: 'settings' }
  /** Contents a session kept (`files/<hash>`): what a file was before and after a hand changed it, a long output, a picture. */
  | { readonly id: number; readonly kind: 'kept'; readonly session: string; readonly path: string }
  /** What it knows: the seed, and the notes about the person, working together, and a project. */
  | { readonly id: number; readonly kind: 'memory'; readonly project?: string }
  /**
   * One short question to a model in the settings, to see that it answers: how long it took, how soon it began, and
   * its first words; or why it did not. Spends a few dozen tokens, on the person's click.
   */
  | { readonly id: number; readonly kind: 'test-model'; readonly name: string }
  /**
   * One note the person no longer wants kept: `line` exactly as the memory view gave it, in the notes about the
   * person, about working together, or about a project. Recorded in the history, so it can be taken back.
   */
  | { readonly id: number; readonly kind: 'forget'; readonly about: 'person' | 'self' | 'project'; readonly project?: string; readonly line: string }
  | {
      readonly id: number;
      readonly kind: 'save-settings';
      readonly models: { readonly default: string; readonly models: Readonly<Record<string, { readonly protocol: string; readonly model: string; readonly baseUrl?: string; readonly window?: number; readonly thinking?: string }>> };
      /** Keys to set by model name; null removes one. Keys not named are left as they are. */
      readonly keys?: Readonly<Record<string, string | null>>;
    };

export type Response =
  /** An area's answer (`requests/`). */
  | ({ readonly id: number; readonly ok: true } & AreaAnswer)
  | { readonly id: number; readonly ok: true; readonly sessions: readonly SessionSummary[] }
  /** An open session; `window`: its model's context window in tokens. */
  /**
   * A session opened. `member`: it is a member's (`crew.ts`), whose lead's session writes it; the person can read it,
   * speak to it and stop it, and its mode and model are its lead's to choose. `carried`: for a fork, the records of the sessions it carries on from, oldest first, each to be
   * read as standing at `turn`. `folders`: those it works in beside its project, when there are any (`folders.ts`). `servers`: those of the person's it is joined to, by name (`servers.ts`).
   * `spoken`: what was said to it and is not in its record yet. `unsaved`: why its record could not be written, when something is missing in it. `goalNext`: a goal set while the turn runs, which begins when that ends. `modelNext`: the model chosen that waits for a handoff to be written by the one in use, by its name in the settings; an older service does not say. `live`: of an answer under way, the words so far; what follows is told as it comes.
   */
  | { readonly id: number; readonly ok: true; readonly session: string; readonly lines: readonly Line[]; /** Of so many before them: the window has those (`open`). */ readonly had?: number; readonly running: boolean; readonly mode: Mode; readonly model: string; readonly window: number; readonly thinking?: Thinking; readonly carried?: readonly Carried[]; readonly folders?: readonly FolderNow[]; readonly servers?: readonly string[]; readonly member?: { readonly lead: string; readonly name: string }; readonly spoken?: readonly Spoken[]; readonly unsaved?: string; readonly goalNext?: NextGoal; readonly modelNext?: string; readonly live?: WordsSoFar }
  /** Of a session with a long record: the turns at its end, by their lines (`opening.ts`). */
  | { readonly id: number; readonly ok: true; readonly glance: { readonly project: string; readonly lines: readonly Line[] } }
  /** A part of a record; whether others follow. */
  | { readonly id: number; readonly ok: true; readonly part: readonly Line[]; readonly more: boolean }
  /** Another model chosen: its context window. */
  /** The window of the model in use. `waits`: the conversation is too long for the one chosen; the one in use writes a handoff first, and a `model` notice says what came of it. */
  | { readonly id: number; readonly ok: true; readonly window: number; readonly waits?: true }
  /** The model catalogue: the providers it lists that can be reached, when it was pulled, and why it could not be now. */
  | { readonly id: number; readonly ok: true; readonly catalog: readonly CatalogProvider[]; readonly at?: string; readonly problem?: string }
  /** The session's goal as it stands, after a `goal` request; none when it has none. `mode`: a goal may change it (`auto`). */
  | { readonly id: number; readonly ok: true; readonly goal: Goal | null; readonly mode: Mode; readonly used?: GoalUse & { /** Which turns of the session are its own, the first of them first (`used`). */ readonly its: readonly number[] } }
  /** A model tried: it answered. */
  | { readonly id: number; readonly ok: true; readonly tested: { readonly ms: number; readonly firstMs?: number; readonly said: string } }
  | { readonly id: number; readonly ok: true; readonly restored: readonly string[]; readonly kept: readonly { readonly path: string; readonly why: string; readonly reason?: 'changed' | 'gone' | 'others' | 'refused' }[]; readonly partial?: { readonly turns: readonly number[]; readonly why: string; readonly folders?: readonly string[] } }
  | { readonly id: number; readonly ok: true; readonly settings: SettingsView }
  /** A kept file: text when it is UTF-8, otherwise its size; `base64` for a picture. */
  | { readonly id: number; readonly ok: true; readonly text?: string; readonly base64?: string; readonly bytes: number }
  | { readonly id: number; readonly ok: true; readonly memory: MemoryView }
  | { readonly id: number; readonly ok: true; readonly computer: ComputerView }
  | { readonly id: number; readonly ok: true; readonly usage: UsageView }
  | { readonly id: number; readonly ok: true; readonly questions: readonly Asked[] }
  /** A session exported, as Markdown; `title`: what it is called there, for the name of its file. A service of earlier code does not say it. */
  | { readonly id: number; readonly ok: true; readonly markdown: string; readonly title?: string }
  /** How the notes' tidying went: what was moved, merged, retired, or why none of it was applied; what it cost. */
  | { readonly id: number; readonly ok: true; readonly tidied: TidyOutcome }
  /** The person's rules, in order, with what of their file cannot be used. */
  | ({ readonly id: number; readonly ok: true; readonly rules: readonly Rule[] } & RulesWrong)
  | { readonly id: number; readonly ok: true; readonly grown: { readonly notes: number; readonly skills: number } }
  | { readonly id: number; readonly ok: true; readonly history: readonly { readonly id: string; readonly at: string; readonly message: string; readonly files: readonly string[] }[] }
  | { readonly id: number; readonly ok: true; readonly forked: string }
  /** `spent`: the session's tokens since its budget was set (ever, without one), its members' counted in; `beside`: of those, what is not in its own record (members, side questions). */
  | { readonly id: number; readonly ok: true; readonly members: readonly MemberView[]; readonly spent: number; readonly beside: number }
  /** A compaction: begun as a turn of its own, to come before the running turn's next question, or nothing to set aside. */
  | { readonly id: number; readonly ok: true; readonly compacting: 'turn' | 'next' | 'nothing' }
  | { readonly id: number; readonly ok: true; readonly schedules: readonly ScheduleView[] }
  /** `at`: the time it was due; `noted`: when it was noted that it had not run, which a service of earlier code, used until its turns end, does not say. */
  | { readonly id: number; readonly ok: true; readonly report: readonly (SessionSummary & Away)[]; readonly missed?: readonly { readonly schedule: string; readonly task: string; readonly project: string; readonly at: string; readonly noted?: string; readonly why: string; readonly times: number }[] }
  | { readonly id: number; readonly ok: true }
  | { readonly id: number; readonly ok: false; readonly error: string };

export type Notice =
  /** An area's notice (`requests/`). */
  | AreaNotice
  | { readonly notice: 'fact'; readonly session: string; readonly line: Line }
  | { readonly notice: 'live'; readonly session: string; readonly live: Live }
  /** Background jobs of a session running now, its members' among them, for a face to show; the service does not leave while there are any. */
  | { readonly notice: 'jobs'; readonly session: string; readonly running: number }
  /**
   * `goesOn`: it ended, and something it left at work (a member, a command) begins the next when that ends. `learns`: it
   * was one sccode learnt in by itself, and no work the person waits for.
   */
  | { readonly notice: 'turn'; readonly session: string; readonly running: boolean; readonly end?: TurnEnd; readonly goesOn?: true; readonly learns?: true }
  /** A model chosen (`name`) for a conversation too long for it: in use now, with its window, or the one before `stays`, no handoff having been written, or `name` having been removed from the settings meanwhile. */
  | { readonly notice: 'model'; readonly session: string; readonly name: string; readonly model?: string; readonly window?: number; readonly stays?: 'stopped' | 'failed' | 'removed'; readonly error?: string }
  /** Words said to it are on their way into its record, or have reached it: those that have not. */
  | { readonly notice: 'spoken'; readonly session: string; readonly spoken: readonly Spoken[] }
  /** A goal was set while a turn runs, and begins when that ends; without `goal`, none waits for it any more. */
  | { readonly notice: 'goal-next'; readonly session: string; readonly goal?: NextGoal }
  /** Its record could not be written, and `why`: something of it is missing there. Without it, nothing is any more. */
  | { readonly notice: 'unsaved'; readonly session: string; readonly why?: string }
  /** What of the person's rules cannot be used, found as they were read for a step; nothing named: all of them can again. */
  | ({ readonly notice: 'rules' } & RulesWrong)
  /** The lock needs a key (`key`), or the agent asks the person something (`answer`). Answered by `answer`. */
  /** `rule`: for a key, the rule a yes "for this session" or "from now on" would become, in words. */
  /** `options`: for an answer, the answers the model offers to choose from (the person may write their own). */
  | ({ readonly notice: 'question' } & Asked)
  /** A session's members as they stand now, when one of them, or what was spent beside the session, changed (at most a few times a second). */
  | { readonly notice: 'members'; readonly session: string; readonly members: readonly MemberView[]; readonly spent: number; readonly beside: number }
  /** A question no longer waits (answered elsewhere, or its turn stopped). */
  | { readonly notice: 'settled'; readonly question: number }
  /** A schedule came due: the session it runs in, or why it could not run, and for one not begun at all the time it was due. */
  | { readonly notice: 'scheduled'; readonly schedule: string; readonly session?: string; readonly error?: string; readonly due?: string };
