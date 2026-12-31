/**
 * What each area of the host is given, and what it gives back (`session/requests/`). The host itself (`host.ts`) keeps
 * the sessions, the person's questions and the beat; an area answers its own requests, and may listen to sessions and
 * to the beat. Areas do not reach into each other: what two of them need is in the store, the session or here.
 */

import type { Confinement, Terminals } from '@sccode/hands';
import type { History, Home, Search, Schedule } from '@sccode/home/store';
import type { Part } from '@sccode/home/format';
import type { Model } from '@sccode/kernel';

import type { Allowance } from '../allowance.ts';
import type { Connections } from '../connect.ts';
import type { SkillBook } from '../skillbook.ts';
import type { Digests } from '../digest.ts';

import type { HostSetup } from '../host.ts';
import type { Installer } from '../install.ts';
import type { LearnOpened, LearnOpening } from '../learner.ts';
import type { RepositoryThere } from '../farrepository.ts';
import type { Programs } from '../programs.ts';
import type { Attachment, Notice, SessionSummary, SettingsView } from '../protocol.ts';
import type { Servers } from '../servers.ts';
import type { Session, SessionEvent } from '../session.ts';

export interface HostParts {
  readonly home: Home;
  readonly setup: HostSetup;
  /** How this computer shuts commands in, or why it does not. */
  readonly confinement: Confinement;
  /** The home's history of what grows: every change an area makes to notes, the seed or skills is kept in it. */
  readonly history: History;
  /** Puts skills in the home, looked at first (`install.ts`): one for all, for what it holds meanwhile is cleared when it opens. */
  readonly installer: Installer;
  /** The outside services, the person's hand on them and the sessions' (`connect.ts`). */
  readonly connections: Connections;
  /** The skills with their versions (`skillbook.ts`). */
  readonly book: SkillBook;
  /** What was said, in every session: finding it (`home/store/search.ts`). */
  readonly search: Search;
  /** Every terminal, the person's and the agents' (`hands/terminal/`). */
  readonly terminals: Terminals;
  /** The person's servers, watched (`servers.ts`). */
  readonly servers: Servers;
  /** What a project's repository would have git run, and what of it the person knows (`programs.ts`). */
  readonly programs: Programs;
  /** Where a project on a server lies, for the acts on its repository; undefined for one of this computer. */
  readonly repositoryThere: RepositoryThere;
  readonly now: () => Date;
  /** The person's own, as their shell has it. */
  readonly environment: () => Promise<Readonly<Record<string, string | undefined>>>;
  readonly tell: (notice: Notice) => void;
  /** Something was spent beside a session, on its purse: told with its members, soon. */
  spentBeside(session: string): void;
  /** The sessions open now. */
  sessions(): readonly Session[];
  /** One that is open; throws, saying so, when it is not. */
  known(id: string): Session;
  /** One of the person's sessions, opened when it is not. */
  opened(id: string): Session;
  /** The person's own sessions, oldest first: members' are not among them. */
  own(): readonly string[];
  /** Whose member a session is; undefined for one of the person's own. */
  leadOf(id: string): { readonly lead: string; readonly name: string } | undefined;
  summary(id: string): SessionSummary;
  /** What goes with the person's words, kept in the session's `files/`: as parts of what they say. */
  attach(session: Session, attachments: readonly Attachment[]): readonly Part[];
  /** What every session's record comes to, kept up to date (`digest.ts`). */
  readonly digests: Digests;
  /** Closes one that is open, ending what runs in it and beside it. */
  close(id: string): Promise<void>;
  /** Runs a schedule now in a session of its own, unwatched, with its purse; `due`: the time it is for. Noted either way. */
  runSchedule(schedule: Schedule, due?: Date): Session;
  /** Opens a session to learn in, unwatched and read-only but for the agent's own skills and notes (`learner.ts`); undefined while nothing is to begin by itself. */
  learn(its: LearnOpening): LearnOpened | undefined;
  /** What holds for the schedules together: all paused, the day's limit and what was spent of it (`allowance.ts`). */
  readonly allowance: Allowance;
  /** A model the person set up, ready to ask (the default without a name); undefined when there is none. */
  model(name?: string): { readonly name: string; readonly model: Model; readonly window?: number } | undefined;
  /** The one the person chose for the small work in the background (`models.json`, `background`); the default when they chose none. `session`: whose words it is to read; a model at hand keeps those said to it. */
  background(session?: string): { readonly name: string; readonly model: Model; readonly window?: number } | undefined;
  /** The model settings as a face may show them. */
  settings(): SettingsView;
  /** A connection's settings or key changed, or it is gone: the sessions open with it go by that from their next question. `''`: the default was chosen; `back`: it is put back, with the sessions that had it. */
  remake(name: string, back?: boolean): void;
}

export interface HostArea<R extends { readonly kind: string }, A> {
  readonly kinds: readonly R['kind'][];
  /** Answers one of its requests; what it throws is told to the face as the reason. */
  handle(request: R): A | Promise<A>;
  /** Every half minute while the computer is awake. */
  beat?(now: Date): void | Promise<void>;
  /** Anything a session open in the host says. */
  heard?(session: Session, event: SessionEvent): void;
  /** The computer slept, and is awake again: a beat is heard two minutes on. */
  woke?(): void;
  /** Nothing is to begin or go on by itself any more (`Host.rest`); `false`: it may again. */
  rests?(rests: boolean): void;
  /** A session is about to be moved away: what the area runs beside it ends. */
  leaves?(session: string): void | Promise<void>;
  close?(): void | Promise<void>;
}
