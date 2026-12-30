/** The home on disk: folders, records appended one writer at a time, mended after a crash, model settings. */

import { spawn } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, statSync, writeFileSync, writeSync } from 'node:fs';
import { hostname, tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterAll, describe, expect, it } from 'vitest';

import { check, Unsure, type Fact, type Line } from '../format/index.ts';
import { openHome } from './home.ts';
import { BadSettings } from './json.ts';
import { readModels } from './models.ts';
import { startedAt } from './holder.ts';
import { Busy, lastTurn, listSessions, mend, openWriter, readRecord, readRecordInParts, sessionFolder, sessionId } from './records.ts';

const made: string[] = [];
afterAll(() => {
  for (const dir of made) rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
});
function root(): string {
  const dir = mkdtempSync(join(tmpdir(), 'sccode-store-'));
  made.push(dir);
  return dir;
}
const at = (s: number): string => new Date(Date.UTC(2026, 11, 17, 8, 0, s)).toISOString();
const session = (id: string): Fact => ({ kind: 'session', at: at(0), format: 1, id, project: '/p', app: 'sccode test', parent: null, from: null });

describe('the home', () => {
  it('is made the first time, with the app\'s seed; the person\'s seed is never overwritten', () => {
    const dir = join(root(), '.sccode');
    const home = openHome(dir, 'the app seed');
    expect(readFileSync(home.seed, 'utf8')).toBe('the app seed');
    writeFileSync(home.seed, 'mine now');
    openHome(dir, 'a newer app seed');
    expect(readFileSync(home.seed, 'utf8')).toBe('mine now');
    for (const folder of [home.notes, join(home.notes, 'projects'), home.skills, home.sessions, home.history, home.derived]) expect([folder, existsSync(folder)]).toEqual([folder, true]);
  });

  it.skipIf(process.platform === 'win32')('no other account of the computer can enter it, also one made before', () => {
    const dir = join(root(), '.sccode');
    openHome(dir, '');
    expect(statSync(dir).mode & 0o777).toBe(0o700);
    chmodSync(dir, 0o755);
    openHome(dir, '');
    expect(statSync(dir).mode & 0o777).toBe(0o700);
  });

  it('session ids sort by time', () => {
    const early = sessionId(new Date(Date.UTC(2026, 11, 17, 7, 30, 12)));
    const late = sessionId(new Date(Date.UTC(2026, 11, 17, 7, 30, 13)));
    expect(early).toMatch(/^20261217T073012Z-[0-9a-f]{4}$/);
    expect([late, early].sort()).toEqual([early, late]);
  });
});

