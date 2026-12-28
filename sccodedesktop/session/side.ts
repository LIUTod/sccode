/**
 * The side question: asked at any time, also while the agent works, answered on
 * its own, never part of the conversation it was asked beside.
 *
 * It goes on from that conversation as a fork does: the same system text, the
 * same tools, the same messages up to now, so a model service's cache serves all of it; a call still running there is
 * given a result that says so. A question that follows goes on from the one before; what the conversation did
 * meanwhile is told with it (`meanwhile.ts`), so all of it stands in its order in time. It is answered by the model
 * the session is at as it is asked. What it can do is read: files, records, and commands the operating system keeps from
 * writing. Everything else its tools offer is refused, and no one is ever asked anything.
 *
 * Its record is kept inside the session it was asked beside (`sessions/<id>/sides/`), so nothing that goes through the
 * person's sessions meets it. Kept by the person, it moves out and is a session like any other.
 */

import { existsSync } from 'node:fs';
import { join } from 'node:path';

import { tokensOf, Unsure, type Fact, type Line, type Read, type ToolDeclaration } from '@sccode/home/format';
import { listSessions, mend, openWriter, readRecord, sessionFolder, sessionId, type Home, type Rule, type Search, type WriterIo } from '@sccode/home/store';
import { fileHands, lockOf, shellHand, type Confinement, type Environment, type Places } from '@sccode/hands';
import { runTurn, type Hand, type HandResult, type Live, type Model, type Request, type TurnEnd, type World } from '@sccode/kernel';

import { copyAt, copyFact } from './copies.ts';
import { give, put } from './give.ts';
import { openLater } from './later.ts';
import { meanwhile } from './meanwhile.ts';
import { renameOver } from './over.ts';
import { recallHand, type RecallSetup } from './recall.ts';

/** What a side question starts from, given by the session it is asked beside (`Session.aside`). */
export interface AsideGround {
  readonly home: Home;
  readonly project: string;
  readonly app: string;
  /** Where the conversation stood: its record up to this line. */
  readonly from: { readonly session: string; readonly turn: number; readonly line: number };
  /** Calls of that conversation still running. */
  readonly pending: readonly string[];
  /** What the model is shown first, when that conversation has not asked it anything yet. */
  readonly shown?: { readonly system: string; readonly here: string; readonly tools: readonly ToolDeclaration[] };
  /** The request a record that goes on from there makes: the head of it is that conversation's own. */
  readonly request: (read: Read) => Request;
  readonly model: Model;
  /** Tokens it takes in one question. */
  readonly window: number;
  /** Whose words the answers are, as records write it; and the model with its thinking level, as a session is set to it. */
  readonly speaking?: string;
  readonly label?: string;
  readonly places: Places;
  readonly confinement: Confinement;
  readonly rules: () => readonly Rule[];
  /** Why the person's rules could not be read, when last they were. */
  readonly unread?: () => string | undefined;
  readonly shell: string;
  readonly env?: Environment;
  /** What recall asks: the index of what was said, and that conversation's record as it stands (what it set aside). */
  readonly search: Search;
  readonly meant?: RecallSetup['meant'];
  readonly lines: () => readonly Line[];
  /** What sccode is (`about.ts`), where the conversation has it: all of the library that answers here. */
  readonly about?: Hand;
}

/** Said to the model with the first question: where it is asked and what it can do there. */
export const ASIDE =
  'Asked aside, beside the conversation above: that conversation stands as it is, and its work goes on if it is running. Here you can only read; what would change something, ask the person or reach a service is refused. Of the library only `sccode call about` answers, as the whole command. ' +
  'Neither the question nor the answer enters that conversation. The person reads the answer apart from it, on a small card over the input or in a narrow column at its right.';
/** The result of a call that was running in the conversation when the question was asked. */
export const STILL_RUNNING = 'Still running: no result yet.';
/** Said once the person makes a session of it: the limits were the side question's. */
export const ASIDE_KEPT = 'The person made a session of its own of this: it goes on as any session does, and what you may do is as they set it here.';

