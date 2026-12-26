/** The side question, words for after the turn, and words for a handoff, through the host as a face asks for them. */

import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterAll, describe, expect, it } from 'vitest';

import { check, type Line } from '@sccode/home/format';
import { openHome, readRecord, sessionFolder } from '@sccode/home/store';
import type { Confinement } from '@sccode/hands';
import type { Answer, Model, Request as ModelRequest } from '@sccode/kernel';

import { openHost, type Host } from './host.ts';
import type { Notice, Request, Response, UsageView } from './protocol.ts';
import { ASIDE, ASIDE_KEPT, sidesOf, STILL_RUNNING } from './side.ts';
import { posixShell, until as came } from './testing.ts';
import { transcript } from './transcript.ts';

const made: string[] = [];
const hosts: Host[] = [];
afterAll(async () => {
  for (const host of hosts) await host.close();
  for (const dir of made) rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
});

const notShutIn: Confinement = { kind: 'none', working: false, why: 'test', wrap: (argv) => [...argv] };
const shutIn: Confinement = { kind: 'none', working: true, wrap: (argv) => [...argv] };
const said = (text: string, calls: Answer['calls'] = []): Answer => ({ said: text === '' ? [] : [{ type: 'text', text }], calls, cost: { in: 100, out: 10, cacheRead: 1000 }, finish: calls.length > 0 ? 'calls' : 'end' });
const until = async (what: () => boolean): Promise<void> => expect(await came(what)).toBe(true);
/** A request made beside a conversation: the program's word about it is in it. */
const isAside = (request: ModelRequest): boolean => JSON.stringify(request.messages).includes(ASIDE.slice(0, 40));

async function setup(main: (n: number, request: ModelRequest) => Answer | Promise<Answer>, aside: (n: number, request: ModelRequest) => Answer | Promise<Answer>, confinement = notShutIn, told: (notice: Notice) => void = () => {}) {
  const root = mkdtempSync(join(tmpdir(), 'sccode-side-'));
  made.push(root);
  const project = join(root, 'project');
  mkdirSync(project);
  const notices: Notice[] = [];
  const asked: { main: ModelRequest[]; aside: ModelRequest[] } = { main: [], aside: [] };
  const model: Model = {
    async ask(request, signal, live) {
      const which = isAside(request) ? 'aside' : 'main';
      asked[which].push(structuredClone(request));
      const answer = await Promise.race([Promise.resolve((which === 'aside' ? aside : main)(asked[which].length, request)), new Promise<Answer>((stopped) => signal.addEventListener('abort', () => stopped({ ...said('Cut'), finish: 'stopped' }), { once: true }))]);
      for (const part of answer.said) live({ kind: 'delta', part });
      return answer;
    },
  };
  const host = openHost({ home: join(root, '.sccode'), confinement, connect: () => ({ model }), shell: posixShell, env: process.env, timeZone: 'UTC' }, (notice) => {
    notices.push(notice);
    told(notice);
  });
  hosts.push(host);
  let id = 0;
  const ask = async (request: Record<string, unknown>): Promise<Response> => host.handle({ id: (id += 1), ...request } as Request);
  await ask({ kind: 'save-settings', models: { default: 'main', models: { main: { protocol: 'anthropic', model: 'm' } } } });
  const { session } = (await ask({ kind: 'open', project })) as Extract<Response, { lines: unknown }>;
  const turns = (): number => notices.filter((one) => one.notice === 'turn' && one.session === session && !one.running).length;
  const lines = (aside: string): Line[] => notices.flatMap((one) => (one.notice === 'aside' && one.aside === aside && one.line !== undefined ? [one.line] : []));
  const answered = (aside: string, n = 1): Promise<void> => until(() => lines(aside).filter((line) => line.kind === 'turn-end').length >= n);
  const askAside = async (text: string, more: Record<string, unknown> = {}): Promise<string> => ((await ask({ kind: 'aside', session, text, ...more })) as { aside: string }).aside;
  const send = (text: string): Promise<Response> => ask({ kind: 'send', session, text });
  return { host, home: openHome(join(root, '.sccode'), ''), ask, askAside, send, project, session, notices, asked, turns, lines, answered };
}

