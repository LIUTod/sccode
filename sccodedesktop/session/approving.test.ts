/** Being asked, through the host: what goes with the question, and what the person says with the answer. */

import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterAll, describe, expect, it } from 'vitest';

import { check } from '@sccode/home/format';
import type { Confinement } from '@sccode/hands';
import type { Answer, Model, Request as ModelRequest } from '@sccode/kernel';

import { openHost, type Host } from './host.ts';
import type { Asked, Notice, Request, Response } from './protocol.ts';
import { posixShell, until } from './testing.ts';
import { transcript } from './transcript.ts';

const made: string[] = [];
const hosts: Host[] = [];
afterAll(async () => {
  for (const host of hosts) await host.close();
  for (const dir of made) rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
});

const shutIn: Confinement = { kind: 'none', working: true, wrap: (argv) => [...argv] };
/** For what writes a file: where commands are shut in a shut-in `/bin/sh` does it, which Windows, where nothing is, does not have. */
const notShutIn: Confinement = { kind: 'none', working: false, why: 'test', wrap: (argv) => [...argv] };
const said = (text: string, calls: Answer['calls'] = []): Answer => ({ said: text === '' ? [] : [{ type: 'text', text }], calls, cost: { in: 10, out: 1 }, finish: calls.length > 0 ? 'calls' : 'end' });

async function setup(answers: Answer[], mode: 'careful' | 'ask' = 'careful', again?: string, confinement = shutIn) {
  const root = again ?? mkdtempSync(join(tmpdir(), 'sccode-approving-'));
  made.push(root);
  const project = join(root, 'project');
  mkdirSync(project, { recursive: true });
  const notices: Notice[] = [];
  const requests: ModelRequest[] = [];
  const model: Model = {
    async ask(request) {
      requests.push(request);
      return answers.shift() ?? said('Done.');
    },
  };
  const host = openHost({ home: join(root, '.sccode'), confinement, connect: () => ({ model }), shell: posixShell, env: process.env, timeZone: 'UTC' }, (notice) => notices.push(notice));
  hosts.push(host);
  let id = 0;
  const ask = async (request: Record<string, unknown>): Promise<Response> => host.handle({ id: (id += 1), ...request } as Request);
  await ask({ kind: 'save-settings', models: { default: 'main', models: { main: { protocol: 'anthropic', model: 'm' } } } });
  const opened = (await ask({ kind: 'open', project })) as Extract<Response, { lines: unknown }>;
  await ask({ kind: 'mode', session: opened.session, mode });
  const asked = (n: number): Extract<Notice, { notice: 'question' }> => notices.filter((one) => one.notice === 'question')[n]!;
  const ended = (n = 1): Promise<boolean> => until(() => notices.filter((one) => one.notice === 'turn' && !one.running).length >= n);
  const lines = () => notices.flatMap((one) => (one.notice === 'fact' ? [one.line] : []));
  return { root, host, ask, project, session: opened.session, notices, requests, asked, ended, lines };
}

describe('a question about a change to a file', () => {
  it('shows the change; a no with words tells the model them, and leaves both in the record', async () => {
    const { ask, project, session, asked, ended, lines, requests } = await setup([said('', [{ tool: 'edit', args: { path: 'a.ts', old_string: 'two', new_string: 'three' } }]), said('Left.')]);
    writeFileSync(join(project, 'a.ts'), 'one\ntwo\n');
    await ask({ kind: 'send', session, text: 'change it' });
    await until(() => asked(0) !== undefined);
    expect(asked(0)).toMatchObject({ kind: 'key', change: { line: 1, before: 'one\ntwo', after: 'one\nthree' }, rule: expect.stringContaining('writing in') as unknown });
    await ask({ kind: 'answer', question: asked(0).question, value: false, words: '先别改这个文件' });
    await ended();
    const gate = lines().find((line) => line.kind === 'gate');
    expect(gate).toMatchObject({ allow: false, by: 'person', words: '先别改这个文件' });
    expect(JSON.stringify(requests.at(-1)!.messages.at(-1))).toContain('They said: 先别改这个文件');
    expect(transcript(lines()).turns[0]?.items.find((item) => item.kind === 'work')).toMatchObject({ calls: [{ gate: { words: '先别改这个文件' } }] });
  });
});

