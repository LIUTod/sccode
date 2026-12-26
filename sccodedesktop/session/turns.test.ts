/** The person's turns over every record of the home: read a little at a time, and the same as read in one go. */

import { appendFileSync, cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterAll, describe, expect, it } from 'vitest';

import { openHome, sessionFolder, type Home } from '@sccode/home/store';

import { growthView } from './grown.ts';
import { personTurns, readTurns, skillsRan, skillsWritten } from './turns.ts';

const made: string[] = [];
afterAll(() => {
  for (const dir of made) rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
});
function room(): Home {
  const root = mkdtempSync(join(tmpdir(), 'sccode-turns-'));
  made.push(root);
  return openHome(join(root, '.sccode'), '');
}

const at = (minute: number): string => new Date(Date.parse('2026-12-01T09:00:00Z') + minute * 60_000).toISOString();
const line = (fact: object): string => `${JSON.stringify(fact)}\n`;
/** A session of so many turns, each with a command that printed `printed` characters; every third is stopped, every fourth touches a skill. */
function record(home: Home, n: number, turns: number, printed: number): string {
  const id = `20261201T0900${String(n).padStart(2, '0')}Z-${n.toString(16).padStart(4, '0')}`;
  const folder = sessionFolder(home, id);
  mkdirSync(folder.dir, { recursive: true });
  let text = line({ kind: 'session', at: at(0), format: 1, id, project: '/p', app: 'test', parent: null, from: null });
  for (let k = 1; k <= turns; k += 1) {
    text += line({ kind: 'turn-start', at: at(n + k * 3), n: k, after: k - 1, by: 'person' });
    text += line({ kind: 'said', at: at(n + k * 3), who: 'person', text: `第 ${String(k)} 轮：再看一遍` });
    const skill = join(home.skills, 'notes', 'SKILL.md');
    if (k % 4 === 0) text += line({ kind: 'call', at: at(n + k * 3), id: `c${String(k)}.1`, tool: k % 8 === 0 ? 'write' : 'read', args: { path: skill, content: 'x' } });
    text += line({ kind: 'call', at: at(n + k * 3), id: `c${String(k)}.2`, tool: 'shell', args: { command: 'pnpm test' } });
    text += line({ kind: 'result', at: at(n + k * 3 + 1), call: `c${String(k)}.2`, ok: true, text: '一行。'.repeat(printed / 3), ms: 5 });
    text += line({ kind: 'turn-end', at: at(n + k * 3 + 2), n: k, reason: k % 3 === 0 ? 'stopped' : 'done', ...(k % 3 === 0 ? { by: 'person' } : {}) });
  }
  writeFileSync(folder.records, text);
  return id;
}
/** Whether anything else had its turn while `work` went on, and at least every 40 ms on the whole: a quick computer is done in fewer steps. */
async function between(work: () => Promise<unknown>): Promise<{ readonly times: number; readonly often: boolean }> {
  let times = 0;
  let over = false;
  const next = (): void => {
    if (over) return;
    times += 1;
    setImmediate(next);
  };
  setImmediate(next);
  const since = performance.now();
  await work();
  over = true;
  return { times, often: times > 1 && times > (performance.now() - since) / 40 };
}

describe('the turns of every record', () => {
  it('read a little at a time: other work goes on between, also within one long record', async () => {
    const many = room();
    for (let n = 1; n <= 40; n += 1) record(many, n, 40, 9000);
    expect(await between(() => readTurns(many))).toMatchObject({ often: true });
    const long = room();
    record(long, 1, 2000, 9000);
    expect(await between(() => readTurns(long))).toMatchObject({ often: true });
  });

  it('what a face is told of how it grows is made so too', async () => {
    const home = room();
    for (let n = 1; n <= 40; n += 1) record(home, n, 40, 9000);
    let view: Awaited<ReturnType<typeof growthView>> | undefined;
    expect(await between(async () => (view = await growthView({ home, now: () => new Date(at(9999)), zone: 'UTC' }, false)))).toMatchObject({ often: true });
    expect(view?.drafting.turns).toBeGreaterThan(0);
  });

  it('they are what they are when read in one go; what was added since is there', async () => {
    const home = room();
    const ids = [record(home, 1, 9, 30), record(home, 2, 700, 6000), record(home, 3, 0, 0)];
    // Another place, not read before: the same records, read in one go.
    const beside = { ...home, sessions: `${home.sessions}-beside` };
    const same = (): void => {
      rmSync(beside.sessions, { recursive: true, force: true });
      cpSync(home.sessions, beside.sessions, { recursive: true, preserveTimestamps: true });
      expect(personTurns(home)).toEqual(personTurns(beside));
      expect(skillsWritten(home)).toEqual(skillsWritten(beside));
      expect(skillsRan(home)).toEqual(skillsRan(beside));
    };
    await readTurns(home);
    expect(personTurns(home)).toHaveLength(709);
    expect(skillsWritten(home).get('notes')).toHaveLength(88);
    same();
    appendFileSync(sessionFolder(home, ids[0]!).records, line({ kind: 'turn-start', at: at(5000), n: 10, after: 9, by: 'person' }) + line({ kind: 'said', at: at(5000), who: 'person', text: '还有一件' }) + line({ kind: 'turn-end', at: at(5001), n: 10, reason: 'done' }));
    await readTurns(home);
    expect(personTurns(home).at(-1)?.words).toBe('还有一件');
    same();
  });

  it('a session that goes while they are read is passed over', async () => {
    const home = room();
    for (let n = 1; n <= 30; n += 1) record(home, n, 40, 9000);
    const reading = readTurns(home);
    rmSync(home.sessions, { recursive: true, force: true });
    await reading;
    expect(personTurns(home)).toEqual([]);
  });
});