const texts = (request: ModelRequest): string[] => request.messages.map((message) => message.parts.map((part) => (part.type === 'text' ? part.text : part.type)).join(''));

describe('the side question', () => {
  it('goes on from the conversation as it stands: the same head, so the cache serves it; the conversation never sees it', async () => {
    const { askAside, send, session, asked, turns, answered, home } = await setup((n) => (n === 1 ? said('', [{ tool: 'shell', args: { command: 'echo hi' } }]) : said(`Answer ${String(n)}.`)), () => said('It is not cancelled.'));
    await send('Look into it.');
    await until(() => turns() === 1);
    const before = readFileSync(sessionFolder(home, session).records, 'utf8');
    const aside = await askAside('Is it cancelled?');
    await answered(aside);
    const [last, its] = [asked.main.at(-1)!, asked.aside[0]!];
    expect([its.system, its.here]).toEqual([last.system, last.here]);
    expect(its.tools).toEqual(last.tools);
    expect(its.messages.slice(0, last.messages.length)).toEqual(last.messages);
    expect(texts(its).slice(last.messages.length)).toEqual(['Answer 2.', 'Is it cancelled?', ASIDE]);
    expect(readFileSync(sessionFolder(home, session).records, 'utf8')).toBe(before);
    await send('Go on.');
    await until(() => turns() === 2);
    expect(texts(asked.main.at(-1)!).join()).not.toContain('cancelled');
  });

  it('while the agent works: answered at once, a call still running there said to be; that turn goes on untouched', async () => {
    const { askAside, send, asked, turns, answered, project, notices, session } = await setup((n) => (n === 1 ? said('', [{ tool: 'shell', args: { command: 'while [ ! -f go ]; do sleep 0.05; done; echo went' } }]) : said('Done.')), () => said('Waiting for a file.'));
    await send('Wait for it.');
    await until(() => notices.some((one) => one.notice === 'fact' && one.line.kind === 'gate'));
    const aside = await askAside('What is it waiting for?');
    await answered(aside);
    expect(texts(asked.aside[0]!)).toContain(STILL_RUNNING);
    expect(turns()).toBe(0);
    writeFileSync(join(project, 'go'), '');
    await until(() => turns() === 1);
    const last = asked.main.at(-1)!;
    // Up to the call, the two requests are one and the same.
    expect(asked.aside[0]!.messages.slice(0, last.messages.length - 1)).toEqual(last.messages.slice(0, -1));
    expect(texts(last).at(-1)).toContain('went');
    expect(notices.filter((one) => one.notice === 'question' && one.session === session)).toEqual([]);
  });

  it('can only read: what changes something, asks or reaches out is refused, and nobody is asked', async () => {
    const calls = [
      { tool: 'write', args: { path: 'x', content: 'x' } },
      { tool: 'ask', args: { question: 'May I?' } },
      { tool: 'member', args: { task: 'x' } },
      { tool: 'python', args: { code: 'print(1)' } },
      { tool: 'shell', args: { command: 'touch y' } },
      { tool: 'read', args: { path: 'README.md' } },
    ];
    const { askAside, answered, lines, project, notices } = await setup(() => said('x'), (n) => (n === 1 ? said('', calls) : said('Read it.')));
    writeFileSync(join(project, 'README.md'), 'What it is.\n');
    const aside = await askAside('What is this?');
    await answered(aside);
    const results = lines(aside).flatMap((line) => (line.kind === 'result' ? [[line.ok, (line.text ?? '').slice(0, 34)]] : []));
    expect(results.filter(([ok]) => ok === true)).toEqual([[true, '     1\tWhat it is.']]);
    expect(results.filter(([ok]) => ok === false)).toHaveLength(5);
    expect(existsSync(join(project, 'x')) || existsSync(join(project, 'y'))).toBe(false);
    expect(notices.some((one) => one.notice === 'question')).toBe(false);
  });

  it('says what sccode can do, also where commands cannot be kept from writing; nothing else of the library answers', async () => {
    for (const confinement of [notShutIn, shutIn]) {
      const calls = ['sccode call about', "sccode call about '{\"topic\":\"memory\"}'", "sccode call about '{\"topic\":'", "sccode call schedule.add '{\"task\":\"x\"}'", 'sccode list'].map((command) => ({ tool: 'shell', args: { command } }));
      const { askAside, answered, lines, notices } = await setup(() => said('x'), (n) => (n === 1 ? said('', calls) : said('This.')), confinement);
      const aside = await askAside('Where are my notes?');
      await answered(aside);
      const results = lines(aside).flatMap((line) => (line.kind === 'result' ? [line] : [])).sort((one, other) => one.call.localeCompare(other.call));
      expect(results.map((line) => line.ok)).toEqual([true, true, false, false, false]);
      expect(results[0]!.text).toContain('- memory: ');
      expect(results[1]!.text).toContain('「笔记 / Notes」');
      for (const line of results.slice(2)) expect(line.text).toMatch(/^Not run: .*sccode call about/);
      expect(notices.some((one) => one.notice === 'question')).toBe(false);
    }
  });

  it('where commands can be kept from writing, it runs them to read; what reaches out is still refused', async () => {
    const { askAside, answered, lines } = await setup(() => said('x'), (n) => (n === 1 ? said('', [{ tool: 'shell', args: { command: 'echo looked' } }, { tool: 'shell', args: { command: 'git push' } }]) : said('Looked.')), shutIn);
    const aside = await askAside('What is there?');
    await answered(aside);
    expect(lines(aside).flatMap((line) => (line.kind === 'result' ? [line.ok] : []))).toEqual(expect.arrayContaining([true, false]));
    expect(lines(aside).flatMap((line) => (line.kind === 'gate' ? [[line.allow, line.rule]] : []))).toEqual(expect.arrayContaining([[true, 'read-only'], [false, 'read-only']]));
  });

  it('can be followed up, each request going on from the one before; a new one starts from now, and takes its place', async () => {
    const { askAside, answered, asked, send, turns, ask } = await setup(() => said('Main.'), (n) => said(`Aside ${String(n)}.`));
    const first = await askAside('One?');
    await answered(first);
    expect(await askAside('Two?', { aside: first })).toBe(first);
    await answered(first, 2);
    expect(asked.aside[1]!.messages.slice(0, asked.aside[0]!.messages.length)).toEqual(asked.aside[0]!.messages);
    expect(texts(asked.aside[1]!).slice(-2)).toEqual(['Aside 1.', 'Two?']);
    await send('Do it.');
    await until(() => turns() === 1);
    const second = await askAside('Three?');
    await answered(second);
    expect(second).not.toBe(first);
    expect(texts(asked.aside[2]!)).toEqual(['Do it.', 'Main.', 'Three?', ASIDE]);
    expect(await ask({ kind: 'aside', session: 'x', aside: first, text: 'Again?' })).toMatchObject({ ok: false, error: `there is no side question ${first}` });
  });

  it('two asked at once while one is open: the last asked is the one there, and nothing of the others is left at work', async () => {
    let at = 0;
    const { askAside, answered, ask, session, home } = await setup(() => said('Main.'), async (_, request) => {
      at += 1;
      // The others until they are stopped.
      return texts(request).includes('Three?') ? said('Three.') : new Promise<Answer>(() => {});
    });
    const first = await askAside('One?');
    await until(() => at === 1);
    const [second, third] = await Promise.all([askAside('Two?'), askAside('Three?')]);
    await answered(third);
    for (const gone of [first, second]) expect(await ask({ kind: 'aside', session, aside: gone, text: 'Again?' })).toMatchObject({ ok: false, error: `there is no side question ${gone}` });
    // Closed, a record is let go of.
    const sides = sidesOf(home, session).sessions;
    expect(readdirSync(sides).filter((id) => existsSync(join(sides, id, 'writer.lock')))).toEqual([third]);
    expect(await askAside('Four?', { aside: third })).toBe(third);
  });

  it('its record not to be written: the card is told why, and it is not left answering', async () => {
    const { askAside, home, session, notices } = await setup(() => said('Main.'), () => {
      const sides = sidesOf(home, session).sessions;
      for (const id of readdirSync(sides)) rmSync(join(sides, id, 'writer.lock'));
      return said('Yes.');
    });
    const aside = await askAside('Is it cancelled?');
    const its = (): Extract<Notice, { notice: 'aside' }>[] => notices.flatMap((one) => (one.notice === 'aside' && one.aside === aside ? [one] : []));
    await until(() => its().at(-1)?.problem !== undefined);
    expect(its().at(-1)!.problem).toMatch(/^the record could not be written|^this session was taken over/);
  });

  it('stopped, only it stops', async () => {
    let answerMain!: (answer: Answer) => void;
    const { askAside, answered, ask, send, turns, lines, asked } = await setup(() => new Promise((done) => (answerMain = done)), () => new Promise(() => undefined));
    await send('Work.');
    await until(() => asked.main.length === 1);
    const aside = await askAside('Hm?');
    await until(() => asked.aside.length === 1);
    await ask({ kind: 'aside-stop', aside });
    await answered(aside);
    expect(lines(aside).at(-1)).toMatchObject({ kind: 'turn-end', reason: 'stopped' });
    expect(turns()).toBe(0);
    answerMain(said('Done.'));
    await until(() => turns() === 1);
  });

  it('is none of the person’s sessions until they keep it; then it is one, with the conversation it came from, and its limits are over', async () => {
    const { askAside, answered, ask, send, session, turns, home, asked, notices, project } = await setup(() => said('Main.'), (n) => (n === 2 ? said('', [{ tool: 'write', args: { path: 'x.md', content: 'x' } }]) : said('Yes.')));
    await send('Do it.');
    await until(() => turns() === 1);
    const aside = await askAside('Can it be shorter?');
    await answered(aside);
    const ids = async (): Promise<string[]> => ((await ask({ kind: 'sessions' })) as Extract<Response, { sessions: unknown }>).sessions.map((one) => one.id);
    expect(await ids()).toEqual([session]);
    expect(await ask({ kind: 'aside-keep', aside })).toMatchObject({ ok: true, kept: aside });
    expect((await ids()).sort()).toEqual([session, aside].sort());
    expect(existsSync(sessionFolder(sidesOf(home, session), aside).dir)).toBe(false);
    const record = readRecord(sessionFolder(home, aside)).lines;
    expect(check(record.filter((line) => line.kind !== 'result')).broken).toEqual([]);
    const opened = (await ask({ kind: 'open', session: aside })) as Extract<Response, { lines: unknown }>;
    expect(opened).toMatchObject({ mode: 'ask', model: 'main (m)', carried: [{ session, turn: 1 }] });
    expect(transcript(opened.lines).turns.map((turn) => turn.items.map((item) => (item.kind === 'words' ? item.who : item.kind)))).toEqual([['person', 'app', 'agent'], ['app']]);
    // It goes on as any session does: what it was refused before, it may do; and it is told so.
    await ask({ kind: 'send', session: aside, text: 'Make it shorter.' });
    await until(() => notices.some((one) => one.notice === 'turn' && one.session === aside && !one.running));
    expect(existsSync(join(project, 'x.md'))).toBe(true);
    expect(texts(asked.aside.at(-1)!)).toContain(ASIDE_KEPT);
  });

  it('what it spent counts: in the session’s budget and the usage, not in a goal’s', async () => {
    const { askAside, answered, ask, session, notices } = await setup(() => said('Main.'), () => ({ ...said('Aside.'), cost: { ...said('').cost, before: { tries: 1, ms: 3, why: 'service', in: 90 } } }));
    await ask({ kind: 'budget', session, tokens: 100_000 });
    const aside = await askAside('Hm?');
    await answered(aside);
    expect(await ask({ kind: 'members', session })).toMatchObject({ spent: 1200, beside: 1200 });
    // Told as it is spent, there being no member whose work would tell it.
    await until(() => notices.some((one) => one.notice === 'members' && one.session === session && one.beside === 1200));
    // From where a new budget begins, nothing of it is counted: told too.
    await ask({ kind: 'budget', session, tokens: 50_000 });
    await until(() => notices.findLast((one) => one.notice === 'members')?.beside === 0);
    const { usage } = (await ask({ kind: 'usage' })) as { usage: UsageView };
    expect(usage.today).toMatchObject({ tokens: 1200, sessions: [{ id: session, tokens: 1200 }] });
    expect(usage.models).toEqual([{ model: 'main', tokens: 1200 }]);
  });

  it('its calls never share an id with the conversation’s: they are in one request; nor do a fork’s', async () => {
    const step = (n: number): Answer => (n % 2 === 1 ? said('', [{ tool: 'read', args: { path: 'a' } }]) : said('Read.'));
    const { askAside, answered, ask, send, session, turns, asked, notices } = await setup((n) => step(n), (n) => step(n));
    await send('Read.');
    await until(() => turns() === 1);
    await answered(await askAside('Read?'));
    const ids = (request: ModelRequest): string[] => request.messages.flatMap((message) => (message.role === 'assistant' ? message.calls.map((call) => call.id) : []));
    expect(ids(asked.aside.at(-1)!)).toEqual(['c1.1', 'c2.1']);
    const { forked } = (await ask({ kind: 'fork', session, turn: 1 })) as { forked: string };
    await ask({ kind: 'send', session: forked, text: 'Read again.' });
    await until(() => notices.some((one) => one.notice === 'turn' && one.session === forked && !one.running));
    expect(ids(asked.main.at(-1)!)).toEqual(['c1.1', 'c2.1']);
  });

  it('a picture of the conversation is found where that conversation keeps it', async () => {
    const { askAside, answered, ask, session, turns, asked, project } = await setup(() => said('Seen.'), () => said('A dot.'));
    writeFileSync(join(project, 'dot.png'), Buffer.from([0x89, 0x50, 0x4e, 0x47, 1, 2, 3]));
    await ask({ kind: 'send', session, text: 'Look', attachments: [{ path: join(project, 'dot.png') }] });
    await until(() => turns() === 1);
    await answered(await askAside('What is on it?'));
    const picture = asked.aside[0]!.messages[0]!.parts.find((part) => part.type === 'image');
    expect(picture?.type === 'image' && existsSync(picture.path)).toBe(true);
  });
});

