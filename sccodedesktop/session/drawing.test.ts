/** `picture.make`: drawn by another agent on this computer; here a script stands in for it. */

import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import type { HandContext } from '@sccode/kernel';
import { afterEach, expect, it } from 'vitest';

import { ownDisk } from '@sccode/hands';
import { openHome } from '@sccode/home/store';

import { pictureHand, whoDraws, type Draws } from './drawing.ts';
import { APP_SEED, openSession } from './session.ts';
import { posixShell, until } from './testing.ts';

const made: string[] = [];
afterEach(() => {
  for (const folder of made.splice(0)) rmSync(folder, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
});
const places = { nowhere: [], unreadable: [] };
const setup = (script: string, allow = true) => {
  const at = realpathSync.native(mkdtempSync(join(tmpdir(), 'sccode-drawing-')));
  made.push(at);
  const project = join(at, 'project');
  mkdirSync(project);
  const asked: unknown[] = [];
  const draws: Draws = {
    name: 'Another',
    command: 'sccode-no-such-program',
    also: [process.execPath],
    given: ['-e', `let words = ''; process.stdin.on('data', (some) => (words += some)).on('end', () => { const fs = require('node:fs'); const say = (one) => console.log(JSON.stringify(one)); const keep = (bytes) => { fs.mkdirSync(process.env.KEEPS + '/run-1', { recursive: true }); fs.writeFileSync(process.env.KEEPS + '/run-1/a.png', bytes); }; say({ type: 'thread.started', thread_id: 'run-1' }); ${script} });`],
    pictures: (env) => env['KEEPS']!,
  };
  const lock = { places, confinement: { kind: 'none', working: false, why: 'test', wrap: (argv: readonly string[]) => [...argv] }, check: async (action: unknown) => (asked.push(action), { allow, by: 'person', ...(allow ? {} : { note: 'The person said no.' }) }) };
  const hand = pictureHand({ draws, lock: lock as never, disk: ownDisk({ lock: lock as never, project }), files: join(at, 'files'), environment: async () => ({ ...process.env, KEEPS: join(at, 'keeps') }), waitMs: 5000 });
  const make = (args: unknown, signal = new AbortController().signal) => hand.run(args, { signal, call: 'c1.1.1', gate: () => undefined, live: () => undefined } as HandContext);
  return { at, project, asked, make, draws };
};
const PNG = "Buffer.concat([Buffer.from([137,80,78,71,13,10,26,10]), Buffer.from(words.includes('kitten') ? 'kitten' : 'none')])";

it('a picture is drawn from the words, put where it was asked for, shown, and taken from where it was kept', async () => {
  const its = setup(`keep(${PNG});`);
  const came = await its.make({ prompt: 'a kitten', path: 'art/kitten.png' });
  const path = join(its.project, 'art', 'kitten.png');
  expect(readFileSync(path, 'latin1')).toContain('kitten');
  expect(came).toMatchObject({ ok: true, parts: [{ type: 'text' }, { type: 'image', mime: 'image/png' }], changed: [{ path }] });
  expect(its.asked).toEqual([{ kind: 'write', path }]);
  expect(readdirSync(join(its.at, 'keeps'))).toEqual([]);
  // One that is there is not written over.
  expect(await its.make({ prompt: 'a kitten', path: 'art/kitten.png' })).toMatchObject({ ok: false });
});

it('none drawn: what it said is told, and nothing is left; a no, a stop and words that are missing draw nothing', async () => {
  const none = setup("say({ type: 'item.completed', item: { type: 'agent_message', text: 'No tool for it here.' } });");
  const came = await none.make({ prompt: 'a kitten', path: 'kitten.png' });
  expect(came).toMatchObject({ ok: false });
  expect(came.text).toContain('No tool for it here.');
  expect(existsSync(join(none.project, 'kitten.png'))).toBe(false);
  expect((await setup(`keep(${PNG});`, false).make({ prompt: 'a kitten', path: 'kitten.png' })).text).toContain('The person said no.');
  const slow = setup('setInterval(() => undefined, 1000);');
  const stop = new AbortController();
  setTimeout(() => stop.abort(), 300);
  expect((await slow.make({ prompt: 'a kitten', path: 'kitten.png' }, stop.signal)).text).toBe('No picture: stopped.');
  for (const args of [{ prompt: ' ', path: 'a.png' }, { prompt: 'a kitten', path: 'a.txt' }, null]) expect(await slow.make(args)).toMatchObject({ ok: false });
});

it('a picture the service refuses is told as that, with its reason; one that failed otherwise with its own', async () => {
  const failing = (error: object): string => `console.error(${JSON.stringify(`2026-12-29T07:35:12Z ERROR tools: error=image generation failed: http 400 Bad Request: Some(${JSON.stringify(JSON.stringify({ error }, null, 2))})`)}); say({ type: 'item.completed', item: { type: 'agent_message', text: 'The tool blocked the request.' } });`;
  const refused = await setup(failing({ message: 'Your request was rejected by the safety system. If you believe this is an error, include the request ID 1.', code: 'moderation_blocked', moderation_details: { moderation_stage: 'output', categories: ['other'] } })).make({ prompt: 'a kitten', path: 'kitten.png' });
  expect(refused).toEqual({ ok: false, text: 'No picture: the picture service refused this one for what it shows: Your request was rejected by the safety system. (moderation_blocked, output: other) Drawing itself works; another picture can be drawn.' });
  const busy = await setup(failing({ message: 'Rate limit reached.', code: 'rate_limit_exceeded' })).make({ prompt: 'a kitten', path: 'kitten.png' });
  expect(busy).toEqual({ ok: false, text: 'No picture: the picture service answered: Rate limit reached. (rate_limit_exceeded)' });
  const spent = await setup("say({ type: 'turn.failed', error: { message: 'You have hit your usage limit. Try again at 5:00 PM.' } });").make({ prompt: 'a kitten', path: 'kitten.png' });
  expect(spent).toEqual({ ok: false, text: 'No picture: Another made none. It said: You have hit your usage limit. Try again at 5:00 PM.' });
});

/** A session whose model has a picture drawn from one step, given three seconds. */
const drawing = (its: ReturnType<typeof setup>, tool: 'shell' | 'python', more: object = {}) => {
  const args = { prompt: 'a kitten', path: 'kitten.png' };
  let asked = 0;
  const step = tool === 'shell' ? { command: `sccode call picture.make '${JSON.stringify(args)}'`, timeout: 3 } : { code: `sccode.call('picture.make', ${JSON.stringify(args)})`, timeout: 3 };
  const model = { ask: async () => ((asked += 1) === 1 ? { said: [], calls: [{ tool, args: step }], cost: { in: 1, out: 1 }, finish: 'calls' } : { said: [{ type: 'text', text: 'Done.' }], calls: [], cost: { in: 1, out: 1 }, finish: 'done' }) };
  return openSession({ home: openHome(join(its.at, '.sccode'), APP_SEED), project: its.project, model: model as never, confinement: { kind: 'none', working: false, why: 'test', wrap: (argv: readonly string[]) => [...argv] }, snapshots: false, shell: posixShell, env: { ...process.env, KEEPS: join(its.at, 'keeps') }, timeZone: 'UTC', draws: its.draws, ask: async () => ({ allow: true }), ...more } as never);
};

it.each(['shell', 'python'] as const)('a picture takes its time: the step it is asked in (%s) is not over meanwhile', async (tool) => {
  const its = setup(`setTimeout(() => keep(${PNG}), 5000);`);
  const session = drawing(its, tool);
  try {
    await session.send('A kitten.');
    expect(session.lines().filter((line) => line.kind === 'result').map((line) => (line as { ok: boolean }).ok)).toEqual([true, true]);
    expect(existsSync(join(its.project, 'kitten.png'))).toBe(true);
  } finally {
    await session.close();
  }
}, 30_000);

it('one that takes longer than a turn waits for a command goes on in the background with it, and does not use up its time there either', async () => {
  const its = setup(`setTimeout(() => keep(${PNG}), 5000);`);
  const session = drawing(its, 'shell', { frontMs: 1000 });
  const turns = (): number => session.lines().filter((line) => line.kind === 'turn-end').length;
  try {
    await session.send('A kitten.');
    expect([turns(), existsSync(join(its.project, 'kitten.png'))]).toEqual([1, false]);
    expect(session.jobList()).toMatchObject([{ id: 'c1.1', moved: 'time', wake: true }]);
    await until(() => turns() === 2, 20_000);
    expect(existsSync(join(its.project, 'kitten.png'))).toBe(true);
    expect(session.jobList()[0]?.ended).toMatchObject({ code: 0 });
  } finally {
    await session.close();
  }
}, 30_000);

it('who draws is known, and where its pictures are', () => {
  expect(whoDraws('/made/up')?.pictures({})).toMatch(/generated_images$/);
});
