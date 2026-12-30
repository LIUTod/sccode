/**
 * Going back, for a project on a server (`farground.ts`). No snapshot of it is kept: what is put back is what the
 * session's own file tools changed, and a file only when it is as they left it. What commands changed there stays, and
 * the turns in which one did more than look are told.
 */

import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

import type { Line } from '@sccode/home/format';
import { hashOf } from '@sccode/hands';

import { byHandSince } from './byhand.ts';
import { ON_SERVER } from './changes.ts';
import type { FarFiles } from './farground.ts';
import { puttingBack } from './putback.ts';
import type { PlannedFile, Restoring, Undone, UndoPlan } from './restore.ts';
import { changedByAll, planUndo, standsAt, turnsBetween, type Step } from './undo.ts';

/** So many files are looked at together. */
const AT_ONCE = 8;
/** What the lock's word on a command is when it only looks. */
const LOOKS = 'looks';

async function each<T, R>(all: readonly T[], work: (one: T) => Promise<R>): Promise<R[]> {
  const out: R[] = [];
  for (let at = 0; at < all.length; at += AT_ONCE) out.push(...(await Promise.all(all.slice(at, at + AT_ONCE).map(work))));
  return out;
}

/** The records of its members, whose changes the session's own does not have. */
export const membersOf = (session: Pick<Restoring, 'worked'>) => session.worked().filter((one) => one.session !== undefined);
/** Where a content the record names is kept: by the session, or by the member whose file tools left it. */
export function keptAt(session: Pick<Restoring, 'worked' | 'folder'>, ref: string): string | undefined {
  const name = ref.replace(/\+(x|link)$/, '');
  return [session.folder, ...membersOf(session).map((one) => join(dirname(session.folder), one.session!))].map((folder) => join(folder, name)).find((path) => existsSync(path));
}

/** The turns, of these, in which a command did more than look: the session's, a member's, or the person's own. */
function ranIn(lines: readonly Line[], turns: ReadonlySet<number>): number[] {
  const found = new Set<number>();
  // What a member ran is not looked through: a turn that gave one a task counts.
  const commands = new Set<string>();
  let turn = 0;
  for (const line of lines) {
    if (line.kind === 'turn-start') turn = line.n;
    else if (line.kind === 'undo') turn = line.to;
    else if (line.kind === 'call' && (line.tool === 'shell' || line.tool === 'member' || line.tool.startsWith('terminal.'))) commands.add(line.id);
    else if (line.kind === 'command' && turns.has(turn)) found.add(turn);
    else if (line.kind === 'gate' && line.allow && line.rule !== LOOKS && commands.has(line.call) && turns.has(turn)) found.add(turn);
  }
  return [...found].sort((a, b) => a - b);
}

export function farRestoring(session: Restoring, far: FarFiles): { plan(to: number): Promise<UndoPlan>; apply(to: number, otherwise: { readonly force?: readonly string[]; readonly keep?: readonly string[] }): Promise<Undone> } {
  type Looked = Step & { readonly planned: PlannedFile; readonly unseen?: string };
  const look = async (to: number): Promise<{ readonly plan: UndoPlan; readonly files: readonly Looked[] }> => {
    const lines = session.lines();
    if (to !== 0 && !lines.some((line) => line.kind === 'turn-start' && line.n === to)) throw new Error(`there is no turn ${String(to)}`);
    const from = standsAt(lines);
    const between = turnsBetween(lines, from, to);
    const forward = new Set(turnsBetween(lines, to, 0));
    const back = between.filter((turn) => !forward.has(turn)).sort((a, b) => a - b);
    const all = changedByAll(lines, membersOf(session)).filter(({ turn }) => between.includes(turn));
    const putBack = puttingBack(lines, session.folder);
    const byHand = byHandSince(lines, back);
    const found = await each(planUndo(lines, from, to, all), async (step): Promise<Looked[]> => {
      const its = await far.at(step.path);
      const unseen = its !== undefined && 'why' in its ? its.why : undefined;
      const name = its === undefined ? undefined : 'bytes' in its ? `files/${hashOf(its.bytes)}` : 'not to be looked at';
      if (name !== step.now && name === step.to) return [];
      const turns = all.filter(({ change }) => change.path === step.path).map(({ turn }) => turn);
      // Put back by the person since: as it was left here too. But they did that after turns that are brought again.
      const put = name === step.now || turns.every((turn) => forward.has(turn)) ? undefined : putBack.since(step.path, step.now);
      const asLeft = (name === step.now || put?.states.includes(name) === true) && !byHand.has(step.path);
      const does = step.to === undefined ? 'remove' : step.now === undefined ? 'recreate' : 'restore';
      return [{ ...step, ...(unseen === undefined ? {} : { unseen }), planned: { path: step.path, does, turns, ...(asLeft ? {} : { kept: name === undefined ? ('gone' as const) : ('changed' as const) }) } }];
    });
    const files = found.flat().sort((a, b) => (a.path < b.path ? -1 : 1));
    const { members, jobs } = session.working;
    const ran = ranIn(lines, new Set(between));
    return {
      files,
      plan: {
        to,
        from,
        turns: back,
        returning: between.filter((turn) => forward.has(turn)).sort((a, b) => a - b),
        files: files.map((file) => file.planned),
        ...(session.running ? { running: true as const } : {}),
        ...(members === 0 ? {} : { members }),
        ...(jobs.length === 0 ? {} : { jobs }),
        ...(ran.length === 0 ? {} : { partial: { turns: ran, why: ON_SERVER } }),
      },
    };
  };

  return {
    plan: async (to) => (await look(to)).plan,
    async apply(to, { force = [], keep = [] }) {
      const { plan, files } = await look(to);
      const [forced, left] = [new Set(force), new Set(keep)];
      const restored: string[] = [];
      const kept: Undone['kept'][number][] = [];
      const going: Looked[] = [];
      for (const file of files) {
        const reason = left.has(file.path) ? (file.planned.kept ?? 'asked') : forced.has(file.path) ? undefined : file.planned.kept;
        if (reason === undefined && file.unseen === undefined) going.push(file);
        else if (file.unseen !== undefined) kept.push({ path: file.path, why: file.unseen, reason: 'refused' });
        else kept.push({ path: file.path, why: reason === 'gone' ? 'it is gone' : reason === 'asked' ? 'the person kept it' : 'it was changed after the agent last changed it', reason: reason! });
      }
      // What goes, first: a folder may stand where a file was. One after another, so that a connection that breaks leaves the rest as it is said.
      going.sort((a, b) => Number(a.to !== undefined) - Number(b.to !== undefined));
      for (const { path, to: ref } of going) {
        const at = ref === undefined ? undefined : keptAt(session, ref);
        const refused = ref === undefined ? await far.remove(path) : at === undefined ? 'its earlier contents are not kept any more' : await far.put(path, readFileSync(at));
        if (refused === undefined) restored.push(path);
        else kept.push({ path, why: refused, reason: 'refused' });
      }
      restored.sort();
      kept.sort((a, b) => (a.path < b.path ? -1 : 1));
      return { restored, kept, ...(plan.partial === undefined ? {} : { partial: plan.partial }) };
    },
  };
}