describe('text pasted in', () => {
  it('goes to the model whole, and is told apart from what the person typed', async () => {
    const { ask, session, asked, turns, notices } = await setup(() => said('Read.'), () => said(''));
    await ask({ kind: 'send', session, text: 'Why does it fail?', attachments: [{ name: '粘贴的文字', text: 'line 1\nline 2' }] });
    await until(() => turns() === 1);
    expect(asked.main[0]!.messages[0]!.parts).toEqual([{ type: 'text', text: 'Why does it fail?' }, { type: 'text', text: 'line 1\nline 2', name: '粘贴的文字' }]);
    expect(notices.some((one) => one.notice === 'fact' && one.line.kind === 'said' && one.line.parts?.[1]?.type === 'text' && one.line.parts[1].name === '粘贴的文字')).toBe(true);
    expect(((await ask({ kind: 'sessions' })) as Extract<Response, { sessions: unknown }>).sessions[0]?.title).toBe('Why does it fail?');
  });
});

describe('words for after the turn', () => {
  it('wait in order until it ends, one a turn; can be taken back, or said now', async () => {
    const answers: ((answer: Answer) => void)[] = [];
    const { ask, send, session, asked, turns, notices } = await setup(() => new Promise((done) => answers.push(done)), () => said(''));
    const later = async (more: Record<string, unknown>) => ((await ask({ kind: 'later', session, ...more })) as unknown as { later: { n: number; text: string }[] }).later;
    await send('Work.');
    await until(() => answers.length === 1);
    await later({ add: { text: 'Then this.' } });
    await later({ add: { text: 'Never mind this.' } });
    expect((await later({ add: { text: 'And this.' } })).map((one) => one.text)).toEqual(['Then this.', 'Never mind this.', 'And this.']);
    expect((await later({ drop: 2 })).map((one) => one.text)).toEqual(['Then this.', 'And this.']);
    // Asked for again: no longer there, and the answer says so, so a face does not put them back in the input.
    expect(await ask({ kind: 'later', session, drop: 2 })).toMatchObject({ later: [{ n: 1 }, { n: 3 }], gone: true });
    answers[0]!(said('Worked.'));
    await until(() => answers.length === 2);
    expect(texts(asked.main[1]!)).toEqual(['Work.', 'Worked.', 'Then this.']);
    expect(notices.filter((one) => one.notice === 'later').at(-1)).toMatchObject({ later: [{ n: 3, text: 'And this.' }] });
    // Said now: into the turn at work, before its next step.
    await later({ say: 3 });
    answers[1]!(said('Did.'));
    await until(() => answers.length === 3);
    expect(texts(asked.main[2]!).at(-1)).toBe('And this.');
    answers[2]!(said('Done.'));
    await until(() => turns() === 2);
    expect(await later({})).toEqual([]);
  });

  it('a stop holds them: they go when the person says so, or after a turn that ends as it should', async () => {
    const answers: ((answer: Answer) => void)[] = [];
    const { ask, send, session, asked, turns } = await setup(() => new Promise((done) => answers.push(done)), () => said(''));
    await send('Work.');
    await until(() => answers.length === 1);
    await ask({ kind: 'later', session, add: { text: 'Then this.' } });
    await ask({ kind: 'stop', session });
    await until(() => turns() === 1);
    await new Promise((wait) => setTimeout(wait, 50));
    expect(asked.main).toHaveLength(1);
    expect(await ask({ kind: 'later', session })).toMatchObject({ later: [{ text: 'Then this.' }] });
    await ask({ kind: 'later', session, say: 1 });
    await until(() => answers.length === 2);
    expect(texts(asked.main[1]!).at(-1)).toBe('Then this.');
    answers[1]!(said('Done.'));
    await until(() => turns() === 2);
  });
});

