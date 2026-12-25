/**
 * Bringing in what was had elsewhere: which agents there are on this computer, the conversations each has, one of them
 * read whole as it will be kept, and what an agent was set up with (`setup.ts`). Everything there is only read. It runs
 * in a thread of its own (`thread.ts`), so thousands of files and a very large one do not hold up the service; between
 * two pieces of work it lets the next question through, so one conversation can be read while a list still is.
 */

import { existsSync, statSync } from 'node:fs';
import { join } from 'node:path';

import { homeAt } from '@sccode/home/store';

import { journalOf, listOldSessions, oldJournal, UNNAMED, type OldSession } from '../from-scream-code.ts';

import { homeOf, markOf, otherAgents, type OtherAgent } from './catalog.ts';
import { beginning, besideOf, eachRecord, filesOf, hasFiles, type FoundFile, type Pause } from './files.ts';
import { conversationOf, readerOf, whenOf, type Format, type Reader } from './formats.ts';
import { readyServices, type Ready } from './offered.ts';
import { markdown, titleOf, together, type Conversation, type Said } from './said.ts';
import { hereNow, offersOf, type Here, type Offers } from './setup.ts';
import { hasStore, isLarge, openCopies, readStored, storedIn } from './stores.ts';

/** How many there are, and how many of them can still be brought in: neither here already, nor unable to come. */
export interface Count {
  readonly all: number;
  readonly new: number;
}
/** An agent with something on this computer to bring in. */
export interface Source {
  readonly id: string;
  readonly name: string;
  /** Its mark, as an address a window can draw; `light`: drawn for a dark ground. */
  readonly mark?: string;
  readonly light?: true;
  /** Reading its list may take long and much room: only on being asked for. */
  readonly large?: true;
  /** It has no conversations: it is here for its services or skills. */
  readonly empty?: true;
  /** Outside services and skills it has, when it has any. */
  readonly services?: Count;
  readonly skills?: Count;
  /** A file of its services cannot be read; `offers` says which. */
  readonly unread?: true;
}

export interface Entry {
  /** Names it to `whole`. */
  readonly key: string;
  /** The same wherever its file is later: what tells that it was brought in before. */
  readonly source: string;
  readonly title: string;
  /** The folder it was had in; empty when it does not say. */
  readonly project: string;
  readonly there: boolean;
  /** When something last happened in it. */
  readonly updated: string;
}

export interface Listed {
  /** The latest first. */
  readonly entries: readonly Entry[];
  /** Files that cannot be read, left out. */
  readonly unread: number;
  /** Older ones that were not looked at. */
  readonly older: number;
}

/** One as it will be kept. */
export interface Whole {
  readonly entry: Entry;
  /** The name of the agent it was had with. */
  readonly from: string;
  readonly markdown: string;
}

export interface Desk {
  sources(): readonly Source[];
  list(source: string): Promise<Listed>;
  whole(source: string, key: string): Promise<Whole>;
  /** The outside services and skills one has. */
  offers(source: string): Offers;
  close(): void;
}

export interface DeskSetup {
  /** scream-code's home. */
  readonly old: string;
  /** The person's own folder, where other agents keep theirs; none of them is looked for without it. */
  readonly person?: string | undefined;
  /** Our own home: what is here already. */
  readonly home?: string | undefined;
  /** Where copies of databases are made: a folder that is only for this. */
  readonly copies: string;
  /** Another catalogue than ours (`catalog.ts`), for tests. */
  readonly agents?: string | undefined;
}

/** Our own command line: always the first, and there without any catalogue. */
export const OURS = 'scream-code';

/** How long a list stands for what is there, for what is asked about one of its conversations. */
const STANDS_MS = 60_000;

/** How long this thread works before it lets the next question through. */
const SLICE_MS = 15;
function pauses(): Pause {
  let since = performance.now();
  return async () => {
    if (performance.now() - since < SLICE_MS) return;
    await new Promise<void>((go) => setImmediate(go));
    since = performance.now();
  };
}

const iso = (at: number): string => new Date(at).toISOString();

