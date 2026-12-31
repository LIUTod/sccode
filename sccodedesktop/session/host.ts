/**
 * The host of sessions: one per running sccode, serving every face over the protocol (`protocol.ts`). It opens and
 * keeps sessions, turns what happens in them into notices, puts the lock's and the agent's questions to whichever
 * face answers first, and reads and writes the model settings (never showing a key, only whether one is set).
 */

import { appendFileSync, closeSync, copyFileSync, cpSync, existsSync, lstatSync, mkdirSync, openSync, readFileSync, readSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { homedir, userInfo } from 'node:os';
import { basename, extname, join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';

import { belongsTo, readLines, rebuild, type Line, type Part, type SessionFact, type ShownPage } from '@sccode/home/format';
import { AGENT, VERSION } from '@sccode/home/identity';
import { addRule, BadSettings, changeModels, defaultHome, due, homeModels, lastTurn, listSessions, removeRule, rulesNow, rulesOfRecord, settleAfterSleep, markMissed, markRan, openHistory, openHome, readRecord, readRecordInParts, readSchedules, removeSchedule, openSearch, sessionFolder, type Home, type Models, type ModelSettings, keepSession, localZone, noteRun, readRuns, type ReadRecord, type Rule, type RulesNow, type Schedule } from '@sccode/home/store';
import { browserOn, defaultShell, describeRule, endAsked, findConfinement, findPython, keep, onPath, personsEnvironment, Terminals, textIn, type Confinement, type Environment, type Mode, real } from '@sccode/hands';
import type { Cost, Model } from '@sccode/kernel';
import { endedBy, openAllowance, spentThen } from './allowance.ts';
import { askedAbout, type AskedAbout } from './asking.ts';
import { isNear, type FetchJson } from './connecting.ts';
import { MOST_AHEAD_MS } from './cutoff.ts';
import { commandsIn, goesOn } from './doing.ts';
import { goalGoesOn, goalOf } from './goal.ts';
import { exportInSlices, othersGoOn, type ExportAbout } from './export.ts';
import { lastSaid } from './folders.ts';
import { catalogueOf, keepCatalogue, keptCatalogue } from './catalogue.ts';
import { openLevels } from './levels.ts';
import { learntTurns, type LearnOpened, type LearnOpening } from './learner.ts';
import { openLimits } from './limits.ts';
import { lastTidy, notesHash, tidyDue, tidyNotes } from './tidy.ts';
import { counting } from './tokens.ts';
import { notesIn, repeatedCorrections } from '@sccode/ruler/memory';
import { CATALOG_URL, connect, noteSystemResume, takesPictures } from '@sccode/model';
import { otherWay, systemProxies, unusableProxy, wayTo } from '@sccode/model/proxy';

import { THINKING, type Asked, type Attachment, type Carried, type ComputerView, type GivenAnswer, type MemoryView, type Notice, type Request, type Response, type SessionSummary, type SettingsView, type Thinking, type UsageView, type WordsSoFar } from './protocol.ts';
import { hostAt, maskOf, originAt } from './keys.ts';
import { machineHere } from './machine.ts';
import { hostedSearch } from './hosted.ts';
import { looksByItself, meant } from './meant.ts';
import { copyAt, lastNote } from './copies.ts';
import { knowFolder } from './moved.ts';
import { repositoriesThere } from './farrepository.ts';
import { programsOf } from './programs.ts';
import { goalFileIn, goalSaidIn } from './nextgoal.ts';
import { openNotebook } from './notebook.ts';
import { LONG, Openings } from './opening.ts';
import { foldersTo, pathsOf, projectNotesFile } from './prompt.ts';
import type { RepositoriesSetup } from './repository.ts';
import { groundHere } from './repositoryground.ts';
import { findSkills, usable } from './skills.ts';
import { oldGrown, oldHome } from './from-scream-code.ts';
import { openInstaller } from './install.ts';
import { whileAway } from './report.ts';
import { dayIn, openDigests } from './digest.ts';
import { describeEvery, nameOf, scheduleView } from './schedule.ts';
import { empty, shelfOf, summaryOf, titles } from './summary.ts';
import { noteSpent, readSpent, usageOf } from './usage.ts';
import { openConnections } from './connect.ts';
import { openSkillBook } from './skillbook.ts';
import { projectOf } from './requests/extend.ts';
import { openAreas } from './requests/index.ts';
import { wrongIn } from './requests/settings.ts';
import { sidesOf } from './side.ts';
import { Places } from './atonce.ts';
import { APP_SEED, openSession, type Session, type SessionEvent, type SessionSetup } from './session.ts';
import { CHECK_TOKENS, checkOf, namedIn, openServers, pointedAt, type ServerAsked, type ServersSetup } from './servers.ts';
import { standInFrom } from './standin.ts';
import { connectionOf } from './start.ts';
import { trialProgress } from './trial.ts';
import { planned } from './plan.ts';
import { foundIn, whoDraws, type Draws } from './drawing.ts';
import type { QuotaRead } from './planquota.ts';

export interface HostSetup {
  /** The home; `~/.sccode` (or `SCCODE_HOME`) by default. */
  readonly home?: string;
  /** Pulls the public model catalogue (parsed JSON); from its address on the web by default. */
  readonly pullCatalog?: (had: boolean) => Promise<unknown>;
  /** Fetches the list of models an address offers (`connecting.ts`); over the web by default. */
  readonly fetchJson?: FetchJson;
  /** Who says what is left of the person's plan, instead of the program on this computer that knows. */
  readonly planQuota?: () => Promise<QuotaRead>;
  /** Who draws pictures, instead of the program on this computer that does; `false`: no one. */
  readonly draws?: Draws | false;
  readonly confinement?: Confinement;
  /** Makes a model from its settings; the model side's own connection by default. */
  readonly connect?: (name: string, settings: ModelSettings) => { readonly model: Model; readonly window?: number };
  readonly shell?: string;
  readonly env?: Environment;
  /** For trying the app: what answers in the place of the hosts' command line tools (`repository.ts`). */
  readonly tools?: RepositoriesSetup['tools'];
  /** The person's own folder, for their instructions for every agent (`~/.agents/AGENTS.md`); not read when absent. */
  readonly user?: string;
  readonly now?: () => Date;
  readonly timeZone?: string;
  /** How often schedules are looked at; 30 s by default, 0 for never (they can still be run with `tick`). */
  readonly scheduleEveryMs?: number;
  /** The earlier scream-code's home, to bring sessions and notes in from. */
  readonly oldHome?: string;
  /** Another catalogue of other agents than ours (`import/catalog.ts`). */
  readonly agents?: string;
  /** Whether this computer is on mains power, undefined when that cannot be told: learning by itself waits for it (`learner.ts`). Without one it cannot be told. */
  readonly onMains?: () => Promise<boolean | undefined>;
  /** Where the person reads the sessions this host opens: the sccode window (said to the model, `prompt.ts`). */
  readonly face?: 'window';
  /** For trying the app: what stands for the system's ssh, the folder of the person's its settings are in, and how often is looked. */
  readonly servers?: Pick<ServersSetup, 'ssh' | 'person' | 'paces'>;
  /** So many members work at once, whatever this computer has room for: for trying the app, which is the same everywhere then. */
  readonly places?: number;
  /** The person's terminals start without their own start-up files and history: for trying the app, which must not touch them. */
  readonly plainShells?: true;
}

/** How long after a pull that failed it is tried once more. */
const CATALOG_AGAIN = 800;
/** What the catalogue's address called the one it gave last. */
let catalogTag: string | undefined;
/** The public model catalogue from its address on the web (`model/catalog.ts`); undefined when it is still the one `had`. */
async function pullCatalog(had: boolean): Promise<unknown> {
  const response = await fetch(CATALOG_URL, { headers: { 'user-agent': AGENT, ...(had && catalogTag !== undefined ? { 'if-none-match': catalogTag } : {}) }, signal: AbortSignal.timeout(60_000) });
  if (response.status === 304) return undefined;
  if (!response.ok) throw new Error(`its address answered ${String(response.status)}`);
  const pulled: unknown = await response.json();
  catalogTag = response.headers.get('etag') ?? undefined;
  return pulled;
}

export interface Host {
  readonly home: Home;
  handle(request: Request): Promise<Response>;
  /** Runs the schedules that are due now. */
  tick(now?: Date): Promise<void>;
  /**
   * Carries on the turns the program stopped in with no one watching:
   * for the service to call as it starts. Gives the sessions carried on.
   */
  carryOn(now?: Date): string[];
  /**
   * With no window left and none to be done without: what goes on by itself (a goal's next turn, a turn set for later, a
   * schedule) begins no more; a turn at work ends as it would, but for one learning by itself, which makes way.
   * `false`: it goes on.
   */
  rest(rests: boolean): void;
  /** Whether something goes on now that the person need not be there for (`doing.ts`, `goesOn`). */
  atWork(): boolean;
  /** What is open and at work, by kind, in numbers alone: for the service's log. */
  counts(): Readonly<Record<'sessions' | 'turns' | 'steps' | 'members' | 'background commands' | 'terminals', number>>;
  /** Where the model services that are set up are served: the system may have a proxy for each. */
  addresses(): string[];
  /** Tidies the notes if it is due tonight (`tidy.ts`); the service's beat calls it. */
  tidyTonight(): Promise<void>;
  close(): Promise<void>;
}

/** Why a goal stands still that was being worked on when sccode closed (`goalview.ts` has the window's words for it). */
const NOT_TAKEN_UP = 'sccode was closed, and it was not taken up again';

/** The most one picture or file kept with words may weigh. A file with a place on this computer that weighs more stays there. */
export const ATTACHMENT_BYTES = 20 * 1_048_576;

const PICTURES: Readonly<Record<string, string>> = { '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif', '.webp': 'image/webp' };

/** The start of a record, enough for its summary without reading all of it. */
function head(path: string, bytes = 65_536): string {
  const fd = openSync(path, 'r');
  try {
    const buffer = Buffer.alloc(bytes);
    const read = readSync(fd, buffer, 0, bytes, 0);
    return buffer.subarray(0, read).toString('utf8');
  } finally {
    closeSync(fd);
  }
}

/** How long the model's words, and what running commands print, are gathered before they are told (one frame). */
export const GATHER_MS = 16;
/**
 * The most a command's live output says in one frame: its latest part. The whole output is kept in the session (the
 * call's result says where); a command printing gigabytes a second must not flood the channel or the face showing it.
 */
export const LIVE_CHARACTERS = 16 * 1024;

/** The words of the answers under way, by session (a member's too), for a face that opens one meanwhile: gone once they are written, or asked for again. */
function wordsUnderWay(): { heard: (session: string, event: SessionEvent) => void; of: (session: string) => { readonly live?: WordsSoFar } } {
  const words = new Map<string, WordsSoFar>();
  const heard = (session: string, event: SessionEvent): void => {
    if (event.kind === 'member') return heard(event.member, event.event);
    if (event.kind === 'live' && event.event.kind === 'delta') {
      const { text, thought } = words.get(session) ?? { text: '', thought: '' };
      const { part } = event.event;
      if (part.type === 'text') words.set(session, { text: text + part.text, thought });
      else if (part.type === 'think') words.set(session, { text, thought: thought + part.text });
    } else if ((event.kind === 'live' && event.event.kind === 'retry') || (event.kind === 'turn' && !event.running) || (event.kind === 'fact' && event.line.kind === 'said' && (event.line.who === 'agent' || event.line.who === 'app'))) words.delete(session);
  };
  return { heard, of: (session) => (words.has(session) ? { live: words.get(session)! } : {}) };
}

/**
 * Tells notices, with the model's words gathered: what arrives within a frame goes out as one, and whatever is held
 * goes out before any other notice of its session, so nothing (a question, a fact) overtakes the words before it.
 */
function gathering(tell: (notice: Notice) => void): { tell: (notice: Notice) => void; flush: () => void } {
  const held = new Map<string, { type: 'text' | 'think'; text: string }>();
  /** The call a session's model is writing: only how it stands now is told. */
  const writing = new Map<string, Notice & { readonly notice: 'live' }>();
  /** What running commands printed this frame, by session and call: the latest part, and how much before it was dropped. */
  const printed = new Map<string, Map<string, { text: string; dropped: number }>>();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const flushOne = (session: string): void => {
    const words = held.get(session);
    if (words !== undefined) {
      held.delete(session);
      tell({ notice: 'live', session, live: { kind: 'delta', part: { type: words.type, text: words.text } } });
    }
    const call = writing.get(session);
    if (call !== undefined) {
      writing.delete(session);
      tell(call);
    }
    const calls = printed.get(session);
    if (calls === undefined) return;
    printed.delete(session);
    for (const [call, { text, dropped }] of calls) tell({ notice: 'live', session, live: { kind: 'progress', call, text: dropped === 0 ? text : `[… ${String(dropped)} characters not shown …]\n${text}` } });
  };
  const flush = (): void => {
    if (timer !== undefined) clearTimeout(timer);
    timer = undefined;
    for (const session of new Set([...held.keys(), ...writing.keys(), ...printed.keys()])) flushOne(session);
  };
  return {
    flush,
    tell(notice) {
      if (notice.notice === 'live' && notice.live.kind === 'progress') {
        const calls = printed.get(notice.session) ?? printed.set(notice.session, new Map()).get(notice.session)!;
        const was = calls.get(notice.live.call) ?? { text: '', dropped: 0 };
        const text = was.text + notice.live.text;
        let over = Math.max(0, text.length - LIVE_CHARACTERS);
        // Not between the two halves of a character outside the basic plane.
        if (over > 0 && over < text.length && (text.charCodeAt(over) & 0xfc00) === 0xdc00) over += 1;
        calls.set(notice.live.call, { text: text.slice(over), dropped: was.dropped + over });
        timer ??= setTimeout(flush, GATHER_MS);
        return;
      }
      if (notice.notice === 'live' && notice.live.kind === 'writing') {
        writing.set(notice.session, notice);
        timer ??= setTimeout(flush, GATHER_MS);
        return;
      }
      if (notice.notice === 'live' && notice.live.kind === 'delta' && (notice.live.part.type === 'text' || notice.live.part.type === 'think')) {
        const part = notice.live.part;
        const words = held.get(notice.session);
        if ((words !== undefined && words.type !== part.type) || writing.has(notice.session)) flushOne(notice.session);
        const now = held.get(notice.session);
        held.set(notice.session, { type: part.type, text: (now?.text ?? '') + part.text });
        timer ??= setTimeout(flush, GATHER_MS);
        return;
      }
      if ('session' in notice) flushOne(notice.session);
      tell(notice);
    },
  };
}

/** How often, at most, faces are told how a session's members stand. */
const MEMBERS_MS = 250;
/** How long a model being tried may take to answer. */
const TEST_MS = 30_000;

export function openHost(setup: HostSetup, sendOut: (notice: Notice) => void): Host {
  const gathered = gathering(sendOut);
  const underWay = wordsUnderWay();
  /** What is still gathered goes out first: told after the answer, it would be there twice. */
  const soFar = (session: string): ReturnType<typeof underWay.of> => {
    gathered.flush();
    return underWay.of(session);
  };
  const tell = gathered.tell;
  const membersAtOnce = setup.places === undefined ? undefined : new Places(setup.places);
  const home = openHome(setup.home ?? defaultHome(), APP_SEED);
  const confinement = setup.confinement ?? findConfinement();
  const make =
    setup.connect ??
    ((name: string, settings: ModelSettings) => {
      const connected = connect({ ...connectionOf(name, settings), ...planned(home, settings) });
      return { model: connected.model, ...(connected.window === undefined ? {} : { window: connected.window }) };
    });
  /**
   * Sessions open now: the model in use (its name in the settings, and the thinking chosen for this session, if any),
   * and `watched`, false while no face has opened it (a schedule's run): no one is asked anything.
   */
  interface Entry {
    session: Session;
    name: string;
    model: string;
    thinking?: Thinking;
    /** Its model was taken away and the only one left took its place: what it had, until the person chooses for it. */
    before?: { readonly name: string; readonly thinking: Thinking | undefined };
    watched: boolean;
    /** A scheduled run made at its time: it spends from the day's purse for all of them (`allowance.ts`). */
    counted?: boolean;
    /** Its tab was closed, or no one ever watched it: closed as well once nothing goes on in it (`leaves`). */
    left?: true;
    /** The model that waited for a handoff when sccode closed, and is not in the settings any more: the person is told once they open the session. */
    lost?: string;
  }
  const open = new Map<string, Entry>();
  /** Nothing begins by itself (`rest`). */
  let resting = false;
  const allowance = openAllowance({ home, zone: setup.timeZone ?? localZone(), now: () => setup.now?.() ?? new Date(), live: (id) => open.get(id)?.session });
  /** What the record says of a model choice: `main (model-large)`, with ` thinking=high` when one was chosen. */
  const labelOf = (name: string, settings: ModelSettings, thinking: Thinking | undefined): string => `${name} (${settings.model})${thinking === undefined ? '' : ` thinking=${thinking}`}`;
  const levels = openLevels(home);
  /** What a service was found to take is the window from there on: the faces measure by it too. */
  const limits = openLimits((label) => {
    for (const entry of open.values()) if (entry.model === label) tell({ notice: 'model', session: entry.session.id, name: entry.name, model: entry.model, window: entry.session.window() });
  });
  /** Connections that sessions are open with and that are not in the settings any more: nothing is asked through them. `''`: none was chosen. */
  const gone = new Set<string>();
  const notThere = (name: string): string => (name === '' ? 'no model is chosen' : `the model "${name}" is no longer in the settings`);
  const refusing = (name: string): Model => ({ ask: async () => ({ failure: 'unavailable', kind: 'model', message: notThere(name) }) });
  const makeWith = (name: string, settings: ModelSettings, thinking: Thinking | undefined) => {
    const made = make(name, { ...levels.filled(settings), ...(thinking === undefined ? {} : { thinking }) });
    const model = counting({ ask: (...asked) => (gone.has(name) ? refusing(name) : made.model).ask(...asked) });
    gone.delete(name);
    return { ...made, model };
  };
  /** One history for the home, shared by every session, so they never commit over each other. */
  const environment = async (): Promise<Environment> => setup.env ?? (await personsEnvironment());
  const history = openHistory(home, environment);
  const installer = openInstaller({ home, history, now: () => setup.now?.() ?? new Date(), ...(setup.env === undefined ? {} : { env: setup.env }) });
  /** What was said, in every session of the home: `recall`, a new session and the window's search ask it. */
  const search = openSearch(home, { ...(setup.now === undefined ? {} : { now: setup.now }), titled: (id) => titleOf(id) });
  const book = openSkillBook({ home, history, confined: confinement.working, ...(setup.user === undefined ? {} : { user: setup.user }) });
  /** The outside services, as the window and the sessions both change them. */
  const connections = openConnections({
    home,
    confinement,
    now: () => setup.now?.() ?? new Date(),
    folders: foldersTo,
    running: () => [...open.values()].map(({ session }) => ({ project: projectOf(session), services: session.services() })),
    changed: () => tell({ notice: 'services' }),
    set: () => {
      for (const { session } of open.values()) session.servicesChanged();
    },
    ...(setup.env === undefined ? {} : { env: setup.env }),
  });
  /** The terminals, beside the sessions: they outlast a session's tab and the window, and end with the host. */
  const terminals = new Terminals();
  /** The person's servers, watched while sccode runs. */
  const servers = openServers({
    home,
    now: () => setup.now?.() ?? new Date(),
    environment,
    ...setup.servers,
    changed(names) {
      const coming = servers.coming();
      tell({ notice: 'servers', changed: names.flatMap((name) => servers.one(name) ?? []), names: servers.list().map(({ name }) => name), ...(coming === undefined ? {} : { coming }) });
    },
    news: (server, news) => tell({ notice: 'server-news', server, news }),
    check: ({ name }) => lookInto(name),
  });
  /** The number of the last question. Starts from the time: a card left from the host before does not answer one of this host's. */
  let asked = Date.now();
  const waiting = new Map<number, (value: GivenAnswer | undefined, remember?: 'session' | 'always', words?: string) => void>();
  /** The questions waiting, as they were put: for a face that connects (or reconnects) after they were asked. */
  const asking = new Map<number, Asked>();
  /** The person said they are away: questions do not wait. */
  let away = false;

  /** Puts a question to the faces; settles when one answers, or the turn stops. */
  const question = (session: string, kind: Asked['kind'], text: string, signal: AbortSignal, { about, rule, member, ...more }: { readonly page?: ShownPage; readonly server?: ServerAsked; readonly rule?: string | undefined; readonly options?: readonly string[]; readonly multiple?: true; readonly member?: string | undefined; readonly about?: AskedAbout }): Promise<{ value: GivenAnswer | undefined; remember?: 'session' | 'always'; words?: string }> => {
    if (away) return Promise.resolve({ value: undefined });
    const id = (asked += 1);
    return new Promise((done) => {
      const settle = (value: GivenAnswer | undefined, remember?: 'session' | 'always', words?: string): void => {
        if (!waiting.delete(id)) return;
        asking.delete(id);
        signal.removeEventListener('abort', stopped);
        tell({ notice: 'settled', question: id });
        done({ value, ...(remember === undefined ? {} : { remember }), ...(words === undefined ? {} : { words }) });
      };
      const stopped = (): void => settle(undefined);
      waiting.set(id, settle);
      const put: Asked = { question: id, at: (setup.now?.() ?? new Date()).toISOString(), session, kind, text, ...(rule === undefined ? {} : { rule }), ...more, ...(member === undefined ? {} : { member }), ...about };
      asking.set(id, put);
      signal.addEventListener('abort', stopped, { once: true });
      tell({ notice: 'question', ...put });
      if (signal.aborted) stopped();
    });
  };

  /** What of the rules file was found wrong last, as a session read it for a step or a window asked for it: told when it is otherwise. */
  let wrongRules = '{}';
  const rulesRead = (now: RulesNow): void => {
    const wrong = wrongIn(now);
    const said = JSON.stringify(wrong);
    if (said === wrongRules) return;
    wrongRules = said;
    tell({ notice: 'rules', ...wrong });
  };

  /** What each record comes to, kept, so lists and sums do not read them again (`digest.ts`). */
  const digests = openDigests(home, setup.timeZone ?? localZone());
  /** Records a window is reading, to open their sessions after it. */
  const openings = new Openings();
  /** The first line of a session's record, open or not: where it works, and whose it is. */
  const begunAs = (id: string): SessionFact | undefined => {
    const { records } = sessionFolder(home, id);
    const first = existsSync(records) ? readLines(head(records)).lines.find((line) => line.kind === 'session') : undefined;
    return first?.kind === 'session' ? first : undefined;
  };
  /** Whose member a session is, and what that session calls it; undefined for one of the person's own. */
  const leadOf = (id: string): { readonly lead: string; readonly name: string } | undefined => {
    const first = begunAs(id);
    return first === undefined || first.parent === null ? undefined : { lead: first.parent.session, name: first.parent.name ?? 'member' };
  };
  /** Members' sessions a face has open: what they do is told as it happens. */
  const shown = new Set<string>();
  /** Sessions whose members, or what was spent beside them, changed: told together a few times a second. */
  const changed = new Set<string>();
  let tellingMembers: ReturnType<typeof setTimeout> | undefined;
  const crewOf = (session: Session): Pick<Extract<Notice, { notice: 'members' }>, 'members' | 'spent' | 'beside'> => {
    const { all, beside } = session.spent();
    return { members: session.members(), spent: all, beside };
  };
  const membersChanged = (lead: string): void => {
    changed.add(lead);
    tellingMembers ??= setTimeout(() => {
      tellingMembers = undefined;
      for (const id of changed) {
        const entry = open.get(id);
        if (entry !== undefined) tell({ notice: 'members', session: id, ...crewOf(entry.session) });
      }
      changed.clear();
    }, MEMBERS_MS);
  };
  /** The person's own sessions: members left out, and those deleted. */
  const ownDigests = () => {
    const kept = shelfOf(home).sessions;
    return digests.all().filter((digest) => digest.lead === undefined && digest.aside !== true && kept[digest.id]?.deleted === undefined);
  };
  const ownSessions = (): string[] => ownDigests().map((digest) => digest.id);
  /** The records a fork carries on from, oldest first: up along `from`, each cut at the line it was forked at, if any. */
  const carriedOf = (lines: readonly Line[]): Carried[] => {
    const carried: Carried[] = [];
    const seen = new Set<string>();
    let head = lines[0];
    while (head?.kind === 'session' && head.from !== null && 'session' in head.from && !seen.has(head.from.session)) {
      const from = head.from;
      seen.add(from.session);
      const folder = sessionFolder(home, from.session);
      if (!existsSync(folder.records)) break;
      const read = open.get(from.session)?.session.lines() ?? readRecord(folder).lines;
      carried.unshift({ session: from.session, turn: from.turn, title: summary(from.session).title, lines: from.line === undefined ? read : read.filter((line) => line.line < from.line!) });
      head = read[0];
    }
    return carried;
  };

  /** What a session is called, wherever it is shown; empty for one that has no name, or is gone. */
  const titleOf = (id: string): string => titles((other) => digests.of(other), shelfOf(home).sessions)(id);
  const summary = (id: string): SessionSummary => {
    const digest = digests.of(id);
    if (digest === undefined) throw new Error(`there is no session ${id}`);
    return summaryOf(digest, shelfOf(home).sessions[id], open.get(id)?.session.running ?? false, titleOf);
  };

  /** Whether it takes pictures, as far as is known: its settings, the catalogue, or its service's own answers since the program started. */
  const seesOf = (settings: ModelSettings): { readonly sees?: boolean } => {
    try {
      const sees = takesPictures(connectionOf('', levels.pictured(settings)));
      return sees === undefined ? {} : { sees };
    } catch {
      return {};
    }
  };
  const settingsView = (): SettingsView => {
    try {
      const settings = homeModels(home);
      const models: Record<string, SettingsView['models'][string]> = {};
      for (const [name, { key, thinking, ...rest }] of Object.entries(settings.models)) {
        const keyWith = key === undefined || key === '' ? [] : Object.entries(settings.models).flatMap(([other, one]) => (other !== name && one.key === key ? [other] : []));
        models[name] = { ...rest, ...(typeof thinking === 'string' ? { thinking } : {}), ...levels.view(rest), ...seesOf(rest), hasKey: key !== undefined && key !== '', ...(key === undefined || key === '' ? {} : { keyMask: maskOf(key) }), ...(keyWith.length === 0 ? {} : { keyWith }) };
      }
      return { default: settings.default, ...(settings.background === undefined ? {} : { background: settings.background }), ...(settings.fallback === undefined ? {} : { fallback: settings.fallback }), models };
    } catch (error) {
      return { default: '', models: {}, problem: error instanceof Error ? error.message : String(error) };
    }
  };

  const addresses = (): string[] => {
    try {
      return [...new Set(Object.values(homeModels(home).models).flatMap((one) => originAt(one) ?? []))];
    } catch {
      return [];
    }
  };
  const computerView = async (): Promise<ComputerView> => {
    const env = await environment();
    /** What this process goes by itself: a proxy the person's shell names is for what they run. */
    const own = setup.env ?? process.env;
    const python = findPython(env);
    const settings = settingsView();
    const browser = browserOn(process.platform, env);
    const byHand = own['HTTPS_PROXY'] ?? own['https_proxy'] ?? own['HTTP_PROXY'] ?? own['http_proxy'] ?? own['ALL_PROXY'] ?? own['all_proxy'];
    const proxy = byHand ?? systemProxies().join(', ');
    /** What the system was asked about, and which of it goes through one. */
    const asked = byHand !== undefined || proxy === '' ? [] : [...addresses().map((origin) => [new URL(origin).host, wayTo(origin)] as const), ['*', otherWay()] as const];
    const through = asked.flatMap(([host, way]) => (way.proxy === undefined ? [] : [host]));
    const unusable = byHand === undefined ? unusableProxy() : undefined;
    return {
      sandbox: { working: confinement.working, kind: confinement.kind, ...(confinement.why === undefined ? {} : { why: confinement.why }), ...(confinement.needs === undefined ? {} : { needs: confinement.needs }) },
      git: onPath(['git'], env) !== undefined,
      ...(python === undefined ? {} : { python }),
      ...(browser === undefined ? {} : { browser: browser.name }),
      shell: setup.shell ?? defaultShell(),
      models: { ready: settings.problem === undefined, ...(settings.problem === undefined ? {} : { problem: settings.problem }) },
      ...(proxy === '' ? {} : { proxy: proxy.replace(/\/\/[^@/]*@/, '//') }),
      ...(through.length === asked.length ? {} : { proxyFor: through }),
      ...(unusable === undefined ? {} : { proxyUnusable: unusable }),
    };
  };

  /** Only what that session kept, by the name it was kept under: never a way to read any file. */
  const keptIn = (session: string, name: string): string => {
    if (!/^files\/[0-9a-f]{64}(\.[a-z]+)?$/.test(name)) throw new Error(`${name} is not something a session keeps`);
    const path = join(sessionFolder(home, session).dir, name);
    if (!existsSync(path)) throw new Error(`${session} has no ${name}`);
    return path;
  };

  /**
   * What goes with the person's words, kept in the session's `files/` (the record stays whole when the original moves):
   * a picture as a picture, anything else as a file the model can read. The person chose it, so it is read as it is.
   * A large file is not read: the model is told where it is.
   */
  const attach = (files: string, attachment: Attachment): Part => {
    // Text pasted in goes as text, whole, told apart from what the person typed by its name.
    if ('text' in attachment) return { type: 'text', text: attachment.text, name: attachment.name };
    const name = 'path' in attachment ? basename(attachment.path) : attachment.name;
    const ext = extname(name).toLowerCase();
    const picture = PICTURES[ext];
    const from = 'path' in attachment ? attachment.path : 'kept' in attachment ? keptIn(attachment.session, attachment.kept) : Buffer.from(attachment.base64, 'base64');
    const size = typeof from === 'string' ? statSync(from).size : from.length;
    if (size > ATTACHMENT_BYTES) {
      if ('path' in attachment && picture === undefined) return { type: 'file', path: attachment.path, name, bytes: size };
      throw new Error(`${name} is ${String(Math.round(size / 1_048_576))} MB; at most ${String(ATTACHMENT_BYTES / 1_048_576)} MB can go with words`);
    }
    const bytes = typeof from === 'string' ? readFileSync(from) : from;
    const kept = keep(files, bytes, ext);
    return picture === undefined ? { type: 'file', path: kept.path, name, bytes: bytes.length } : { type: 'image', path: kept.path, mime: picture, name };
  };

  const usageView = (now: Date, span: number, until?: string): UsageView => {
    let model = 'default';
    try {
      model = homeModels(home).default || model;
    } catch {
      // No settings yet: what was spent before any choice is put under "default".
    }
    const kept = shelfOf(home).sessions;
    const all = digests.all();
    const words = new Map(all.map((digest) => [digest.id, digest]));
    const titleOf = titles((id) => words.get(id), kept);
    return usageOf(all, { span, today: until ?? dayIn(setup.timeZone ?? localZone(), now), model, own: readSpent(home), titleOf });
  };

  const memoryView = (project: string | undefined): MemoryView => {
    const file = (path: string): { path: string; text: string } | undefined => (existsSync(path) ? { path, text: readFileSync(path, 'utf8') } : undefined);
    const person = file(join(home.notes, 'person.md'));
    const self = file(join(home.notes, 'self.md'));
    const forProject = project === undefined ? undefined : file(projectNotesFile(home, project));
    const trial = trialProgress(home);
    return {
      seed: file(home.seed) ?? { path: home.seed, text: '' },
      ...(person === undefined ? {} : { person }),
      ...(self === undefined ? {} : { self }),
      ...(forProject === undefined ? {} : { project: forProject }),
      ...(trial === undefined ? {} : { trial }),
      skills: usable(findSkills({ home, folders: project === undefined ? [] : foldersTo(project), ...(project === undefined ? {} : { project: pathsOf(home, project) }), user: setup.user })).map(({ name, description, path }) => ({ name, description, path })),
      corrections: ((found) => ({ total: found.total, share: found.share, repeated: found.repeated.map((pair) => ({ earlier: pair.earlier.text, later: pair.later.text })) }))(repeatedCorrections(notesIn(home.notes))),
    };
  };

  const notebook = openNotebook(home, history, () => setup.now?.() ?? new Date());
  /** What the repositories sessions work in name, and what of it the person knows. */
  const ground = groundHere(setup.env === undefined ? {} : { env: async () => setup.env! });
  const repositoryThere = repositoriesThere(home, servers.forSessions.machine);
  const programs = programsOf({ home, ground, elsewhere: repositoryThere, ...(setup.now === undefined ? {} : { now: setup.now }) });

  const modelSaid = (lines: readonly Line[]): string | undefined => {
    const chosen = lines.findLast((line) => line.kind === 'set' && line.what === 'model');
    return chosen?.kind === 'set' && typeof chosen.to === 'string' ? chosen.to : undefined;
  };
  const nameIn = (label: string | undefined): string | undefined => label?.replace(/ \(.*$/, '');
  /** The one chosen that waits for a handoff: none was taken since, and it was not given up. */
  const modelNextSaid = (lines: readonly Line[]): string | undefined => {
    const last = lines.findLast((line) => line.kind === 'set' && (line.what === 'model' || line.what === 'model-next'));
    return last?.kind === 'set' && last.what === 'model-next' && typeof last.to === 'string' ? nameIn(last.to) : undefined;
  };
  /** A session goes to another model (`changeModel`); whether that waits for a handoff. What comes of the wait is told. */
  const goTo = (entry: Entry, name: string, chosen: ModelSettings, isGone: boolean, later = false): boolean => {
    const made = makeWith(name, chosen, entry.thinking);
    const { session, thinking } = entry;
    const taken = (): void => {
      entry.name = name;
      entry.model = `${name} (${chosen.model})`;
    };
    const change = session.changeModel(made.model, labelOf(name, chosen, entry.thinking), made.window, isGone, later);
    if (change === undefined) taken();
    void change?.then((how) => {
      if (how === 'replaced') return;
      if (how === 'taken') {
        taken();
        // Changed while it waited: how hard the session thinks, or the connection's own settings.
        if (entry.thinking !== thinking || JSON.stringify(modelsNow()?.models[name]) !== JSON.stringify(chosen)) remake(name);
      }
      tell({ notice: 'model', session: session.id, ...(how === 'taken' ? { name: entry.name, model: entry.model, window: session.window() } : { name, ...how }) });
    });
    return change !== undefined;
  };
  /** The one that waited is not in the settings any more: the one in use stays. */
  const loses = (entry: Entry, name: string): void => {
    delete entry.lost;
    entry.session.dropModelNext();
    tell({ notice: 'model', session: entry.session.id, name, stays: 'removed', error: notThere(name) });
  };

  /**
   * The model a session goes on with: the one it last chose (`said`). One the settings do not have any more keeps its
   * name, and the person chooses, but for the only one left; with no one there (`alone`) it is the default.
   */
  const chosenIn = (said: string | undefined, settings: Models, alone = false): { readonly said: string | undefined; readonly last: string | undefined; readonly name: string } => {
    const last = nameIn(said);
    const stays = last !== undefined && (settings.models[last] !== undefined || (!alone && Object.keys(settings.models).length > 1));
    return { said, last, name: stays ? last : settings.default };
  };

  /** What a session has now and another begun from it takes along, whatever turn that is: its model and thinking, as its record says them, and what the person lets it do. */
  interface Along extends NonNullable<SessionSetup['begins']> {
    readonly model: string | undefined;
  }
  const alongFrom = (id: string, read: ReadRecord): Along => {
    const entry = open.get(id);
    const { settings } = entry !== undefined ? { settings: {} as Record<string, unknown> } : rebuild(read, (other) => (existsSync(sessionFolder(home, other).records) ? readRecord(sessionFolder(home, other)) : undefined));
    const mode = entry?.session.mode() ?? (settings['permission'] as Mode | undefined) ?? 'ask';
    const goal = entry === undefined ? goalOf(settings['goal']) : entry.session.goal();
    return {
      model: entry === undefined ? modelSaid(read.lines) : `${entry.model}${entry.thinking === undefined ? '' : ` thinking=${entry.thinking}`}`,
      // Let work on a goal without being asked each time: that is the goal's, which stays behind.
      mode: goal?.state === 'active' && mode === 'ask' ? (goal.before ?? mode) : mode,
      allowed: entry?.session.allowed() ?? rulesOfRecord(settings['allowed']),
    };
  };

  /** A session's record as it is now, read while others go on; undefined for one that is gone. */
  const readOf = async (id: string): Promise<ReadRecord | undefined> => {
    const folder = sessionFolder(home, id);
    return existsSync(folder.records) ? readRecordInParts(folder, othersGoOn) : undefined;
  };
  /** What a session that is not open may do, by its record; of a fork also by those it goes on from. */
  const modeIn = async (read: ReadRecord): Promise<Mode> => {
    const others = new Map<string, ReadRecord>();
    for (let its: ReadRecord | undefined = read; its !== undefined; ) {
      const [head] = its.lines;
      const from = head?.kind === 'session' ? head.from : null;
      if (from === null || !('session' in from) || others.has(from.session)) break;
      its = await readOf(from.session);
      if (its !== undefined) others.set(from.session, its);
    }
    return (rebuild(read, (id) => others.get(id)).settings['permission'] as Mode | undefined) ?? 'ask';
  };
  /**
   * A session as it stands now, opened or not: an export does not open it, and what comes while it is read and written
   * is not in it. A member's record is its lead's session to write, and it may do what its lead may.
   */
  const asItIs = async (id: string): Promise<Pick<ExportAbout, 'running' | 'model' | 'mode'> & { readonly lines: readonly Line[] }> => {
    const lead = open.has(id) ? undefined : leadOf(id)?.lead;
    const entry = open.get(lead ?? id);
    const now = entry === undefined || lead !== undefined ? entry?.session.member(id) : { lines: entry.session.lines(), working: entry.session.running, model: entry.model };
    const [had, mode, model] = [now === undefined ? undefined : [...now.lines], entry?.session.mode(), entry?.model];
    // Both begun before anything is waited for.
    const [read, leads] = await Promise.all([now === undefined ? readOf(id) : undefined, entry === undefined && lead !== undefined ? readOf(lead) : undefined]);
    const lines = had ?? read?.lines ?? [];
    const kept = lead === undefined ? read : leads;
    return {
      lines,
      running: now?.working ?? false,
      model: now?.model ?? modelSaid(lines) ?? model,
      mode: mode ?? (kept === undefined ? undefined : await modeIn(kept)),
    };
  };
  /** What an export says of the model a session goes on with, and what of the person's it leaves out, by the settings. */
  const aboutFrom = (model: string | undefined): Pick<ExportAbout, 'host' | 'person'> => {
    const names: string[] = [];
    try {
      names.push(userInfo().username);
    } catch {
      // An account the system has no name for.
    }
    const person = { folder: setup.user ?? homedir(), names };
    try {
      const { models } = homeModels(home);
      const name = nameIn(model) ?? '';
      const set = models[name];
      // The connection may have been given another model since.
      return { host: set !== undefined && model?.startsWith(`${name} (${set.model})`) === true ? hostAt(set) : undefined, person: { ...person, keys: Object.values(models).flatMap(({ key }) => key ?? []) } };
    } catch {
      return { person };
    }
  };

  /** Opens a session (or gives the one open). `unattended`: no one is asked anything (a schedule's run). `along`: what a new one takes from the session it begins from. */
  const openOne = (id: string | undefined, project: string | undefined, unattended = false, from?: { session: string; turn: number }, along?: Along, joins?: readonly string[], learning?: NonNullable<SessionSetup['learning']>): Entry => {
    if (id !== undefined) {
      const already = open.get(id);
      if (already !== undefined) {
        // A face opening a schedule's session while it runs: from now on its questions reach the person.
        if (!unattended) {
          already.watched = true;
          delete already.left;
          if (already.lost !== undefined) loses(already, already.lost);
        }
        return already;
      }
      if (!existsSync(sessionFolder(home, id).records)) throw new Error(`there is no session ${id}`);
    }
    // Read once for both: a long record takes as long to read as everything else here.
    const read = id === undefined ? undefined : (openings.take(sessionFolder(home, id)) ?? readRecord(sessionFolder(home, id)));
    const had = read?.lines ?? [];
    const where = project ?? had.find((line) => line.kind === 'session');
    const projectPath = typeof where === 'string' ? where : where?.kind === 'session' ? where.project : undefined;
    if (projectPath === undefined) throw new Error('say which project to work in');
    // Known by another path before it was renamed or moved: what is known of it goes along.
    if (copyAt(home, projectPath) === undefined) knowFolder(home, projectPath, history);
    const settings = homeModels(home);
    const { said, last, name } = chosenIn(along === undefined ? modelSaid(had) : along.model, settings, unattended);
    const thinking = THINKING.find((level) => said?.endsWith(` thinking=${level}`) === true && name === last);
    const set = settings.models[name];
    if (set === undefined) {
      if (unattended) throw new Error(notThere(name));
      gone.add(name);
    }
    const made = set === undefined ? { model: refusing(name) } : makeWith(name, set, thinking);
    // Filled in once the session is open; its questions look at `watched` when they come.
    const entry = { name, model: set === undefined ? (said ?? '').replace(/ thinking=\S+$/, '') : `${name} (${set.model})`, ...(thinking === undefined ? {} : { thinking }), watched: !unattended } as Entry;
    let session: Session | undefined;
    const draws = setup.draws === false ? undefined : (setup.draws ?? whoDraws());
    const drawn = draws !== undefined && (Object.values(settings.models).some((one) => one.plan !== undefined) || foundIn(draws, process.env) !== undefined);
    session = openSession({
      home,
      ...(drawn ? { draws } : {}),
      project: projectPath,
      model: made.model,
      ...(entry.model === '' ? {} : { modelName: entry.model }),
      // A member may be given another of the models set up: which there are, read when asked, and making one.
      modelChoices: {
        list: () => Object.entries(homeModels(home).models).map(([one, set]) => ({ name: one, model: set.model, ...(set.window === undefined ? {} : { window: set.window }) })),
        make: (one) => {
          const set = homeModels(home).models[one]!;
          const made = makeWith(one, set, undefined);
          return { model: made.model, ...(made.window === undefined ? {} : { window: made.window }), label: `${one} (${set.model})` };
        },
      },
      // At the thinking level chosen for this session, or the nearest it has.
      standIn: standInFrom(() => homeModels(home), (one, set) => makeWith(one, set, entry.thinking)),
      ...(!('window' in made) || made.window === undefined ? {} : { window: made.window }),
      limits,
      ...(id === undefined ? {} : { id }),
      ...(from === undefined ? {} : { from }),
      ...(along === undefined ? {} : { begins: { mode: along.mode, allowed: along.allowed } }),
      ...(id === undefined && from === undefined ? { folders: lastSaid(home, digests, copyAt(home, projectPath)?.of ?? real(projectPath)) } : {}),
      purse: () => {
        // Until the person begins a turn in it: what follows is theirs.
        const its = entry.counted === true && !session!.lines().some((line) => line.kind === 'turn-start' && line.by === 'person');
        const cap = its ? allowance.reached() : undefined;
        return cap === undefined ? true : endedBy(cap);
      },
      app: 'sccode',
      ...(setup.face === undefined ? {} : { face: setup.face }),
      confinement,
      history,
      search,
      connections,
      servers: servers.forSessions,
      ...(membersAtOnce === undefined ? {} : { places: membersAtOnce }),
      isWatched: () => entry.watched,
      ...(joins === undefined ? {} : { joins }),
      ...(learning === undefined ? {} : { learning, cleanBrowser: true as const }),
      book,
      meant: lookFor,
      hostedSearch: hostedSearch({ home, model: () => entry.name, project: projectPath, day: () => dayIn(setup.timeZone ?? localZone(), setup.now?.() ?? new Date()), session: () => session!.id, ...(setup.now === undefined ? {} : { now: setup.now }) }),
      terminals,
      ...(setup.shell === undefined ? {} : { shell: setup.shell }),
      ...(setup.env === undefined ? {} : { env: setup.env }),
      ...(setup.user === undefined ? {} : { user: setup.user }),
      ...(setup.now === undefined ? {} : { now: setup.now }),
      ...(setup.timeZone === undefined ? {} : { timeZone: setup.timeZone }),
      before: (folder) => programs.seen(folder),
      rulesRead,
      ask: async (asking, signal) => {
        if (!entry.watched) return undefined;
        // The rules a yes could become, put with the question; kept as the person says: for this session, or from now on.
        const { offers = [], on } = asking;
        const said = offers.map((offer) => describeRule(on === undefined || offer.path === undefined ? offer : { ...offer, path: on.named(offer.path) })).join('\n');
        const { value, remember, words } = await question(session!.id, 'key', asking.why, signal, { rule: said === '' ? undefined : said, member: asking.member, about: askedAbout(asking) });
        const kept = value === true && offers.length > 0 ? remember : undefined;
        for (const offer of kept === undefined ? [] : offers) {
          const rule = { ...offer, at: new Date().toISOString(), session: session!.id };
          if (kept === 'always') addRule(home, rule);
          else session!.allow(rule);
        }
        return typeof value === 'boolean' ? { yes: value, ...(words === undefined ? {} : { words }), ...(kept === undefined ? {} : { kept }) } : undefined;
      },
      answer: async (text, signal, more) => {
        if (!entry.watched) return undefined;
        const { value, words = '' } = await question(session!.id, 'answer', text, signal, more);
        // Null is the person's own: they passed over it. No one there, or stopped, is undefined.
        if (typeof value === 'object' && value !== null) return { chosen: value, words };
        return typeof value === 'boolean' ? undefined : value;
      },
      person: async (page, signal, member) => {
        if (!entry.watched) return undefined;
        const { value } = await question(session!.id, 'page', URL.parse(page.url)?.host || page.title || page.url, signal, { page, member });
        return value === null ? null : undefined;
      },
      signsIn: async (server, signal) => {
        if (!entry.watched) return undefined;
        const { value } = await question(session!.id, 'server', server.address, signal, { server });
        return typeof value === 'string' || value === null ? value : undefined;
      },
    }, read);
    const opened = session;
    const pass = (id: string, event: SessionEvent): void => {
      if (event.kind === 'fact') tell({ notice: 'fact', session: id, line: event.line });
      else if (event.kind === 'live') tell({ notice: 'live', session: id, live: event.event });
      else if (event.kind === 'spoken') tell({ notice: 'spoken', session: id, spoken: event.spoken });
      else if (event.kind === 'goal-next') tell({ notice: 'goal-next', session: id, ...(event.goal === undefined ? {} : { goal: event.goal }) });
      else if (event.kind === 'unsaved') tell({ notice: 'unsaved', session: id, ...(event.why === undefined ? {} : { why: event.why }) });
      else if (event.kind === 'jobs') tell({ notice: 'jobs', session: id, running: id === opened.id ? commandsIn(opened).length : event.running });
      else if (event.kind === 'turn') tell({ notice: 'turn', session: id, running: event.running, ...(event.end === undefined ? {} : { end: event.end }), ...(event.goesOn === true ? { goesOn: true as const } : {}), ...(!event.running && opened.learns === 'app' ? { learns: true as const } : {}) });
      else if (event.kind === 'member') {
        // A member of this session: how it stands goes to its lead's faces; what it does, to those that opened it.
        if (event.event.kind === 'fact' || event.event.kind === 'turn' || event.event.kind === 'spoken') membersChanged(id);
        // A command of its may go on while neither it nor this session is at a turn: the service stays for that too.
        if (event.event.kind === 'jobs') tell({ notice: 'jobs', session: id, running: commandsIn(opened).length });
        if (shown.has(event.member)) pass(event.member, event.event);
      }
    };
    opened.on((event) => {
      underWay.heard(opened.id, event);
      pass(opened.id, event);
      for (const area of areas) area.heard?.(opened, event);
      // What follows from a turn's end (the next words waiting, a goal's next turn) comes in the same step: looked at after it.
      if (entry.left === true) setImmediate(() => void leaves(entry));
    });
    entry.session = opened;
    open.set(opened.id, entry);
    if (resting) opened.restGoal(true);
    // One no longer in the settings is written as that session had it: the person chooses here as they do there.
    const label = set === undefined ? said : labelOf(name, set, thinking);
    if (along !== undefined && label !== undefined) opened.setModel(made.model, label, 'window' in made ? made.window : undefined, last === undefined || last === name ? 'person' : 'app');
    // With no turn begun for it. Where its own was taken away there is none to write the handoff.
    const waited = modelNextSaid(had);
    if (waited !== undefined && waited !== name) {
      const its = settings.models[waited];
      if (its !== undefined) goTo(entry, waited, its, last !== undefined && settings.models[last] === undefined, true);
      else if (unattended) entry.lost = waited;
      else loses(entry, waited);
    }
    // Being worked on when sccode closed, or to be after the turn it stopped in, and not among those taken up again (`carryOn`): it waits for the person.
    if (!unattended && (opened.goal()?.state === 'active' || opened.goalNext() !== undefined)) opened.goalState('paused', NOT_TAKEN_UP);
    return entry;
  };
  /**
   * Sessions being closed: what runs in one is ended first, and until then its record is still held. Opened again
   * meanwhile (a tab closed and brought back), it waits for that, and is not refused as written by another.
   */
  const leaving = new Map<string, Promise<void>>();
  const goes = async (id: string, work: () => Promise<void>): Promise<void> => {
    const done = work();
    const quiet = Promise.allSettled([leaving.get(id), done]).then(() => undefined);
    leaving.set(id, quiet);
    try {
      await done;
    } finally {
      void quiet.then(() => {
        if (leaving.get(id) === quiet) leaving.delete(id);
      });
    }
  };

  /** A session the person puts away: a goal at work in it is paused by that, and neither it nor a turn set to go on begins by itself another day. */
  const putAway = (id: string, first?: () => Promise<void>): Promise<void> =>
    goes(id, async () => {
      shown.delete(id);
      const entry = open.get(id);
      open.delete(id);
      await first?.();
      if (entry !== undefined && goalGoesOn(entry.session)) entry.session.goalState('paused');
      entry?.session.goOnLater(false);
      await entry?.session.close();
    });

  /** One that is open. Of one that is not it is said so, in words a window knows (`askOf` in its store): it opens the session, and asks again. */
  const entryOf = (id: string): Entry => {
    const entry = open.get(id);
    if (entry === undefined) throw new Error(`session ${id} is not open`);
    return entry;
  };
  const known = (id: string): Session => entryOf(id).session;

  const saveSettings = (request: Extract<Request, { kind: 'save-settings' }>): void => {
    const names = Object.keys(request.models.models);
    if (names.length === 0) throw new BadSettings('add at least one model');
    if (!names.includes(request.models.default)) throw new BadSettings(`the default "${request.models.default}" is not one of the models`);
    for (const [name, settings] of Object.entries(request.models.models)) connectionOf(name, settings);
    // Written as every change of them is (`home/store/models.ts`): whole, and never half there.
    changeModels(home, (settings, keys) => {
      for (const [name, key] of Object.entries(request.keys ?? {})) {
        if (key === null || key === '') delete keys[name];
        else keys[name] = key;
      }
      for (const name of Object.keys(keys)) if (!names.includes(name)) delete keys[name];
      Object.assign(settings, request.models);
      // The one for the background work and the one to stand in are chosen elsewhere (`requests/settings.ts`), and stay while they are there.
      for (const other of ['background', 'fallback'] as const) if (typeof settings[other] === 'string' && !names.includes(settings[other])) delete settings[other];
    });
  };

  /**
   * A session no one has open: closed (its processes, its lock on the record) once nothing goes on in it. Closing ends
   * what it runs, so a turn, a member, a goal, a command left running and words set for later all keep it.
   */
  const leaves = async (entry: Entry): Promise<void> => {
    const { session } = entry;
    if (entry.left !== true || open.get(session.id) !== entry) return;
    if (goesOn(session, new Set()) || commandsIn(session).length > 0 || session.later().length > 0) return;
    await putAway(session.id);
  };
  /** A session opened for unwatched work, its turn done: left, unless a face has opened it meanwhile. */
  const closeWhenDone = (entry: Entry) => async (): Promise<void> => {
    if (entry.watched) return;
    entry.left = true;
    await leaves(entry);
  };

  /**
   * Runs a schedule now, in a session of its own, unwatched, with its purse; kept in the list of its runs with the
   * session, or with why it could not begin. At its time it spends from the day's purse for all of them as well.
   */
  const runSchedule = (schedule: Schedule, dueAt?: Date): Session => {
    const at = setup.now?.() ?? new Date();
    const run = { schedule: schedule.id, name: nameOf(schedule), ...(dueAt === undefined ? {} : { due: dueAt.toISOString() }), at: at.toISOString() };
    try {
      // The servers its words name: the person said yes to them, or wrote them.
      const entry = openOne(undefined, schedule.project, true, undefined, undefined, namedIn(schedule.task, servers.forSessions.all()));
      const { session } = entry;
      noteRun(home, { ...run, session: session.id });
      try {
        keepSession(home, session.id, { title: nameOf(schedule), titleBy: 'schedule' });
      } catch {
        // The names cannot be written now: the work is done all the same.
      }
      session.setBudget(schedule.budget);
      // What the person chose for its runs; without a choice, the tier an unwatched session has.
      if (schedule.mode !== undefined) session.setMode(schedule.mode);
      entry.counted = dueAt !== undefined;
      tell({ notice: 'scheduled', schedule: schedule.id, session: session.id });
      void session.run(`A scheduled task (${describeEvery(schedule.every)}, set up ${schedule.created.slice(0, 10)}). No one is watching this run. ${schedule.task}`, 'schedule').then(closeWhenDone(entry));
      return session;
    } catch (error) {
      noteRun(home, { ...run, why: error instanceof Error ? error.message : String(error) });
      throw error;
    }
  };

  /** The person named a server with `@` in what they say to it: it works there from then on. */
  const joinNamed = (session: Session, text: string): void => {
    for (const name of pointedAt(text, servers.forSessions.all())) session.joinServer(name);
  };
  /** Looks into one of the servers that is not well, unwatched and read-only, in the project that worked with it last, else in the one worked in last; undefined when it cannot now. */
  const lookInto = (server: string): string | undefined => {
    if (resting) return undefined;
    const view = servers.one(server);
    const project =
      view?.projects.find((one) => existsSync(one)) ??
      ownDigests()
        .sort((a, b) => b.updated.localeCompare(a.updated))
        .map((one) => one.belongs ?? one.project)
        .find((one) => existsSync(one));
    if (view === undefined || project === undefined) return undefined;
    try {
      const entry = openOne(undefined, project, true, undefined, undefined, [server]);
      const { session } = entry;
      const { title, words } = checkOf(view);
      try {
        keepSession(home, session.id, { title, titleBy: 'schedule' });
      } catch {
        // The names cannot be written now: it is looked into all the same.
      }
      session.setBudget(CHECK_TOKENS);
      session.setMode('read-only');
      void session.run(words, 'schedule').then(closeWhenDone(entry));
      return session.id;
    } catch {
      // No model that can be asked, say: what is wrong was told all the same.
      return undefined;
    }
  };

  /** A session to learn in: unwatched and read-only, its turn as a schedule's is. */
  const learn = ({ project, title, by, budget, web, pages, wrote, theirs }: LearnOpening): LearnOpened | undefined => {
    if (resting) return undefined;
    const entry = openOne(undefined, project, true, undefined, undefined, undefined, { by, web, pages, wrote, theirs });
    const { session } = entry;
    try {
      keepSession(home, session.id, { title, titleBy: 'learning', learning: true });
    } catch {
      // The names cannot be written now: it learns all the same.
    }
    session.setBudget(budget);
    session.setMode('read-only');
    return { session, begin: (words) => session.run(words, 'schedule'), done: () => void closeWhenDone(entry)() };
  };

  /** The schedules due now: each noted first (never twice), then a session of its own, unwatched, with its purse. */
  const tick = async (now: Date = setup.now?.() ?? new Date()): Promise<void> => {
    if (resting) return;
    let together: ReturnType<typeof allowance.settings> = {};
    let problem: string | undefined;
    try {
      together = allowance.settings();
    } catch (error) {
      problem = error instanceof Error ? error.message : String(error);
    }
    if (together.paused !== undefined) return;
    let dueNow: ReturnType<typeof due>;
    try {
      // Each on the clock of its own zone; one that has none (set before zones were kept), on this computer's.
      dueNow = due(readSchedules(home), now, undefined, together.resumed);
    } catch {
      // A schedules file that cannot be read: nothing runs; asking for the schedules says what is wrong.
      return;
    }
    for (const { schedule, at, late } of dueNow) {
      // Not run, and kept with when and why, for the person to see (the list, the report), not tried again for this time.
      const missed = (why: string): void => {
        markMissed(home, schedule.id, at, why);
        noteRun(home, { schedule: schedule.id, name: nameOf(schedule), due: at.toISOString(), at: now.toISOString(), why });
        tell({ notice: 'scheduled', schedule: schedule.id, error: why, due: at.toISOString() });
      };
      let cap: number | undefined;
      try {
        // Too long ago to be what the person wanted now: noted, for them to see, not run (`home/store/schedules.ts`).
        if (late) missed('sccode was not running then');
        else if (!existsSync(schedule.project)) missed(`the project ${schedule.project} is not there`);
        // They may say that all are paused, or that little may be spent: without them nothing is begun unwatched.
        else if (problem !== undefined) missed(problem);
        else if ((cap = allowance.reached()) !== undefined) missed(spentThen(cap));
        else {
          // Noted before it begins, so that it never begins twice for one time; as run once it has begun, since a
          // one-time schedule goes then: one that could not begin stays, with why.
          markMissed(home, schedule.id, at, 'sccode was not running then');
          try {
            runSchedule(schedule, at);
          } catch (error) {
            markMissed(home, schedule.id, at, error instanceof Error ? error.message : String(error));
            throw error;
          }
          markRan(home, schedule.id, at);
        }
      } catch (error) {
        tell({ notice: 'scheduled', schedule: schedule.id, error: error instanceof Error ? error.message : String(error) });
      }
    }
  };
  /** The sessions that were going on by themselves as this closed: taken up again however long that is after. */
  const goingOn = join(home.derived, 'going-on.json');
  const noted = (): ReadonlySet<unknown> => {
    try {
      const ids: unknown = JSON.parse(readFileSync(goingOn, 'utf8'));
      rmSync(goingOn, { force: true });
      return new Set(Array.isArray(ids) ? ids : []);
    } catch {
      return new Set();
    }
  };
  /** Any other session whose record has not moved for longer than a turn can be set ahead (`cutoff.ts`) is left alone. */
  const carryOn = (now: Date = setup.now?.() ?? new Date()): string[] => {
    const carried: string[] = [];
    const going = noted();
    // One that learnt is not gone on with: what came of it is kept as it was when the program stopped (`learner.ts`).
    const learnt = learntTurns(home);
    for (const id of listSessions(home)) {
      if (open.has(id)) continue;
      const folder = sessionFolder(home, id);
      try {
        if (!going.has(id) && now.getTime() - statSync(folder.records).mtimeMs > MOST_AHEAD_MS) continue;
      } catch {
        continue;
      }
      let turn: ReturnType<typeof lastTurn>;
      let said: ReturnType<typeof goalSaidIn> | undefined;
      try {
        turn = lastTurn(folder);
        // What was said of the goal in the turn sccode stopped in, and the record does not have, is how it stands.
        if (turn !== undefined && existsSync(goalFileIn(folder.dir))) said = goalSaidIn(goalFileIn(folder.dir), readRecord(folder).lines);
      } catch {
        // Cannot be read now: left for the person to see.
        continue;
      }
      if (turn === undefined || learnt(id, turn.stopped)) continue;
      const goal = said?.goal ?? { state: turn.goal, resumeAt: turn.goalResumeAt };
      const goes = said?.next === undefined ? goal.state === 'active' : said.next.held !== true;
      const waits = said?.next === undefined && goal.state === 'paused' && goal.resumeAt !== undefined;
      // A turn cut off that began while a goal was worked on is not gone on with once the goal is not to go on.
      const over = turn.goalThen === 'active' && (goal.state !== 'active' || said?.next?.held === true);
      const cut = (turn.ended === undefined || turn.ended === 'lost') && !over;
      // A goal waiting on the model service: opened, it waits on to its time (or goes on now, the time past).
      if (!cut && waits) {
        try {
          openOne(id, undefined, true).left = true;
          carried.push(id);
        } catch {
          // Cannot be opened now: left for the person to see.
        }
        continue;
      }
      // A turn the person set to go on at the time the model service gave: opened, it waits on to it (or goes on now,
      // the time past); then the session is closed again, unless a face has it open.
      if (!cut && turn.resumeAt !== undefined) {
        try {
          openOne(id, undefined, true).left = true;
          carried.push(id);
        } catch {
          // Cannot be opened now: left for the person to see.
        }
        continue;
      }
      // A goal being worked on, stopped between its turns (a restart, not a crash): it goes on with its next turn; so does one that is to follow.
      if (!cut && goes) {
        try {
          const entry = openOne(id, undefined, true);
          entry.left = true;
          carried.push(id);
          entry.session.goalState('active');
        } catch {
          // Cannot be opened now: left for the person to see.
        }
        continue;
      }
      // Only a turn no one watched, cut off (still open, or mended as lost), and not itself carrying one on: a turn
      // the program stopped in twice is not tried a third time; the person's turns are theirs to pick up.
      if (!cut || (turn.by !== 'schedule' && turn.by !== 'app') || turn.continues !== undefined) {
        // Nothing goes on, by what was said of the goal: the record says so too once it has been opened.
        if (said !== undefined && !goes && !waits) {
          try {
            const entry = openOne(id, undefined, true);
            entry.left = true;
            void leaves(entry);
          } catch {
            // Cannot be opened now: it is in the file until it can.
          }
        }
        continue;
      }
      if (turn.by === 'schedule' && allowance.held()) continue;
      try {
        const entry = openOne(id, undefined, true);
        entry.counted = allowance.counts(id);
        carried.push(id);
        void entry.session
          .run(`sccode stopped at ${turn.stopped} and started again at ${now.toISOString()}; turn ${String(turn.n)} did not finish. No one is watching this run.`, 'app', turn.n)
          .then(closeWhenDone(entry));
      } catch {
        // Cannot be opened now (another program writes it, no model set up): left for the person to see.
      }
    }
    return carried;
  };

  /**
   * The model for the small work in the background (`models.json`, `background`); the default when none is named for it.
   * `session`: whose words it is to read. Those said to a model at hand (`isNear`) are read by that one: they go to no
   * service the person did not say them to.
   */
  const background = (session?: string): { readonly name: string; readonly model: Model; readonly window?: number } | undefined => {
    try {
      const settings = homeModels(home);
      const usual = settings.background ?? settings.default;
      const own = session === undefined ? usual : (open.get(session)?.name ?? chosenIn(modelSaid(readRecord(sessionFolder(home, session)).lines), settings).name);
      const near = (name: string): boolean => isNear(settings.models[name]?.baseUrl);
      const name = near(own) && !near(usual) ? own : usual;
      const chosen = settings.models[name];
      return chosen === undefined ? undefined : { name, ...makeWith(name, chosen, undefined) };
    } catch {
      return undefined;
    }
  };
  /** What a new session's first words are about, asked of the same model; what it cost is counted with the rest of sccode's own. */
  const lookFor: NonNullable<SessionSetup['meant']> = async (its, text, where, signal) => {
    const small = looksByItself(home) ? background(where.session) : undefined;
    if (small === undefined) return [];
    const { found, cost } = await meant(small.model, its, text, where, signal, small.window);
    if (cost !== undefined) noteSpent(home, { day: dayIn(setup.timeZone ?? localZone(), setup.now?.() ?? new Date()), what: 'look', model: small.name, project: where.project[0]!, cost });
    return found;
  };
  /** The models set up; undefined when none is left. */
  const modelsNow = (): Models | undefined => {
    try {
      return homeModels(home);
    } catch {
      return undefined;
    }
  };
  /**
   * A connection's settings or key changed: the sessions open with it ask through the new one from their next question.
   * One taken away asks nothing more; the only one left takes its place, and the record says so. `''`: the default was
   * chosen, for the sessions that began without one. `back`: put back as it was, and with it the sessions that had it.
   */
  const remake = (name: string, back = false): void => {
    limits.forget(name);
    const settings = modelsNow();
    const all = settings?.models ?? {};
    if (all[name] === undefined) gone.add(name);
    const went = new Set<Entry>();
    for (const entry of open.values()) {
      const { session } = entry;
      const next = nameIn(session.modelNext());
      if (next === undefined || (next !== name && entry.name !== name)) continue;
      const its = all[next];
      if (its === undefined) loses(entry, next);
      // Between turns it may wait for long: whether it still has to is looked at again. A handoff under way is written to its end.
      else if (!session.running && !goTo(entry, next, its, all[entry.name] === undefined, true)) {
        went.add(entry);
        tell({ notice: 'model', session: session.id, name: next, model: entry.model, window: session.window() });
      }
    }
    const to = all[name] !== undefined ? name : name === '' || Object.keys(all).length === 1 ? (settings?.default ?? '') : '';
    const chosen = all[to];
    if (chosen === undefined) return;
    for (const entry of open.values()) {
      const returns = back && to === name && entry.before?.name === name;
      if ((entry.name !== name && !returns) || went.has(entry)) continue;
      if (returns) {
        if (entry.before?.thinking !== undefined) entry.thinking = entry.before.thinking;
        delete entry.before;
      } else if (to !== name) {
        entry.before = { name, thinking: entry.thinking };
        delete entry.thinking;
      }
      const made = makeWith(to, chosen, entry.thinking);
      entry.session.setModel(made.model, labelOf(to, chosen, entry.thinking), made.window, to === name && !returns ? 'person' : 'app');
      entry.name = to;
      entry.model = `${to} (${chosen.model})`;
      // How much it reads at once may be another now.
      tell({ notice: 'model', session: entry.session.id, name: to, model: entry.model, window: entry.session.window() });
    }
  };
  const every = setup.scheduleEveryMs ?? 30_000;
  /**
   * The notes tidied once a night (`tidy.ts`): after three, when nothing runs and the notes changed since they were last
   * tidied, with the model for the background. Quietly not, when there is no model or the notes cannot be read.
   */
  let tidying = false;
  /** What a tidying cost is in no session's record: counted with the rest of what was spent. */
  const spentTidying = (model: string) => (cost: Cost): void => noteSpent(home, { day: dayIn(setup.timeZone ?? localZone(), setup.now?.() ?? new Date()), what: 'tidy', model, cost });
  const tidyTonight = async (): Promise<void> => {
    if (tidying || [...open.values()].some((entry) => entry.session.running)) return;
    try {
      if (!tidyDue(lastTidy(home), notesHash(home), setup.now?.() ?? new Date())) return;
      const small = background();
      if (small === undefined) return;
      tidying = true;
      if ((await tidyNotes({ home, model: small.model, ...(small.window === undefined ? {} : { window: small.window }), history, spent: spentTidying(small.name) })).applied) tell({ notice: 'notes' });
    } catch {
      // What went wrong is in derived/tidy.jsonl when it got that far; tried again on a later beat otherwise.
    } finally {
      tidying = false;
    }
  };
  /** What each area answers and follows (`requests/`). */
  const areas = openAreas({
    home,
    setup,
    confinement,
    history,
    installer,
    connections,
    book,
    search,
    terminals,
    servers,
    programs,
    repositoryThere,
    now: () => setup.now?.() ?? new Date(),
    environment,
    tell,
    spentBeside: (id) => membersChanged(id),
    sessions: () => [...open.values()].map((entry) => entry.session),
    known,
    opened: (id) => openOne(id, undefined).session,
    own: ownSessions,
    leadOf,
    summary,
    attach: (session, attachments) => attachments.map((attachment) => attach(session.folder.files, attachment)),
    digests,
    runSchedule,
    learn,
    allowance,
    async close(id) {
      await putAway(id, async () => {
        for (const area of areas) await area.leaves?.(id);
      });
    },
    model(name) {
      let settings: ReturnType<typeof homeModels>;
      try {
        settings = homeModels(home);
      } catch {
        return undefined;
      }
      const chosen = settings.models[name ?? settings.default];
      return chosen === undefined ? undefined : { name: name ?? settings.default, ...makeWith(name ?? settings.default, chosen, undefined) };
    },
    background,
    settings: settingsView,
    remake,
  });
  // A beat every `every` ms while the computer is awake; beats far apart mean it slept: schedules wait two minutes, and an answer whose connection the sleep broke is not waited for much longer.
  let lastBeat: number | undefined;
  let settled = 0;
  const beat = (): void => {
    const real = Date.now();
    const until = settleAfterSleep(lastBeat, real, every);
    lastBeat = real;
    if (until !== undefined) {
      settled = until;
      noteSystemResume();
      for (const area of areas) area.woke?.();
    }
    if (real >= settled) {
      void tick();
      void tidyTonight();
      for (const area of areas) void Promise.resolve(area.beat?.(setup.now?.() ?? new Date())).catch(() => undefined);
    }
  };
  const timer = every === 0 ? undefined : setInterval(beat, every);
  timer?.unref();
  // Runs missed while sccode was not running: soon after it starts.
  const first = every === 0 ? undefined : setTimeout(() => void tick(), 1000);
  first?.unref();

  return {
    home,
    tick,
    carryOn,
    rest(rests) {
      if (rests === resting) return;
      resting = rests;
      for (const { session } of open.values()) session.restGoal(rests);
      for (const area of areas) area.rests?.(rests);
    },
    addresses,
    atWork: () => [...open.values()].some(({ session }) => goesOn(session, new Set([...asking.values()].flatMap((one) => (one.session === session.id ? [one.member] : []))))),
    counts() {
      const sessions = [...open.values()].map(({ session }) => session);
      const sum = (of: (session: Session) => number): number => sessions.reduce((all, one) => all + of(one), 0);
      return {
        sessions: sessions.length,
        turns: sum(({ running }) => Number(running)),
        steps: sum(({ steps }) => steps.running),
        members: sum((one) => one.members().filter(({ working }) => working).length),
        'background commands': sum((one) => commandsIn(one).length),
        terminals: terminals.list().filter(({ exited }) => exited === undefined).length,
      };
    },
    tidyTonight,
    async handle(request) {
      const { id } = request;
      try {
        switch (request.kind) {
          case 'sessions': {
            await digests.sweep();
            const kept = shelfOf(home).sessions;
            const titled = titles((other) => digests.of(other), kept);
            // One at work is there from the first moment, before its record says a turn began.
            const listed = ownDigests()
              .map((digest) => ({ digest, running: open.get(digest.id)?.session.running ?? false }))
              .filter(({ digest, running }) => running || !empty(digest))
              .map(({ digest, running }) => summaryOf(digest, kept[digest.id], running, titled));
            return { id, ok: true, sessions: listed.sort((a, b) => (a.updated < b.updated ? 1 : -1)) };
          }
          case 'members':
            return { id, ok: true, ...crewOf(known(request.session)) };
          case 'open': {
            const of = request.session === undefined ? undefined : leadOf(request.session);
            await leaving.get(of?.lead ?? request.session ?? '');
            if (of !== undefined) {
              // A member's record is written by its lead's session alone: read there, as it stands, and told on.
              const lead = openOne(of.lead, undefined);
              const its = lead.session.member(request.session!);
              if (its === undefined) throw new Error(`session ${request.session!} is not one of ${of.lead}'s members`);
              shown.add(request.session!);
              return { id, ok: true, session: request.session!, lines: its.lines, running: its.working, mode: lead.session.mode(), model: its.model ?? lead.model, window: lead.session.window(), ...(lead.session.folders().length === 0 ? {} : { folders: lead.session.folders() }), ...(its.spoken === undefined ? {} : { spoken: its.spoken }), ...(its.unsaved === undefined ? {} : { unsaved: its.unsaved }), ...soFar(request.session!), member: of };
            }
            if (request.inParts === true && request.session !== undefined) {
              const folder = sessionFolder(home, request.session);
              if ((statSync(folder.records, { throwIfNoEntry: false })?.size ?? 0) >= LONG) return { id, ok: true, glance: { project: begunAs(request.session)?.project ?? '', lines: openings.glance(folder) } };
            }
            // A new one begins with the folders last said in its project: what other sessions were told since is read first.
            if (request.session === undefined) await digests.sweep();
            // One begun where no folder is could take no words.
            if (request.session === undefined && request.project !== undefined && !existsSync(request.project)) throw new Error(`the project folder is not there: ${request.project}`);
            const { session, model, thinking } = openOne(request.session, request.project);
            const all = session.lines();
            const carried = carriedOf(all);
            const its = request.had === undefined || request.had > all.length ? { lines: all } : { lines: all.slice(request.had), had: request.had };
            const beside = session.folders();
            return { id, ok: true, session: session.id, ...its, running: session.running, mode: session.mode(), model, window: session.window(), ...(thinking === undefined ? {} : { thinking }), ...(carried.length === 0 ? {} : { carried }), ...(beside.length === 0 ? {} : { folders: beside }), ...((its) => (its.length === 0 ? {} : { servers: its }))(session.servers().filter((name) => servers.one(name) !== undefined)), ...(session.spoken().length === 0 ? {} : { spoken: session.spoken() }), ...(session.unsaved() === undefined ? {} : { unsaved: session.unsaved()! }), ...(session.goalNext() === undefined ? {} : { goalNext: session.goalNext()! }), ...(session.modelNext() === undefined ? {} : { modelNext: nameIn(session.modelNext())! }), ...soFar(session.id) };
          }
          case 'record': {
            const folder = sessionFolder(home, request.session);
            if (!existsSync(folder.records)) throw new Error(`there is no session ${request.session}`);
            const { lines, more } = openings.part(folder, request.part);
            return { id, ok: true, part: lines, more };
          }
          case 'send': {
            const of = open.has(request.session) ? undefined : leadOf(request.session);
            if (of !== undefined) {
              const its = (request.attachments ?? []).map((attachment) => attach(sessionFolder(home, request.session).files, attachment));
              await known(of.lead).tellMember(request.session, request.text, its.length === 0 ? undefined : its);
              return { id, ok: true };
            }
            // Also of one that is closed: it was with its copy, and no window may have read it again yet.
            const first = open.get(request.session)?.session.lines()[0] ?? begunAs(request.session);
            // Moved, or on a drive that is not there: at work, it would make the folder anew where it was.
            if (first?.kind === 'session' && !existsSync(first.project)) throw new Error(first.copy === undefined ? `the project folder is not there: ${first.project}` : 'the copy of the project this session worked in was taken away');
            const { session, name } = entryOf(request.session);
            if (gone.has(name)) throw new Error(notThere(name));
            joinNamed(session, request.text);
            const parts = (request.attachments ?? []).map((attachment) => attach(session.folder.files, attachment));
            void session.send(request.text, parts.length === 0 ? undefined : parts);
            return { id, ok: true };
          }
          case 'stop': {
            const of = open.has(request.session) ? undefined : leadOf(request.session);
            if (of === undefined) known(request.session).stop();
            else known(of.lead).stopMember(request.session);
            return { id, ok: true };
          }
          case 'compact': {
            const session = known(request.session);
            const was = session.running;
            // A turn of its own begins at once, or the running turn takes it before its next question.
            void session.compact(request.words);
            return { id, ok: true, compacting: was ? 'next' : session.running ? 'turn' : 'nothing' };
          }
          case 'undo': {
            const result = await known(request.session).undo(request.to, request.force, { ...(request.keep === undefined ? {} : { keep: request.keep }), ...(request.stop === undefined ? {} : { stop: request.stop }) });
            return { id, ok: true, restored: result.restored, kept: result.kept, ...(result.partial === undefined ? {} : { partial: result.partial }) };
          }
          case 'mode':
            known(request.session).setMode(request.mode);
            return { id, ok: true };
          case 'model': {
            const settings = homeModels(home);
            const chosen = settings.models[request.name];
            if (chosen === undefined) throw new Error(`there is no model "${request.name}"; there are: ${Object.keys(settings.models).join(', ')}`);
            // A thinking chosen for this session goes with it to the other model.
            const entry = entryOf(request.session);
            delete entry.before;
            const waits = goTo(entry, request.name, chosen, settings.models[entry.name] === undefined);
            return { id, ok: true, window: entry.session.window(), ...(waits ? { waits: true as const } : {}) };
          }
          case 'thinking': {
            const entry = entryOf(request.session);
            const settings = homeModels(home);
            const chosen = settings.models[entry.name];
            if (chosen === undefined) throw new Error(`the model "${entry.name}" is no longer in the settings`);
            const thinking = request.level ?? undefined;
            const made = makeWith(entry.name, chosen, thinking);
            entry.session.setModel(made.model, labelOf(entry.name, chosen, thinking), made.window);
            delete entry.before;
            if (thinking === undefined) delete entry.thinking;
            else entry.thinking = thinking;
            return { id, ok: true };
          }
          case 'budget':
            known(request.session).setBudget(request.tokens ?? undefined);
            membersChanged(request.session);
            return { id, ok: true };
          case 'catalog': {
            // What there is, at once; the face asks for a newer one behind it (`refresh`).
            const have = request.refresh === true ? undefined : catalogueOf(home);
            if (have !== undefined) return { id, ok: true, catalog: have.providers, at: have.at };
            try {
              const kept = keptCatalogue(home);
              const pull = (): Promise<unknown> => (setup.pullCatalog ?? pullCatalog)(kept !== undefined);
              // A connection that fails once is tried again.
              const pulled = await pull().catch(() => sleep(CATALOG_AGAIN).then(pull));
              const { providers, at } = pulled === undefined && kept !== undefined ? { ...kept, at: new Date().toISOString() } : keepCatalogue(home, pulled);
              return { id, ok: true, catalog: providers, at };
            } catch (error) {
              const why = error instanceof Error ? error.message : String(error);
              const had = catalogueOf(home);
              if (had !== undefined) return { id, ok: true, catalog: had.providers, at: had.at, problem: `the catalogue could not be pulled now (${why}); this is the one from before` };
              return { id, ok: true, catalog: [], problem: `the catalogue could not be pulled (${why}), and there is no other` };
            }
          }
          case 'goal': {
            const session = known(request.session);
            if (request.set !== undefined) joinNamed(session, request.set.text);
            if (request.set !== undefined) session.setGoal(request.set.text, request.set.budget, request.set.auto === true, request.set.check);
            if (request.state !== undefined) session.goalState(request.state);
            const use = session.goalUse();
            return { id, ok: true, goal: session.goal() ?? null, mode: session.mode(), ...(use === undefined ? {} : { used: use }) };
          }
          case 'close': {
            // A tab closed: what goes on in the session goes on, and it is closed after.
            shown.delete(request.session);
            const entry = open.get(request.session);
            if (entry !== undefined) {
              entry.left = true;
              await leaves(entry);
            }
            return { id, ok: true };
          }
          case 'answer':
            waiting.get(request.question)?.(request.value, request.remember, request.words);
            return { id, ok: true };
          case 'export': {
            if (!existsSync(sessionFolder(home, request.session).records)) throw new Error(`there is no session ${request.session}`);
            const { title } = summary(request.session);
            const { lines, ...now } = await asItIs(request.session);
            const markdown = await exportInSlices(lines, title, request.language, { version: VERSION, machine: await machineHere(), ...now, ...aboutFrom(now.model) });
            return { id, ok: true, markdown, ...(title === '' ? {} : { title: markdown.slice(2, markdown.indexOf('\n')) }) };
          }
          case 'tidy': {
            const small = background();
            if (small === undefined) return { id, ok: true, tidied: { applied: false, refused: 'no model is set up', tokens: 0 } };
            if (tidying) return { id, ok: true, tidied: { applied: false, refused: 'the notes are being tidied already', tokens: 0 } };
            tidying = true;
            try {
              const tidied = await tidyNotes({ home, model: small.model, ...(small.window === undefined ? {} : { window: small.window }), history, spent: spentTidying(small.name) });
              if (tidied.applied) tell({ notice: 'notes' });
              return { id, ok: true, tidied };
            } finally {
              tidying = false;
            }
          }
          case 'rules':
            try {
              if (request.remove !== undefined) removeRule(home, request.remove);
              const now = rulesNow(home);
              // What this window has from the answer is what the next step's reading is held against.
              rulesRead(now);
              return { id, ok: true, rules: now.rules, ...wrongIn(now) };
            } catch (error) {
              return { id, ok: true, rules: [], problem: error instanceof Error ? error.message : String(error) };
            }
          case 'report': {
            await digests.sweep();
            const learnt = learntTurns(home);
            const report = ownDigests()
              .filter((digest) => digest.updated >= request.since)
              .flatMap(({ id: session }) => {
                try {
                  const away = whileAway(readRecord(sessionFolder(home, session)).lines, request.since);
                  // What came of learning is told where that is (`learner.ts`): in the tree, or nowhere when nothing did.
                  const turns = away.turns.filter((turn) => !learnt(session, turn.started));
                  const told = new Set(turns.map((turn) => turn.n));
                  return [{ ...summary(session), ...away, turns, refused: away.refused.filter((one) => told.has(one.turn)) }];
                } catch {
                  // Cannot be read now: it says nothing here, and the others do.
                  return [];
                }
              })
              .filter((entry) => entry.turns.length > 0)
              .sort((a, b) => b.updated.localeCompare(a.updated));
            // Scheduled work that could not run meanwhile: no session holds it, so it is told here.
            // One line a schedule: the latest time it did not run, when that was noted, and how many such times there were.
            const skipped = readRuns(home, { since: request.since }).filter((run) => run.why !== undefined);
            const missed = readSchedules(home).flatMap((schedule) => {
              const its = skipped.filter((run) => run.schedule === schedule.id);
              return its.length === 0 ? [] : [{ schedule: schedule.id, task: nameOf(schedule), project: schedule.project, at: its[0]!.due ?? its[0]!.at, noted: its[0]!.at, why: its[0]!.why!, times: its.length }];
            });
            return { id, ok: true, report, ...(missed.length === 0 ? {} : { missed }) };
          }
          case 'fork': {
            const source = sessionFolder(home, request.session);
            if (!existsSync(source.records)) throw new Error(`there is no session ${request.session}`);
            const read = readRecord(source);
            const { lines } = read;
            if (!lines.some((line) => line.kind === 'turn-start' && line.n === request.turn)) throw new Error(`session ${request.session} has no turn ${String(request.turn)}`);
            const head = lines.find((line) => line.kind === 'session');
            // Its copy of the project was taken away: it goes on in the project itself, and the model is told.
            const gone = head?.kind === 'session' && head.copy !== undefined && !existsSync(head.project);
            const { session } = openOne(undefined, head?.kind !== 'session' ? undefined : gone ? belongsTo(head) : head.project, false, { session: request.session, turn: request.turn }, alongFrom(request.session, read));
            if (gone) session.ofCopy({ ...lastNote(lines), state: 'removed', folder: head.project });
            // Nothing has been said in it yet, so nothing else would tell of it.
            tell({ notice: 'listed', session: session.id, summary: summary(session.id) });
            return { id, ok: true, forked: session.id };
          }
          case 'history':
            return { id, ok: true, history: await history.log(request.limit ?? 50) };
          case 'revert': {
            const done = await history.revert(request.change, 'the person');
            if ('error' in done) throw new Error(done.error);
            tell({ notice: 'notes' });
            return { id, ok: true };
          }
          case 'import-grown': {
            const grown = oldGrown(setup.oldHome ?? oldHome());
            const bring = (): { readonly notes: number; readonly skills: number } => {
              let notes = 0;
              let skills = 0;
              for (const { file, text } of grown.notes) {
                const target = join(home.notes, file);
                const before = existsSync(target) ? readFileSync(target, 'utf8') : '';
                const have = new Set(before.split('\n'));
                const fresh = text.split('\n').filter((line) => line.startsWith('- ') && !have.has(line) && have.add(line) !== undefined);
                if (fresh.length === 0) continue;
                // Appended, as remember appends, so a note a session adds meanwhile is never lost.
                appendFileSync(target, `${before === '' || before.endsWith('\n') ? '' : '\n'}${fresh.join('\n')}\n`);
                notes += fresh.length;
              }
              for (const skill of grown.skills) {
                const target = join(home.skills, skill.name);
                if (existsSync(target)) continue;
                if (skill.single) {
                  mkdirSync(target);
                  copyFileSync(skill.from, join(target, 'SKILL.md'));
                } else cpSync(skill.from, target, { recursive: true, filter: (from) => !lstatSync(from).isSymbolicLink() });
                skills += 1;
              }
              return { notes, skills };
            };
            const { made } = await history.own('changes found before notes and skills were brought in', bring, ({ notes, skills }) => (notes + skills > 0 ? `brought in from scream-code: ${String(notes)} notes, ${String(skills)} skills` : undefined));
            return { id, ok: true, grown: made };
          }
          case 'computer':
            return { id, ok: true, computer: await computerView() };
          case 'questions':
            return { id, ok: true, questions: [...asking.values()] };
          case 'usage':
            if (request.until !== undefined && !/^\d{4}-\d{2}-\d{2}$/.test(request.until)) return { id, ok: false, error: `not a day: ${request.until}` };
            await digests.sweep();
            return { id, ok: true, usage: usageView(setup.now?.() ?? new Date(), Math.min(366, Math.max(1, request.span ?? 14)), request.until) };
          case 'schedules':
            return { id, ok: true, schedules: readSchedules(home).map((entry) => scheduleView(entry, setup.now?.() ?? new Date(), allowance.held())) };
          case 'remove-schedule':
            if (!removeSchedule(home, request.schedule)) throw new Error(`there is no schedule ${request.schedule}`);
            tell({ notice: 'schedules-changed' });
            return { id, ok: true };
          case 'presence':
            away = request.away;
            if (away) for (const settle of [...waiting.values()]) settle(undefined);
            for (const entry of open.values()) if (entry.watched) entry.session.presence(away);
            return { id, ok: true };
          case 'settings':
            return { id, ok: true, settings: settingsView() };
          case 'save-settings':
            saveSettings(request);
            return { id, ok: true, settings: settingsView() };
          case 'kept': {
            const bytes = readFileSync(keptIn(request.session, request.path));
            if (/\.(png|jpg|gif|webp)$/.test(request.path)) return { id, ok: true, base64: bytes.toString('base64'), bytes: bytes.length };
            const read = textIn(bytes);
            return { id, ok: true, ...(read === undefined ? {} : { text: read.text }), bytes: bytes.length };
          }
          case 'memory':
            return { id, ok: true, memory: memoryView(request.project) };
          case 'test-model': {
            const chosen = homeModels(home).models[request.name];
            if (chosen === undefined) throw new Error(`there is no model "${request.name}"`);
            const made = makeWith(request.name, chosen, undefined);
            const stop = new AbortController();
            const timer = setTimeout(() => stop.abort(), TEST_MS);
            const started = Date.now();
            try {
              const source = { session: 'test', line: 0 };
              const answer = await made.model.ask({ system: 'Answer with one word.', tools: [], messages: [{ role: 'user', who: 'person', parts: [{ type: 'text', text: 'Say OK.' }], source }] }, stop.signal, () => undefined);
              if (stop.signal.aborted) throw new Error(`no answer in ${String(TEST_MS / 1000)} seconds`);
              if ('failure' in answer) throw new Error(answer.message);
              const said = answer.said.flatMap((part) => (part.type === 'text' ? [part.text] : [])).join('').trim();
              return { id, ok: true, tested: { ms: answer.cost.ms ?? Date.now() - started, ...(answer.cost.firstMs === undefined ? {} : { firstMs: answer.cost.firstMs }), said: said.slice(0, 80) } };
            } finally {
              clearTimeout(timer);
            }
          }
          case 'forget': {
            if (request.about === 'project' && request.project === undefined) throw new Error('say which project the note is about');
            await notebook.takeOut(request.about, request.project, request.line, dayIn(setup.timeZone ?? localZone(), setup.now?.() ?? new Date()));
            tell({ notice: 'notes' });
            return { id, ok: true };
          }
          default: {
            const asked = request as { readonly kind: string };
            const area = areas.find((one) => one.kinds.includes(asked.kind));
            if (area === undefined) throw new Error(`there is no request ${asked.kind}`);
            return { id, ok: true, ...(await area.handle(asked)) } as Response;
          }
        }
      } catch (error) {
        return { id, ok: false, error: error instanceof Error ? error.message : String(error) };
      }
    },
    async close() {
      clearTimeout(tellingMembers);
      if (timer !== undefined) clearInterval(timer);
      if (first !== undefined) clearTimeout(first);
      gathered.flush();
      for (const settle of [...waiting.values()]) settle(undefined);
      const going = [...open.values()].flatMap(({ session }) => (goalGoesOn(session) || session.goesOnAt() !== undefined ? [session.id] : []));
      // First: whatever is slow to end, or cuts this short, they are known to the next one.
      try {
        writeFileSync(goingOn, JSON.stringify(going));
      } catch {
        // Not written: those that moved lately are found by their records.
      }
      for (const { session } of open.values()) await session.close();
      open.clear();
      // Those put away a moment ago are not among the open ones any more, and may still be ending what ran in them.
      await Promise.all(leaving.values());
      for (const area of areas) await area.close?.();
      await installer.close();
      await search.close();
      digests.keep();
      await terminals.closeAll();
      await endAsked();
    },
  };
}