it('words for after the turn stay in their file on the way into the next one, until the record has them', async () => {
  let file = '';
  const onTheWay: string[] = [];
  const { home, ask, send, session, turns } = await setup(
    async (n) => (n === 1 ? new Promise((done) => setTimeout(() => done(said('Worked.')), 100)) : said('Done.')),
    () => said(''),
    notShutIn,
    (notice) => {
      if (notice.notice === 'turn' && notice.running && file !== '') onTheWay.push(existsSync(file) ? readFileSync(file, 'utf8') : '');
    },
  );
  await send('Work.');
  file = join(sessionFolder(home, session).dir, 'later.json');
  await ask({ kind: 'later', session, add: { text: 'Then this.', attachments: [{ name: 'log', text: 'line 1' }] } });
  await until(() => turns() === 2);
  // As the next turn begins it still has its snapshot to take: a program that ends there would lose them.
  expect(onTheWay).toEqual([expect.stringContaining('Then this.')]);
  expect(readRecord(sessionFolder(home, session)).lines.filter((line) => line.kind === 'said' && JSON.stringify(line.parts ?? '').includes('Then this.'))).toHaveLength(1);
  expect(existsSync(file)).toBe(false);
});

it('the project folder moved away: nothing is said to the session, so nothing makes the folder anew; back, it goes on', async () => {
  const { ask, send, session, project, asked, turns } = await setup(() => said('Done.'), () => said(''));
  await send('Work.');
  await until(() => turns() === 1);
  const where = realpathSync.native(project);
  renameSync(project, `${project}-moved`);
  expect(await send('More.')).toMatchObject({ ok: false, error: `the project folder is not there: ${where}` });
  expect(asked.main).toHaveLength(1);
  expect(existsSync(project)).toBe(false);
  renameSync(`${project}-moved`, project);
  expect(await ask({ kind: 'later', session })).toMatchObject({ later: [] });
  await send('More.');
  await until(() => turns() === 2);
  expect(asked.main).toHaveLength(2);
});

