/**
 * The person's rules file (`rules.json`) as hands leave it: what can be read of it holds, and which entry cannot is
 * said; where none of it can be read, what they forbid is not known, so every step is asked about, whatever the mode.
 */

import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterAll, describe, expect, it } from 'vitest';

import type { Confinement } from '@sccode/hands';
import type { Answer, Model, Request as ModelRequest } from '@sccode/kernel';

import { openHost, type Host } from './host.ts';
import type { Notice, Request, Response } from './protocol.ts';
import { posixShell, until } from './testing.ts';

const made: string[] = [];
const hosts: Host[] = [];
afterAll(async () => {
  for (const host of hosts) await host.close();
  for (const dir of made) rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
});

const notShutIn: Confinement = { kind: 'none', working: false, why: 'test', wrap: (argv) => [...argv] };
const step = (...calls: Answer['calls']): Answer => ({ said: [], calls, cost: { in: 1, out: 1 }, finish: 'calls' });
const done: Answer = { said: [{ type: 'text', text: 'Done.' }], calls: [], cost: { in: 1, out: 1 }, finish: 'end' };
const forbidden = step({ tool: 'shell', args: { command: 'touch forbidden.txt' } });

const DENY = '{ "deny": "run", "command": "touch forbidden.txt" }';

/** A session in "trust", whose person says no to whatever is asked. */
async function setup(file: string, answers: Answer[]) {
  const root = mkdtempSync(join(tmpdir(), 'sccode-rulesfile-'));
  made.push(root);
  const project = join(root, 'project');
  mkdirSync(project);
  const notices: Notice[] = [];
  const requests: ModelRequest[] = [];
  const model: Model = {
    async ask(request) {
      requests.push(request);
      return answers.shift() ?? done;
    },
  };
  let id = 0;
  const host = openHost({ home: join(root, '.sccode'), confinement: notShutIn, connect: () => ({ model }), shell: posixShell, env: process.env, timeZone: 'UTC' }, (notice) => {
    notices.push(notice);
    if (notice.notice === 'question') void ask({ kind: 'answer', question: notice.question, value: false });
  });
  hosts.push(host);
  const ask = async (request: Record<string, unknown>): Promise<Response> => host.handle({ id: (id += 1), ...request } as Request);
  const write = (text: string): void => writeFileSync(join(root, '.sccode', 'rules.json'), text);
  write(file);
  await ask({ kind: 'save-settings', models: { default: 'main', models: { main: { protocol: 'anthropic', model: 'm' } } } });
  const { session } = (await ask({ kind: 'open', project })) as Extract<Response, { lines: unknown }>;
  await ask({ kind: 'mode', session, mode: 'trust' });
  let turns = 0;
  const go = async (): Promise<void> => {
    turns += 1;
    await ask({ kind: 'send', session, text: 'go' });
    expect(await until(() => notices.filter((one) => one.notice === 'turn' && !one.running).length >= turns)).toBe(true);
  };
  return { ask, go, write, requests, there: (name: string) => existsSync(join(project, name)), asked: () => notices.flatMap((one) => (one.notice === 'question' ? [one] : [])), told: () => notices.flatMap((one) => (one.notice === 'rules' ? [one] : [])) };
}

describe('a rules file with something wrong in it', () => {
  it.each([
    ['as it should be', `{ "rules": [${DENY}] }`, undefined],
    ['an entry with something missing', `{ "rules": [${DENY}, { "allow": "run" }] }`, 2],
    ['a kind of a later version', `{ "rules": [{ "deny": "computer", "app": "x" }, ${DENY}] }`, 1],
    ['an entry that is no rule at all', `{ "rules": [${DENY}, null] }`, 2],
  ])('%s: what the others forbid is not done, and the one that cannot be read is named', async (_name, file, place) => {
    const { ask, go, there, asked, told } = await setup(file, [forbidden]);
    await go();
    expect(there('forbidden.txt')).toBe(false);
    expect(asked()).toEqual([]);
    expect(told().map((one) => one.bad?.map((bad) => bad.place))).toEqual(place === undefined ? [] : [[place]]);
    const answer = (await ask({ kind: 'rules' })) as Extract<Response, { rules: unknown }>;
    expect(answer.rules).toHaveLength(1);
    expect(answer).not.toHaveProperty('problem');
    if (place !== undefined) expect(answer).toMatchObject({ path: expect.stringMatching(/rules\.json$/) as string, bad: [{ place }] });
  });

  it.each([
    ['a comma too many', `{ "rules": [${DENY},] }`],
    ['cut off half way', `{ "rules": [${DENY.slice(0, 20)}`],
    ['no list of rules', `[${DENY}]`],
    ['empty', ''],
  ])('%s: every step is asked about in "trust" too, and the question names the file', async (_name, file) => {
    const { go, there, asked, told, requests } = await setup(file, [forbidden, step({ tool: 'write', args: { path: 'made.txt', content: 'x' } }, { tool: 'read', args: { path: 'made.txt' } })]);
    await go();
    expect(there('forbidden.txt')).toBe(false);
    expect(there('made.txt')).toBe(false);
    expect(asked().map((one) => one.text.split(': ')[0])).toEqual(['run', 'write', 'read']);
    for (const one of asked()) {
      expect(one.unread).toContain('rules.json');
      // A yes could not be kept: the file it would go to cannot be read.
      expect(one.rule).toBeUndefined();
    }
    expect(told()).toMatchObject([{ problem: expect.stringContaining('rules.json') as string }]);
    // The model is told why it was asked about.
    expect(JSON.stringify(requests.at(-1)!.messages)).toContain('rules.json');
  });

  it('mended, it holds from the next step on; and it is told that nothing is wrong any more', async () => {
    const { go, write, there, asked, told } = await setup(`{ "rules": [${DENY},] }`, [forbidden, done, forbidden, step({ tool: 'write', args: { path: 'made.txt', content: 'x' } }), done]);
    await go();
    expect(asked()).toHaveLength(1);
    write(`{ "rules": [${DENY}] }`);
    await go();
    expect(asked()).toHaveLength(1);
    expect(there('forbidden.txt')).toBe(false);
    expect(there('made.txt')).toBe(true);
    expect(told()).toHaveLength(2);
    expect(told()[1]).toEqual({ notice: 'rules' });
  });

  it('found by a window that asked, no session having read it: mended, the window is told that nothing is wrong any more', async () => {
    const { ask, go, write, told } = await setup(`{ "rules": [${DENY}] }`, [forbidden]);
    write(`{ "rules": [${DENY},] }`);
    const problem = expect.stringContaining('rules.json') as string;
    expect(await ask({ kind: 'rules' })).toMatchObject({ rules: [], problem });
    write(`{ "rules": [${DENY}] }`);
    await go();
    expect(told()).toMatchObject([{ problem }, {}]);
    expect(told().at(-1)).toEqual({ notice: 'rules' });
    // Asked for again, it is as it was told.
    expect(await ask({ kind: 'rules' })).not.toHaveProperty('problem');
    expect(told()).toHaveLength(2);
  });
});