/** A command that is only a call of the library, and the arguments of one that asks what sccode is. */
const OF_LIBRARY = /^\s*sccode(?=\s|$)/;
const ABOUT = /^\s*sccode\s+call\s+about(?:\s+'([\s\S]*)')?\s*$/;
/** Seconds a command of a side question may take. */
const TIMEOUT_S = 60;

/** `broke`: a question ended because its record could not be written, and why: its end is not among the lines, or words of the person's wait for their next one. */
export type SideEvent = { readonly kind: 'line'; readonly line: Line } | { readonly kind: 'live'; readonly live: Live } | { readonly kind: 'broke'; readonly why: string };

export interface Side {
  readonly id: string;
  /** The session it was asked beside. */
  readonly session: string;
  readonly running: boolean;
  /** Once nothing asked of it is being answered. */
  rest(): Promise<void>;
  lines(): readonly Line[];
  /** A question, or one that follows; while it answers, the words go to it before its next step. */
  ask(text: string): Promise<TurnEnd>;
  stop(): void;
  /** Makes it a session of its own; gives its id. */
  keep(): string;
  close(): Promise<void>;
}

/** The side questions of a session, as a home of their own: the same store reads and writes them. */
export const sidesOf = (home: Home, session: string): Home => ({ ...home, sessions: join(home.sessions, session, 'sides') });

/** Tokens the side questions of a session spent at or after a moment (an ISO time; empty: ever). */
export function sidesSpentSince(home: Home, session: string, at: string): number {
  const sides = sidesOf(home, session);
  if (!existsSync(sides.sessions)) return 0;
  let total = 0;
  for (const id of listSessions(sides)) {
    for (const line of readRecord(sessionFolder(sides, id)).lines) if (line.kind === 'model' && line.at >= at) total += tokensOf(line);
  }
  return total;
}

type Draft = Fact extends infer F ? (F extends Fact ? Omit<F, 'at'> : never) : never;

/** One asked beside a session, as a list of them tells it. */
export interface AsideRow {
  readonly id: string;
  /** When it was first asked, and what: the first of it. */
  readonly at: string;
  readonly text: string;
  /** How many were asked in it. */
  readonly questions: number;
}
/** So much of a question's words tells it from the others in a list. */
const TOLD = 200;

/** Its record as it stands, and as the next question will find it: one broken off as sccode stopped is over. Undefined: there is none, or nothing was asked in it. */
export function readSide(home: Home, session: string, id: string): readonly Line[] | undefined {
  const folder = sessionFolder(sidesOf(home, session), id);
  if (!existsSync(folder.records)) return undefined;
  const { lines } = readRecord(folder);
  if (!lines.some((line) => line.kind === 'said' && line.who === 'person')) return undefined;
  const next = lines.at(-1)!.line + 1;
  return [...lines, ...mend(lines).map((fact, at): Line => ({ line: next + at, ...fact }))];
}

export function rowOf(id: string, lines: readonly Line[]): AsideRow | undefined {
  const said = lines.flatMap((line) => (line.kind === 'said' && line.who === 'person' ? [line] : []));
  return said[0] === undefined ? undefined : { id, at: said[0].at, text: (said[0].text ?? '').slice(0, TOLD), questions: said.length };
}

/**
 * `had`: one of before, by its id, gone on with from its record; `io`: given only by tests, as a session's. `asItStands`:
 * the session as it stands, for the questions after the first: how far its conversation is, its model, what holds in it.
 */