it('a new session of a project whose folder is not there is not begun: it would take no words', async () => {
  const { ask, project } = await setup(() => said('Done.'), () => said(''));
  expect(await ask({ kind: 'open', project: `${project}-moved` })).toMatchObject({ ok: false, error: `the project folder is not there: ${project}-moved` });
  expect(await ask({ kind: 'open', project })).toMatchObject({ ok: true });
});

it('a turn that ends with a command at work which begins the next: the notice of its end says that it goes on', async () => {
  const { send, project, notices, turns } = await setup((n) => (n === 1 ? said('', [{ tool: 'shell', args: { command: 'while [ ! -e go ]; do sleep 0.05; done', background: true, wake: true } }]) : said(n === 2 ? 'It runs.' : 'It ended.')), () => said(''));
  await send('Run it.');
  await until(() => turns() === 1);
  const ends = (): unknown[] => notices.flatMap((one) => (one.notice === 'turn' && !one.running ? [one.goesOn] : []));
  expect(ends()).toEqual([true]);
  writeFileSync(join(project, 'go'), '');
  await until(() => turns() === 2);
  expect(ends()).toEqual([true, undefined]);
});

it('words for after the turn are still there when the program has stopped and runs again', async () => {
  const { host, home, ask, send, session } = await setup(() => new Promise<Answer>(() => {}), () => said(''));
  await send('Work.');
  await ask({ kind: 'later', session, add: { text: 'Then this.' } });
  await ask({ kind: 'later', session, add: { text: 'And this.' } });
  await host.close();
  const asked: string[] = [];
  const again = openHost({ home: home.root, confinement: notShutIn, connect: () => ({ model: { ask: async (request) => (asked.push(texts(request).at(-1)!), said('Done.')) } }), shell: posixShell, env: process.env, timeZone: 'UTC' }, () => {});
  hosts.push(again);
  const askAgain = async (request: Record<string, unknown>): Promise<Response> => again.handle({ id: 1, ...request } as Request);
  await askAgain({ kind: 'open', session });
  expect(await askAgain({ kind: 'later', session })).toMatchObject({ later: [{ n: 1, text: 'Then this.' }, { n: 2, text: 'And this.' }] });
  // Nothing goes by itself: the turn they were to follow did not end. Said now, the next follows it as ever.
  expect(asked).toEqual([]);
  await askAgain({ kind: 'later', session, say: 1 });
  await until(() => asked.length === 2);
  expect(asked).toEqual([expect.stringContaining('Then this.'), 'And this.']);
  await until(() => !existsSync(join(sessionFolder(home, session).dir, 'later.json')));
});

describe('words for a handoff', () => {
  it('what the person said to keep goes with the request, as theirs; the conversation still reads as a handoff', async () => {
    const { ask, send, session, asked, turns, notices } = await setup((n) => said(n === 2 ? 'Handoff: the API decisions.' : 'Main.'), () => said(''));
    await send('Decide the API.');
    await until(() => turns() === 1);
    await ask({ kind: 'compact', session, words: 'keep the API decisions' });
    await until(() => turns() === 2);
    expect(texts(asked.main[1]!).at(-1)).toMatch(/The person said of it: keep the API decisions$/);
    const lines = notices.flatMap((one) => (one.notice === 'fact' && one.session === session ? [one.line] : []));
    expect(transcript(lines).turns.at(-1)?.items).toMatchObject([
      { kind: 'handoff', why: 'asked', note: 'Handoff: the API decisions.' },
      { kind: 'words', who: 'app', parts: [{ type: 'text', text: 'What the person said in earlier turns, word for word:\n[turn 1] Decide the API.' }] },
    ]);
  });
});
