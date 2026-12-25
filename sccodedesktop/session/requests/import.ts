/**
 * The host's part of one area: conversations had elsewhere (our command line, other agents), listed and brought in; and
 * the outside services and skills another agent has. A key goes from its file into this home's and nowhere else: a face
 * is told only that there is one. Nothing that is here already is changed.
 */

import { existsSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

import { localZone, sessionFolder } from '@sccode/home/store';

import { oldGrown, oldHome } from '../from-scream-code.ts';
import { oldSetup } from '../from-scream-code-setup.ts';
import { openElsewhere } from '../import/ask.ts';
import type { Entry, Listed, Source } from '../import/desk.ts';
import { chosen, readyServices, shown, shownService, takeServices, type Shown } from '../import/offered.ts';
import { readBack, type Said } from '../import/said.ts';
import type { Offers, OfferWhy, OfferWithout } from '../import/setup.ts';
import { importConversation } from '../importing.ts';
import { Refused, type RefusedKind } from '../install.ts';
import { headOf } from '../reflect.ts';
import type { HostArea, HostParts } from './kit.ts';

export type Requests =
  /** The agents with something to bring in on this computer, our own command line first, with how many services and skills each has; and what grew in its home. Quick: no conversation is read. */
  | { readonly kind: 'import-sources' }
  /** What one of them has, the latest first. */
  | { readonly kind: 'import-list'; readonly source: string }
  /**
   * Brings one in: a new session that begins with it, in its project, or in `project` when that is no longer there.
   * One that was brought in already, and has not gone on since, gives the session it was brought into.
   */
  | { readonly kind: 'import'; readonly source: string; readonly key: string; readonly project?: string }
  /** The conversation a session was brought in with, a part of it from a place in it (0 first), as messages. */
  | { readonly kind: 'import-read'; readonly session: string; readonly from: number }
  /** The outside services and skills one of them has. What our own command line was set up with is `old-setup`. */
  | { readonly kind: 'import-offers'; readonly source: string }
  /**
   * Brings in the chosen ones of one kind (`ids`); those that cannot come, or are here already, are passed over. A
   * service is not started by it; a skill is copied, looked at as any that is installed, and nothing in it is run.
   */
  | { readonly kind: 'import-take'; readonly source: string; readonly what: 'services' | 'skills'; readonly ids: readonly string[] };

export type Answers =
  /** `others`: what else there is to bring in: files of notes, skills (`import-grown`), connections, services, schedules (`import-setup`). */
  | { readonly sources: readonly Source[]; readonly others: number }
  | { readonly conversations: readonly ImportEntry[]; readonly unread: number; readonly older: number }
  /** `before`: it was brought in already. `nowhere`: its folder is not on this computer, and which it is. */
  | { readonly imported: string; readonly before?: true }
  | { readonly nowhere: string }
  /** `onward`: where the part after this one begins. */
  | { readonly said: readonly Said[]; readonly onward?: number }
  | { readonly offers: ImportOffers }
  /** The names of what was brought in; `failed`: skills that were not, and why. */
  | { readonly brought: readonly string[]; readonly failed?: readonly ImportFailed[] }
  | object;
export type Notices = never;

export type { Said as ImportSaid } from '../import/said.ts';
export type { Source as ImportSource } from '../import/desk.ts';
/** `session`: brought in before, into this one. `since`: it went on there after that. */
export type ImportEntry = Entry & { readonly session?: string; readonly since?: true };

/** A service or a skill another agent has: of a skill, `about` is what it is for. */
export type ImportOffer = Shown<OfferWhy, OfferWithout>;
export interface ImportOffers {
  readonly services: readonly ImportOffer[];
  readonly skills: readonly ImportOffer[];
  /** Files of services that cannot be read, the line alone where one is known; `large`: larger than any is. */
  readonly problems: Offers['problems'];
}
export interface ImportFailed {
  readonly id: string;
  readonly kind: RefusedKind;
  readonly detail: string;
}

const isFolder = (path: string): boolean => {
  try {
    return statSync(path).isDirectory();
  } catch {
    return false;
  }
};

/** Files of notes with something written in them, and skills. */
const grownIn = (old: string): number => {
  const { notes, skills } = oldGrown(old);
  return notes.filter(({ text }) => /^- /m.test(text)).length + skills.length;
};

/** Model connections, outside services and schedules it was set up with (`moving.ts`). */
const setUpIn = (old: string, now: Date, zone: string): number => {
  const { connections, services, schedules } = oldSetup(old, now, zone);
  return connections.length + services.length + schedules.length;
};

export function importing(parts: HostParts): HostArea<Requests, Answers> {
  const { home, setup } = parts;
  const old = setup.oldHome ?? oldHome();
  const elsewhere = openElsewhere({ old, person: setup.user, home: home.root, copies: join(home.derived, 'import'), agents: setup.agents });
  /** Those being brought in now: asked for twice, it is done once. */
  const going = new Map<string, Promise<string>>();

  /** What was brought in before, by where it came from: the session, and up to when it went. */
  const broughtIn = (): ReadonlyMap<string, { readonly session: string; readonly at: string }> => {
    const found = new Map<string, { session: string; at: string }>();
    for (const { id, from, aside } of parts.digests.all()) {
      if (from === undefined || !('imported' in from) || from.source === undefined || aside === true) continue;
      const at = from.at ?? '';
      if ((found.get(from.source)?.at ?? '') <= at) found.set(from.source, { session: id, at });
    }
    return found;
  };
  const list = async (source: string): Promise<Listed & { readonly entries: readonly ImportEntry[] }> => {
    const listed = await elsewhere.list(source);
    const before = broughtIn();
    return {
      ...listed,
      entries: listed.entries.map((entry) => {
        const had = before.get(entry.source);
        return had === undefined ? entry : { ...entry, session: had.session, ...(entry.updated > had.at ? { since: true as const } : {}) };
      }),
    };
  };

  /** One after another, each a change of its own in the history; one that is refused holds back no other. */
  const takeSkills = async (all: Offers['skills'], ids: readonly string[]): Promise<Answers> => {
    const brought: string[] = [];
    const failed: ImportFailed[] = [];
    for (const { name, is, old } of chosen(all, ids)) {
      let ticket: string | undefined;
      try {
        const looked = await parts.installer.look({ folder: is.folder }, name);
        ticket = looked.ticket;
        await parts.installer.install(ticket, [looked.skills[0]!.folder]);
        brought.push(name);
      } catch (error) {
        if (ticket !== undefined) await parts.installer.drop(ticket);
        failed.push({ id: old.id, kind: error instanceof Refused ? error.kind : 'failed', detail: (error as Error).message });
      }
    }
    if (brought.length > 0) parts.tell({ notice: 'growth' });
    return { brought, ...(failed.length === 0 ? {} : { failed }) };
  };

  return {
    kinds: ['import-sources', 'import-list', 'import', 'import-read', 'import-offers', 'import-take'],
    async handle(request) {
      switch (request.kind) {
        case 'import-sources':
          return { sources: await elsewhere.sources(), others: grownIn(old) + setUpIn(old, setup.now?.() ?? new Date(), setup.timeZone ?? localZone()) };
        case 'import-list': {
          const { entries, unread, older } = await list(request.source);
          return { conversations: entries, unread, older };
        }
        case 'import': {
          const { source, key } = request;
          const { entry, from, markdown } = await elsewhere.whole(source, key);
          const had = broughtIn().get(entry.source);
          if (had !== undefined && entry.updated <= had.at) return { imported: had.session, before: true };
          const project = request.project ?? entry.project;
          if (!isFolder(project)) return { nowhere: project };
          const doing = going.get(entry.source);
          if (doing !== undefined) return { imported: await doing, before: true };
          const made = Promise.resolve().then(() => importConversation(home, { from, title: entry.title, project, at: entry.updated, source: entry.source, markdown }, parts.now()));
          going.set(entry.source, made);
          try {
            const session = await made;
            // Nothing has been said in it yet, so nothing else would tell of it.
            parts.tell({ notice: 'listed', session, summary: parts.summary(session) });
            return { imported: session };
          } finally {
            going.delete(entry.source);
          }
        }
        case 'import-read': {
          const folder = sessionFolder(home, request.session);
          const from = existsSync(folder.records) ? (await headOf(folder.records))?.from : undefined;
          if (from === undefined || from === null || !('imported' in from) || from.file === undefined) throw new Error(`${request.session} was not brought in from elsewhere`);
          // Read again for each part: a few milliseconds, and nothing large is held between them.
          const { said, next } = readBack(readFileSync(join(folder.dir, from.file), 'utf8'), request.from);
          return { said, ...(next === undefined ? {} : { onward: next }) };
        }
        case 'import-offers': {
          const { services, skills, problems } = await elsewhere.offers(request.source);
          return { offers: { services: readyServices(home, services).map(shownService), skills: skills.map((one) => shown(one, () => ({}))), problems } };
        }
        case 'import-take': {
          const { services, skills } = await elsewhere.offers(request.source);
          if (request.what === 'skills') return takeSkills(skills, request.ids);
          const brought = takeServices(home, services, request.ids);
          if (brought.length > 0) parts.tell({ notice: 'services' });
          return { brought };
        }
      }
    },
    close: () => elsewhere.close(),
  };
}
