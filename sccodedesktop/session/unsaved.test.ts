/** A record that cannot be written: a full disk, a folder without the right to write. */

import { existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync, writeSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import fc from 'fast-check';
import { afterAll, describe, expect, it } from 'vitest';

import { check, type Fact, type Line, type Part } from '@sccode/home/format';
import { openHome, readRecord, sessionFolder, type WriterIo } from '@sccode/home/store';
import type { Confinement } from '@sccode/hands';
import type { Answer, Failure, Model, Request } from '@sccode/kernel';

import { openHost, type Host } from './host.ts';
import { openLater } from './later.ts';
import type { Notice, Request as Asks, Response } from './protocol.ts';
import { APP_SEED, openSession, type Session, type SessionEvent, type SessionSetup } from './session.ts';
import { ASIDE, openSide, STILL_RUNNING, type AsideGround, type SideEvent } from './side.ts';
import { LONG_MS, posixShell, until } from './testing.ts';
import { transcript } from './transcript.ts';

const made: string[] = [];
const open: Session[] = [];
const hosts: Host[] = [];
afterAll(async () => {
  for (const host of hosts) await host.close();
  for (const session of open) await session.close();
  for (const dir of made) rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
});

const FULL = 'the record could not be written (ENOSPC: no space left on device, write)';
const UNSURE = 'the record could not be written (EIO: i/o error, fdatasync)';
const notShutIn: Confinement = { kind: 'none', working: false, why: 'test', wrap: (argv) => [...argv] };
const said = (text: string, calls: Answer['calls'] = []): Answer => ({ said: text === '' ? [] : [{ type: 'text', text }], calls, cost: { in: 10, out: 1 }, finish: calls.length > 0 ? 'calls' : 'end' });
type Step = (request: Request) => Answer | Failure | Promise<Answer | Failure>;

/** `full`: the facts the disk has no room for, by what they are; `unsure`: those that go in, and whether they are safe there it cannot say. None at first. */
interface Disk {
  full: (fact: Fact) => boolean;
  unsure: (fact: Fact) => boolean;
}
const on = (disk: Disk): WriterIo => {
  /** Those that went in since it was last made sure of: it is asked of each, once. */
  let since: Fact[] = [];
  return {
    write(fd, bytes, from, length) {
      const put = JSON.parse(bytes.toString('utf8')) as Fact;
      if (disk.full(put)) throw Object.assign(new Error('ENOSPC: no space left on device, write'), { code: 'ENOSPC' });
      since.push(put);
      return writeSync(fd, bytes, from, length);
    },
    sync() {
      const its = since;
      since = [];
      if (its.filter(disk.unsure).length > 0) throw Object.assign(new Error('EIO: i/o error, fdatasync'), { code: 'EIO' });
    },
  };
};
function setup(steps: Step[], more: Partial<SessionSetup> = {}) {
  const root = mkdtempSync(join(tmpdir(), 'sccode-unsaved-'));
  made.push(root);
  const project = join(root, 'project');
  mkdirSync(project);
  const disk: Disk = { full: () => false, unsure: () => false };
  const model: Model & { requests: Request[] } = {
    requests: [],
    async ask(request) {
      model.requests.push(request);
      const next = steps.shift();
      if (next === undefined) throw new Error('the script ran out');
      return next(request);
    },
  };
  const session = openSession({
    home: openHome(join(root, '.sccode'), APP_SEED),
    project,
    model,
    confinement: notShutIn,
    shell: posixShell,
    env: process.env,
    timeZone: 'UTC',
    io: on(disk),
    ...more,
  });
  open.push(session);
  const told: SessionEvent[] = [];
  session.on((event) => told.push(event));
  return { session, model, disk, told, project };
}
const kinds = (lines: readonly Line[]): string[] => lines.map((line) => (line.kind === 'said' ? `said ${line.who}` : line.kind === 'turn-end' ? `turn-end ${line.reason}` : line.kind));
const words = (session: Pick<Session, 'lines'>): string[] => session.lines().flatMap((line) => (line.kind === 'said' && line.who === 'person' ? [line.text ?? ''] : []));

describe('a record that cannot be written', () => {
  it('words that would begin a turn: it says why, they wait with those that were to follow, and go when they are sent again', async () => {
    const { session, model, disk, told } = setup([() => said('Done.'), () => said('Done too.')]);
    disk.full = () => true;
    const going = session.send('look into the login');
    const more = session.send('and the logout');
    expect(await going).toEqual({ reason: 'failed', error: FULL });
    await more;
    expect(session.running).toBe(false);
    expect(session.unsaved()).toBe(FULL);
    expect(told).toContainEqual({ kind: 'unsaved', why: FULL });
    expect(session.spoken()).toEqual([]);
    expect(session.later().map((one) => one.text)).toEqual(['look into the login', 'and the logout']);
    expect(model.requests).toHaveLength(0);
    // Still full: they stay.
    expect((await session.again()).reason).toBe('failed');
    expect(session.later().map((one) => one.text)).toEqual(['look into the login', 'and the logout']);
    disk.full = () => false;
    expect(await session.again()).toEqual({ reason: 'done' });
    await until(() => session.later().length === 0 && !session.running);
    expect(session.unsaved()).toBeUndefined();
    expect(told.at(-1)).toMatchObject({ kind: 'turn', running: false });
    expect(told.findLast((event) => event.kind === 'unsaved')).toEqual({ kind: 'unsaved' });
    expect(words(session)).toEqual(['look into the login', 'and the logout']);
    expect(check(session.lines()).broken).toEqual([]);
  });

  it('what comes after the turn that could not begin, as its look at the project, does not take the reason away while nothing can be written', async () => {
    const tried: string[] = [];
    const { session, disk, told } = setup([() => said('Done.')], { modelName: 'main (m)' });
    disk.full = (fact) => (tried.push(fact.kind), true);
    expect(await session.send('look into the login')).toEqual({ reason: 'failed', error: FULL });
    expect(await until(() => tried.includes('snapshot'), LONG_MS)).toBe(true);
    expect(session.unsaved()).toBe(FULL);
    expect(told.filter((event) => event.kind === 'unsaved')).toEqual([{ kind: 'unsaved', why: FULL }]);
    // Something of it is written: it can be again, and the words are still there to be sent.
    disk.full = () => false;
    session.setMode('read-only');
    expect(session.unsaved()).toBeUndefined();
    expect(session.later().map((one) => one.text)).toEqual(['look into the login']);
    expect(await session.again().catch((error: unknown) => String(error))).toContain('Error');
  });

  it('a turn under way: it ends with the reason; what it left open in the record is closed before anything follows it', async () => {
    const { session, model, disk } = setup([() => said('', [{ tool: 'shell', args: { command: 'echo hi' } }]), () => said('Went on.'), () => said('Read.')]);
    disk.full = (fact) => fact.kind === 'result' || fact.kind === 'turn-end';
    const going = session.send('go');
    await until(() => session.lines().some((line) => line.kind === 'call'));
    void session.send('and tell me the time');
    expect(await going).toEqual({ reason: 'failed', error: FULL });
    expect(session.unsaved()).toBe(FULL);
    expect(session.later().map((one) => one.text)).toEqual(['and tell me the time']);
    expect(transcript(session.lines()).turns.at(-1)).toMatchObject({ n: 1, state: 'running' });
    await expect(session.again()).rejects.toThrow('ENOSPC');
    expect(session.unsaved()).toBe(FULL);
    disk.full = () => false;
    expect(await session.again()).toEqual({ reason: 'done' });
    const [first, second] = transcript(session.lines()).turns;
    expect(first).toMatchObject({ n: 1, state: 'failed', error: FULL });
    expect(second).toMatchObject({ n: 2, again: 1, state: 'done' });
    // What the command came to was kept meanwhile: it ran, and is not run again.
    expect(session.lines().find((line) => line.kind === 'result')).toMatchObject({ call: 'c1.1', ok: true, text: expect.stringContaining('hi') as unknown });
    // The words that waited go after it, by themselves.
    await until(() => words(session).length === 2 && !session.running);
    expect(model.requests).toHaveLength(3);
    expect(check(session.lines()).broken).toEqual([]);
  });

  it('the result of a command alone, once: the turn ends there with the reason, and gone on from, the model has what the command came to', async () => {
    const { session, model, disk } = setup([() => said('', [{ tool: 'shell', args: { command: 'echo pushed' } }]), () => said('It is pushed.')]);
    let full = true;
    disk.full = (fact) => fact.kind === 'result' && full && !(full = false);
    expect(await session.send('push it')).toEqual({ reason: 'failed', error: FULL });
    expect(kinds(session.lines()).slice(-3)).toEqual(['result', 'turn-end failed', 'snapshot']);
    expect(session.unsaved()).toBeUndefined();
    expect(await session.again()).toEqual({ reason: 'done' });
    const results = model.requests.at(-1)!.messages.filter((message) => message.role === 'tool');
    expect(results).toMatchObject([{ call: 'c1.1', ok: true }]);
    expect(JSON.stringify(results)).toContain('pushed');
    expect(check(session.lines()).broken).toEqual([]);
  });

  it('closed before anything else was asked, with room again: the record has what the command came to and the end of the turn', async () => {
    const { session, disk } = setup([() => said('', [{ tool: 'shell', args: { command: 'echo pushed' } }])]);
    disk.full = (fact) => fact.kind === 'result' || fact.kind === 'turn-end';
    await session.send('push it');
    disk.full = () => false;
    await session.close();
    expect(session.lines().filter((line) => line.kind === 'result' || line.kind === 'turn-end')).toMatchObject([{ kind: 'result', ok: true, text: expect.stringContaining('pushed') as unknown }, { kind: 'turn-end', reason: 'failed', error: FULL }]);
  });

  it('closed with the disk not sure of any line: what each call came to is in the record all the same', async () => {
    const { session, disk, project } = setup([() => said('', [{ tool: 'read', args: { path: 'a.txt' } }, { tool: 'read', args: { path: 'b.txt' } }])]);
    writeFileSync(join(project, 'a.txt'), 'one');
    writeFileSync(join(project, 'b.txt'), 'two');
    let on = false;
    disk.full = (fact) => (on ||= fact.kind === 'result');
    expect(await session.send('go')).toEqual({ reason: 'failed', error: FULL });
    disk.full = () => false;
    disk.unsure = () => true;
    await session.close();
    const { lines } = readRecord(session.folder);
    const results = lines.filter((line) => line.kind === 'result');
    expect(results.map((line) => [line.ok, /one|two/.exec(line.text ?? '')?.[0]]).sort()).toEqual([[true, 'one'], [true, 'two']]);
    expect(lines.at(-1)).toMatchObject({ kind: 'turn-end', reason: 'failed', error: FULL });
    expect(check(lines)).toEqual({ broken: [], unfinished: false });
  });

  it('a result that is in the file, though making sure of it failed, is there once', async () => {
    const { session, disk } = setup([() => said('', [{ tool: 'shell', args: { command: 'echo hi' } }]), () => said('Went on.')]);
    disk.unsure = (fact) => fact.kind === 'result';
    expect((await session.send('go')).reason).toBe('failed');
    expect(await session.again()).toEqual({ reason: 'done' });
    expect(kinds(session.lines()).filter((kind) => kind === 'result')).toHaveLength(1);
    expect(check(session.lines()).broken).toEqual([]);
  });

  it('a call that is in the file, though making sure of it failed: nothing of its step is run, and each is told as that', async () => {
    for (const which of ['c1.1', 'c1.2']) {
      const { session, model, disk, project } = setup([() => said('', [{ tool: 'shell', args: { command: 'touch one' } }, { tool: 'shell', args: { command: 'touch two' } }]), () => said('Went on.')]);
      disk.unsure = (fact) => fact.kind === 'call' && fact.id === which;
      expect(await session.send('go')).toEqual({ reason: 'failed', error: UNSURE });
      expect(check(session.lines()).broken).toEqual([]);
      const calls = session.lines().flatMap((line) => (line.kind === 'call' ? [line.id] : []));
      expect(calls).toEqual(['c1.1', 'c1.2']);
      expect(session.lines().flatMap((line) => (line.kind === 'result' ? [[line.call, line.ok, line.text]] : []))).toEqual(calls.map((call) => [call, false, `Not run: ${UNSURE}`]));
      expect([existsSync(join(project, 'one')), existsSync(join(project, 'two'))]).toEqual([false, false]);
      expect(session.unsaved()).toBeUndefined();
      expect(await session.again()).toEqual({ reason: 'done' });
      expect(model.requests.at(-1)!.messages.filter((message) => message.role === 'tool')).toHaveLength(calls.length);
    }
  });

  it('the end of a turn that is in the file, though making sure of it failed: it ended as it says there, once, and what was set for after it goes', async () => {
    const { session, disk, told } = setup([() => said('Done.'), () => said('Done too.')]);
    let once = true;
    disk.unsure = (fact) => fact.kind === 'turn-end' && once && !(once = false);
    const going = session.send('go');
    session.sayLater('and then this');
    expect(await going).toEqual({ reason: 'done' });
    await until(() => !session.running && session.later().length === 0);
    expect(words(session)).toEqual(['go', 'and then this']);
    expect(kinds(session.lines()).filter((kind) => kind.startsWith('turn-end'))).toEqual(['turn-end done', 'turn-end done']);
    expect(check(session.lines()).broken).toEqual([]);
    expect(told.filter((event) => event.kind === 'unsaved')).toEqual([]);
  });

  it('what only says what was done, in the file though making sure of it failed, is not told as refused nor written again', async () => {
    const { session, disk, project, told } = setup([() => said('', [{ tool: 'write', args: { path: 'a.txt', content: 'one' } }]), () => said('Done.')]);
    session.setMode('trust');
    await session.send('go');
    disk.unsure = (fact) => fact.kind !== 'command';
    session.setMode('ask');
    expect((await session.undo(0)).restored).toHaveLength(1);
    expect(existsSync(join(project, 'a.txt'))).toBe(false);
    session.runOwn('echo mine');
    await until(() => session.lines().at(-1)?.kind === 'command-end');
    disk.unsure = () => false;
    await session.close();
    expect(session.lines().filter((line) => line.kind === 'command-end')).toMatchObject([{ ok: true }]);
    expect(session.lines().filter((line) => line.kind === 'set' && line.to === 'ask')).toHaveLength(1);
    expect(session.lines().filter((line) => line.kind === 'undo')).toHaveLength(1);
    expect(told.filter((event) => event.kind === 'unsaved')).toEqual([]);
  });

  it('a command of the person\'s that is in the file, though making sure of it failed: not run, and the record has its end, now or with the next that can be written', async () => {
    for (const full of [false, true]) {
      const { session, disk, project } = setup([() => said('Done.')]);
      disk.unsure = (fact) => fact.kind === 'command';
      disk.full = (fact) => full && fact.kind === 'command-end';
      expect(() => session.runOwn('touch made')).toThrow(UNSURE);
      disk.full = disk.unsure = () => false;
      if (full) await session.send('go');
      expect(session.lines().filter((line) => line.kind === 'command' || line.kind === 'command-end')).toMatchObject([
        { kind: 'command', command: 'touch made' },
        { kind: 'command-end', ok: false, text: `(could not run: ${UNSURE})` },
      ]);
      expect(session.unsaved()).toBeUndefined();
      expect(check(session.lines()).broken).toEqual([]);
      expect(session.stopOwn('p1')).toBe(false);
      expect(existsSync(join(project, 'made'))).toBe(false);
    }
  });

  it('a call from the library that is in the file, though making sure of it failed: not made, and it has its result before the command it came from', async () => {
    const { session, disk } = setup([() => said('', [{ tool: 'shell', args: { command: 'sccode call jobs.list "{}" || echo refused' } }]), () => said('Done.')]);
    disk.unsure = (fact) => fact.kind === 'call' && fact.id === 'c1.1.1';
    expect(await session.send('go')).toEqual({ reason: 'done' });
    expect(session.lines().filter((line) => line.kind === 'result')).toMatchObject([
      { call: 'c1.1.1', ok: false, text: `Not run: ${UNSURE}` },
      { call: 'c1.1', ok: true, text: expect.stringContaining('refused') as unknown },
    ]);
    expect(check(session.lines()).broken).toEqual([]);
  });

  it('the decision on a call from the library, refused: it is not made, and told as that, not as a tool that failed', async () => {
    const { session, disk } = setup([() => said('', [{ tool: 'shell', args: { command: 'sleep 30', background: true } }]), () => said('', [{ tool: 'shell', args: { command: `sccode call jobs.stop '{"id":"c1.1"}' || echo refused` } }]), () => said('Done.')]);
    disk.full = (fact) => fact.kind === 'gate' && fact.call === 'c1.2.1';
    expect(await session.send('go')).toEqual({ reason: 'done' });
    expect(session.lines().find((line) => line.kind === 'result' && line.call === 'c1.2.1')).toMatchObject({ ok: false, text: `Not run: ${FULL}` });
    expect(session.jobs()).toBe(1);
    expect(check(session.lines()).broken).toEqual([]);
  });

  it('a command of the person\'s that ends while a turn is still missing its end there has one end, what it came to', async () => {
    const { session, disk, project } = setup([() => said('', [{ tool: 'read', args: { path: 'a.txt' } }])]);
    session.runOwn('until [ -f go ]; do sleep 0.05; done; echo made');
    let on = false;
    disk.full = (fact) => (on ||= fact.kind === 'result');
    expect(await session.send('go')).toEqual({ reason: 'failed', error: FULL });
    disk.full = () => false;
    writeFileSync(join(project, 'go'), '');
    await until(() => session.lines().some((line) => line.kind === 'command-end'), LONG_MS);
    expect(session.lines().filter((line) => line.kind === 'command-end')).toMatchObject([{ ok: true, text: expect.stringContaining('made') as unknown }]);
    expect(check(session.lines())).toEqual({ broken: [], unfinished: false });
  });

  it('what a command called from the library came to, once: the command has it, and the record both in their order', async () => {
    const { session, disk } = setup([() => said('', [{ tool: 'shell', args: { command: 'sccode call jobs.list "{}" && echo after' } }]), () => said('Done.')]);
    let full = true;
    disk.full = (fact) => fact.kind === 'result' && fact.call === 'c1.1.1' && full && !(full = false);
    expect(await session.send('go')).toEqual({ reason: 'done' });
    const results = session.lines().filter((line) => line.kind === 'result');
    expect(results).toMatchObject([{ call: 'c1.1.1', ok: true }, { call: 'c1.1', ok: true, text: expect.stringContaining('after') as unknown }]);
    expect(check(session.lines()).broken).toEqual([]);
  });

  it('other words sent when there is room again: the turn left open is closed first', async () => {
    const { session, disk } = setup([() => said('Half.'), () => said('Done.')]);
    disk.full = (fact) => (fact.kind === 'said' && fact.who === 'agent') || fact.kind === 'turn-end';
    await session.send('go');
    disk.full = () => false;
    expect(await session.send('and now?')).toEqual({ reason: 'done' });
    expect(kinds(session.lines()).filter((kind) => /^(?:turn|said)/.test(kind))).toEqual(['turn-start', 'said person', 'turn-end failed', 'turn-start', 'said person', 'said agent', 'turn-end done']);
    expect(session.unsaved()).toBeUndefined();
    expect(check(session.lines()).broken).toEqual([]);
  });

  it('something between the turns, and a second turn that breaks: a turn left open is closed before either', async () => {
    const { session, disk } = setup([() => said('Half.'), () => said('Half again.'), () => said('Done.')]);
    const full = (fact: Fact): boolean => (fact.kind === 'said' && fact.who === 'agent') || fact.kind === 'turn-end';
    disk.full = full;
    await session.send('go');
    // A setting holds from when it is made, and is written once it can be, as it was said last.
    session.setMode('trust');
    expect([session.mode(), kinds(session.lines()).includes('turn-end failed')]).toEqual(['trust', false]);
    disk.full = () => false;
    session.setMode('careful');
    expect(kinds(session.lines()).slice(-2)).toEqual(['turn-end failed', 'set']);
    expect(session.lines().at(-1)).toMatchObject({ to: 'careful' });
    expect(session.unsaved()).toBeUndefined();
    disk.full = full;
    await session.send('again');
    // Its own end is missing, whatever was closed before it.
    expect(session.unsaved()).toBe(FULL);
    disk.full = () => false;
    expect(await session.again()).toEqual({ reason: 'done' });
    expect(transcript(session.lines()).turns.map((turn) => turn.state)).toEqual(['failed', 'failed', 'done']);
    expect(check(session.lines()).broken).toEqual([]);
  });

  it('news that was to begin a turn is told with the next that does', async () => {
    // It ends only once the disk is full: one that ends within a second is still told of in the turn that began it.
    const { session, model, disk, project } = setup([() => said('', [{ tool: 'shell', args: { command: 'while [ ! -e go ]; do sleep 0.05; done; echo ready', background: true, wake: true } }]), () => said('Waiting.'), () => said('Seen.')]);
    session.setMode('trust');
    await session.send('go');
    disk.full = () => true;
    writeFileSync(join(project, 'go'), '');
    await until(() => session.unsaved() !== undefined && !session.running);
    disk.full = () => false;
    await session.send('well?');
    expect(JSON.stringify(model.requests.at(-1)!.messages).match(/Background job c1\.1 /g)).toHaveLength(1);
  });

  it('news that came while a turn ran, refused as it was handed over, is told once the turn is gone on from', async () => {
    const { session, model, disk } = setup([() => said('', [{ tool: 'shell', args: { command: 'echo ready', background: true } }]), async () => {
      await until(() => session.jobs() === 0);
      return said('', [{ tool: 'shell', args: { command: 'true' } }]);
    }, () => said('Seen.')]);
    let full = true;
    disk.full = (fact) => fact.kind === 'said' && fact.who === 'app' && full && !(full = false);
    expect(await session.send('go')).toEqual({ reason: 'failed', error: FULL });
    expect(await session.again()).toEqual({ reason: 'done' });
    expect(JSON.stringify(model.requests.at(-1)!.messages).match(/Background job c1\.1 /g)).toHaveLength(1);
    expect(check(session.lines()).broken).toEqual([]);
  });

  it('news that begins a turn, refused after its beginning or with it: gone on from, the model has it', async () => {
    for (const refused of ['said', 'turn-start']) {
      const { session, model, disk, project } = setup([() => said('', [{ tool: 'shell', args: { command: 'until [ -f go ]; do sleep 0.05; done; echo ready', background: true, wake: true } }]), () => said('Waiting.'), () => said('Seen.')]);
      session.setMode('trust');
      await session.send('go');
      let full = true;
      disk.full = (fact) => fact.kind === refused && full && !(full = false);
      writeFileSync(join(project, 'go'), '');
      await until(() => !full && !session.running, LONG_MS);
      expect(model.requests).toHaveLength(2);
      expect(await session.again()).toEqual({ reason: 'done' });
      expect(JSON.stringify(model.requests.at(-1)!.messages).match(/Background job c1\.1 /g)).toHaveLength(1);
    }
  });

  it('that the person stepped away, refused as it was told, is told with the next question', async () => {
    const { session, model, disk } = setup([() => (session.presence(true), said('', [{ tool: 'shell', args: { command: 'true' } }])), () => said('Done.')]);
    let full = true;
    disk.full = (fact) => fact.kind === 'said' && fact.who === 'app' && full && !(full = false);
    expect(await session.send('go')).toEqual({ reason: 'failed', error: FULL });
    expect(await session.again()).toEqual({ reason: 'done' });
    expect(JSON.stringify(model.requests.at(-1)!.messages)).toContain('The person has stepped away');
  });

  it('the words alone could not be written: the turn has its end in the record, with the reason, and the words wait', async () => {
    const { session, disk } = setup([() => said('Done.')]);
    disk.full = (fact) => fact.kind === 'said';
    expect(await session.send('a long letter')).toEqual({ reason: 'failed', error: FULL });
    expect(transcript(session.lines()).turns).toMatchObject([{ n: 1, state: 'failed', error: FULL }]);
    expect(session.unsaved()).toBeUndefined();
    expect(session.later().map((one) => one.text)).toEqual(['a long letter']);
    disk.full = () => false;
    // Asked again, it is those words that are said: without them there is nothing to ask.
    expect(await session.again()).toEqual({ reason: 'done' });
    expect(words(session)).toEqual(['a long letter']);
    expect(session.later()).toEqual([]);
  });

  it('a picture without words, said while the words before it go in: it stays in the file until the record has it, and comes back when that is refused', async () => {
    const { session, disk } = setup([() => said('Looked.'), () => said('Done.')]);
    const picture: Part[] = [{ type: 'image', path: 'files/a.png', mime: 'image/png' }];
    const kept = (): string => (existsSync(join(session.folder.dir, 'later.json')) ? readFileSync(join(session.folder.dir, 'later.json'), 'utf8') : '');
    disk.full = (fact) => fact.kind === 'said' && fact.who === 'person' && fact.text !== 'look at this';
    // The file as the words before it are in the record.
    let then: string | undefined;
    session.on((event) => {
      if (event.kind === 'fact' && event.line.kind === 'said' && event.line.text === 'look at this') then = kept();
    });
    const going = session.send('look at this');
    void session.send('', picture);
    expect(await going).toEqual({ reason: 'failed', error: FULL });
    expect(then).toContain('files/a.png');
    expect(session.later().map((one) => one.parts)).toEqual([picture]);
  });

  it('pictures, with words and without, that begin a turn, go into one or follow it: none waits once the record has them', async () => {
    const picture = (name: string): Part[] => [{ type: 'image', path: `files/${name}.png`, mime: 'image/png' }];
    const { session } = setup([() => said('', [{ tool: 'shell', args: { command: 'sleep 0.2' } }]), () => said('Seen.'), () => said('Seen too.')]);
    const going = session.send('this one', picture('a'));
    void session.send('', picture('b'));
    void session.send('and this', picture('b'));
    session.sayLater('', picture('c'));
    await going;
    await until(() => !session.running && session.later().length === 0);
    expect(session.lines().flatMap((line) => (line.kind === 'said' && line.who === 'person' ? (line.parts ?? []).filter((part) => part.type === 'image').map((part) => part.path) : []))).toEqual(['files/a.png', 'files/b.png', 'files/b.png', 'files/c.png']);
    expect(existsSync(join(session.folder.dir, 'later.json'))).toBe(false);
  });

  it('a command of the person\'s that ended meanwhile: its result is kept, and written with the next that can be', async () => {
    const { session, disk } = setup([() => said('Done.')]);
    disk.full = (fact) => fact.kind === 'command-end';
    session.runOwn('echo made');
    await until(() => session.unsaved() !== undefined);
    expect(session.unsaved()).toBe(FULL);
    disk.full = () => false;
    await session.again();
    expect(session.unsaved()).toBeUndefined();
    expect(session.lines().at(-1)).toMatchObject({ kind: 'command-end', ok: true, text: expect.stringContaining('made') as unknown });
  });

  it('a command\'s end refused once while a turn runs: nothing is missing any more once that turn has ended, and it is told', async () => {
    let session: Session | undefined;
    const its = setup([async () => {
      await until(() => session!.unsaved() !== undefined);
      return said('Done.');
    }]);
    ({ session } = its);
    let full = true;
    its.disk.full = (fact) => fact.kind === 'command-end' && full && !(full = false);
    session.runOwn('sleep 0.3; echo made');
    expect(await session.send('go')).toEqual({ reason: 'done' });
    expect(session.unsaved()).toBeUndefined();
    expect(its.told.findLast((event) => event.kind === 'unsaved')).toEqual({ kind: 'unsaved' });
    // Before the turn is told to be over: what is shown at its end stands.
    expect(its.told.findLastIndex((event) => event.kind === 'unsaved')).toBeLessThan(its.told.findLastIndex((event) => event.kind === 'turn'));
    expect(session.lines().filter((line) => line.kind === 'command-end')).toMatchObject([{ ok: true, text: expect.stringContaining('made') as unknown }]);
    expect(check(session.lines()).broken).toEqual([]);
  });

  it('a setting refused while a turn runs holds and is written when it has ended, once, as it was said last', async () => {
    const its = setup([
      () => {
        its.disk.full = (fact) => fact.kind === 'set';
        its.session.setMode('trust');
        its.session.setBudget(500);
        expect(its.session.unsaved()).toBe(FULL);
        its.disk.full = () => false;
        its.session.setMode('read-only');
        return said('', [{ tool: 'write', args: { path: 'a.txt', content: 'one' } }]);
      },
      () => said('Done.'),
    ]);
    expect(await its.session.send('go')).toEqual({ reason: 'done' });
    expect(existsSync(join(its.project, 'a.txt'))).toBe(false);
    expect(its.session.lines().flatMap((line) => (line.kind === 'set' ? [`${line.what} ${line.what === 'budget' ? '' : String(line.to)}`] : line.kind === 'turn-end' ? ['turn-end'] : []))).toEqual(['permission read-only', 'turn-end', 'budget ']);
    expect(its.session.unsaved()).toBeUndefined();
  });

  it('a model that waited and was refused is not written after the one taken since', async () => {
    const small = { ask: () => Promise.reject(new Error('it is not asked')) };
    for (const refused of [['model-next'], ['model-next', 'model']]) {
      const its = setup(
        [
          () => ({ ...said('Read.'), cost: { in: 50_000, out: 1 } }),
          () => {
            its.disk.full = (fact) => fact.kind === 'set' && refused.includes(fact.what);
            void its.session.changeModel(small, 'small (s)', 32_000);
            its.session.changeModel(its.model, 'other (o)', 200_000);
            its.disk.full = () => false;
            return said('Done.');
          },
        ],
        { modelName: 'main (m)', window: 200_000 },
      );
      await its.session.send('Read it.');
      await its.session.send('Go on.');
      expect(its.session.lines().flatMap((line) => (line.kind === 'set' ? [`${line.what} ${String(line.to)}`] : []))).toEqual(['model main (m)', 'model other (o)']);
    }
  });

  it('what of others could not be written while a turn ran is not what the turn failed of: a goal is told that the model failed', async () => {
    let session: Session | undefined;
    const steps: Step[] = [
      async () => {
        await until(() => session!.unsaved() !== undefined);
        return { failure: 'refused', message: 'no such model', cost: { in: 1, out: 0 } } as Failure;
      },
    ];
    const its = setup(steps);
    ({ session } = its);
    its.disk.full = (fact) => fact.kind === 'command-end';
    session.runOwn('sleep 0.3; echo made');
    session.setGoal('ship it', { turns: 5 });
    await until(() => !session!.running && session!.goal()?.state === 'paused');
    expect(transcript(session.lines()).turns.at(-1)).toMatchObject({ state: 'failed', error: 'no such model' });
    expect(session.goal()).toMatchObject({ state: 'paused', why: 'the last turn failed: no such model' });
    // What is missing is the command's end alone, and still told.
    expect(session.unsaved()).toBe(FULL);
    its.disk.full = () => false;
    await session.again().catch(() => undefined);
    expect(session.unsaved()).toBeUndefined();
    expect(kinds(session.lines())).toContain('command-end');
  });

  it('a goal at work rests with the turn, and goes on after the next', async () => {
    const { session, disk } = setup([() => said('Step one.'), () => said('Step two.'), () => said('', [{ tool: 'shell', args: { command: 'true' } }])]);
    session.setGoal('ship it', { turns: 2 });
    await until(() => session.running);
    disk.full = () => true;
    await until(() => !session.running);
    expect(session.unsaved()).toBe(FULL);
    disk.full = () => false;
    expect((await session.again()).reason).toBe('done');
  });
});

describe('a goal set in a turn that breaks at its record', () => {
  /** A turn a goal is set in, whose answer and end the record does not take. */
  const broken = async (steps: Step[], held = false) => {
    let session!: Session;
    const its = setup([() => (session.setGoal('Second.', { turns: 1 }), held ? session.goalState('paused') : undefined, said('Yes.')), ...steps]);
    ({ session } = its);
    let on = false;
    its.disk.full = (fact) => (on ||= fact.kind === 'said' && fact.who === 'agent');
    expect(await session.send('Look around.')).toEqual({ reason: 'failed', error: FULL });
    return { ...its, session };
  };

  it('is paused and says why, and begins when the person has it go on', async () => {
    const { session, disk, told } = await broken([() => said('Tidied.')]);
    expect([session.goalNext(), session.running]).toEqual([undefined, false]);
    expect(told.findLast((event) => event.kind === 'goal-next')).toEqual({ kind: 'goal-next' });
    expect(session.goal()).toMatchObject({ text: 'Second.', state: 'paused', why: `the last turn failed: ${FULL}` });
    // Nowhere else until the record has it.
    const waits = join(session.folder.dir, 'next-goal.json');
    expect(JSON.parse(readFileSync(waits, 'utf8'))).toMatchObject({ goal: { text: 'Second.', state: 'paused' }, by: 'person' });
    disk.full = () => false;
    session.goalState('active');
    await until(() => session.goal()?.state === 'out' && !session.running);
    expect(existsSync(waits)).toBe(false);
    expect(session.goalUse()).toMatchObject({ turns: 1 });
    expect(check(session.lines())).toEqual({ broken: [], unfinished: false });
  });

  it('paused by the person before that, it is paused by them', async () => {
    const { session } = await broken([], true);
    expect(session.goal()).toMatchObject({ text: 'Second.', state: 'paused' });
    expect(session.goal()).not.toHaveProperty('why');
  });

  it('does not take the place of another set after it', async () => {
    const { session, disk } = await broken([() => said('One.'), () => said('Two.')]);
    disk.full = () => false;
    session.setGoal('Third.', { turns: 2 });
    await until(() => session.goal()?.state === 'out' && !session.running);
    expect(session.goal()).toMatchObject({ text: 'Third.' });
    expect(session.goalUse()).toMatchObject({ turns: 2 });
  });

  it('what the model said of the goal before it, in the turn that broke, is not said of it', async () => {
    let session!: Session;
    const its = setup([
      () => said('', [{ tool: 'shell', args: { command: `sccode call goal.done '${JSON.stringify({ summary: 'The first is done.' })}'` } }]),
      () => (session.setGoal('Second.', { turns: 2 }), said('Done.')),
      () => said('One.'),
      () => said('Two.'),
    ]);
    ({ session } = its);
    let on = false;
    its.disk.full = (fact) => (on ||= fact.kind === 'said' && session.goalNext() !== undefined);
    session.setGoal('First.', { turns: 5 });
    await until(() => session.unsaved() !== undefined && !session.running);
    expect(session.goal()).toMatchObject({ text: 'Second.', state: 'paused' });
    its.disk.full = () => false;
    session.setGoal('Third.', { turns: 2 });
    await until(() => session.goal()?.state !== 'active' && !session.running);
    expect(session.goal()).toMatchObject({ text: 'Third.', state: 'out' });
  });
});

describe('what a face is told of it', () => {
  /** A host with a scripted model, and its answers to what a face asks. `shut`: a session's folder is not there to be written, as on a drive that is gone. */
  async function hosted(answer: (request: Request) => Answer | Promise<Answer>) {
    const root = mkdtempSync(join(tmpdir(), 'sccode-unsaved-'));
    made.push(root);
    const project = join(root, 'project');
    mkdirSync(project);
    const notices: Notice[] = [];
    const host = openHost({ home: join(root, '.sccode'), confinement: notShutIn, connect: () => ({ model: { ask: async (request) => answer(request) } }), shell: posixShell, env: process.env, timeZone: 'UTC' }, (notice) => void notices.push(notice));
    hosts.push(host);
    let id = 0;
    const ask = async <T extends Response>(request: Record<string, unknown>): Promise<T> => (await host.handle({ id: (id += 1), ...request } as Asks)) as T;
    await ask({ kind: 'save-settings', models: { default: 'main', models: { main: { protocol: 'anthropic', model: 'm' } } } });
    const { session } = await ask<Extract<Response, { lines: unknown }>>({ kind: 'open', project });
    const home = openHome(join(root, '.sccode'), '');
    const shut = (one: string, now: boolean): void => {
      const { lock } = sessionFolder(home, one);
      renameSync(now ? lock : `${lock}.away`, now ? `${lock}.away` : lock);
    };
    const over = (one: string): number => notices.filter((notice) => notice.notice === 'turn' && notice.session === one && !notice.running).length;
    const later = (one: string): string[] => notices.flatMap((notice) => (notice.notice === 'later' && notice.session === one ? [notice.later.map(({ text }) => text)] : [])).at(-1) ?? [];
    return { ask, home, session, notices, shut, over, later };
  }

  it('why, as it happens and to a face that comes later; the words wait; asked again they go, and it is told that nothing is missing', async () => {
    const { ask, session, notices, shut, over, later } = await hosted(() => said('Done.'));
    shut(session, true);
    expect(await ask({ kind: 'send', session, text: 'look into it' })).toMatchObject({ ok: true });
    await until(() => over(session) >= 1);
    const why = expect.stringMatching(/^the record could not be written \(ENOENT: .+writer\.lock is not there\)$/) as unknown;
    expect(notices).toContainEqual({ notice: 'unsaved', session, why });
    expect(later(session)).toEqual(['look into it']);
    expect(await ask({ kind: 'open', session })).toMatchObject({ unsaved: why, running: false });
    shut(session, false);
    expect(await ask({ kind: 'retry-turn', session })).toMatchObject({ done: true });
    await until(() => over(session) >= 2);
    expect(notices.findLast((notice) => notice.notice === 'unsaved')).toEqual({ notice: 'unsaved', session });
    expect(later(session)).toEqual([]);
    const now = await ask<Extract<Response, { lines: unknown }>>({ kind: 'open', session });
    expect(now.unsaved).toBeUndefined();
    expect(transcript(now.lines).turns).toMatchObject([{ n: 1, state: 'done' }]);
    // A command of the person's: not begun, it says why; over meanwhile, only its end is missing, and no turn begins for it.
    shut(session, true);
    expect(await ask({ kind: 'run-command', session, command: 'true' })).toMatchObject({ ok: false, error: why });
    shut(session, false);
    await ask({ kind: 'run-command', session, command: 'sleep 0.3' });
    shut(session, true);
    await until(() => notices.at(-1)?.notice === 'unsaved');
    shut(session, false);
    expect(await ask({ kind: 'retry-turn', session })).toMatchObject({ done: true });
    expect(notices.findLast((notice) => notice.notice === 'unsaved')).toEqual({ notice: 'unsaved', session });
    expect(over(session)).toBe(2);
  });

  it('a member\'s: the lead is told why, and what the person said to it waits in its own session', async () => {
    let let_go: (() => void) | undefined;
    const { ask, home, session, shut, over, later } = await hosted((request) => {
      const first = request.messages[0]!;
      if (first.role === 'user' && first.who === 'lead') return let_go === undefined ? new Promise((done) => (let_go = () => done(said('Looked.')))) : said('Looked again.');
      return request.messages.length > 2 ? said('Ok.') : said('', [{ tool: 'member', args: { name: 'api', task: 'Look around.', wait: false } }]);
    });
    await ask({ kind: 'mode', session, mode: 'trust' });
    await ask({ kind: 'send', session, text: 'Give it out.' });
    await until(() => let_go !== undefined && over(session) === 1);
    const { members } = await ask<Extract<Response, { members: unknown }>>({ kind: 'members', session });
    const member = members[0]!.session;
    await ask({ kind: 'open', session: member });
    await ask({ kind: 'send', session: member, text: 'And the tests.' });
    shut(member, true);
    let_go!();
    await until(() => over(member) >= 1);
    expect(later(member)).toEqual(['And the tests.']);
    expect(await ask({ kind: 'later', session: member })).toMatchObject({ later: [{ text: 'And the tests.' }] });
    // Also a face that comes to it only now, as its lead's window does.
    expect(await ask({ kind: 'open', session: member })).toMatchObject({ running: false, unsaved: expect.stringContaining('the record could not be written') as unknown });
    await until(() => readRecord(sessionFolder(home, session)).lines.some((line) => line.kind === 'said' && line.who === 'app' && /api.+failed/s.test(line.text ?? '')));
    shut(member, false);
    await ask({ kind: 'later', session: member, say: 1 });
    await until(() => over(member) >= 2);
    expect(readRecord(sessionFolder(home, member)).lines).toContainEqual(expect.objectContaining({ kind: 'said', who: 'person', text: 'And the tests.' }));
  });
});

describe('a side question whose record cannot be written', () => {
  /** One beside a session that has answered, or whose call still runs; its answers are these. */
  async function aside(answers: Answer[], also: (event: SideEvent) => void = () => {}) {
    const { session } = setup([() => said('Main.')]);
    await session.send('Do it.');
    const disk: Disk = { full: () => false, unsure: () => false };
    const heard: SideEvent[] = [];
    const requests: Request[] = [];
    const ground = session.aside();
    const side = openSide({ ...ground, model: { ask: async (request) => (requests.push(request), answers.shift() ?? said('More.')) } }, (event) => (heard.push(event), also(event)), undefined, on(disk));
    const told = (): number[] => heard.flatMap((event) => (event.kind === 'line' ? [event.line.line] : []));
    return { side, disk, heard, told, requests, home: ground.home };
  }
  const READS = [{ tool: 'read', args: { path: 'a.txt' } }, { tool: 'read', args: { path: 'b.txt' } }];

  it('a line that is in the file, though making sure of it failed, is shown like the others; its call has a result', async () => {
    const { side, disk, told } = await aside([said('', READS)]);
    disk.unsure = (fact) => fact.kind === 'call';
    expect(await side.ask('Why?')).toEqual({ reason: 'failed', error: UNSURE });
    expect(side.lines().filter((line) => line.kind === 'call')).toHaveLength(1);
    expect(told()).toEqual(side.lines().flatMap((line) => (line.kind === 'session' || line.kind === 'set' ? [] : [line.line])));
    expect(check(side.lines()).broken).toEqual([]);
    await side.close();
  });

  it('what a call came to, refused once, is kept and written before what follows it', async () => {
    const { side, disk, requests } = await aside([said('', READS)]);
    let full = true;
    disk.full = (fact) => fact.kind === 'result' && full && !(full = false);
    expect(await side.ask('Why?')).toEqual({ reason: 'failed', error: FULL });
    expect(side.lines().filter((line) => line.kind === 'result')).toHaveLength(2);
    expect(await side.ask('And then?')).toEqual({ reason: 'done' });
    expect(check(side.lines()).broken).toEqual([]);
    expect(requests.at(-1)!.messages.filter((message) => message.role === 'tool')).toHaveLength(2);
    await side.close();
  });

  /** What the person said that its record has, and the program. */
  const spoken = (lines: readonly Line[]): string[] => lines.flatMap((line) => (line.kind === 'said' && line.who !== 'agent' ? [`${line.who}: ${line.text ?? ''}`] : []));
  const broke = (heard: readonly SideEvent[]): string[] => heard.flatMap((event) => (event.kind === 'broke' ? [event.why] : []));

  it('one that cannot begin is tried once, and waits: it goes with the next, or is what is asked again', async () => {
    for (const refused of ['turn-start', 'said']) {
      for (const next of ['And then?', 'Why?']) {
        const { side, disk, heard, requests } = await aside([]);
        let tried = 0;
        // Were it asked again and again by itself, it would go on for good: the disk takes it after a while.
        disk.full = (fact) => fact.kind === refused && (tried += 1) < 30;
        expect(await side.ask('Why?')).toEqual({ reason: 'failed', error: FULL });
        await until(() => !side.running);
        expect(tried).toBe(1);
        expect(requests).toHaveLength(0);
        expect(broke(heard)).toEqual([FULL]);
        disk.full = () => false;
        expect(await side.ask(next)).toEqual({ reason: 'done' });
        expect(spoken(side.lines())).toEqual([`person: ${next === 'Why?' ? 'Why?' : 'Why?\n\nAnd then?'}`, `app: ${ASIDE}`]);
        expect(check(side.lines()).broken).toEqual([]);
        await side.close();
      }
    }
  });

  it('words that came while it answered, not in its record as it broke, go with the next question, in their order', async () => {
    const { side, disk, heard } = await aside([said('', READS)]);
    disk.full = (fact) => fact.kind === 'said' && fact.text === 'More to it.';
    const going = side.ask('Why?');
    void side.ask('More to it.');
    void side.ask('And more.');
    expect(await going).toEqual({ reason: 'failed', error: FULL });
    expect(broke(heard)).toEqual([FULL]);
    disk.full = () => false;
    expect(await side.ask('And then?')).toEqual({ reason: 'done' });
    expect(spoken(side.lines()).filter((one) => one.startsWith('person'))).toEqual(['person: Why?', 'person: More to it.\n\nAnd more.\n\nAnd then?']);
    await side.close();
  });

  it('words that came as the answer ended, refused as they were to be the next question, wait as well', async () => {
    let begun = 0;
    // Said as the end is written: no step hears them.
    const { side, disk, heard } = await aside([said('Because.')], (event) => {
      if (event.kind === 'line' && event.line.kind === 'turn-end' && begun === 1) void side.ask('Late words.');
    });
    disk.full = (fact) => fact.kind === 'turn-start' && (begun += 1) === 2;
    expect(await side.ask('Why?')).toEqual({ reason: 'done' });
    await until(() => !side.running && begun === 2);
    expect(broke(heard)).toEqual([FULL]);
    expect(await side.ask('And then?')).toEqual({ reason: 'done' });
    expect(spoken(side.lines()).filter((one) => one.startsWith('person'))).toEqual(['person: Why?', 'person: Late words.\n\nAnd then?']);
    await side.close();
  });

  it('refused once and whole again as it ended, it failed for that and nothing more is told', async () => {
    const { side, disk, heard } = await aside([said('', READS)]);
    let full = true;
    disk.full = (fact) => fact.kind === 'result' && full && !(full = false);
    expect(await side.ask('Why?')).toEqual({ reason: 'failed', error: FULL });
    expect(check(side.lines())).toEqual({ broken: [], unfinished: false });
    expect(side.lines().at(-1)).toMatchObject({ kind: 'turn-end', reason: 'failed', error: FULL });
    expect(broke(heard)).toEqual([]);
    await side.close();
  });

  it('closed as its answer ends, with words that came just then: nothing more is asked', async () => {
    let closing: Promise<void> | undefined;
    const { side, requests, heard } = await aside([said('Because.')], (event) => {
      if (event.kind !== 'line' || event.line.kind !== 'turn-end' || closing !== undefined) return;
      void side.ask('More to it.');
      closing = side.close();
    });
    expect(await side.ask('Why?')).toEqual({ reason: 'done' });
    await closing;
    await until(() => !side.running);
    expect(requests).toHaveLength(1);
    expect(side.lines().filter((line) => line.kind === 'turn-start')).toHaveLength(1);
    expect(broke(heard)).toEqual([]);
    expect(check(side.lines())).toEqual({ broken: [], unfinished: false });
  });

  it('kept as a session while words of it wait, those wait in the session', async () => {
    const { side, disk, home } = await aside([said('Because.')]);
    await side.ask('Why?');
    disk.full = (fact) => fact.kind === 'turn-start';
    await side.ask('And then?');
    disk.full = () => false;
    const id = side.keep();
    expect(openLater(join(sessionFolder(home, id).dir, 'later.json'), () => {}).list().map((one) => one.text)).toEqual(['And then?']);
    await side.close();
  });

  it('what still ran in the conversation, and what the model is shown first, are told with the next question where they were refused', async () => {
    const { session } = setup([]);
    const disk: Disk = { full: (fact) => fact.kind === 'result', unsure: () => false };
    const requests: Request[] = [];
    // As beside a session that has asked nothing yet, with a call that still runs.
    const side = openSide({ ...session.aside(), pending: ['c0.1'], model: { ask: async (request) => (requests.push(request), said('Yes.')) } }, () => {}, undefined, on(disk));
    expect(await side.ask('Why?')).toEqual({ reason: 'failed', error: FULL });
    disk.full = () => false;
    expect(await side.ask('And then?')).toEqual({ reason: 'done' });
    expect(side.lines().filter((line) => line.kind === 'result')).toMatchObject([{ call: 'c0.1', text: STILL_RUNNING }]);
    expect(side.lines().filter((line) => line.kind === 'shown')).toHaveLength(1);
    expect(requests[0]!.system).not.toBe('');
    await side.close();
  });

  it('what the conversation did meanwhile, refused, is told with the next question; in the file with nothing sure of it, it is told once', async () => {
    for (const how of ['full', 'unsure'] as const) {
      const { session } = setup([() => said('Main.'), () => said('More.')]);
      await session.send('Do it.');
      const disk: Disk = { full: () => false, unsure: () => false };
      const requests: Request[] = [];
      const beside = (): AsideGround => ({ ...session.aside(), model: { ask: async (request) => (requests.push(request), said('Yes.')) } });
      const side = openSide(beside(), () => {}, undefined, on(disk), undefined, beside);
      expect(await side.ask('Why?')).toEqual({ reason: 'done' });
      await session.send('Do more.');
      disk[how] = (fact) => fact.kind === 'said' && fact.meanwhile !== undefined;
      expect(await side.ask('And then?')).toEqual({ reason: 'failed', error: how === 'full' ? FULL : UNSURE });
      expect(requests).toHaveLength(1);
      disk[how] = () => false;
      expect(await side.ask('And now?')).toEqual({ reason: 'done' });
      const its = requests[1]!.messages.slice(requests[0]!.messages.length + 1).map((message) => (message.role === 'user' ? `${message.who}: ${message.parts.map((part) => (part.type === 'text' ? part.text : '')).join('')}` : message.role));
      expect(its).toEqual([expect.stringMatching(/^app: What went on [\s\S]*\nThe person: Do more\.\nThe agent: More\.$/), 'person: And then?\n\nAnd now?']);
      expect(check(side.lines()).broken).toEqual([]);
      await side.close();
    }
  });

  it('closed with the disk not sure of any line: what was missing is in its record all the same', async () => {
    const { side, disk } = await aside([said('', READS)]);
    let on = false;
    disk.full = (fact) => (on ||= fact.kind === 'result');
    expect(await side.ask('Why?')).toEqual({ reason: 'failed', error: FULL });
    disk.full = () => false;
    disk.unsure = () => true;
    await side.close();
    expect(side.lines().filter((line) => line.kind === 'result' && line.lost !== true)).toHaveLength(2);
    expect(check(side.lines())).toEqual({ broken: [], unfinished: false });
  });

  it('a question it broke off in is closed before the next, or as it is closed itself', async () => {
    for (const next of ['ask', 'keep', 'close'] as const) {
      const { side, disk, heard } = await aside([said('', READS)]);
      let on = false;
      disk.full = (fact) => (on ||= fact.kind === 'gate');
      expect(await side.ask('Why?')).toEqual({ reason: 'failed', error: FULL });
      expect(check(side.lines()).unfinished).toBe(true);
      expect(heard.at(-1)).toEqual({ kind: 'broke', why: FULL });
      disk.full = () => false;
      if (next === 'ask') expect(await side.ask('And then?')).toEqual({ reason: 'done' });
      if (next === 'keep') side.keep();
      await side.close();
      expect(check(side.lines())).toEqual({ broken: [], unfinished: false });
      expect(side.lines().find((line) => line.kind === 'turn-end')).toMatchObject({ reason: 'failed', error: FULL });
    }
  });
});

/**
 * Each line of a turn in its place, refused or in the file with nothing sure of it, that one alone or all from there until
 * the turn is over: with room again and one more question, the record is whole and says of the turn what was told.
 */
describe.each([['refused', 'full'], ['in the file, though making sure of it failed', 'unsure']] as const)('whatever line is %s', (_, how) => {
  const READS = [{ tool: 'read', args: { path: 'a.txt' } }, { tool: 'read', args: { path: 'b.txt' } }];
  const answers = (): Answer[] => [said('First.', READS), said('Done.')];

  /** Every line in its place, until one is not reached; `turn` gives what is wrong. */
  async function each(turn: (disk: Disk) => Promise<string[]>): Promise<void> {
    const wrong: string[] = [];
    let reached = 0;
    for (const stays of [false, true]) {
      for (let place = 0; ; place += 1) {
        let count = -1;
        let hit: Fact | undefined;
        const disk: Disk = { full: () => false, unsure: () => false };
        disk[how] = (fact) => {
          // The first of a record says what it is: without them none is opened.
          if (fact.kind === 'session' || fact.kind === 'set') return false;
          count += 1;
          if (count !== place && !(stays && hit !== undefined)) return false;
          hit ??= fact;
          return true;
        };
        const found = await turn(disk);
        if (hit === undefined) break;
        reached += 1;
        wrong.push(...found.map((one) => `${hit!.kind} (${String(place)}${stays ? ' on' : ''}): ${one}`));
      }
    }
    expect(wrong).toEqual([]);
    expect(reached).toBeGreaterThan(20);
  }
  /** `told`: how each turn it has ended, as it was told. */
  const wrongIn = (lines: readonly Line[], told: readonly string[]): string[] => {
    const { broken, unfinished } = check(lines);
    const ends = lines.flatMap((line) => (line.kind === 'turn-end' ? [line.reason] : []));
    return [...broken, ...(unfinished ? ['a turn has no end'] : []), ...(ends.join() === told.join() ? [] : [`told ${told.join()}, the record has ${ends.join()}`])];
  };

  it('of a session', async () => {
    await each(async (disk) => {
      const steps = answers();
      const { session, model, told } = setup(Array.from({ length: 6 }, () => () => steps.shift() ?? said('More.')), { snapshots: false, io: on(disk) });
      await session.send('Look into it.');
      disk.full = disk.unsure = () => false;
      const began = session.lines().some((line) => line.kind === 'turn-start');
      await session.send('And then?');
      // Words the record had refused wait, and go after that one.
      await until(() => !session.running && session.later().length === 0);
      await session.close();
      const ended = told.flatMap((event) => (event.kind === 'turn' && event.end !== undefined ? [event.end.reason] : [])).slice(began ? 0 : 1);
      const open = model.requests.at(-1)!.messages.reduce((calls, message) => calls + (message.role === 'assistant' ? message.calls.length : message.role === 'tool' ? -1 : 0), 0);
      return [...wrongIn(session.lines(), ended), ...(open === 0 ? [] : ['a call was given to the model without its result'])];
    });
  }, 4 * LONG_MS);

  it('of a side question', async () => {
    const { session } = setup([() => said('Main.')]);
    await session.send('Do it.');
    await each(async (disk) => {
      const steps = answers();
      const heard: SideEvent[] = [];
      const side = openSide({ ...session.aside(), model: { ask: async () => steps.shift() ?? said('More.') } }, (event) => heard.push(event), undefined, on(disk));
      const end = await side.ask('Why?');
      disk.full = disk.unsure = () => false;
      const began = side.lines().some((line) => line.kind === 'turn-start');
      const next = await side.ask('And then?');
      await side.close();
      const unheard = side.lines().filter((line) => line.kind !== 'session' && line.kind !== 'set' && !heard.some((event) => event.kind === 'line' && event.line.line === line.line));
      return [...wrongIn(side.lines(), [...(began ? [end.reason] : []), next.reason]), ...unheard.map((line) => `${line.kind} was not shown`)];
    });
  }, 4 * LONG_MS);
});

/** Lines taken, refused and unsure in any order, in a turn, with a command of the person's beside it or not; then the disk is seen to. */
describe('lines refused and unsure, mixed', () => {
  const READS = [{ tool: 'read', args: { path: 'a.txt' } }, { tool: 'read', args: { path: 'b.txt' } }];
  /** A disk is well for some lines, then in one state after another. */
  const verdicts = fc
    .tuple(fc.nat(9), fc.array(fc.tuple(fc.constantFrom('refused', 'unsure', 'in'), fc.integer({ min: 1, max: 5 })), { minLength: 1, maxLength: 3 }))
    .map(([well, states]) => [['in', well] as const, ...states].flatMap(([state, length]) => Array.from({ length }, () => state)));
  const endings = fc.constantFrom('closed', 'closed unsure', 'asked on');
  /** The disk does this with one line after another, and stays as it was with the last until it is seen to. */
  const mixed = (order: readonly string[]): Disk => {
    let count = -1;
    const next = (fact: Fact): string | undefined => (fact.kind === 'session' || fact.kind === 'set' ? undefined : order[Math.min((count += 1), order.length - 1)]);
    const verdicts = new Map<string, string | undefined>();
    return {
      full(fact) {
        const its = next(fact);
        verdicts.set(JSON.stringify(fact), its);
        return its === 'refused';
      },
      unsure: (fact) => verdicts.get(JSON.stringify(fact)) === 'unsure',
    };
  };
  const calm = (disk: Disk, unsure: boolean): void => void Object.assign(disk, { full: () => false, unsure: () => unsure });
  /** What is wrong: the record is whole, and knows what became of all that was done. */
  const wrong = (lines: readonly Line[]): string[] => {
    const { broken, unfinished } = check(lines);
    const unknown = lines.filter((line) => (line.kind === 'result' && line.text?.startsWith('No result') === true) || (line.kind === 'command-end' && line.lost === true));
    return [...broken, ...(unfinished ? ['a turn has no end'] : []), ...unknown.map((line) => `${line.kind} ${String(line.line)}: what it came to is not there`)];
  };
  const times = (all: readonly string[], one: string): number => all.join('\n').split(one).length - 1;

  it('in a session', async () => {
    await fc.assert(
      fc.asyncProperty(verdicts, endings, fc.boolean(), async (order, ending, beside) => {
        const disk = mixed(order);
        const steps = [said('First.', READS)];
        const { session, project } = setup(Array.from({ length: 6 }, () => () => steps.shift() ?? said('Done.')), { snapshots: false, io: on(disk) });
        try {
          if (beside) session.runOwn('until [ -f go ]; do sleep 0.02; done; echo mine');
        } catch {
          // Refused, or unsure: not run.
        }
        await session.send('Look into it.');
        calm(disk, ending === 'closed unsure');
        writeFileSync(join(project, 'go'), '');
        // One that was not run, its end refused as well, has that end with the next line, or as the session closes.
        await until(() => session.lines().every((line) => line.kind !== 'command' || session.ownPrinted(line.id) === undefined));
        if (ending === 'asked on') await session.send('And then?');
        await until(() => !session.running);
        await session.close();
        expect(wrong(readRecord(session.folder).lines)).toEqual([]);
        expect(times([...words(session), ...session.later().map((one) => one.text)], 'Look into it.')).toBe(1);
      }),
      { numRuns: 25, examples: (['closed', 'closed unsure', 'asked on'] as const).map((ending) => [['unsure', 'refused'], ending, true]) },
    );
  }, 4 * LONG_MS);

  it('in a side question', async () => {
    const { session } = setup([() => said('Main.')]);
    await session.send('Do it.');
    await fc.assert(
      fc.asyncProperty(verdicts, endings, async (order, ending) => {
        const disk = mixed(order);
        const steps = [said('First.', READS)];
        let late = false;
        const side = openSide({ ...session.aside(), model: { ask: async () => steps.shift() ?? said('Done.') } }, (event) => {
          // Said as the first answer ends: no step hears it.
          if (event.kind !== 'line' || event.line.kind !== 'turn-end' || late) return;
          late = true;
          if (side.running) void side.ask('Late words.');
          else late = false;
        }, undefined, on(disk));
        const going = side.ask('Why?');
        void side.ask('More to it.');
        await going;
        await until(() => !side.running);
        calm(disk, ending === 'closed unsure');
        if (ending === 'asked on') await side.ask('And then?');
        await side.close();
        expect(wrong(side.lines())).toEqual([]);
        if (ending === 'asked on') expect(['Why?', 'More to it.', 'And then?', ...(late ? ['Late words.'] : [])].filter((one) => times(words(side), one) !== 1)).toEqual([]);
      }),
      { numRuns: 200 },
    );
  }, 4 * LONG_MS);
});
