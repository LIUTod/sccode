/**
 * The record when it ends badly: the power goes, the program is killed, the disk fills up. Whatever was told as written,
 * and whatever was done, is in the record that is left.
 */

import { spawn } from 'node:child_process';
import { existsSync, fstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync, writeSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import fc from 'fast-check';
import { afterAll, describe, expect, it } from 'vitest';

import { check, readLines, type Line } from '@sccode/home/format';
import { openHome, openWriter, readRecord, sessionFolder, type WriterIo } from '@sccode/home/store';
import type { Confinement } from '@sccode/hands';
import type { Answer, Model } from '@sccode/kernel';

import { APP_SEED, openSession, type Session } from './session.ts';
import { LONG_MS, posixShell, until } from './testing.ts';

const made: string[] = [];
const open: Session[] = [];
afterAll(async () => {
  for (const session of open) await session.close();
  for (const dir of made) rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
});
function root(): string {
  const dir = mkdtempSync(join(tmpdir(), 'sccode-power-'));
  made.push(dir);
  return dir;
}
const notShutIn: Confinement = { kind: 'none', working: false, why: 'test', wrap: (argv) => [...argv] };
const said = (text: string, calls: Answer['calls'] = []): Answer => ({ said: text === '' ? [] : [{ type: 'text', text }], calls, cost: { in: 10, out: 1 }, finish: calls.length > 0 ? 'calls' : 'end' });

/** Ways a call leaves something that can be seen in the project or the home. `mark` names it, and is in its arguments. */
const DOES = {
  write: (mark: string) => ({ tool: 'write', args: { path: mark, content: 'x' } }),
  shell: (mark: string) => ({ tool: 'shell', args: { command: `echo x > ${mark}` } }),
  /** Asks for no decision: that it was called has to be there. */
  remember: (mark: string) => ({ tool: 'remember', args: { kind: 'environment', about: 'project', note: `The build of ${mark} reads a.txt`, files: ['a.txt'] } }),
  library: (mark: string) => ({ tool: 'shell', args: { command: `sccode call write '${JSON.stringify({ path: mark, content: 'x' })}'` } }),
} as const;
type Way = keyof typeof DOES;

/** The marks there are now: files in the project, notes in the home. */
function doneIn(project: string, home: string): string[] {
  const notes = join(home, 'notes', 'projects');
  const text = existsSync(notes) ? readdirSync(notes).map((name) => readFileSync(join(notes, name), 'utf8')).join('\n') : '';
  return [...readdirSync(project).filter((name) => name.startsWith('mark')), ...(text.match(/mark\d+/g) ?? [])];
}
/** The innermost call that names this mark, in these lines. */
const callOf = (lines: readonly Line[], mark: string): (Line & { kind: 'call' }) | undefined =>
  lines.findLast((line): line is Line & { kind: 'call' } => line.kind === 'call' && new RegExp(`${mark}\\b`).test(JSON.stringify(line.args)));

/** A disk that loses all it was not made sure of when its power goes. */
function powered(record: () => string, looks: (kept: Buffer, rest: Buffer) => void, wait: () => number) {
  /** How much of the record is safe. */
  let safe = 0;
  const look = (): void => {
    if (!existsSync(record())) return;
    const all = readFileSync(record());
    looks(all.subarray(0, safe), all.subarray(safe));
  };
  const io: WriterIo = {
    sync(fd) {
      look();
      safe = Math.max(safe, fstatSync(fd).size);
    },
    async flush(fd) {
      const { size } = fstatSync(fd);
      await new Promise((done) => setTimeout(done, wait()));
      look();
      safe = Math.max(safe, size);
    },
  };
  return { io, look, safe: () => safe };
}
const linesOf = (bytes: Buffer): readonly Line[] => readLines(bytes.toString('utf8')).lines;
/** What the snapshots and the history write beside a turn: nothing goes on from it. */
const beside = (line: Line): boolean => line.kind === 'snapshot' || line.kind === 'made';

describe('the power goes', () => {
  it('at any moment: what was done, asked, answered for and told as over is in the record that is left', async () => {
    const steps = fc.array(fc.array(fc.constantFrom<Way>('write', 'shell', 'remember', 'library'), { minLength: 1, maxLength: 5 }), { minLength: 1, maxLength: 3 });
    await fc.assert(
      fc.asyncProperty(steps, fc.infiniteStream(fc.integer({ min: 0, max: 25 })), fc.infiniteStream(fc.nat(400)), async (script, waits, cuts) => {
        const dir = root();
        const project = join(dir, 'project');
        mkdirSync(project);
        writeFileSync(join(project, 'a.txt'), 'x');
        const wrong: string[] = [];
        const words: string[] = [];
        let session: Session | undefined;
        /** Records as the power left them, with what had been done by then. */
        const left: { readonly bytes: Buffer; readonly done: readonly string[] }[] = [];
        const { io, look, safe } = powered(
          () => (session === undefined ? join(dir, 'none') : session.folder.records),
          (kept, rest) => {
            const lines = linesOf(kept);
            const done = doneIn(project, join(dir, '.sccode'));
            for (const mark of done) {
              const call = callOf(lines, mark);
              if (call === undefined) wrong.push(`${mark} was made, and its call is gone`);
              else if (call.tool !== 'remember' && !lines.some((line) => line.kind === 'gate' && line.call === call.id && line.allow)) wrong.push(`${mark} was made, and the decision on ${call.id} is gone`);
            }
            const later = existsSync(join(session!.folder.dir, 'later.json')) ? readFileSync(join(session!.folder.dir, 'later.json'), 'utf8') : '';
            for (const one of words) if (!later.includes(one) && !lines.some((line) => line.kind === 'said' && line.text === one)) wrong.push(`"${one}" is gone`);
            // Of what was not made sure of, some may be there all the same.
            left.push({ bytes: Buffer.concat([kept, rest.subarray(0, cuts.next().value)]), done });
          },
          () => waits.next().value,
        );
        /** Lines that are not safe now, though something goes on from them. */
        const unsafe = (when: string): void => {
          look();
          const rest = readFileSync(session!.folder.records).subarray(safe());
          for (const line of linesOf(rest)) if (!beside(line)) wrong.push(`${when}: ${line.kind} is not safe`);
        };
        let marks = 0;
        const answers = script.map((ways) => said('Going on.', ways.map((way) => DOES[way](`mark${String((marks += 1))}`))));
        const model: Model = {
          async ask() {
            unsafe('asked');
            return answers.shift() ?? said('Done.');
          },
        };
        session = openSession({ home: openHome(join(dir, '.sccode'), APP_SEED), project, model, confinement: notShutIn, shell: posixShell, env: process.env, timeZone: 'UTC', snapshots: false, io });
        open.push(session);
        session.setMode('trust');
        unsafe('set');
        const going = session.send('go');
        words.push('go');
        void session.send('and this');
        words.push('and this');
        expect(await going).toEqual({ reason: 'done' });
        unsafe('over');
        await until(() => !session.running && session.later().length === 0);
        await session.close();
        unsafe('closed');
        expect(wrong).toEqual([]);
        expect(doneIn(project, join(dir, '.sccode'))).toHaveLength(marks);
        // Opened again, each says of what was done that it may have been, or what it came to.
        const home = openHome(join(root(), '.sccode'), APP_SEED);
        for (const [n, { bytes, done }] of left.entries()) {
          if (linesOf(bytes).length === 0) continue;
          const id = `s${String(n)}`;
          openWriter(home, id).close();
          writeFileSync(sessionFolder(home, id).records, bytes);
          const writer = openWriter(home, id);
          expect(check(writer.lines())).toEqual({ broken: [], unfinished: false });
          for (const mark of done) {
            const call = callOf(writer.lines(), mark)!;
            const result = writer.lines().find((line) => line.kind === 'result' && line.call === call.id);
            if (call.tool !== 'remember') expect(result).toMatchObject({ text: expect.not.stringMatching(/^Not run/) as unknown });
          }
          writer.close();
        }
      }),
      { numRuns: 12 },
    );
  }, 12 * LONG_MS);

  it('whatever is pressed meanwhile, on a disk now quick and now slow: no word is gone or there twice, none is left waiting for a turn that is over, and each was asked with if its turn was done', async () => {
    const press = fc.record({ does: fc.constantFrom('say', 'say', 'say', 'later', 'stop', 'now', 'unsay', 'model', 'undo', 'open again'), after: fc.constantFrom(0, 0, 1, 3, 8, 20) });
    await fc.assert(
      fc.asyncProperty(fc.array(press, { minLength: 4, maxLength: 16 }), fc.infiniteStream(fc.constantFrom('end', 'end', 'write', 'shell')), fc.infiniteStream(fc.constantFrom(0, 0, 2, 9, 25)), async (presses, does, waits) => {
        const dir = root();
        const project = join(dir, 'project');
        mkdirSync(project);
        const home = openHome(join(dir, '.sccode'), APP_SEED);
        let session: Session | undefined;
        /** Words told as said, and not taken back. */
        const words = new Set<string>();
        const wrong: string[] = [];
        const { io, look } = powered(
          () => (session === undefined ? join(dir, 'none') : session.folder.records),
          (kept) => {
            const later = join(session!.folder.dir, 'later.json');
            const there = `${existsSync(later) ? readFileSync(later, 'utf8') : ''}${kept.toString('utf8')}`;
            for (const one of words) if (!there.includes(one)) wrong.push(`"${one}" is gone`);
          },
          () => waits.next().value,
        );
        const asked: string[] = [];
        const model: Model = {
          async ask(request, signal) {
            asked.push(JSON.stringify(request.messages));
            await new Promise((done) => setTimeout(done, waits.next().value));
            const next: 'end' | 'write' | 'shell' = does.next().value;
            return signal.aborted ? { ...said('Half'), finish: 'stopped' } : next === 'end' ? said('Done.') : said('', [DOES[next](`mark${String(asked.length)}`)]);
          },
        };
        const start = (id?: string): Session => {
          const one = openSession({ home, project, ...(id === undefined ? {} : { id }), model, modelName: 'one', confinement: notShutIn, shell: posixShell, env: process.env, timeZone: 'UTC', snapshots: false, mode: 'trust', io });
          open.push(one);
          return one;
        };
        session = start();
        let count = 0;
        for (const { does: one, after } of presses) {
          // What was pressed before is under way by then: a window sends no two in the same step.
          await new Promise((done) => setTimeout(done, after));
          const word = `word-${String((count += 1))}.`;
          if (one === 'say') void session.send(word);
          else if (one === 'later') session.sayLater(word);
          else if (one === 'stop') session.stop();
          else if (one === 'now') session.hearNow();
          else if (one === 'model') session.setModel(model, word);
          else if (one === 'undo') await session.undo(Math.max(0, session.lines().filter((line) => line.kind === 'turn-start').length - 1));
          else if (one === 'unsay') {
            const at = session.spoken().at(-1)?.at;
            const back = at === undefined ? undefined : session.unsay(at);
            if (back !== undefined) words.delete(back.text);
          } else {
            const { id } = session;
            await session.close();
            session = start(id);
          }
          if (one === 'say' || one === 'later') words.add(word);
          look();
        }
        let still = 0;
        await until(() => ((still = session!.running ? 0 : still + 1), still > 5), LONG_MS);
        // None is still on its way with nothing at work to take it.
        expect(session.spoken()).toEqual([]);
        await session.close();
        look();
        expect(wrong).toEqual([]);
        const { lines } = readRecord(session.folder);
        expect(check(lines)).toEqual({ broken: [], unfinished: false });
        const inRecord = lines.flatMap((line) => (line.kind === 'said' && line.who === 'person' ? [{ line: line.line, text: line.text ?? '' }] : []));
        const all = [...inRecord, ...session.later()].map(({ text }) => text).join('\n');
        expect([...words].filter((one) => all.split(one).length !== 2)).toEqual([]);
        for (const { line, text } of inRecord) {
          const end = lines.slice(line).find((one) => one.kind === 'turn-end');
          if (end?.kind === 'turn-end' && end.reason === 'done') for (const one of text.split('\n\n')) expect(asked.some((request) => request.includes(one)), `${one} was asked with`).toBe(true);
        }
      }),
      { numRuns: 20 },
    );
  }, 12 * LONG_MS);

  it('lines written together are made sure of together, and none before it is', async () => {
    const dir = root();
    let flushes = 0;
    const writer = openWriter(openHome(dir, ''), 's1', { kind: 'session', at: new Date(0).toISOString(), format: 1, id: 's1', project: '/p', app: 'test', parent: null, from: null }, {
      sync: () => undefined,
      async flush() {
        flushes += 1;
        await new Promise((done) => setTimeout(done, 5));
      },
    });
    const said = (n: number): void => void writer.add({ kind: 'said', at: new Date(n).toISOString(), who: 'agent', text: String(n) });
    const order: string[] = [];
    await Promise.all(Array.from({ length: 8 }, async (_, n) => (said(n), await writer.sure(), order.push(String(n)))));
    expect([flushes, order.length]).toEqual([1, 8]);
    // Written while the disk is at the ones before: not covered by that.
    said(8);
    const first = writer.sure().then(() => order.push('first'));
    await new Promise((done) => setTimeout(done, 2));
    said(9);
    await Promise.all([first, writer.sure().then(() => order.push('second'))]);
    expect([flushes, order.slice(-2)]).toEqual([3, ['first', 'second']]);
    // Nobody waits for it: made sure of by itself, once.
    said(10);
    said(11);
    expect(await until(() => flushes === 4)).toBe(true);
    await new Promise((done) => setTimeout(done, 60));
    expect(flushes).toBe(4);
    writer.close();
  });
});

describe('a decision', () => {
  /** A session whose disk is made sure of once `go` is called. */
  const held = () => {
    const dir = root();
    const project = join(dir, 'project');
    mkdirSync(project);
    const waits: (() => void)[] = [];
    const asked: number[] = [];
    let holds = false;
    const model: Model = {
      async ask(request) {
        asked.push(request.messages.length);
        return asked.length === 1 ? said('', [DOES.write('mark1'), DOES.shell('mark2')]) : said('Done.');
      },
    };
    const io: WriterIo = { sync: () => undefined, flush: () => (holds ? new Promise<void>((done) => waits.push(done)) : Promise.resolve()) };
    const session = openSession({ home: openHome(join(dir, '.sccode'), APP_SEED), project, model, confinement: notShutIn, shell: posixShell, env: process.env, timeZone: 'UTC', snapshots: false, mode: 'trust', io });
    open.push(session);
    const go = (): void => {
      holds = false;
      for (const one of waits.splice(0)) one();
    };
    return { session, asked, waits, go, hold: () => void (holds = true), done: () => doneIn(project, join(dir, '.sccode')) };
  };

  it('stopped while it is made sure of: nothing is done on it, and it is told as not run', async () => {
    const { session, asked, waits, go, hold, done } = held();
    session.on((event) => {
      if (event.kind === 'fact' && event.line.kind === 'call') hold();
    });
    const going = session.send('go');
    await until(() => session.lines().some((line) => line.kind === 'gate') && waits.length > 0);
    session.stop();
    go();
    expect(await going).toEqual({ reason: 'stopped' });
    expect([done(), asked.length]).toEqual([[], 1]);
    const results = session.lines().flatMap((line) => (line.kind === 'result' ? [line.text] : []));
    expect(results).toHaveLength(2);
    for (const text of results) expect(text).toMatch(/^Not run: /);
    expect(check(session.lines())).toEqual({ broken: [], unfinished: false });
  });

  it('stopped while what was done is made sure of: the model is not asked again', async () => {
    const { session, asked, waits, go, hold, done } = held();
    let results = 0;
    session.on((event) => {
      if (event.kind === 'fact' && event.line.kind === 'result' && (results += 1) === 2) hold();
    });
    const going = session.send('go');
    await until(() => results === 2 && waits.length > 0);
    session.stop();
    go();
    expect(await going).toEqual({ reason: 'stopped' });
    expect([done().sort(), asked.length]).toEqual([['mark1', 'mark2'], 1]);
  });

  it('is waited for by every hand that records one: nothing else says when it is safe to act', () => {
    const sources = ['hands', 'session'].flatMap((folder) => {
      const at = join(import.meta.dirname, '..', folder);
      return readdirSync(at, { recursive: true, encoding: 'utf8' }).filter((name) => /\.ts$/.test(name) && !/node_modules|test/.test(name)).map((name) => join(at, name));
    });
    let waits = 0;
    const loose = sources.flatMap((path) =>
      [...readFileSync(path, 'utf8').matchAll(/^.*?(await |=>\s*)?\b(?:ctx\.gate|recordGate|reads(?=\(ctx))\((?!\)).*$/gm)].flatMap(([line, waited]) => {
        if (waited !== undefined) waits += 1;
        return waited !== undefined || /^\s*(?:\*|\/\/)|const reads|function reads/.test(line) ? [] : [`${path}: ${line.trim()}`];
      }),
    );
    expect(loose).toEqual([]);
    expect(waits).toBeGreaterThan(25);
  });
});

describe('the program is killed', () => {
  it('at any moment: every line it told of is in the record, and so is what it did', async () => {
    const at = (path: string): string => new URL(path, import.meta.url).href;
    // Tells each line as it is written, on a pipe the system keeps, and works until it is killed.
    const child = `const { writeSync } = await import('node:fs');
const { openHome } = await import(process.argv[1]);
const { APP_SEED, openSession } = await import(process.argv[2]);
const [dir, project] = process.argv.slice(3);
let marks = 0;
let asked = 0;
const model = { async ask() {
  asked += 1;
  const calls = Array.from({ length: 1 + (asked % 6) }, (_, k) => {
    const mark = 'mark' + String((marks += 1));
    return k % 2 === 0 ? { tool: 'write', args: { path: mark, content: 'x' } } : { tool: 'shell', args: { command: 'echo x > ' + mark } };
  });
  return { said: [{ type: 'text', text: 'Going on.' }], calls, cost: { in: 1, out: 1 }, finish: 'calls' };
} };
const confinement = { kind: 'none', working: false, why: 'test', wrap: (argv) => [...argv] };
const session = openSession({ home: openHome(dir, APP_SEED), project, model, confinement, env: process.env, timeZone: 'UTC', snapshots: false });
session.on((event) => { if (event.kind === 'fact') writeSync(1, JSON.stringify(event.line) + '\\n'); });
session.setMode('trust');
writeSync(1, 'ready ' + session.id + '\\n');
await session.send('go');`;
    await Promise.all([0, 1, 2].map(async (lane) => {
      for (let round = 0; round < 4; round += 1) {
        const dir = root();
        const project = join(dir, 'project');
        mkdirSync(project);
        const one = spawn(process.execPath, ['--input-type=module', '--disable-warning=ExperimentalWarning', '-e', child, at('../home/store/index.ts'), at('./session.ts'), join(dir, '.sccode'), project], { stdio: ['ignore', 'pipe', 'inherit'] });
        let out = '';
        one.stdout.on('data', (chunk: Buffer) => {
          if (!out.includes('ready') && chunk.toString().includes('ready')) setTimeout(() => one.kill('SIGKILL'), 20 + Math.random() * 60 * (1 + lane * 3));
          out += chunk.toString();
        });
        await new Promise((done) => one.on('close', done));
        const id = /ready (\S+)/.exec(out)?.[1];
        expect(id).toBeDefined();
        const told = out.split('\n').slice(0, -1).filter((line) => line.startsWith('{')).map((line) => JSON.parse(line) as Line);
        const home = openHome(join(dir, '.sccode'), APP_SEED);
        const before = readRecord(sessionFolder(home, id!)).lines;
        for (const line of told) expect(before[line.line]).toEqual(line);
        const writer = openWriter(home, id!);
        expect(check(writer.lines())).toEqual({ broken: [], unfinished: false });
        for (const mark of doneIn(project, join(dir, '.sccode'))) {
          const call = callOf(writer.lines(), mark)!;
          expect(writer.lines().find((line) => line.kind === 'result' && line.call === call.id)).toMatchObject({ text: expect.not.stringMatching(/^Not run/) as unknown });
        }
        writer.close();
      }
    }));
  }, 6 * LONG_MS);
});

describe('the disk is full', () => {
  it('as many calls are being made sure of: none is run, each says so once, and the turn ends with the reason', async () => {
    const dir = root();
    const project = join(dir, 'project');
    mkdirSync(project);
    let full = false;
    const requests: number[] = [];
    const model: Model = {
      async ask(request) {
        requests.push(request.messages.filter((message) => message.role === 'tool').length);
        return requests.length === 1 ? ((full = true), said('', Array.from({ length: 8 }, (_, n) => DOES.write(`mark${String(n)}`)))) : said('Done.');
      },
    };
    const none = (): void => {
      if (full) throw Object.assign(new Error('ENOSPC: no space left on device, fdatasync'), { code: 'ENOSPC' });
    };
    const write = (fd: number, bytes: Buffer, from: number, length: number): number => writeSync(fd, bytes, from, length);
    const session = openSession({ home: openHome(join(dir, '.sccode'), APP_SEED), project, model, confinement: notShutIn, shell: posixShell, env: process.env, timeZone: 'UTC', snapshots: false, mode: 'trust', io: { write, sync: none } });
    open.push(session);
    const why = 'the record could not be written (ENOSPC: no space left on device, fdatasync)';
    expect(await session.send('go')).toEqual({ reason: 'failed', error: why });
    expect(doneIn(project, join(dir, '.sccode'))).toEqual([]);
    const results = session.lines().filter((line) => line.kind === 'result');
    expect(new Set(results.map((line) => line.call)).size).toBe(results.length);
    expect(results).toHaveLength(session.lines().filter((line) => line.kind === 'call').length);
    for (const line of results) expect(line).toMatchObject({ ok: false, text: expect.stringMatching(/^Not run: /) as unknown });
    expect(check(session.lines())).toEqual({ broken: [], unfinished: false });
    full = false;
    expect(await session.again()).toEqual({ reason: 'done' });
    // Each call has its answer in what the model is asked.
    expect(requests).toEqual([0, results.length]);
    expect(check(readRecord(session.folder).lines)).toEqual({ broken: [], unfinished: false });
  });
});