describe('the mode changed while a question waits', () => {
  it('the card goes when it need not be asked any more, and the turn goes on', async () => {
    const { ask, project, session, asked, ended, lines, notices } = await setup([said('', [{ tool: 'shell', args: { command: 'echo hi > a.txt' } }, { tool: 'write', args: { path: 'b.txt', content: 'b' } }])], 'careful', undefined, notShutIn);
    await ask({ kind: 'send', session, text: 'go' });
    await until(() => asked(0) !== undefined);
    await ask({ kind: 'mode', session, mode: 'ask' });
    await ended();
    expect(notices.filter((one) => one.notice === 'question')).toHaveLength(notices.filter((one) => one.notice === 'settled').length);
    expect(lines().flatMap((line) => (line.kind === 'gate' ? [[line.allow, line.by]] : []))).toEqual([[true, 'rule'], [true, 'rule']]);
    expect([readFileSync(join(project, 'a.txt'), 'utf8').trim(), readFileSync(join(project, 'b.txt'), 'utf8')]).toEqual(['hi', 'b']);
  });
});

describe('a question about a command', () => {
  it('that cannot be taken back: what it does, no rule offered, and a yes meant to be kept is for this once', async () => {
    const { ask, project, session, asked, ended, lines } = await setup([said('', [{ tool: 'shell', args: { command: 'ls && rm -rf data' } }]), said('', [{ tool: 'shell', args: { command: 'rm -rf data' } }])], 'ask');
    mkdirSync(join(project, 'data'));
    writeFileSync(join(project, 'data', 'x'), 'x');
    writeFileSync(join(project, '.gitignore'), 'data/\n');
    await ask({ kind: 'send', session, text: 'clean up' });
    await until(() => asked(0) !== undefined);
    const { question, dangers, marks, rule } = asked(0) as Asked;
    expect({ dangers, marks, rule }).toEqual({ dangers: [{ kind: 'delete', start: 6, end: 17, what: ['data/'], why: 'ignored' }], marks: [{ start: 6, end: 17 }], rule: undefined });
    await ask({ kind: 'answer', question, value: true, remember: 'always' });
    await ended();
    expect(lines().find((line) => line.kind === 'gate')).not.toHaveProperty('kept');
    expect(await ask({ kind: 'rules' })).toMatchObject({ rules: [] });
    // It is gone now: the second time there is nothing to lose, and nothing is asked.
    expect(asked(1)).toBeUndefined();
  });

  it('a yes kept for the session says so where it was given', async () => {
    const { ask, session, asked, ended, lines } = await setup([said('', [{ tool: 'shell', args: { command: 'echo hi' } }])]);
    await ask({ kind: 'send', session, text: 'say hi' });
    await until(() => asked(0) !== undefined);
    await ask({ kind: 'answer', question: asked(0).question, value: true, remember: 'session' });
    await ended();
    expect(lines().find((line) => line.kind === 'gate')).toMatchObject({ allow: true, by: 'person', kept: 'session' });
    expect(check(lines()).broken.filter((one) => !one.startsWith('the first line'))).toEqual([]);
  });

  it('that only calls the library: one question, about what is called; with anything that does more beside it, about the command', async () => {
    const call = `sccode call web.fetch '{"url":"https://docs.example/a?b=1&c=2"}'`;
    const { ask, session, asked, ended, notices, lines } = await setup([said('', [{ tool: 'shell', args: { command: `sleep 0; ${call} 2>&1 | head -5` } }]), said('', [{ tool: 'shell', args: { command: `${call} | tee page.txt` } }])]);
    await ask({ kind: 'send', session, text: 'read it' });
    await until(() => asked(0) !== undefined);
    expect(asked(0).text).toBe('reach the network: https://docs.example/a?b=1&c=2');
    await ask({ kind: 'answer', question: asked(0).question, value: false });
    await until(() => asked(1) !== undefined);
    expect(asked(1).text).toBe(`run: ${call} | tee page.txt`);
    await ask({ kind: 'answer', question: asked(1).question, value: false });
    await ended();
    expect(notices.filter((one) => one.notice === 'question')).toHaveLength(2);
    expect(lines().flatMap((line) => (line.kind === 'gate' ? [[line.by, line.rule, line.allow]] : []))).toEqual([['rule', 'library', true], ['person', undefined, false], ['person', undefined, false]]);
  });

  it('of several joined: one yes keeps a rule for each, and the next one like it is not asked', async () => {
    const { ask, session, asked, ended, notices } = await setup([
      said('', [{ tool: 'shell', args: { command: 'cd . && date && echo 1 2>&1 | tail -5' } }]),
      said('', [{ tool: 'shell', args: { command: 'date && echo 1 && echo 2 2>&1; echo 3' } }]),
      said('', [{ tool: 'shell', args: { command: 'echo 1 && echo $(true)' } }]),
    ]);
    await ask({ kind: 'send', session, text: 'go' });
    const rules: unknown[] = [];
    for (let n = 0; n < 2; n += 1) {
      await until(() => asked(n) !== undefined);
      rules.push([asked(n).text, asked(n).rule]);
      await ask({ kind: 'answer', question: asked(n).question, value: true, remember: 'session' });
    }
    await ended();
    expect(rules).toEqual([['run: cd . && date && echo 1 2>&1 | tail -5', 'commands beginning "date"\ncommands beginning "echo"'], ['run: echo 1 && echo $(true)', undefined]]);
    expect(notices.filter((one) => one.notice === 'question')).toHaveLength(2);
  });
});

