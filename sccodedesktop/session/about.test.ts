/**
 * What sccode tells of itself (`about.ts`) against what there is: every tool, library entry and mode is in it, and
 * what it says is on or off is.
 */

import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterAll, describe, expect, it } from 'vitest';

import type { Confinement, Mode } from '@sccode/hands';
import { changeSettings, keepGrowth, openHome, type Home } from '@sccode/home/store';
import type { Answer, HandContext, Model, Request } from '@sccode/kernel';

import { aboutHand, TOPICS } from './about.ts';
import { MODE_NAMES } from './prompt.ts';
import { openSession } from './session.ts';
import { posixShell } from './testing.ts';
import { beginTrial } from './trial.ts';

const made: string[] = [];
afterAll(() => {
  for (const dir of made) rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
});
const newHome = (): { readonly root: string; readonly home: Home } => {
  const root = mkdtempSync(join(tmpdir(), 'sccode-about-'));
  made.push(root);
  return { root, home: openHome(join(root, '.sccode'), 'Be brief.\n') };
};
const context = {} as HandContext;
const ask = async (home: Home, topic?: string, mode: Mode = 'ask'): Promise<string> => (await aboutHand({ home, mode: () => mode }).run(topic === undefined ? {} : { topic }, context)).text ?? '';
const whole = async (home: Home): Promise<string> => (await Promise.all(TOPICS.map((topic) => ask(home, topic.name)))).join('\n');

describe('what sccode tells of itself', () => {
  it('names every tool the model has, every entry of the library and every mode', async () => {
    const { root, home } = newHome();
    const project = join(root, 'project');
    mkdirSync(project);
    const notShutIn: Confinement = { kind: 'none', working: false, why: 'test', wrap: (argv) => [...argv] };
    const seen: Request[] = [];
    const answer = (text: string, calls: Answer['calls'] = []): Answer => ({ said: text === '' ? [] : [{ type: 'text', text }], calls, cost: { in: 10, out: 1 }, finish: calls.length > 0 ? 'calls' : 'end' });
    const model: Model = {
      async ask(request) {
        seen.push(request);
        return seen.length === 1 ? answer('', [{ tool: 'shell', args: { command: 'sccode list; echo; sccode call about' } }]) : answer('Done.');
      },
    };
    const session = openSession({ home, project, model, confinement: notShutIn, snapshots: false, shell: posixShell, env: process.env, timeZone: 'UTC' });
    await session.send('What can you do?');
    await session.close();
    const result = session.lines().find((line) => line.kind === 'result' && line.call === 'c1.1');
    const printed = result?.kind === 'result' ? (result.text ?? '') : '';
    const library = printed.split('\n\n')[0]!.split('\n').map((line) => /^[\w.-]+/.exec(line)?.[0] ?? line);
    expect(library).toContain('about');
    const text = await whole(home);
    const lacking = [...library, ...seen[0]!.tools.map((tool) => tool.name)].filter((name) => name !== 'about' && !new RegExp(`(?<![\\w./])${name.replaceAll('.', '\\.')}(?![\\w]|\\.\\w)`).test(text));
    expect(lacking, 'not told of in about.ts').toEqual([]);
    for (const name of Object.values(MODE_NAMES)) expect(await ask(home, 'modes')).toContain(`「${name}」:`);
    // The person's question, answered from the shell; and the line of the prompt that says it is there.
    for (const topic of TOPICS) expect(printed).toContain(`- ${topic.name}: ${topic.says}`);
    expect(seen[0]!.system).toContain('  - about {topic?}: What sccode can do');
  });

  it('a topic is short enough to be read whole, and one there is not is said, with those there are', async () => {
    const { home } = newHome();
    for (const topic of TOPICS) expect((await ask(home, topic.name)).length, topic.name).toBeLessThan(3200);
    expect((await ask(home)).length).toBeLessThan(2200);
    expect(await aboutHand({ home, mode: () => 'ask' }).run({ topic: 'wallets' }, context)).toMatchObject({ ok: false, text: expect.stringContaining('"wallets". There are: work, conversation, memory') });
  });

  it.each([
    ['work', 'when something goes to the background, and by whom', /waited 2 minutes for, a command, Python or a member, .* by itself; with 「转到后台 \/ Move to background」 the person/],
    ['modes', 'what a new session begins in', /has what they last chose in a session of its project, 「自动 \/ Auto」 where that was 「完全放行 \/ Full access」; else the one for new sessions in 「设置 \/ Settings」, which is 「默认 \/ Default」 until they choose/],
    ['tasks', 'when the next turn of a goal begins', /at once, unless .* 30 minutes at most\. .* after 5 to 30 minutes\./],
    ['tasks', 'what has one that stands still go on', /with \/goal\. An answer in the conversation alone does not move it\./],
    ['conversation', 'what an export has, and what is taken out of it', /what did not get done\. Keys, .* some may be missed; e-mail addresses stay\./],
    ['models', 'what a change of model costs', /cache of its own: .* read again once\./],
    ['skills', 'where a service it is given is looked into', /「让 sccode 处理 \/ Let sccode fix it」 .* session of its own, in 「自动 \/ Auto」/],
  ])('%s: %s', async (topic, _what, words) => {
    expect(await ask(newHome().home, topic)).toMatch(words);
  });

  it('what is on, off, on trial and set now is as it is', async () => {
    const { home } = newHome();
    expect(await ask(home, 'memory')).toMatch(/quiet for 10 minutes.*It is on now/);
    changeSettings(home, { memory: { keep: false } });
    expect(await ask(home, 'memory')).toMatch(/quiet for 10 minutes.*It is off now/);
    expect(await ask(home, 'trials')).toContain('Nothing is on trial now.');
    const now = (): Date => new Date('2026-12-20T09:00:00Z');
    await beginTrial({ home, now }, 'Be very brief.\n', { by: 'agent', began: 'asked', why: 'w' });
    keepGrowth(home, { kind: 'paused', at: '2026-12-20T09:00:01Z' });
    expect(await ask(home, 'trials')).toMatch(/On trial now, since 2026-12-20\.[\s\S]*The person has turned it off/);
    expect(await ask(home, 'modes', 'careful')).toContain('The mode now is 「默认 / Default」');
  });
});
