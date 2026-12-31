/** The skills from code: every one with why it is not used, the versions of the home's own, and one put back. */

import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterAll, describe, expect, it, vi } from 'vitest';

import { growthNow, keepGrowth, openHistory, openHome, setSkill } from '@sccode/home/store';
import { lockOf, placesFor, type Asking, type Confinement, type Mode } from '@sccode/hands';
import type { Answer, Hand, HandResult } from '@sccode/kernel';

import { atLeast } from '../limits.ts';
import { writtenIn } from './aside.ts';
import { openSession } from './session.ts';
import { openSkillBook } from './skillbook.ts';
import { skillHands } from './skillhands.ts';
import { posixShell } from './testing.ts';

vi.setConfig({ testTimeout: atLeast(30_000) });
const notShutIn: Confinement = { kind: 'none', working: false, why: 'test', wrap: (argv) => [...argv] };
const made: string[] = [];
afterAll(() => {
  for (const dir of made) rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
});

function setup(answer: boolean | 'nobody' = true, mode: Mode = 'ask') {
  const root = realpathSync.native(mkdtempSync(join(tmpdir(), 'sccode-skillhands-')));
  made.push(root);
  const [project, user] = [join(root, 'shop'), join(root, 'person')];
  mkdirSync(join(project, '.git'), { recursive: true });
  mkdirSync(user);
  const home = openHome(join(root, '.sccode'), '');
  const env = { ...process.env, HOME: user, USERPROFILE: user };
  const history = openHistory(home, async () => env);
  const book = openSkillBook({ home, history, user, confined: false });
  const asked: Asking[] = [];
  const lock = lockOf({ places: placesFor({ project, home: home.root }), confinement: notShutIn, mode: () => mode, ask: async (question) => (asked.push(question), answer === 'nobody' ? undefined : answer) });
  const hands = skillHands({ home, book, project, session: 's-now', lock, history, now: () => new Date() });
  const call = async (name: string, args: object = {}): Promise<HandResult & { readonly text: string }> => {
    const hand: Hand = hands.find((one) => one.name === `skill.${name}`)!;
    return (await hand.run(args, { signal: new AbortController().signal, call: 'c3.1.1', gate: () => undefined, live: () => undefined })) as HandResult & { readonly text: string };
  };
  const write = (folder: string, text: string): string => (mkdirSync(folder, { recursive: true }), writeFileSync(join(folder, 'SKILL.md'), text), join(folder, 'SKILL.md'));
  const skill = (name: string, steps = 'Steps.'): string => `---\nname: ${name}\ndescription: What ${name} does.\n---\n\n${steps}\n`;
  return { root, project, user, home, env, history, book, asked, call, write, skill };
}

describe('seen', () => {
  it('one of the home’s for a single project: used there, listed everywhere with the project it is for', async () => {
    const { call, book, home, root, project, write } = setup();
    const its = (name: string, folder: string): string => write(join(home.skills, name), `---\nname: ${name}\ndescription: What ${name} does.\nproject: ${folder}\n---\n`);
    const [here, there] = [its('here', project), its('there', join(root, 'api'))];
    expect((await call('list')).text).toContain(`- here: in use, in this project alone. ${here}`);
    expect((await call('list')).text).toContain(`- there: not used here: it is for the project ${join(root, 'api')} alone. ${there}`);
    const seen = async (from?: string) => (await book.list(from)).skillList.map(({ name, project: of, elsewhere }) => [name, of, elsewhere]);
    expect(await seen(project)).toEqual([['here', project, undefined], ['there', join(root, 'api'), true]]);
    // The window with no project open has both, by the project each is for.
    expect(await seen()).toEqual([['here', project, true], ['there', join(root, 'api'), true]]);
  });

  it('one written once a page was asked for: not said to be in use before the person\'s yes', async () => {
    const { call, book, home, project, write, skill } = setup();
    const path = write(join(home.skills, 'notes'), skill('notes'));
    const held = (more: object = {}): void => keepGrowth(home, { kind: 'held', at: '2026-12-28T10:00:00.000Z', session: 's-learns', skill: 'notes', ...more });
    held();
    const waits = `notes: written once a page was asked for: not in use before the person's yes. ${path}`;
    expect((await call('list')).text).toContain(`- ${waits}`);
    expect((await call('list', { name: 'notes' })).text.split('\n')[0]).toBe(waits);
    expect((await book.list(project)).skillList).toMatchObject([{ name: 'notes', held: true }]);
    held({ over: true });
    expect((await call('list')).text).toContain(`- notes: in use. ${path}`);
    expect((await book.list(project)).skillList[0]).not.toHaveProperty('held');
  });

  it('every one there is, each with why it is not used, and those that were removed', async () => {
    const { call, home, project, user, history, write, skill } = setup();
    expect((await call('list')).text).toBe('No skills.');
    const own = (name: string): string => join(home.skills, name);
    for (const name of ['good', 'off', 'harmful', 'gone', 'empty']) write(own(name), skill(name));
    write(join(project, '.claude', 'skills', 'review'), skill('review'));
    write(join(user, '.agents', 'skills', 'review'), skill('review'));
    await history.keep(writtenIn(1, 's-before'));
    setSkill(home, own('off'), { off: '2026-12-26T10:00:00.000Z' });
    const version = (await history.versions()).get('skills/harmful')![0]!.id;
    keepGrowth(home, { kind: 'aside', at: new Date().toISOString(), id: 'a-1', skill: 'harmful', used: { turns: 3, bad: 3 }, others: { turns: 9, bad: 1 }, against: [{ session: 's-before', turn: 1, why: ['broke'], said: 'no such file' }], why: 'broke', version } as never);
    write(own('empty'), '');
    rmSync(own('gone'), { recursive: true });
    const { ok, text } = await call('list');
    expect(ok).toBe(true);
    const line = (name: string): string => text.split('\n').find((one) => one.startsWith(`- ${name}: `)) ?? '';
    expect(line('good')).toBe(`- good: in use. ${join(own('good'), 'SKILL.md')}`);
    expect(line('off')).toContain('turned off by the person (2026-12-26 10:00 UTC)');
    expect(line('harmful')).toMatch(/set aside since .* UTC, having done harm; changed, it is in use again/);
    expect(line('empty')).toContain('cannot be used: it is empty');
    expect(text).toMatch(/- review: not used: \.claude\/skills\/review\/ has the same name\. /);
    expect(text).toMatch(/Removed, and can be put back with skill\.restore:\n- gone: .* UTC, version [0-9a-f]{12}$/);
    const harm = (await call('list', { name: 'harmful' })).text;
    expect(harm).toContain('What it did: its scripts did not work in 1 turns in a row (no such file).');
    expect(harm).toMatch(/Versions, the last first:\n- 1 \([0-9a-f]{12}\): .* UTC, by you; as it is now$/);
    expect((await call('list', { name: 'nothing' })).text).toBe('There is no skill called nothing. skill.list has all of them.');
  });
});