describe('what was allowed for a session', () => {
  const echo = (word: string): Answer => said('', [{ tool: 'shell', args: { command: `echo ${word}` } }]);
  const ofSession = async (ask: (request: Record<string, unknown>) => Promise<Response>, given: Record<string, unknown> = {}) => ((await ask({ kind: 'session-rules', ...given })) as Extract<Response, { allowed: unknown }>).allowed;

  it('is listed with its session; taken back, the same is asked again; put back, it is not', async () => {
    const { ask, session, asked, ended, notices } = await setup([echo('1'), said('One.'), echo('2'), said('Two.'), echo('3'), said('Three.')]);
    expect(await ofSession(ask)).toEqual([]);
    await ask({ kind: 'send', session, text: 'go' });
    await until(() => asked(0) !== undefined);
    await ask({ kind: 'answer', question: asked(0).question, value: true, remember: 'session' });
    await ended();
    const [its] = await ofSession(ask, { session });
    expect(its).toMatchObject({ session, rules: [{ allow: 'run', command: 'echo', at: expect.any(String) as unknown }] });
    const rule = its!.rules[0]!;
    // Of every open session, when none is named.
    expect(await ofSession(ask)).toEqual([its]);
    expect(await ofSession(ask, { session, remove: rule })).toEqual([]);
    await ask({ kind: 'send', session, text: 'again' });
    await until(() => asked(1) !== undefined);
    expect(asked(1)).toBeDefined();
    await ask({ kind: 'answer', question: asked(1).question, value: false });
    await ended(2);
    expect(await ofSession(ask, { session, again: rule })).toEqual([its]);
    await ask({ kind: 'send', session, text: 'and again' });
    await ended(3);
    expect(notices.filter((one) => one.notice === 'question')).toHaveLength(2);
  });

  it('taken back while a turn runs: from its next step on, and still when the session is opened again', async () => {
    const first = await setup([echo('1'), echo('2'), said('Done.')]);
    await first.ask({ kind: 'send', session: first.session, text: 'go' });
    await until(() => first.asked(0) !== undefined);
    await first.ask({ kind: 'answer', question: first.asked(0).question, value: true, remember: 'session' });
    const [its] = await ofSession(first.ask, { session: first.session });
    await ofSession(first.ask, { session: first.session, remove: its!.rules[0] });
    await until(() => first.asked(1) !== undefined);
    await first.ask({ kind: 'answer', question: first.asked(1).question, value: false });
    await first.ended();
    await first.host.close();
    const second = await setup([], 'careful', first.root);
    await second.ask({ kind: 'open', session: first.session });
    expect(await ofSession(second.ask, { session: first.session })).toEqual([]);
  });

  it('nothing is put back that was not given here', async () => {
    const { ask, session } = await setup([]);
    expect(await ask({ kind: 'session-rules', session, again: { allow: 'run', command: 'rm' } })).toMatchObject({ ok: false });
    expect(await ofSession(ask)).toEqual([]);
    expect(await ask({ kind: 'session-rules', session: 'none' })).toMatchObject({ ok: false });
  });
});