describe('writing a session', () => {
  it('the first line, then every line on disk when append returns; numbers go on after reopening', () => {
    const home = openHome(root(), '');
    const writer = openWriter(home, 's1', session('s1'));
    writer.append({ kind: 'set', at: at(1), what: 'model', to: 'main', by: 'person' });
    expect(readRecord(writer.folder).lines.map((line) => [line.line, line.kind])).toEqual([[0, 'session'], [1, 'set']]);
    writer.close();
    const again = openWriter(home, 's1', session('s1'));
    expect(again.append({ kind: 'set', at: at(2), what: 'budget', to: 100, by: 'person' }).line).toBe(2);
    expect(again.lines().map((line) => line.line)).toEqual([0, 1, 2]);
    again.close();
    expect(listSessions(home)).toEqual(['s1']);
  });

  it('one writer at a time; a lock left by a process that is gone is taken over', () => {
    const home = openHome(root(), '');
    const first = openWriter(home, 's2', session('s2'));
    expect(() => openWriter(home, 's2')).toThrow(Busy);
    first.close();
    openWriter(home, 's2').close();
    writeFileSync(sessionFolder(home, 's2').lock, JSON.stringify({ pid: 2 ** 22 + 12345, host: hostname() }));
    openWriter(home, 's2').close();
    // Written under another name: the home is this computer's, so it is this computer renamed, and its process is gone.
    writeFileSync(sessionFolder(home, 's2').lock, JSON.stringify({ pid: 2 ** 22 + 999, host: 'another-machine' }));
    openWriter(home, 's2').close();
  });

  it('a lock whose process number another program has now is taken over; one held in this process is not', () => {
    const home = openHome(root(), '');
    const held = openWriter(home, 's5', session('s5'));
    const mine = JSON.parse(readFileSync(held.folder.lock, 'utf8')) as { pid: number; started: string; token: string };
    expect(mine.pid).toBe(process.pid);
    expect(() => openWriter(home, 's5')).toThrow(Busy);
    held.close();
    expect(existsSync(held.folder.lock)).toBe(false);
    // Left by a process that started in 2001, whose number this one has now.
    writeFileSync(held.folder.lock, JSON.stringify({ ...mine, started: '2001-01-01T00:00:00.000Z', token: 'old' }));
    // Where when a process started cannot be told (Windows for now; ps not allowed to run), it counts as held.
    if (startedAt(process.pid) === undefined) expect(() => openWriter(home, 's5')).toThrow(Busy);
    else openWriter(home, 's5').close();
  });

  it('taken over while writing: the next line is not written, and closing leaves the new holder\'s lock', () => {
    const home = openHome(root(), '');
    const writer = openWriter(home, 's6', session('s6'));
    const theirs = JSON.stringify({ ...JSON.parse(readFileSync(writer.folder.lock, 'utf8')), token: 'theirs' });
    writeFileSync(writer.folder.lock, theirs);
    expect(() => writer.append({ kind: 'set', at: at(1), what: 'model', to: 'main', by: 'person' })).toThrow(/taken over/);
    writer.close();
    expect(readFileSync(writer.folder.lock, 'utf8')).toBe(theirs);
    expect(readRecord(writer.folder).lines).toHaveLength(1);
  });

  it('its lock not there, or not to be read: not taken for another\'s, and why is said; back again, it writes on', () => {
    const home = openHome(root(), '');
    const writer = openWriter(home, 's6b', session('s6b'));
    const set: Fact = { kind: 'set', at: at(1), what: 'model', to: 'main', by: 'person' };
    renameSync(writer.folder.lock, `${writer.folder.lock}.away`);
    expect(() => writer.append(set)).toThrow(/^the record could not be written \(ENOENT: .+writer\.lock is not there\)$/);
    renameSync(`${writer.folder.lock}.away`, writer.folder.lock);
    expect(writer.append(set).line).toBe(1);
    writer.close();
    expect(existsSync(writer.folder.lock)).toBe(false);
  });

  it('programs taking over the same old lock at once: one gets it and keeps it, the others are told who has it and write nothing', async () => {
    const store = new URL('./index.ts', import.meta.url).href;
    // Each says when it is ready, begins at the moment it is told, says how it went, and holds on until all have: one
    // that let go first would leave the lock to the next, as it should, and nothing would be seen of the race.
    const child = `const { openHome, openWriter } = await import(process.argv[1]);
const home = openHome(process.argv[2], '');
const me = process.argv[3];
const told = () => new Promise((done) => process.stdin.once('data', (said) => done(String(said).trim())));
let turn = told();
console.log('ready');
const begin = Number(await turn);
turn = told();
while (Date.now() < begin);
let wrote = 0;
let writer;
try {
  writer = openWriter(home, 'race');
  for (let i = 0; i < 20; i += 1) {
    writer.append({ kind: 'set', at: new Date(Date.UTC(2026, 11, 22, 8, 0, i)).toISOString(), what: 'model', to: me, by: 'person' });
    wrote += 1;
  }
  console.log('done');
} catch (error) {
  console.log('out', wrote, error.message);
}
await turn;
writer?.close();
process.exit(0);`;
    const run = (dir: string, me: string) => {
      const one = spawn(process.execPath, ['--input-type=module', '-e', child, store, dir, me], { stdio: ['pipe', 'pipe', 'inherit'] });
      let out = '';
      let ended = false;
      const waiting = new Set<() => void>();
      const wake = (): void => waiting.forEach((one) => one());
      one.stdout.on('data', (chunk: Buffer) => ((out += chunk.toString()), wake()));
      const over = new Promise<void>((done) => one.on('close', () => ((ended = true), wake(), done())));
      /** What it said on this line, once it has; nothing when it ended before. */
      const line = (n: number): Promise<string> =>
        new Promise((done) => {
          const look = (): void => {
            const lines = out.split(/\r?\n/);
            if (lines.length <= n + 1 && !ended) return;
            waiting.delete(look);
            done(lines[n] ?? '');
          };
          waiting.add(look);
          look();
        });
      return { me, line, over, tell: (what: string) => one.stdin.write(`${what}\n`) };
    };
    for (let round = 0; round < 15; round += 1) {
      const dir = root();
      const home = openHome(dir, '');
      openWriter(home, 'race', session('race')).close();
      writeFileSync(sessionFolder(home, 'race').lock, JSON.stringify({ pid: 2 ** 22 + 4242, host: hostname(), token: 'stale' }));
      const programs = ['a', 'b', 'c', 'd'].map((me) => run(dir, me));
      expect(await Promise.all(programs.map((one) => one.line(0)))).toEqual(['ready', 'ready', 'ready', 'ready']);
      const begin = String(Date.now() + 50);
      for (const one of programs) one.tell(begin);
      const said = await Promise.all(programs.map((one) => one.line(1)));
      for (const one of programs) one.tell('enough');
      await Promise.all(programs.map((one) => one.over));
      const winner = programs[said.indexOf('done')]?.me;
      expect(said.filter((line) => line === 'done'), said.join(' | ')).toHaveLength(1);
      for (const line of said) if (line !== 'done') expect(line).toMatch(/^out 0 another sccode \(process \d+ on .+\) is writing this session$/);
      const lines = readRecord(sessionFolder(home, 'race')).lines;
      expect(lines.flatMap((line) => (line.kind === 'set' ? [line.to] : []))).toEqual(Array(20).fill(winner));
      expect(check(lines).broken).toEqual([]);
      expect(existsSync(sessionFolder(home, 'race').lock)).toBe(false);
    }
  }, 120_000);

  it('a torn last line stays one broken line; the next line is whole', () => {
    const home = openHome(root(), '');
    const folder = sessionFolder(home, 's3');
    openWriter(home, 's3', session('s3')).close();
    writeFileSync(folder.records, `${readFileSync(folder.records, 'utf8')}{"kind":"said","at":"${at(1)}","who":"pers`, { flag: 'w' });
    const writer = openWriter(home, 's3');
    expect(writer.append({ kind: 'set', at: at(2), what: 'model', to: 'main', by: 'person' }).line).toBe(2);
    writer.close();
    const read = readRecord(folder);
    expect([read.lines.map((line) => line.line), read.broken, read.torn]).toEqual([[0, 2], [1], false]);
  });

  it('read a part at a time a record is what it is read whole, wherever a part ends; other work goes on after each', async () => {
    const home = openHome(join(root(), '.sccode'), '');
    const folder = sessionFolder(home, 's');
    mkdirSync(folder.dir, { recursive: true });
    const whole = [session('s'), { kind: 'later', at: at(1) }, { kind: 'said', at: at(1), who: 'person', text: '修一下登录 é 👍' }, 'not json', '', { kind: 'said', at: at(2), who: 'agent', text: 'x'.repeat(90) }].map((one) => (typeof one === 'string' ? one : JSON.stringify(one)));
    for (const text of ['', `${whole.join('\n')}\n`, `${whole.join('\n')}\n{"kind":"sa`, `${whole.join('\n')}\n\n\n`, whole.join('\n')]) {
      writeFileSync(folder.records, text);
      for (let part = 1; part < Buffer.byteLength(text) + 2; part += 1) {
        let rests = 0;
        const read = await readRecordInParts(folder, () => Promise.resolve(void (rests += 1)), part);
        expect(read).toEqual(readRecord(folder));
        expect(rests).toBeGreaterThanOrEqual(Math.min(text.length, part === 1 ? 5 : 1));
      }
    }
    rmSync(folder.records);
    expect(await readRecordInParts(folder, () => Promise.resolve())).toEqual(readRecord(folder));
  });

  it('a line cut short by a full disk stays one broken line: the next is whole, and the numbers stay those on disk', () => {
    const home = openHome(root(), '');
    let failing: 'part' | 'full' | 'none' | undefined;
    // A disk that fills as the system does it: a write takes the bytes there is room for and says how many; the next
    // one fails. Or nothing goes in at all. Room again afterwards.
    const write = (fd: number, bytes: Buffer, from: number, length: number): number => {
      if (failing === 'part') {
        failing = 'full';
        return writeSync(fd, bytes, from, Math.min(10, length));
      }
      if (failing === 'full' || failing === 'none') {
        failing = undefined;
        throw Object.assign(new Error('ENOSPC: no space left on device, write'), { code: 'ENOSPC' });
      }
      // Short writes too: a few bytes at a time.
      return writeSync(fd, bytes, from, Math.min(7, length));
    };
    const writer = openWriter(home, 's7', session('s7'), { write });
    const set = (to: string): Fact => ({ kind: 'set', at: at(1), what: 'model', to, by: 'person' });
    failing = 'part';
    expect(() => writer.append(set('lost'))).toThrow(/the record could not be written.*ENOSPC/);
    expect(writer.append(set('after')).line).toBe(2);
    failing = 'none';
    expect(() => writer.append(set('never'))).toThrow(/ENOSPC/);
    expect(writer.append(set('last')).line).toBe(3);
    writer.close();
    const read = readRecord(sessionFolder(home, 's7'));
    expect(read.lines.map((line) => `${String(line.line)} ${line.kind === 'set' ? String(line.to) : line.kind}`)).toEqual(['0 session', '2 after', '3 last']);
    expect([read.broken, read.torn]).toEqual([[1], false]);
    expect(writer.lines().map((line) => line.line)).toEqual([0, 2, 3]);
  });

  it('how the last turn stands is found from the end of the record, however long that turn is', () => {
    const home = openHome(root(), 'seed');
    const writer = openWriter(home, 's9', session('s9'));
    writer.append({ kind: 'turn-start', at: at(1), n: 1, after: 0, by: 'person' });
    writer.append({ kind: 'turn-end', at: at(2), n: 1, reason: 'done' });
    writer.append({ kind: 'turn-start', at: at(3), n: 2, after: 1, by: 'schedule' });
    for (let i = 4; i < 40; i += 1) writer.append({ kind: 'said', at: at(i), who: 'agent', parts: [{ type: 'text', text: '做了一步。'.repeat(20) }] });
    expect(lastTurn(writer.folder, 500)).toEqual({ n: 2, by: 'schedule', stopped: at(39) });
    writer.close();
    const empty = openWriter(home, 's10', session('s10'));
    expect(lastTurn(empty.folder, 10)).toBeUndefined();
    empty.close();
  });

  it('how the goal stands is found however long ago it was set, as the last turn began and since', () => {
    const home = openHome(root(), 'seed');
    const writer = openWriter(home, 's11', session('s11'));
    const goal = (state: string, n: number): Fact => ({ kind: 'set', what: 'goal', to: { text: 'x'.repeat(300), budget: { turns: 9 }, state, from: 0 }, by: 'person', at: at(n) });
    const words = (n: number): Fact => ({ kind: 'said', at: at(n), who: 'agent', parts: [{ type: 'text', text: 'Written {"kind":"set","what":"goal"} in it. '.repeat(20) }] });
    writer.append(goal('done', 1));
    writer.append(goal('active', 1));
    for (let i = 2; i < 10; i += 1) writer.append(words(i));
    writer.append({ kind: 'turn-start', at: at(10), n: 1, after: 0, by: 'app' });
    expect(lastTurn(writer.folder, 400)).toEqual({ n: 1, by: 'app', goalThen: 'active', stopped: at(10), goal: 'active' });
    writer.append({ kind: 'turn-end', at: at(11), n: 1, reason: 'lost', by: 'app' });
    writer.append(goal('paused', 12));
    expect(lastTurn(writer.folder, 1000)).toMatchObject({ goalThen: 'active', goal: 'paused' });
    writer.close();
  });

  it('a line that is in the file though making sure of it failed: told as that where something is done on it, and there once', () => {
    const home = openHome(root(), 'seed');
    let sure = true;
    const writer = openWriter(home, 's11', session('s11'), { sync: () => { if (!sure) throw new Error('EIO: i/o error, fdatasync'); } });
    sure = false;
    let thrown: unknown;
    try {
      writer.append({ kind: 'turn-start', at: at(1), n: 1, after: 0, by: 'person' });
    } catch (error) {
      thrown = error;
    }
    expect(thrown).toBeInstanceOf(Unsure);
    expect(thrown).toMatchObject({ message: 'the record could not be written (EIO: i/o error, fdatasync)', line: { kind: 'turn-start', line: 1 } });
    // Nothing is done on the end of a turn: it is there.
    expect(writer.append({ kind: 'turn-end', at: at(2), n: 1, reason: 'done' })).toMatchObject({ kind: 'turn-end', line: 2 });
    writer.close();
    expect(readRecord(writer.folder).lines.map((line) => line.kind)).toEqual(['session', 'turn-start', 'turn-end']);
  });

  it('a session that could not be opened (a full disk) is let go of: it opens once there is room', () => {
    const home = openHome(root(), 'seed');
    const full = { write: (): number => { throw new Error('ENOSPC: no space left on device'); } };
    // A new one, whose first line does not fit; then one a crash left in a turn, whose mending does not.
    expect(() => openWriter(home, 's8', session('s8'), full)).toThrow(/no space left/);
    const writer = openWriter(home, 's8', session('s8'));
    writer.append({ kind: 'turn-start', at: at(1), n: 1, after: 0, by: 'person' });
    writer.append({ kind: 'said', at: at(2), who: 'person', text: 'Go.' });
    writer.close();
    expect(() => openWriter(home, 's8', undefined, full)).toThrow(/no space left/);
    const again = openWriter(home, 's8');
    expect(check(again.lines())).toEqual({ broken: [], unfinished: false });
    again.close();
  });

  it('after a crash mid-turn: each call without a result gets a lost one, nested first, and the turn an end', () => {
    const home = openHome(root(), '');
    const writer = openWriter(home, 's4', session('s4'));
    const facts: Fact[] = [
      { kind: 'turn-start', at: at(1), n: 1, after: 0, by: 'person' },
      { kind: 'said', at: at(1), who: 'person', text: 'go' },
      { kind: 'model', at: at(2) },
      { kind: 'call', at: at(2), id: 'c1.1', tool: 'shell', args: {} },
      { kind: 'gate', at: at(2), call: 'c1.1', allow: true, by: 'rule' },
      { kind: 'call', at: at(3), id: 'c1.1.1', tool: 'web.fetch', args: {}, parent: 'c1.1' },
    ];
    for (const fact of facts) writer.append(fact);
    // The program dies here: no close, the lock stays; its process is gone.
    writeFileSync(writer.folder.lock, JSON.stringify({ pid: 2 ** 22 + 54321, host: hostname() }));
    const reopened = openWriter(home, 's4');
    const tail = reopened.lines().slice(-3);
    expect(tail.map((line) => (line.kind === 'result' ? `result ${line.call} lost=${String(line.lost)}` : line.kind === 'turn-end' ? `turn-end ${line.reason} by ${String(line.by)}` : line.kind))).toEqual([
      'result c1.1.1 lost=true',
      'result c1.1 lost=true',
      'turn-end lost by app',
    ]);
    // The lock had let c1.1 through: it may have done part of its work. c1.1.1 never got that far.
    const said = (call: string): string => {
      const line = tail.find((one) => one.kind === 'result' && one.call === call);
      return line?.kind === 'result' ? (line.text ?? '') : '';
    };
    expect(said('c1.1')).toBe(`No result: sccode stopped at ${at(3)} while this ran; it may have done part of its work.`);
    expect(said('c1.1.1')).toBe(`Not run: sccode stopped at ${at(3)}, before this began.`);
    expect(check(reopened.lines()).broken).toEqual([]);
    reopened.close();
    // Nothing more to mend the next time.
    expect(mend(openWriter(home, 's4').lines())).toEqual([]);
  });

  it('a crash while a call ran inside a command in the background, between two turns or in a later one: it gets its result', () => {
    const home = openHome(root(), '');
    const writer = openWriter(home, 's9', session('s9'));
    const facts: Fact[] = [
      { kind: 'turn-start', at: at(1), n: 1, after: 0, by: 'person' },
      { kind: 'call', at: at(1), id: 'c1.1', tool: 'shell', args: {} },
      { kind: 'result', at: at(1), call: 'c1.1', ok: true, text: 'on', job: true },
      { kind: 'turn-end', at: at(1), n: 1, reason: 'done' },
      { kind: 'call', at: at(2), id: 'c1.1.1', tool: 'web.fetch', args: {}, parent: 'c1.1' },
    ];
    for (const fact of facts) writer.append(fact);
    const lost = { kind: 'result', call: 'c1.1.1', ok: false, lost: true };
    expect(check(writer.lines()).broken).toEqual([]);
    expect(mend(writer.lines())).toMatchObject([lost]);
    writer.append({ kind: 'turn-start', at: at(3), n: 2, after: 1, by: 'person' });
    expect(mend(writer.lines())).toMatchObject([lost, { kind: 'turn-end', n: 2, reason: 'lost' }]);
    writer.close();
    const reopened = openWriter(home, 's9');
    expect(check(reopened.lines()).broken).toEqual([]);
    expect(mend(reopened.lines())).toEqual([]);
    reopened.close();
  });

  it('and so does each call made inside that one, those furthest in first', () => {
    const lines = [
      { kind: 'turn-start', at: at(1), n: 1, after: 0, by: 'person' },
      { kind: 'call', at: at(1), id: 'c1.1', tool: 'shell', args: {} },
      { kind: 'call', at: at(1), id: 'c1.1.1', tool: 'goal.done', args: {}, parent: 'c1.1' },
      { kind: 'call', at: at(1), id: 'c1.1.1.1', tool: 'shell', args: {}, parent: 'c1.1.1' },
      { kind: 'result', at: at(2), call: 'c1.1', ok: true, text: 'on', job: true },
      { kind: 'turn-end', at: at(2), n: 1, reason: 'done' },
    ].map((fact, line) => ({ ...fact, line })) as Line[];
    const lost = ['c1.1.1.1', 'c1.1.1'].map((call) => ({ kind: 'result', call, ok: false, lost: true }));
    expect(mend(lines)).toMatchObject(lost);
    expect(mend([...lines, { kind: 'turn-start', at: at(3), n: 2, after: 1, by: 'person', line: 6 }])).toMatchObject([...lost, { kind: 'turn-end', n: 2, reason: 'lost' }]);
  });

  it('in a session that goes on running while its record could not be written: the same, saying that; what is still at work has its end to come', () => {
    const lines = [
      { kind: 'command', at: at(1), id: 'p1', command: 'npm test', cwd: '/p', by: 'person' },
      { kind: 'command', at: at(1), id: 'p2', command: 'npm start', cwd: '/p', by: 'person' },
      { kind: 'turn-start', at: at(1), n: 1, after: 0, by: 'person' },
      { kind: 'call', at: at(2), id: 'c1.1', tool: 'shell', args: {} },
      { kind: 'gate', at: at(2), call: 'c1.1', allow: true, by: 'mode' },
      { kind: 'call', at: at(3), id: 'c1.2', tool: 'read', args: {} },
    ].map((fact, line) => ({ ...fact, line })) as Line[];
    expect(mend(lines, new Date(at(9)), { why: 'no room', atWork: (id) => id === 'p2' })).toEqual([
      { kind: 'command-end', at: at(9), id: 'p1', ok: false, text: `(no result: the record could not be written at ${at(3)} while this ran)`, lost: true },
      { kind: 'result', at: at(9), call: 'c1.2', ok: false, text: `Not run: the record could not be written at ${at(3)}, before this began.`, lost: true },
      { kind: 'result', at: at(9), call: 'c1.1', ok: false, text: `No result: the record could not be written at ${at(3)} while this ran; it may have done part of its work.`, lost: true },
      { kind: 'turn-end', at: at(9), n: 1, reason: 'failed', error: 'no room' },
    ]);
  });

  it('goes by what was read a moment ago, unless the record has grown since or ends in a line cut short', () => {
    const home = openHome(root(), '');
    openWriter(home, 's7', session('s7')).close();
    const { records } = sessionFolder(home, 's7');
    const read = readRecord(sessionFolder(home, 's7'));
    const writer = openWriter(home, 's7', undefined, {}, read);
    expect(writer.lines()[0]).toBe(read.lines[0]);
    const { line } = writer.append({ kind: 'turn-start', at: at(1), n: 1, after: 0, by: 'person' });
    expect(line).toBe(1);
    writer.append({ kind: 'turn-end', at: at(2), n: 1, reason: 'done' });
    writer.close();
    // Written to since: read again, or two lines would get one number.
    const later = openWriter(home, 's7', undefined, {}, read);
    expect(later.lines().map((one) => one.line)).toEqual([0, 1, 2]);
    later.close();
    writeFileSync(records, `${readFileSync(records, 'utf8')}{"kind":"tur`);
    const cut = openWriter(home, 's7', undefined, {}, readRecord(sessionFolder(home, 's7')));
    expect(cut.append({ kind: 'turn-start', at: at(3), n: 2, after: 1, by: 'person' }).line).toBe(4);
    cut.close();
    expect(readRecord(sessionFolder(home, 's7')).lines.map((one) => one.line)).toEqual([0, 1, 2, 4]);
  });
});