export function openDesk(setup: DeskSetup): Desk {
  const agents = setup.person === undefined ? [] : otherAgents(setup.agents);
  const copies = openCopies(setup.copies);
  const stored = (agent: OtherAgent): boolean => agent.format === 'message-parts' || agent.format === 'state-db';
  const home = (agent: OtherAgent): string => homeOf(agent, setup.person!);
  const mine = setup.home === undefined ? undefined : homeAt(setup.home);
  /** What a file came to when it was last read for a list: read again only when it changed. `undefined`: no conversation of the person's; `false`: it cannot be read. */
  const known = new Map<string, { readonly state: string; readonly entry: Entry | undefined | false }>();
  const lists = new Map<string, { readonly at: number; readonly listed: Listed }>();
  const folders = new Map<string, boolean>();
  const isThere = (project: string): boolean => {
    if (project === '') return false;
    const had = folders.get(project);
    if (had !== undefined) return had;
    let there = false;
    try {
      there = statSync(project).isDirectory();
    } catch {
      // Gone, or on a disk that is not there.
    }
    folders.set(project, there);
    return there;
  };
  const agentOf = (id: string): OtherAgent => {
    const agent = agents.find((one) => one.id === id);
    if (agent === undefined) throw new Error(`there is no source ${id}`);
    return agent;
  };

  /** A file's line in the list, from its beginning and its end. */
  const entryOf = (source: string, file: FoundFile, reader: Reader): Entry | undefined | false => {
    let last: number | undefined;
    try {
      const { size } = file;
      const read = beginning(
        file.path,
        (record, line) => {
          reader.take(record, line);
          last = whenOf(record) ?? last;
        },
        () => reader.aside() || reader.facts().first !== undefined,
      );
      if (!read) return size === 0 ? undefined : false;
    } catch {
      return false;
    }
    const { id, project = '', title, first } = reader.facts();
    if (reader.aside() || first === undefined) return undefined;
    return { key: file.key, source: `${source}:${id ?? file.key}`, title: titleOf(title, first), project, there: false, updated: iso(last ?? file.changed) };
  };
  const listFiles = async (agent: OtherAgent, pause: Pause): Promise<Listed> => {
    const at = home(agent);
    const { files, older } = await filesOf(agent, at, pause);
    const beside = besideOf(agent, at);
    const entries: Entry[] = [];
    let unread = 0;
    for (const file of files) {
      const state = `${String(file.changed)} ${String(file.size)}`;
      let had = known.get(file.path);
      if (had?.state !== state) known.set(file.path, (had = { state, entry: entryOf(agent.id, file, readerOf(agent.format as Format, beside(file))) }));
      if (had.entry === false) unread += 1;
      else if (had.entry !== undefined) entries.push(had.entry);
      await pause();
    }
    return { entries, unread, older };
  };

  // ---------- our own

  const ours = (): { readonly session: OldSession; readonly path: string }[] => listOldSessions(setup.old).flatMap((session) => { const path = journalOf(session); return path === undefined ? [] : [{ session, path }]; });
  const listOurs = async (pause: Pause): Promise<Listed> => {
    const entries: Entry[] = [];
    let unread = 0;
    for (const { session, path } of ours()) {
      await pause();
      try {
        const { mtimeMs: changed, size } = statSync(path);
        const state = `${String(changed)} ${String(size)} ${session.title} ${session.updated ?? ''}`;
        let had = known.get(path);
        if (had?.state !== state) known.set(path, (had = { state, entry: entryOf(OURS, { key: session.id, path, changed, size }, oldJournal()) }));
        if (had.entry === false) unread += 1;
        else if (had.entry !== undefined) entries.push({ ...had.entry, source: `${OURS}:${session.id}`, title: session.title === UNNAMED ? had.entry.title : session.title, project: session.project, updated: session.updated ?? had.entry.updated });
      } catch {
        unread += 1;
      }
    }
    return { entries, unread, older: 0 };
  };

  // ---------- any of them

  const listed = async (source: string, pause: Pause): Promise<Listed> => {
    if (source === OURS) return listOurs(pause);
    const agent = agentOf(source);
    if (!stored(agent)) return listFiles(agent, pause);
    const { sessions, unread } = storedIn(agent, home(agent), copies);
    return { entries: sessions.map(({ key, id, updated, title, project = '', first }) => ({ key, source: `${source}:${id}`, title: titleOf(title, first), project, there: false, updated: iso(updated) })), unread, older: 0 };
  };
  const list = async (source: string): Promise<Listed> => {
    folders.clear();
    const { entries, unread, older } = await listed(source, pauses());
    const made: Listed = { entries: entries.map((entry) => ({ ...entry, there: isThere(entry.project) })).sort((a, b) => b.updated.localeCompare(a.updated)), unread, older };
    lists.set(source, { at: Date.now(), listed: made });
    return made;
  };

  const read = async (source: string, key: string): Promise<{ readonly entry: Entry; readonly conversation: Conversation; readonly from: string }> => {
    const last = lists.get(source);
    // What is asked for is one of those listed: never a way to read any other file.
    const entry = (last !== undefined && Date.now() - last.at < STANDS_MS ? last.listed : await list(source)).entries.find((one) => one.key === key);
    if (entry === undefined) throw new Error('this conversation is no longer there');
    let conversation: Conversation | undefined;
    let long = 0;
    const agent = source === OURS ? undefined : agentOf(source);
    if (agent !== undefined && stored(agent)) conversation = readStored(agent, home(agent), key, copies);
    else {
      const path = agent === undefined ? ours().find(({ session }) => session.id === key)!.path : join(home(agent), ...key.split('/'));
      const reader = agent === undefined ? oldJournal() : readerOf(agent.format as Format, besideOf(agent, home(agent))({ key, path, changed: 0, size: 0 }));
      long = await eachRecord(path, (record, line) => (reader.take(record, line), !reader.aside()), pauses());
      conversation = agent === undefined ? { said: together(reader.pieces()) } : conversationOf(reader);
    }
    if (conversation === undefined || conversation.said.length === 0) throw new Error('nothing can be read in this conversation');
    const said = long === 0 ? conversation.said : [{ who: 'note' as const, text: `(${String(long)} very long records of the file, usually pictures, are left out)` }, ...conversation.said];
    return { entry, conversation: { ...conversation, said }, from: agent?.name ?? OURS };
  };

  // ---------- what one was set up with

  const count = (all: readonly Pick<Ready<unknown, string, string>, 'state'>[]): Count => ({ all: all.length, new: all.filter(({ state }) => state === 'new').length });
  const standing = (services: Offers['services']): readonly Pick<Ready<unknown, string, string>, 'state'>[] => {
    try {
      if (mine !== undefined) return readyServices(mine, services);
    } catch {
      // Our own file cannot be read, which is said where it is used: nothing is known to be there.
    }
    return services.map(({ is }) => ({ state: typeof is === 'string' ? 'cannot' : 'new' }));
  };

  const here = (): Here | undefined => (mine === undefined ? undefined : hereNow(mine, setup.person!));
  const sources = (): readonly Source[] => {
    const now = agents.length === 0 ? undefined : here();
    return [
      ...(existsSync(join(setup.old, 'session_index.jsonl')) ? [{ id: OURS, name: OURS }] : []),
      ...agents.flatMap((agent): Source[] => {
        const at = home(agent);
        const has = stored(agent) ? hasStore(agent, at) : hasFiles(agent, at);
        const { services, skills, problems } = offersOf(agent, setup.person!, now);
        if (!has && services.length + skills.length + problems.length === 0) return [];
        const mark = markOf(agent, setup.agents);
        return [{
          id: agent.id,
          name: agent.name,
          ...(mark === undefined ? {} : { mark }),
          ...(agent.light === true ? { light: true as const } : {}),
          ...(has ? {} : { empty: true as const }),
          ...(has && stored(agent) && isLarge(agent, at) ? { large: true as const } : {}),
          ...(services.length === 0 ? {} : { services: count(standing(services)) }),
          ...(skills.length === 0 ? {} : { skills: count(skills) }),
          ...(problems.length === 0 ? {} : { unread: true as const }),
        }];
      }),
    ];
  };

  return {
    sources,
    list,
    async whole(source, key) {
      const { entry, conversation, from } = await read(source, key);
      const times = conversation.said.flatMap((one) => (one.at === undefined ? [] : [one.at]));
      const begun = source === OURS ? listOldSessions(setup.old).find((session) => session.id === key)?.created : times[0] === undefined ? undefined : iso(times[0]);
      return { entry, from, markdown: markdown({ from, title: entry.title, project: entry.project, begun, last: entry.updated }, conversation.said) };
    },
    offers: (source) => (source === OURS ? { services: [], skills: [], problems: [] } : offersOf(agentOf(source), setup.person!, here())),
    close: () => copies.close(),
  };
}
