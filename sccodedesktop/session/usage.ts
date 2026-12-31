/**
 * Tokens spent, summed from what each session's record comes to (`digest.ts`): over the last days, by day, by model,
 * by project and by session. Tokens only: a model the person set up themselves has no price. A member's are counted
 * with the session that gave it its task, and in that session's project. What sccode asked a model on its own (a
 * session's name) is in no record, so it is noted aside (`derived/spent.jsonl`) and counted with the rest.
 */

import { appendFileSync, existsSync, mkdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

import type { Home } from '@sccode/home/store';
import type { Cost } from '@sccode/kernel';

import { plus, type Digest, type Spent } from './digest.ts';
import type { UsageDay, UsageView } from './protocol.ts';

/** Asked by sccode itself, outside any session's record. */
export interface OwnSpent {
  readonly day: string;
  /** What for (`noteSpent`). */
  readonly what?: string;
  /** The session it was asked for, when it was for one, and the moment: it counts in that one's budget (`spentFor`). */
  readonly session?: string;
  readonly at?: string;
  readonly model: string;
  readonly project?: string;
  readonly spent: Spent;
}

export interface UsageSetup {
  /** How many days, `today` the last of them. */
  readonly span: number;
  /** The person's day now, `2026-12-17`; or an earlier one, to look at the days up to it. */
  readonly today: string;
  /** The model a session used before it chose any: the default of the settings. */
  readonly model: string;
  readonly titleOf: (id: string) => string;
  readonly own?: readonly OwnSpent[];
}

type Sum = { -readonly [K in keyof Omit<UsageDay, 'day'>]: UsageDay[K] };
const nothing = (): Sum => ({ tokens: 0, read: 0, written: 0, cached: 0, kept: 0, turns: 0 });
const all = ([read, written, cached, kept]: Spent): number => read + written + cached + kept;
function add(sum: Sum, spent: Spent): void {
  sum.read += spent[0];
  sum.written += spent[1];
  sum.cached += spent[2];
  sum.kept += spent[3];
  sum.tokens += all(spent);
}

/** The last `span` days ending with `today`, counted on the calendar: a day of 23 hours is one like any other. */
function lastDays(today: string, span: number): string[] {
  const [y, m, d] = today.split('-').map(Number) as [number, number, number];
  return Array.from({ length: span }, (_, at) => new Date(Date.UTC(y, m - 1, d - (span - 1 - at))).toISOString().slice(0, 10));
}

/** The names with the most first. */
const ranked = (sums: ReadonlyMap<string, number>): [string, number][] => [...sums].filter(([, tokens]) => tokens > 0).sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1));
const MOST_SESSIONS = 20;

export function usageOf(digests: readonly Digest[], setup: UsageSetup): UsageView {
  const byDay = new Map(lastDays(setup.today, setup.span).map((day) => [day, nothing()]));
  const byModel = new Map<string, number>();
  const byProject = new Map<string, number>();
  const bySession = new Map<string, number>();
  const bySessionToday = new Map<string, number>();
  const byWhat = new Map<string, number>();
  const more = (sums: Map<string, number>, name: string, tokens: number): void => void sums.set(name, (sums.get(name) ?? 0) + tokens);
  const known = new Map(digests.map((digest) => [digest.id, digest]));
  let unsaid = 0;
  let estimated = 0;

  for (const digest of digests) {
    const owner = digest.lead === undefined ? digest : (known.get(digest.lead.session) ?? digest);
    for (const [name, day] of Object.entries(digest.days)) {
      const sum = byDay.get(name);
      if (sum === undefined) continue;
      if (digest.lead === undefined) sum.turns += day.turns;
      for (const [model, spent] of Object.entries(day.by)) {
        add(sum, spent);
        unsaid += spent[5] ?? 0;
        estimated += spent[6] ?? 0;
        more(byModel, model === '' ? setup.model : model, all(spent));
        more(byProject, owner.belongs ?? owner.project, all(spent));
        // One moved aside cannot be opened: in the sums, not among the sessions.
        if (owner.aside === true) continue;
        more(bySession, owner.id, all(spent));
        if (name === setup.today) more(bySessionToday, owner.id, all(spent));
      }
    }
  }
  for (const { day, what, model, project, spent } of setup.own ?? []) {
    const sum = byDay.get(day);
    if (sum === undefined) continue;
    add(sum, spent);
    unsaid += spent[5] ?? 0;
    estimated += spent[6] ?? 0;
    more(byModel, model, all(spent));
    more(byWhat, what ?? '', all(spent));
    if (project !== undefined) more(byProject, project, all(spent));
  }

  const total = nothing();
  for (const sum of byDay.values()) for (const part of Object.keys(total) as (keyof Sum)[]) total[part] += sum[part];
  const sessions = (sums: ReadonlyMap<string, number>, most: number) => ranked(sums).slice(0, most).map(([id, tokens]) => ({ id, title: setup.titleOf(id), project: ((one) => one?.belongs ?? one?.project ?? '')(known.get(id)), tokens }));
  const today = byDay.get(setup.today) ?? nothing();
  return {
    days: [...byDay].map(([day, sum]) => ({ day, ...sum })),
    total,
    models: ranked(byModel).map(([model, tokens]) => ({ model, tokens })),
    projects: ranked(byProject).map(([project, tokens]) => ({ project, tokens })),
    sessions: sessions(bySession, MOST_SESSIONS),
    own: ranked(byWhat).map(([what, tokens]) => ({ what, tokens })),
    today: { tokens: today.tokens, turns: today.turns, sessions: sessions(bySessionToday, 5) },
    ...(unsaid === 0 ? {} : { unsaid }),
    ...(estimated === 0 ? {} : { estimated }),
  };
}

const spentFile = (home: Home): string => join(home.derived, 'spent.jsonl');

/** Notes what a question of sccode's own cost, and what it was for. */
export function noteSpent(home: Home, entry: { readonly day: string; readonly what: string; readonly session?: string; readonly at?: string; readonly model: string; readonly project?: string; readonly cost: Cost }): void {
  const { cost, ...rest } = entry;
  const spent = plus([0, 0, 0, 0, 0], cost);
  if (all(spent) === 0 && spent[5] === undefined) return;
  mkdirSync(home.derived, { recursive: true });
  appendFileSync(spentFile(home), `${JSON.stringify({ ...rest, spent })}\n`);
}

export function readSpent(home: Home): OwnSpent[] {
  if (!existsSync(spentFile(home))) return [];
  return readFileSync(spentFile(home), 'utf8')
    .split('\n')
    .flatMap((line) => {
      try {
        const entry = JSON.parse(line) as OwnSpent;
        return typeof entry.day === 'string' && typeof entry.model === 'string' && Array.isArray(entry.spent) ? [entry] : [];
      } catch {
        return [];
      }
    });
}

/** What was noted for a session, of each home: read again only once more was. */
const forSessions = new Map<string, { readonly size: number; readonly lines: readonly OwnSpent[] }>();
/** Tokens noted for a session at or after a moment (an ISO time; empty: ever). */
export function spentFor(home: Home, session: string, since: string): number {
  const file = spentFile(home);
  const size = statSync(file, { throwIfNoEntry: false })?.size ?? 0;
  let had = forSessions.get(file);
  if (had?.size !== size) forSessions.set(file, (had = { size, lines: readSpent(home).filter((line) => line.session !== undefined) }));
  return had.lines.reduce((sum, line) => (line.session === session && (line.at ?? '') >= since ? sum + all(line.spent) : sum), 0);
}