describe('model settings', () => {
  it('connections from models.json, keys from keys.json by name; the default, or the first', () => {
    const dir = root();
    writeFileSync(join(dir, 'models.json'), JSON.stringify({ default: 'b', models: { a: { protocol: 'openai', model: 'm-a', window: 64000 }, b: { protocol: 'anthropic', model: 'm-b', baseUrl: 'https://x' } } }));
    writeFileSync(join(dir, 'keys.json'), JSON.stringify({ b: 'sk-b', nobody: 'sk-x' }));
    expect(readModels(join(dir, 'models.json'), join(dir, 'keys.json'))).toEqual({
      default: 'b',
      models: { a: { protocol: 'openai', model: 'm-a', window: 64000 }, b: { protocol: 'anthropic', model: 'm-b', baseUrl: 'https://x', key: 'sk-b' } },
    });
    writeFileSync(join(dir, 'first.json'), JSON.stringify({ models: { only: { protocol: 'openai', model: 'm' } } }));
    expect(readModels(join(dir, 'first.json')).default).toBe('only');
  });

  it('a file that cannot be used says what to fix', () => {
    const dir = root();
    const write = (text: string): string => {
      writeFileSync(join(dir, 'm.json'), text);
      return join(dir, 'm.json');
    };
    expect(() => readModels(join(dir, 'none.json'))).toThrow(BadSettings);
    expect(() => readModels(write('{'))).toThrow(/is not valid JSON/);
    // Where, and not what stands there: that may be a key, and the model is told too.
    const key = ['sk', 'live', '0123456789'].join('-');
    const why = (text: string): string => {
      try {
        readModels(write(text));
      } catch (error) {
        return (error as Error).message.replace(/^.* is not valid JSON: /, '');
      }
      return 'read';
    };
    expect(why(`{\n  "models": { },\n  "keys": { "TOKEN": ${key}" }\n}\n`)).toBe("Unexpected token 's' (line 3 column 22)");
    expect(why(`{ "a": ${key}" }${' '.repeat(40)}`)).toBe("Unexpected token 's' (line 1 column 8)");
    expect(why(`{ "models": { "one": "${key}" } } ${key}`)).toMatch(/^Unexpected non-whitespace character after JSON at position \d+ \(line 1 column \d+\)$/);
    expect(why(`{"x": ${key}}`)).toMatch(/^Unexpected token 's'/);
    expect(why('undefined')).not.toContain('undefined');
    expect(() => readModels(write('{"models":{"x":{"model":"m"}}}'))).toThrow(/"x" needs "protocol" and "model"/);
    expect(() => readModels(write('{"models":{"x":{"protocol":"p","model":"m","window":-1}}}'))).toThrow(/window must be a positive number/);
    expect(() => readModels(write('{"default":"y","models":{"x":{"protocol":"p","model":"m"}}}'))).toThrow(/the default "y" is not one of its models/);
    expect(() => readModels(write('{"models":{}}'))).toThrow(/lists no models/);
  });
});