export function openSide(opened: AsideGround, hear: (event: SideEvent) => void, now: () => Date = () => new Date(), io?: WriterIo, had?: string, asItStands: () => AsideGround = () => opened): Side {
  /** As it stood when the question being answered was asked, or the last one was. */
  let ground = opened;
  const home = sidesOf(ground.home, ground.from.session);
  // Never the id of another side question, nor of a session: kept, it becomes one.
  let id = had ?? sessionId(now());
  while (had === undefined && (existsSync(sessionFolder(home, id).dir) || existsSync(sessionFolder(ground.home, id).dir))) id = sessionId(now());
  const copy = copyAt(ground.home, ground.project);
  const writer = openWriter(home, id, had !== undefined ? undefined : { kind: 'session', at: now().toISOString(), format: 1, id, project: ground.project, ...(copy === undefined ? {} : { copy: copyFact(copy) }), app: ground.app, parent: null, from: ground.from }, io);
  const { files } = writer.folder;
  let last = writer.lines().at(-1)!.at;
  /** What calls came to, until the record has it. */
  const results: Fact[] = [];
  /** Why the record could not be written, until what is missing in it is there. */
  let broke: string | undefined;
  /** Said by the person, until the record has it. */
  let waiting: readonly { readonly text: string; readonly typedAt: string }[] = [];
  /** Of that, what the question begun last is made of. */
  let asked: typeof waiting = [];
  let closed = false;
  /** What its first question brings into the record. One of before has it: what runs in the conversation now came after it. */
  const { pending, shown } = had === undefined ? opened : { pending: [], shown: undefined };
  const taken = (line: Line): void => {
    if (line.kind === 'said' && line.who === 'person') waiting = waiting.filter((one) => (line.typedAt === undefined ? !asked.includes(one) : one.typedAt !== line.typedAt || one.text !== line.text));
    hear({ kind: 'line', line });
  };
  const append = (fact: Fact): void => {
    try {
      taken(writer.append(fact));
    } catch (error) {
      // In the record all the same: a line like the others.
      if (error instanceof Unsure) taken(error.line);
      broke = error instanceof Error ? error.message : String(error);
      throw error;
    }
  };
  /** Writes what is missing in the record, and closes a question that broke off there; throws while it still cannot be. */
  const settle = (): void => {
    if (broke === undefined) return;
    const why = broke;
    give(results, put(append));
    mend(writer.lines(), now(), { why, atWork: () => false }).forEach(put(record));
    broke = undefined;
  };
  const record = (fact: Draft & { readonly at?: string }): void => {
    const at = [fact.at ?? '', now().toISOString(), last].sort().at(-1)!;
    last = at;
    const whole = { ...fact, at, ...(fact.kind === 'said' && fact.who === 'agent' && ground.speaking !== undefined ? { model: ground.speaking } : {}) } as Fact;
    if (whole.kind === 'result') results.push(whole);
    give(results, append);
    if (whole.kind !== 'result') append(whole);
    if (fact.kind === 'turn-start') {
      // The conversation's own calls, still running as this begins: the step they are in needs a result for each. With the first question, or the next where that one could not be written.
      const has = writer.lines();
      for (const call of pending) if (!has.some((line) => line.kind === 'result' && line.call === call)) record({ kind: 'result', call, ok: true, text: STILL_RUNNING });
      if (shown !== undefined && !has.some((line) => line.kind === 'shown')) record({ kind: 'shown', system: shown.system, here: shown.here, tools: [...shown.tools] });
    }
  };
  /** The model it is set to, where its record names another, or none. */
  const setTo = (): (Draft & { readonly kind: 'set' })[] => {
    const model = writer.lines().findLast((line) => line.kind === 'set' && line.what === 'model');
    return ground.label === undefined || (model?.kind === 'set' && model.to === ground.label) ? [] : [{ kind: 'set', what: 'model', to: ground.label, by: 'person' }];
  };
  try {
    // Broken off as sccode stopped: over, before anything follows it.
    for (const fact of mend(writer.lines(), now())) last = writer.append(fact).at;
    for (const fact of setTo()) writer.append({ ...fact, at: last });
  } catch (error) {
    writer.close();
    throw error;
  }

  /** Up to which line of the conversation's record it was told what goes on there: with its last question that had something new, or as it began. */
  const toldTo = (): number => {
    const lines = writer.lines();
    const last = lines.findLast((line) => line.kind === 'said' && line.meanwhile !== undefined);
    const from = lines[0]!.kind === 'session' ? lines[0]!.from : null;
    return last?.kind === 'said' ? last.meanwhile! : from !== null && 'session' in from ? (from.line ?? Infinity) : Infinity;
  };
  /** What the conversation did since, before the words that follow. */
  const tell = ({ lines, from, project, window }: AsideGround): void => {
    const text = meanwhile(lines().filter((line) => line.line < from.line), toldTo(), { session: from.session, project, window }, now());
    if (text !== undefined) record({ kind: 'said', who: 'app', text, meanwhile: from.line });
  };

  /** What it can do, in the session as it stands: read. */
  const handsIn = (ground: AsideGround): { readonly able: ReadonlyMap<string, Hand>; readonly close: (why?: string) => void } => {
    const lock = lockOf({ places: ground.places, confinement: ground.confinement, mode: () => 'read-only', ask: async () => undefined, rules: ground.rules, ...(ground.unread === undefined ? {} : { unread: ground.unread }) });
    const shell = shellHand({ lock, project: ground.project, files, shell: ground.shell, ...(ground.env === undefined ? {} : { env: ground.env }), defaultTimeout: TIMEOUT_S });
    const { read } = fileHands({ lock, project: ground.project, files });
    const recall = recallHand({ home: ground.home, project: ground.project, session: ground.from.session, lines: ground.lines, search: ground.search, ...(ground.meant === undefined ? {} : { meant: ground.meant }) });
    const run: Hand = {
      ...shell,
      async run(raw, ctx) {
        const written = String((raw as { command?: unknown }).command ?? '');
        if (OF_LIBRARY.test(written)) {
          const asks = ABOUT.exec(written);
          const answer = asks === null || ground.about === undefined ? undefined : told(asks[1]);
          return answer === undefined || ground.about === undefined ? { ok: false, text: 'Not run: beside a conversation only `sccode call about` answers, with {"topic":"…"} in single quotes for one topic, as the whole command.' } : ground.about.run(answer, ctx);
        }
        if (!ground.confinement.working) return { ok: false, text: 'Not run: commands cannot be kept from writing on this computer, so a side question runs none. Files can be read with read.' };
        const { command, cwd, timeout } = raw as { command?: unknown; cwd?: unknown; timeout?: unknown };
        return shell.run({ command, cwd, timeout: Math.min(typeof timeout === 'number' ? timeout : TIMEOUT_S, TIMEOUT_S) }, ctx);
      },
    };
    return { able: new Map([run, read, recall].map((hand) => [hand.name, hand])), close: (why) => shell.close(why) };
  };
  /** Its arguments; undefined when they cannot be read. */
  const told = (json = '{}'): unknown => {
    try {
      return JSON.parse(json) as unknown;
    } catch {
      return undefined;
    }
  };
  let hands = handsIn(ground);
  const refuse = (tool: ToolDeclaration): Hand => ({
    ...tool,
    concurrent: true,
    run: async (): Promise<HandResult> => ({ ok: false, text: `Not done: this is a side question, and here only ${[...hands.able.keys()].join(', ')} work, for reading.` }),
  });

  const context = (): Request => ground.request({ lines: writer.lines(), torn: false, unknown: [], broken: [] });
  let running: Promise<TurnEnd> | undefined;
  let stop: AbortController | undefined;
  /** Its first question since it was opened is asked as that was done. */
  let first = true;

  const world = (signal: AbortSignal): World => ({
    model: ground.model,
    // The same tools as the conversation's, so the head of the request is the same; what each does is this one's.
    hands: { offered: () => context().tools.map((tool) => hands.able.get(tool.name) ?? refuse(tool)), find: () => undefined },
    context,
    // It goes on from another conversation: setting that aside is not its to do. Too long: the service says so.
    makeRoom: async () => undefined,
    record(fact) {
      record(fact);
      if (fact.kind === 'turn-start') tell(ground);
    },
    live: (live) => hear({ kind: 'live', live }),
    person: {
      signal,
      interjections: () => {
        if (waiting.length > 0) tell(asItStands());
        return [...(writer.lines().some((line) => line.kind === 'said' && line.who === 'app' && line.meanwhile === undefined) ? [] : [{ who: 'app' as const, text: ASIDE }]), ...waiting];
      },
      // Asked by the person: answered, and counted, whatever is left of a budget.
      canSpend: () => true,
    },
    now,
  });

  /** A question of all that waits. */
  const begin = (): Promise<TurnEnd> => {
    const its = new AbortController();
    stop = its;
    const answered = async (): Promise<TurnEnd> => {
      settle();
      if (!first) [ground, hands] = ((stands) => [stands, handsIn(stands)] as const)(asItStands());
      first = false;
      for (const fact of setTo()) record(fact);
      const before = writer.lines().findLast((line) => line.kind === 'turn-start');
      const after = before?.kind === 'turn-start' ? before.n : 0;
      // Numbered on from the conversation's turns: its calls and these are in one request, and no two may share an id.
      const n = after === 0 ? opened.from.turn + 1 : after + 1;
      asked = waiting;
      return runTurn({ n, after, by: 'person', said: { who: 'person', text: asked.map((one) => one.text).join('\n\n') } }, world(its.signal));
    };
    running = answered()
      // Its end could not be written either.
      .catch((error: unknown): TurnEnd => ({ reason: 'failed', error: error instanceof Error ? error.message : String(error) }))
      .finally(() => {
        its.abort();
        running = undefined;
        // Nothing it started outlives its answer.
        hands.close('the side question was answered');
        const why = broke;
        if (why === undefined) {
          // Words that came as it ended reached no step: they are the next question.
          if (waiting.length > 0 && !closed) void begin();
          return;
        }
        // It broke at its record, and the next by itself could too, without end: what waits goes with the person's next.
        try {
          settle();
        } catch {
          // Written before that one.
        }
        // Whole again, with nothing waiting, its lines say all of it.
        if (broke !== undefined || waiting.length > 0) hear({ kind: 'broke', why });
      });
    return running;
  };

  const side: Side = {
    id,
    session: opened.from.session,
    get running() {
      return running !== undefined;
    },
    async rest() {
      while (running !== undefined) await running;
    },
    lines: () => writer.lines(),
    ask(text) {
      // Asked again, it is among what waits.
      if (running !== undefined || !waiting.some((one) => one.text === text)) waiting = [...waiting, { text, typedAt: now().toISOString() }];
      return running ?? begin();
    },
    stop: () => stop?.abort(),
    keep() {
      if (running !== undefined) throw new Error('it is still answering');
      settle();
      const before = writer.lines().findLast((line) => line.kind === 'turn-start');
      if (before?.kind !== 'turn-start') throw new Error('nothing was asked yet');
      record({ kind: 'turn-start', n: before.n + 1, after: before.n, by: 'app' });
      record({ kind: 'said', who: 'app', text: ASIDE_KEPT });
      record({ kind: 'turn-end', n: before.n + 1, reason: 'done' });
      // What its record did not take waits in the session.
      const later = openLater(join(writer.folder.dir, 'later.json'), () => {});
      for (const { text } of waiting) later.add(text);
      writer.close();
      renameOver(writer.folder.dir, sessionFolder(ground.home, id).dir);
      return id;
    },
    async close() {
      closed = true;
      stop?.abort();
      await running;
      hands.close();
      try {
        settle();
      } catch {
        // It stays as it broke off.
      }
      writer.close();
    },
  };
  return side;
}