describe('put back', () => {
  it('as a version left it, by number or id; what it was meanwhile stays a version, also when it was changed only a moment ago', async () => {
    const { call, home, history, write, skill } = setup();
    const path = write(join(home.skills, 'tidy'), skill('tidy', 'First.'));
    await history.keep(writtenIn(1, 's-before'));
    write(join(home.skills, 'tidy'), skill('tidy', 'Second.'));
    await history.keep('changes found before turn 2 of session s-before');
    // Spoilt by hand or a script, and not kept yet: it is not what the last version is.
    writeFileSync(path, 'spoilt');
    expect((await call('restore', { name: 'tidy', version: '2' })).text).toMatch(/^tidy is as it was at .* UTC\.$/);
    expect(readFileSync(path, 'utf8')).toContain('Second.');
    const { text } = await call('list', { name: 'tidy' });
    expect(text.split('\n').filter((line) => /^- \d/.test(line)).map((line) => line.replace(/\([0-9a-f]+\): .* UTC/, '…'))).toEqual(['- 4 …, by you; as it is now', '- 3 …, by the person', '- 2 …, by the person; as it is now', '- 1 …, by you']);
    const first = /- 1 \(([0-9a-f]+)\)/.exec(text)![1]!;
    expect((await call('restore', { name: 'tidy', version: first })).ok).toBe(true);
    expect(readFileSync(path, 'utf8')).toContain('First.');
    expect((await call('restore', { name: 'tidy', version: '1' })).text).toBe('tidy is that version already.');
    for (const version of ['9', 'abcdef0', '0']) expect((await call('restore', { name: 'tidy', version })).text).toBe(`Not changed: tidy has no version ${version}. skill.list with its name has them.`);
  });

  it('what a turn wrote and then put an older one in place of is a version too, and can be had again', async () => {
    const { call, home, history, write, skill } = setup();
    const path = write(join(home.skills, 'tidy'), skill('tidy', 'First.'));
    await history.keep(writtenIn(1, 's-before'));
    write(join(home.skills, 'tidy'), skill('tidy', 'Second.'));
    await history.keep(writtenIn(1, 's-now'));
    expect((await call('restore', { name: 'tidy', version: '1' })).ok).toBe(true);
    expect(readFileSync(path, 'utf8')).toContain('First.');
    const { text } = await call('list', { name: 'tidy' });
    expect(text.split('\n').filter((line) => /^- \d/.test(line)).map((line) => line.replace(/ \(.*UTC, by you/, ''))).toEqual(['- 3; as it is now', '- 2', '- 1; as it is now']);
    expect((await call('restore', { name: 'tidy', version: '2' })).ok).toBe(true);
    expect(readFileSync(path, 'utf8')).toContain('Second.');
  });

  it('a version keeps its number, however many there are', async () => {
    const { call, home, history, write, skill } = setup();
    for (let at = 1; at <= 22; at += 1) {
      write(join(home.skills, 'tidy'), skill('tidy', `Take ${String(at)}.`));
      await history.keep(writtenIn(at, 's-before'));
    }
    const { text } = await call('list', { name: 'tidy' });
    expect(text.split('\n').filter((line) => /^- \d/.test(line)).map((line) => Number(/\d+/.exec(line)![0]))).toEqual(Array.from({ length: 20 }, (_, at) => 22 - at));
    // Changed since, and not kept yet: one more is there before the versions are read.
    const path = write(join(home.skills, 'tidy'), skill('tidy', 'Take 23.'));
    expect((await call('restore', { name: 'tidy', version: '10' })).ok).toBe(true);
    expect(readFileSync(path, 'utf8')).toContain('Take 10.');
  }, 30_000);

  it('one that was removed; one that was set aside is in use again at once', async () => {
    const { call, home, history, write, skill } = setup();
    const path = write(join(home.skills, 'tidy'), skill('tidy', 'First.'));
    await history.keep(writtenIn(1, 's-before'));
    rmSync(join(home.skills, 'tidy'), { recursive: true });
    const id = /- tidy: .* UTC, version ([0-9a-f]+)$/m.exec((await call('list')).text)![1]!;
    expect((await call('restore', { name: 'tidy', version: id })).ok).toBe(true);
    expect(readFileSync(path, 'utf8')).toContain('First.');
    write(join(home.skills, 'tidy'), skill('tidy', 'Harmful.'));
    await history.keep(writtenIn(2, 's-before'));
    const now = (await history.versions()).get('skills/tidy')![0]!.id;
    keepGrowth(home, { kind: 'aside', at: new Date().toISOString(), id: 'a-1', skill: 'tidy', used: { turns: 9, bad: 8 }, others: { turns: 9, bad: 1 }, against: [], version: now } as never);
    expect(growthNow(home).aside.has('tidy')).toBe(true);
    const before = /- (\d+) \([0-9a-f]+\): (?!.*as it is now)/.exec((await call('list', { name: 'tidy' })).text)![1]!;
    expect((await call('restore', { name: 'tidy', version: before })).ok).toBe(true);
    expect(readFileSync(path, 'utf8')).toContain('First.');
    expect(growthNow(home).aside.has('tidy')).toBe(false);
  });

  it('not one outside the home, not when only reading, not against the person\'s no', async () => {
    const outside = setup();
    outside.write(join(outside.project, '.claude', 'skills', 'review'), outside.skill('review'));
    expect((await outside.call('restore', { name: 'review', version: '1' })).text).toMatch(/^Not changed: .*review is outside sccode's home, and no versions are kept of it\.$/);
    for (const [answer, mode, says] of [[true, 'read-only', /^Not changed\. Read-only/], [false, 'careful', /^Not changed\. The person said no/]] as const) {
      const { call, home, history, write, skill } = setup(answer, mode);
      const path = write(join(home.skills, 'tidy'), skill('tidy', 'First.'));
      await history.keep(writtenIn(1, 's-before'));
      write(join(home.skills, 'tidy'), skill('tidy', 'Second.'));
      await history.keep(writtenIn(2, 's-before'));
      expect((await call('restore', { name: 'tidy', version: '1' })).text).toMatch(says);
      expect(readFileSync(path, 'utf8')).toContain('Second.');
    }
  });
});

describe('in a session', () => {
  it('one that was spoilt is seen with why and with its versions, put back, and told with the next request', async () => {
    const { home, project, user, history, book, env, write, skill } = setup();
    const path = write(join(home.skills, 'tidy'), skill('tidy', 'First.'));
    await history.keep(writtenIn(1, 's-before'));
    const code = (name: string, args: object = {}): string => `sccode call ${name} '${JSON.stringify(args)}'`;
    const steps = [`printf '' > '${path}'; ${code('skill.list')}`, `${code('skill.list', { name: 'tidy' })}; ${code('skill.restore', { name: 'tidy', version: '1' })}`];
    const systems: string[] = [];
    let at = 0;
    const session = openSession({
      home, project, user, history, book, confinement: notShutIn, snapshots: false, shell: posixShell, env, timeZone: 'UTC', mode: 'trust',
      model: { ask: async (request): Promise<Answer> => (systems.push(request.system), at < steps.length ? { said: [], calls: [{ tool: 'shell', args: { command: steps[at++] } }], cost: { in: 10, out: 1 }, finish: 'calls' } : { said: [{ type: 'text', text: 'Done.' }], calls: [], cost: { in: 10, out: 1 }, finish: 'end' }) },
    });
    try {
      expect(await session.send('Tidy the skills.')).toEqual({ reason: 'done' });
      const [seen, back] = session.lines().flatMap((line) => (line.kind === 'result' && /^c\d+\.\d+$/.test(line.call) ? [line.text ?? ''] : []));
      expect(seen).toContain('- tidy: cannot be used: it is empty.');
      expect(back).toMatch(/- 2 \([0-9a-f]+\): .*, by you, asked with "Tidy the skills\."; as it is now\n- 1 \([0-9a-f]+\): .*, by you\n/);
      expect(back).toMatch(/tidy is as it was at .* UTC\./);
      expect(existsSync(path) && readFileSync(path, 'utf8')).toContain('First.');
      expect(await session.send('And now?')).toEqual({ reason: 'done' });
      expect(systems.at(-1)).toContain('What tidy does.');
    } finally {
      await session.close();
    }
  });
});