describe('the history of what grows', () => {
  it('keeps the seed, notes and skills, even past a .gitignore inside them; never the record, keys or what tools fill', async () => {
    const { openHistory } = await import('./history.ts');
    const { mkdirSync } = await import('node:fs');
    const home = openHome(join(root(), '.sccode'), 'seed\n');
    const history = openHistory(home);
    mkdirSync(join(home.skills, 'tidy', 'node_modules', 'x'), { recursive: true });
    writeFileSync(join(home.skills, '.gitignore'), '*\n');
    writeFileSync(join(home.skills, 'tidy', 'SKILL.md'), '---\nname: tidy\ndescription: Tidy.\n---\n');
    writeFileSync(join(home.skills, 'tidy', 'node_modules', 'x', 'index.js'), 'x\n');
    writeFileSync(join(home.notes, 'person.md'), '- a note\n');
    writeFileSync(home.keys, '{"main":"sk-secret"}');
    expect(await history.keep('first')).toMatch(/^[0-9a-f]{40}$/);
    const [kept] = await history.log(1);
    expect([...kept!.files].sort()).toEqual(['notes/person.md', 'skills/.gitignore', 'skills/tidy/SKILL.md']);
    expect((await history.log(2))[1]).toMatchObject({ message: 'the home as it began', files: ['seed.md'] });
    // Gone from disk: the history keeps that too.
    rmSync(join(home.skills, 'tidy'), { recursive: true, force: true });
    await history.keep('second');
    expect((await history.log(1))[0]!.files).toEqual(['skills/tidy/SKILL.md']);
  });

  it('one change taken back, as a change of its own; what came after stays; one under a later change is refused untouched', async () => {
    const { openHistory } = await import('./history.ts');
    const home = openHome(join(root(), '.sccode'), 'seed\n');
    const history = openHistory(home);
    const notes = join(home.notes, 'person.md');
    writeFileSync(notes, '- likes tabs\n');
    await history.keep('first note');
    writeFileSync(notes, '- likes tabs\n- answers in English\n');
    const second = (await history.keep('second note'))!;
    writeFileSync(join(home.skills, 'tidy.md'), 'tidy\n');
    await history.keep('a skill');

    expect(await history.revert(second, 'the person')).toMatchObject({ id: expect.stringMatching(/^[0-9a-f]{40}$/) });
    expect(readFileSync(notes, 'utf8')).toBe('- likes tabs\n');
    expect(existsSync(join(home.skills, 'tidy.md'))).toBe(true);
    expect((await history.log(1))[0]!.message).toBe('the person took back: second note');
    expect(await history.revert(second, 'the person')).toEqual({ error: 'that change is already undone' });

    // A later change on the same line: the earlier one cannot go alone, and the files stay as they are.
    const [first] = (await history.log(10)).filter((entry) => entry.message === 'first note');
    writeFileSync(notes, '- likes spaces\n');
    await history.keep('changed my mind');
    expect(await history.revert(first!.id, 'the person')).toEqual({ error: 'a later change touched the same lines; take that one back first' });
    expect(readFileSync(notes, 'utf8')).toBe('- likes spaces\n');
    expect(await history.revert('nothing', 'the person')).toEqual({ error: 'there is no change nothing' });
  });
});
