/** Members: tasks given to agents of their own, at the same time, under the lead's stop and purse. */

import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterAll, describe, expect, it } from 'vitest';

import { check } from '@sccode/home/format';
import { openHome, openHistory, readRecord, sessionFolder, type History } from '@sccode/home/store';
import { Terminals, type Confinement } from '@sccode/hands';
import type { Answer, Model, Request } from '@sccode/kernel';

import { Places, placesOn } from './atonce.ts';
import { exportMarkdown } from './export.ts';
import { APP_SEED, openSession, type Session, type SessionSetup } from './session.ts';
import { asCrashed, LONG_MS, posixShell, until as came } from './testing.ts';

const made: string[] = [];
const open: Session[] = [];
afterAll(async () => {
  for (const session of open) await session.close();
  for (const dir of made) rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
});

const notShutIn: Confinement = { kind: 'none', working: false, why: 'test', wrap: (argv) => [...argv] };
const said = (text: string, calls: Answer['calls'] = []): Answer => ({ said: text === '' ? [] : [{ type: 'text', text }], calls, cost: { in: 100, out: 10 }, finish: calls.length > 0 ? 'calls' : 'end' });
/** Whose question it is: a member's begins with the lead's words. */
const isMember = (request: Request): boolean => request.messages[0]?.role === 'user' && request.messages[0].who === 'lead';
const taskOf = (request: Request): string => {
  const first = request.messages[0];
  return first?.role === 'user' && first.parts[0]?.type === 'text' ? first.parts[0].text : '';
};

/** The time stands still unless a test moves it: a report says how long a member worked, and a slow computer takes a second where a fast one does not. */
const still = (): Date => new Date(Date.UTC(2026, 11, 17, 9));

/** Each session with places of its own: one test leaves members at work behind it, and a small computer has no more than two or three. */
function setup(lead: (request: Request, signal: AbortSignal) => Answer | Promise<Answer>, member: (request: Request, signal: AbortSignal) => Answer | Promise<Answer>, more: Partial<SessionSetup> = {}) {
  const root = mkdtempSync(join(tmpdir(), 'sccode-member-'));
  made.push(root);
  const home = openHome(join(root, '.sccode'), APP_SEED);
  const project = join(root, 'project');
  mkdirSync(project);
  const asked: Request[] = [];
  const model: Model = {
    async ask(request, signal) {
      asked.push(request);
      return isMember(request) ? member(request, signal) : lead(request, signal);
    },
  };
  const session = openSession({ home, project, model, confinement: notShutIn, snapshots: false, shell: posixShell, env: process.env, timeZone: 'UTC', now: still, places: new Places(8), ...more });
  open.push(session);
  return { home, project, session, asked, model };
}

describe('members', () => {
  it('two tasks in one step: two members at the same time, each answer back as a result naming its session', async () => {
    let leadTurn = 0;
    let running = 0;
    let most = 0;
    const { home, session, asked } = setup(
      () => {
        leadTurn += 1;
        return leadTurn === 1 ? said('Splitting it.', [{ tool: 'member', args: { task: 'Count the files in src.' } }, { tool: 'member', args: { task: 'Read the README.' } }]) : said('Both done.');
      },
      async (request) => {
        running += 1;
        most = Math.max(most, running);
        // Each until the other has begun: on a slow computer that takes a while.
        for (let n = 0; most < 2 && n < 400; n += 1) await new Promise((wait) => setTimeout(wait, 25));
        running -= 1;
        return said(`Answer to: ${taskOf(request)}`);
      },
    );
    expect(await session.send('Look at the project.')).toEqual({ reason: 'done' });
    expect(most).toBe(2);
    // They end at the same moment: either may be written first.
    const results = session.lines().flatMap((line) => (line.kind === 'result' ? [line] : [])).sort((a, b) => a.call.localeCompare(b.call));
    expect(results.map((line) => [line.call, line.ok, line.text?.split('\n\n')[1]])).toEqual([
      ['c1.1', true, 'Answer to: Count the files in src.'],
      ['c1.2', true, 'Answer to: Read the README.'],
    ]);
    const memberId = results[0]!.session!;
    const record = readRecord(sessionFolder(home, memberId)).lines;
    expect(record[0]).toMatchObject({ kind: 'session', parent: { session: session.id, call: 'c1.1' } });
    expect(record.find((line) => line.kind === 'turn-start')).toMatchObject({ by: 'lead' });
    expect(record.find((line) => line.kind === 'said')).toMatchObject({ who: 'lead', text: 'Count the files in src.' });
    expect(check(record).broken).toEqual([]);
    // A member knows it is one, and has the same hands but no members of its own and no seed to change.
    const memberAsk = asked.find((request) => isMember(request) && taskOf(request) === 'Count the files in src.')!;
    expect(memberAsk.here).toContain('You are a member named m1: the lead agent gave you the task');
    expect(memberAsk.tools.map((tool) => tool.name)).toEqual(['shell', 'python', 'read', 'write', 'edit', 'ask', 'remember', 'recall']);
    expect(asked.find((request) => !isMember(request))!.tools.map((tool) => tool.name)).toContain('member');
    void readFileSync;
  });

  it('with a browser apart, a member\'s pages are in it too, and the person\'s is not touched', async () => {
    const lead = (request: Request): Answer => (request.messages.some((one) => one.role === 'tool') ? said('Read.') : said('', [{ tool: 'member', args: { task: 'Read one page.' } }]));
    const usual = setup(lead, () => said('Read.'));
    const apart = setup(lead, () => said('Read.'), { cleanBrowser: true });
    for (const { session } of [usual, apart]) await session.send('Read a page.');
    const kept = ({ home }: typeof usual): string[] => readdirSync(join(home.root, 'browser'));
    expect(kept(usual)).toEqual([]);
    expect(kept(apart)).toEqual(['clean']);
  });

  it('more than there is room for wait in line, are shown so, and begin in order as others end; one stopped there never asks', async () => {
    const calls = ['One.', 'Two.', 'Three.', 'Four.'].map((task, n) => ({ tool: 'member', args: { task, name: `m${String(n + 1)}` } }));
    const begun: string[] = [];
    let let2 = (): void => {};
    const { session, home } = setup(
      (request) => (request.messages.some((one) => one.role === 'tool') ? said('All over.') : said('', calls)),
      async (request) => {
        begun.push(taskOf(request));
        if (begun.length === 2) await new Promise<void>((done) => (let2 = done));
        return said(`Answer to: ${taskOf(request)}`);
      },
      { places: new Places(1) },
    );
    const over = session.send('go');
    await expect.poll(() => begun, { timeout: LONG_MS }).toEqual(['One.', 'Two.']);
    expect(session.members().map((member) => [member.working, member.inLine, member.steps])).toEqual([[false, undefined, 0], [true, undefined, 0], [true, true, 0], [true, true, 0]]);
    const third = session.members()[2]!;
    session.stopMember(third.session);
    await expect.poll(() => session.members()[2]!.working, { timeout: LONG_MS }).toBe(false);
    let2();
    expect(await over).toEqual({ reason: 'done' });
    expect(begun).toEqual(['One.', 'Two.', 'Four.']);
    // Its record says what it was given and how it ended, as any other's.
    const record = readRecord(sessionFolder(home, third.session)).lines;
    expect(record.filter((line) => ['said', 'turn-start', 'turn-end'].includes(line.kind))).toMatchObject([{ kind: 'turn-start' }, { kind: 'said', text: 'Three.' }, { kind: 'turn-end', reason: 'stopped' }]);
    expect(check(record).broken).toEqual([]);
  });

  it('one that waits for the person has no place meanwhile: the next begins, and once answered it goes on before those not begun', async () => {
    const order: string[] = [];
    const answers = new Map<string, (answer: string) => void>();
    let end2 = (): void => {};
    const { session } = setup(
      (request) => (request.messages.some((one) => one.role === 'tool') ? said('All over.') : said('', ['One.', 'Two.', 'Three.'].map((task) => ({ tool: 'member', args: { task } })))),
      async (request) => {
        const task = taskOf(request);
        const told = request.messages.some((one) => one.role === 'tool');
        order.push(told ? `${task} answered` : task);
        // Two questions in one step: with one of them answered it still waits.
        if (task === 'One.' && !told) return said('', ['Left?', 'Right?'].map((question) => ({ tool: 'ask', args: { question } })));
        if (task === 'Two.') await new Promise<void>((done) => (end2 = done));
        return said('Over.');
      },
      { places: new Places(1), answer: (question) => new Promise((done) => answers.set(question, done)) },
    );
    const over = session.send('go');
    const standing = (): unknown => session.members().map((member) => [member.working, member.inLine === true]);
    await expect.poll(() => order, { timeout: LONG_MS }).toEqual(['One.', 'Two.']);
    expect(standing()).toEqual([[true, false], [true, false], [true, true]]);
    answers.get('Left?')!('Yes.');
    await new Promise((wait) => setTimeout(wait, 50));
    expect(standing()).toEqual([[true, false], [true, false], [true, true]]);
    answers.get('Right?')!('No.');
    await expect.poll(standing, { timeout: LONG_MS }).toEqual([[true, true], [true, false], [true, true]]);
    end2();
    expect(await over).toEqual({ reason: 'done' });
    expect(order).toEqual(['One.', 'Two.', 'One. answered', 'Three.']);
  });

  it('a permission asked for is waited for in the same way, and one stopped while it waits leaves the place to others', async () => {
    const begun: string[] = [];
    const { session, home } = setup(
      (request) => (request.messages.some((one) => one.role === 'tool') ? said('All over.') : said('', ['One.', 'Two.', 'Three.'].map((task) => ({ tool: 'member', args: { task } })))),
      async (request) => {
        const task = taskOf(request);
        if (!request.messages.some((one) => one.role === 'tool')) begun.push(task);
        return task === 'Three.' || request.messages.some((one) => one.role === 'tool') ? said('Over.') : said('', [{ tool: 'shell', args: { command: 'echo hi > made.txt' } }]);
      },
      { places: new Places(1), mode: 'careful', ask: (_question, signal) => new Promise((done) => signal.addEventListener('abort', () => done(undefined), { once: true })) },
    );
    const over = session.send('go');
    // Two of them wait for a word that does not come, and the third is done meanwhile.
    await expect.poll(() => session.members().map((member) => member.working), { timeout: LONG_MS }).toEqual([true, true, false]);
    expect(begun).toEqual(['One.', 'Two.', 'Three.']);
    for (const member of session.members()) if (member.working) session.stopMember(member.session);
    expect(await over).toEqual({ reason: 'done' });
    for (const member of session.members()) expect(check(readRecord(sessionFolder(home, member.session)).lines).broken).toEqual([]);
  });

  it('the person speaks to one: it does not wait in line', async () => {
    let hold = true;
    const heard: string[] = [];
    const { session } = setup(
      (request) => (request.messages.some((one) => one.role === 'tool') ? said('Given.') : said('', ['One.', 'Two.'].map((task) => ({ tool: 'member', args: { task, wait: false } })))),
      async (request) => {
        const last = request.messages.findLast((one) => one.role === 'user')!;
        const text = last.role === 'user' && last.parts[0]?.type === 'text' ? last.parts[0].text : '';
        heard.push(text);
        while (text === 'Two.' && hold) await new Promise((wait) => setTimeout(wait, 10));
        return said('Ok.');
      },
      { places: new Places(1) },
    );
    await session.send('go');
    await expect.poll(() => heard, { timeout: LONG_MS }).toEqual(['One.', 'Two.']);
    session.tellMember(session.members()[0]!.session, 'And this.');
    await expect.poll(() => heard, { timeout: LONG_MS }).toEqual(['One.', 'Two.', 'And this.']);
    hold = false;
    await expect.poll(() => session.members().some((member) => member.working), { timeout: LONG_MS }).toBe(false);
  });

  it('as many as the computer has cores and memory for', () => {
    const GB = 2 ** 30;
    expect([placesOn(8, 8 * GB), placesOn(8, 7.6 * GB), placesOn(2, 16 * GB), placesOn(4, 2 * GB), placesOn(10, 16 * GB), placesOn(64, 512 * GB)]).toEqual([4, 4, 2, 2, 8, 12]);
  });

  it('stopping the lead\'s turn stops its members', async () => {
    const { session } = setup(
      () => said('', [{ tool: 'member', args: { task: 'Wait.' } }]),
      (_request, signal) =>
        new Promise((done) => {
          signal.addEventListener('abort', () => done({ said: [], calls: [], cost: {}, finish: 'stopped' }), { once: true });
          // Stopped once the member is at work.
          setTimeout(() => session.stop(), 0);
        }),
    );
    expect(await session.send('go')).toEqual({ reason: 'stopped' });
    const result = session.lines().find((line) => line.kind === 'result');
    expect(result).toMatchObject({ ok: false, text: expect.stringMatching(/^Member \S+: stopped, 0 steps\.$/) as unknown });
  });

  it('an undo stops the members it does not wait for, before anything is put back', async () => {
    let asked = false;
    let ended = false;
    const { session } = setup(
      (request) => (request.messages.some((one) => one.role === 'tool') ? said('It works on it.') : said('', [{ tool: 'member', args: { task: 'Wait.', wait: false } }])),
      (_request, signal) =>
        new Promise((over) => {
          asked = true;
          signal.addEventListener('abort', () => setTimeout(() => ((ended = true), over({ said: [], calls: [], cost: {}, finish: 'stopped' })), 50), { once: true });
        }),
    );
    expect(await session.send('go')).toEqual({ reason: 'done' });
    await expect.poll(() => asked, { timeout: LONG_MS }).toBe(true);
    expect((await session.planUndo(0)).members).toBe(1);
    await session.undo(0);
    expect(ended).toBe(true);
    expect(session.members().some((member) => member.working)).toBe(false);
    // The conversation as it is now never gave that task: how it ended is not told there.
    await session.send('Something else.');
    expect(session.lines().some((line) => line.kind === 'said' && line.who === 'app')).toBe(false);
  });

  it('members working at the same time spend from one purse, the lead\'s; reopened, the lead still counts them', async () => {
    let leadTurn = 0;
    const { session, home, project } = setup(
      () => {
        leadTurn += 1;
        return leadTurn === 1 ? said('', [{ tool: 'member', args: { task: 'One.' } }, { tool: 'member', args: { task: 'Two.' } }]) : said('Ok.');
      },
      async () => {
        await new Promise((wait) => setTimeout(wait, 20));
        return said('', [{ tool: 'shell', args: { command: 'true' } }]);
      },
    );
    session.setBudget(500);
    // The lead's own spending is one question (110): only its members' spending can have emptied the purse.
    expect(await session.send('go')).toEqual({ reason: 'budget' });
    const members = session.lines().flatMap((line) => (line.kind === 'result' && line.session !== undefined ? [line.session] : []));
    expect(members).toHaveLength(2);
    const spentBy = (id: string): number => readRecord(sessionFolder(home, id)).lines.reduce((sum, line) => sum + (line.kind === 'model' ? (line.in ?? 0) + (line.out ?? 0) : 0), 0);
    const total = 110 + spentBy(members[0]!) + spentBy(members[1]!);
    // Each asks only while something is left: at most one question each past the purse.
    expect(total).toBeGreaterThanOrEqual(500);
    expect(total).toBeLessThanOrEqual(500 + 2 * 110);
    // What a face adds to the session's own record to say where the purse stands.
    expect(session.spent()).toEqual({ all: total, beside: total - 110, limit: 500 });
    for (const id of members) expect(readRecord(sessionFolder(home, id)).lines.find((line) => line.kind === 'turn-end')).toMatchObject({ reason: 'budget' });
    await session.close();
    open.splice(open.indexOf(session), 1);
    const model: Model = { ask: async () => said('Should not be asked.') };
    const again = openSession({ home, project, model, id: session.id, confinement: notShutIn, snapshots: false, shell: posixShell, env: process.env, timeZone: 'UTC', now: still });
    open.push(again);
    expect(await again.send('more')).toEqual({ reason: 'budget' });
  });

  it('a member works under the lead\'s mode: read-only for the lead is read-only for its members', async () => {
    let leadTurn = 0;
    const { home, project, session } = setup(
      () => {
        leadTurn += 1;
        return leadTurn === 1 ? said('', [{ tool: 'member', args: { task: 'Write m.txt.' } }]) : said('Done.');
      },
      (request) => (request.messages.some((message) => message.role === 'tool') ? said('Could not.') : said('', [{ tool: 'write', args: { path: 'm.txt', content: 'x' } }])),
    );
    session.setMode('read-only');
    await session.send('Have a member write a file.');
    expect(existsSync(join(project, 'm.txt'))).toBe(false);
    const result = session.lines().find((line) => line.kind === 'result' && line.session !== undefined);
    const member = readRecord(sessionFolder(home, result?.kind === 'result' ? result.session! : '')).lines;
    expect(member.find((line) => line.kind === 'gate')).toMatchObject({ allow: false });
  });

  it('a mode chosen while members work reaches them before their next step', async () => {
    let leadTurn = 0;
    let release!: () => void;
    const held = new Promise<void>((resolve) => (release = resolve));
    let memberAsked!: () => void;
    const memberStarted = new Promise<void>((resolve) => (memberAsked = resolve));
    const { project, session } = setup(
      () => {
        leadTurn += 1;
        return leadTurn === 1 ? said('', [{ tool: 'member', args: { task: 'Write m.txt.' } }]) : said('Done.');
      },
      async (request) => {
        if (request.messages.some((message) => message.role === 'tool')) return said('Could not.');
        memberAsked();
        await held;
        return said('', [{ tool: 'write', args: { path: 'm.txt', content: 'x' } }]);
      },
    );
    const turn = session.send('Have a member write a file.');
    await memberStarted;
    session.setMode('read-only');
    release();
    await turn;
    expect(existsSync(join(project, 'm.txt'))).toBe(false);
  });

  it('from code: a Python script gives tasks to members in threads, at the same time; recorded under its call, out of the lead\'s context', async () => {
    let leadTurn = 0;
    let running = 0;
    let most = 0;
    const script = [
      'import threading',
      'answers = {}',
      'def give(task): answers[task] = sccode.call("member", {"task": task})["text"].split("\\n\\n")[-1]',
      'threads = [threading.Thread(target=give, args=(task,)) for task in ["Count A.", "Count B."]]',
      'for thread in threads: thread.start()',
      'for thread in threads: thread.join()',
      'print(sorted(answers.values()))',
    ].join('\n');
    const { session, asked } = setup(
      () => {
        leadTurn += 1;
        return leadTurn === 1 ? said('', [{ tool: 'python', args: { code: script } }]) : said('Both counted.');
      },
      async (request) => {
        running += 1;
        most = Math.max(most, running);
        await new Promise((wait) => setTimeout(wait, 300));
        running -= 1;
        return said(`Answer to: ${taskOf(request)}`);
      },
    );
    await session.send('Count both.');
    expect(most).toBe(2);
    const lines = session.lines();
    const nested = lines.filter((line) => line.kind === 'call' && line.parent === 'c1.1');
    expect(nested.map((line) => (line.kind === 'call' ? line.tool : ''))).toEqual(['member', 'member']);
    expect(lines.filter((line) => line.kind === 'result' && line.call.startsWith('c1.1.') && line.session !== undefined)).toHaveLength(2);
    const lead = asked.filter((request) => !isMember(request));
    const seen = JSON.stringify(lead[1]!.messages);
    expect(seen).toContain("['Answer to: Count A.', 'Answer to: Count B.']");
    expect(seen).not.toContain('c1.1.1');
    expect(lead[0]!.system).toContain('member: your own tools, from code');
  });

  it('a member\'s Python imports the library as the lead\'s does, with what there is for it', async () => {
    const { session, asked } = setup(
      (request) => (request.messages.length > 2 ? said('Done.') : said('', [{ tool: 'member', args: { task: 'List them.' } }])),
      (request) => (request.messages.some((message) => message.role === 'assistant') ? said('Listed.') : said('', [{ tool: 'python', args: { code: 'from sccode import list as entries\nprint([one["name"] for one in entries("web")])' } }])),
    );
    expect(await session.send('What is there?')).toEqual({ reason: 'done' });
    expect(JSON.stringify(asked.filter(isMember).at(-1)!.messages)).toContain("'web.fetch'");
  });
});

describe('members not waited for', () => {
  const until = async (check: () => boolean, ms = LONG_MS): Promise<void> => {
    const end = Date.now() + ms;
    while (!check()) {
      if (Date.now() > end) throw new Error('waited too long');
      await new Promise((wait) => setTimeout(wait, 20));
    }
  };
  const appSaid = (session: Session): string[] => session.lines().flatMap((line) => (line.kind === 'said' && line.who === 'app' && line.text !== undefined ? [line.text] : []));

  it('the call comes back at once; when the member ends, the lead is told with its answer, before its next question', async () => {
    let release!: () => void;
    const held = new Promise<void>((resolve) => (release = resolve));
    let leadTurn = 0;
    const { session } = setup(
      () => {
        leadTurn += 1;
        return leadTurn === 1 ? said('', [{ tool: 'member', args: { task: 'Read the README.', wait: false } }]) : said(leadTurn === 2 ? 'It works on it.' : 'Noted.');
      },
      async () => {
        await held;
        return said('The README says: use pnpm.');
      },
    );
    await session.send('Have a member read the README; do not wait.');
    const result = session.lines().find((line) => line.kind === 'result' && line.call === 'c1.1');
    expect(result).toMatchObject({ ok: true, text: expect.stringMatching(/^Member \S+ is working on it; you are told when it ends\.$/) as unknown });
    release();
    await expect.poll(() => session.members().map((member) => (member.working ? 'working' : member.ended)), { timeout: LONG_MS }).toEqual(['done']);
    await session.send('What did it find?');
    expect(appSaid(session)[0]).toMatch(/^Member \S+: done, 0 steps\.\n\nThe README says: use pnpm\.$/);
  });

  it('not waited for: when it ends, a turn of the program\'s tells the lead; sent back from code, it goes on; member.list shows it', async () => {
    let leadTurn = 0;
    let memberTurn = 0;
    const { session } = setup(
      (request) => {
        leadTurn += 1;
        if (leadTurn === 1) return said('', [{ tool: 'member', args: { task: 'Count the files.', wait: false } }]);
        if (leadTurn === 2) return said('Waiting.');
        if (leadTurn === 3) {
          const name = /Member (\S+):/.exec(JSON.stringify(request.messages))?.[1] ?? '';
          return said('', [{ tool: 'shell', args: { command: `sccode call member '{"to":"${name}","task":"Now count the folders.","wait":false}' && sleep 0.5 && sccode call member.list` } }]);
        }
        return said('Done.');
      },
      async () => {
        memberTurn += 1;
        return said(memberTurn === 1 ? '12 files.' : '3 folders.');
      },
    );
    await session.send('Count, tell me when done.');
    await until(() => session.lines().filter((line) => line.kind === 'turn-start').length >= 2);
    await until(() => !session.running && session.lines().filter((line) => line.kind === 'turn-end').length >= 2);
    expect(session.lines().filter((line) => line.kind === 'turn-start')[1]).toMatchObject({ by: 'app' });
    const listed = session.lines().find((line) => line.kind === 'result' && line.call === 'c2.1');
    expect(listed?.kind === 'result' ? listed.text : '').toMatch(/^Member m1 goes on with it; you are told when it ends\.\nm1 · (working|ended \(done\)) · \d+ steps? · \d+ tokens · session \S+, turn \d · [^·]+ · told since: Now count the folders\./);
    await until(() => appSaid(session).some((text) => text.includes('3 folders.')));
  });

  it('a goal waits for a member that is to wake it, and goes on with what it reports', async () => {
    let release!: () => void;
    const held = new Promise<void>((resolve) => (release = resolve));
    let leadTurn = 0;
    const { session } = setup(
      () => {
        leadTurn += 1;
        if (leadTurn === 1) return said('', [{ tool: 'member', args: { task: 'Count the files.', wait: false } }]);
        if (leadTurn === 2) return said('Waiting.');
        return leadTurn === 3 ? said('', [{ tool: 'shell', args: { command: `sccode call goal.done '{"summary":"Counted."}'` } }]) : said('Done.');
      },
      async () => {
        await held;
        return said('12 files.');
      },
    );
    session.setGoal('Count the files.', { turns: 9 });
    await until(() => !session.running && leadTurn === 2);
    await new Promise((wait) => setTimeout(wait, 100));
    expect(leadTurn).toBe(2);
    release();
    await until(() => session.goal()?.state === 'done');
    expect(session.lines().filter((line) => line.kind === 'turn-start')).toHaveLength(2);
    expect(appSaid(session).at(-1)).toMatch(/^Member m1: done, 0 steps\.\n\n12 files\.$/);
  });

  it('one that ends while a command of its goes on: the command is not ended with it, and what comes of it is told', async () => {
    let memberAsks = 0;
    let leadAsks = 0;
    const { session, project } = setup(
      () => {
        leadAsks += 1;
        return leadAsks === 1 ? said('', [{ tool: 'member', args: { task: 'Run the tests.', name: 'w' } }]) : said(leadAsks === 2 ? 'They still run.' : 'They passed.');
      },
      () => {
        memberAsks += 1;
        return memberAsks === 1 ? said('', [{ tool: 'shell', args: { command: 'while [ ! -e go ]; do sleep 0.05; done; echo passed > out.txt' } }]) : said(memberAsks === 2 ? 'The tests still run.' : 'All tests pass.');
      },
      { defaultTimeout: 0.3 },
    );
    await session.send('Have a member run the tests.');
    const given = session.lines().find((line) => line.kind === 'result' && line.call === 'c1.1');
    expect(given?.kind === 'result' ? given.text : '').toMatch(/^Member w: done, 1 step\. Still running in its background: c1\.1 \(while .*\)\. It goes on when that ends, and you are told\.\n\nThe tests still run\.$/);
    writeFileSync(join(project, 'go'), '');
    await until(() => session.lines().filter((line) => line.kind === 'turn-end').length >= 2);
    expect(existsSync(join(project, 'out.txt'))).toBe(true);
    expect(appSaid(session)[0]).toMatch(/^Member w: done, 0 steps\.\n\nAll tests pass\.$/);
  });

  const TESTS = 'while [ ! -e go ]; do sleep 0.05; done; echo passed > out.txt';
  /** A lead whose member starts the tests in the background, ends its turn, and goes on when they end. */
  const testing = (args: Readonly<Record<string, unknown>>) => {
    let leadAsks = 0;
    let memberAsks = 0;
    return setup(
      () => ((leadAsks += 1) === 1 ? said('', [{ tool: 'member', args: { task: 'Run the tests.', name: 'w', ...args } }]) : said('Ok.')),
      () => ((memberAsks += 1) === 1 ? said('', [{ tool: 'shell', args: { command: TESTS, background: true, wake: true } }]) : said(memberAsks === 2 ? 'They run.' : 'All tests pass.')),
    );
  };
  const stops = (session: Session): void => {
    session.at(session.members()[0]!.session)!.stopJob('c1.1');
  };
  const ends = (session: Session): number => session.lines().filter((line) => line.kind === 'turn-end').length;

  it.each([
    ['waited for', {}, 2],
    ['not waited for', { wait: false }, 3],
  ])('one that goes on when its command ends (%s): what comes of it begins a turn of its lead', async (_how, args, turns) => {
    const { session, project } = testing(args);
    await session.send('Have a member run the tests.');
    await until(() => ends(session) === turns - 1 && !session.running);
    writeFileSync(join(project, 'go'), '');
    await until(() => ends(session) === turns);
    expect(appSaid(session).at(-1)).toMatch(/^Member w: done, 0 steps\.\n\nAll tests pass\.$/);
  });

  it.each([
    ['stopped it', {}, stops],
    ['stopped it, its lead not waiting', { wait: false }, stops],
    ['set read-only', {}, (session: Session): void => session.setMode('read-only')],
  ])('one whose command the person ended (%s) does not go on: its lead begins no turn, and is told with what they say next', async (_how, args, by) => {
    const { session, asked } = testing(args);
    await session.send('Have a member run the tests.');
    await until(() => ends(session) === ('wait' in args ? 2 : 1) && !session.running && session.jobList().length === 0 && session.members()[0]?.working === false);
    const had = asked.length;
    by(session);
    // Windows takes a while to end what a command began.
    await until(() => (session.at(session.members()[0]!.session)?.jobList() ?? []).every((job) => job.ended !== undefined));
    await new Promise((wait) => setTimeout(wait, 700));
    expect([asked.length, session.running]).toEqual([had, false]);
    await session.send('And now?');
    expect(appSaid(session).filter((text) => text.includes('did not go on'))).toEqual([expect.stringMatching(/^Member w did not go on: c1\.1 was stopped \((?:by the person|the person set read-only)\).*: while /)]);
    await session.send('And now?');
    expect(appSaid(session).filter((text) => text.includes('did not go on'))).toHaveLength(1);
    expect(exportMarkdown(session.lines(), '', 'zh').split('\n')).toContain(`  - 已停止：${by === stops ? '用户停止' : '权限改为只读'}`);
  });

  it.each([
    ['stopped its lead', async (session: Session) => {
      const turn = session.send('Go on.');
      await until(() => session.running && session.lines().some((line) => line.kind === 'turn-start' && line.n === 2));
      session.stop();
      expect(await turn).toMatchObject({ reason: 'stopped' });
    }],
    ['took back the turn it was given in', async (session: Session) => void (await session.undo(0))],
  ])('one that waits for its command when the person %s does not go on, nor its lead: that it did not is told with what they say next', async (how, by) => {
    let leadAsks = 0;
    let memberAsks = 0;
    const { session, project, asked } = setup(
      (_request, signal) => ((leadAsks += 1) === 1 ? said('', [{ tool: 'member', args: { task: 'Run the tests.', name: 'w' } }]) : how === 'stopped its lead' && leadAsks === 3 ? new Promise((done) => signal.addEventListener('abort', () => done({ said: [], calls: [], cost: {}, finish: 'stopped' }), { once: true })) : said('Ok.')),
      () => ((memberAsks += 1) === 1 ? said('', [{ tool: 'shell', args: { command: TESTS, background: true, wake: true } }]) : said(memberAsks === 2 ? 'They run.' : 'All tests pass.')),
    );
    await session.send('Have a member run the tests.');
    expect(session.members()[0]).toMatchObject({ working: false });
    await by(session);
    const had = asked.length;
    const its = session.at(session.members()[0]!.session)!;
    expect(its.jobs()).toBe(1);
    writeFileSync(join(project, 'go'), '');
    await until(() => its.jobs() === 0);
    await new Promise((wait) => setTimeout(wait, 700));
    expect([asked.length, session.running]).toEqual([had, false]);
    if (how === 'stopped its lead') {
      await session.send('And now?');
      expect(appSaid(session).filter((text) => text.includes('did not go on'))).toEqual([expect.stringMatching(/^Member w did not go on: c1\.1 ended with exit code 0(?: after \d+ s)?: while /)]);
    }
  });

  it('one the person speaks to after they stopped its lead goes on when its command ends, and its lead begins no turn', async () => {
    let leadAsks = 0;
    let memberAsks = 0;
    const { session, project } = setup(
      (_request, signal) => ((leadAsks += 1) === 1 ? said('', [{ tool: 'member', args: { task: 'Run the tests.', name: 'w' } }]) : leadAsks === 3 ? new Promise((done) => signal.addEventListener('abort', () => done({ said: [], calls: [], cost: {}, finish: 'stopped' }), { once: true })) : said('Ok.')),
      () => ((memberAsks += 1) === 1 ? said('', [{ tool: 'shell', args: { command: TESTS, background: true, wake: true } }]) : said(memberAsks < 4 ? 'They run.' : 'All tests pass.')),
    );
    await session.send('Have a member run the tests.');
    const turn = session.send('Go on.');
    await until(() => leadAsks === 3);
    session.stop();
    await turn;
    await session.tellMember(session.members()[0]!.session, 'How far?');
    await until(() => memberAsks === 3 && session.members()[0]?.working === false);
    writeFileSync(join(project, 'go'), '');
    await until(() => memberAsks === 4 && session.members()[0]?.working === false);
    await new Promise((wait) => setTimeout(wait, 300));
    expect([leadAsks, session.running]).toEqual([3, false]);
    await session.send('And now?');
    expect(appSaid(session).slice(-2)).toEqual([expect.stringMatching(/^Member w: done, 0 steps\.\n\nAll tests pass\.$/), 'The person stopped your last turn before it was done.']);
  });

  it('what the person asks of one that waits for its command begins no turn of its lead; what comes of the command does', async () => {
    const { session, asked, project } = testing({ wait: false });
    await session.send('Have a member run the tests.');
    await until(() => ends(session) === 2 && !session.running && session.members()[0]?.working === false);
    const had = asked.filter((request) => !isMember(request)).length;
    await session.tellMember(session.members()[0]!.session, 'How far?');
    await until(() => session.members()[0]?.working === false && asked.filter(isMember).length === 3);
    await new Promise((wait) => setTimeout(wait, 200));
    expect([asked.filter((request) => !isMember(request)).length, session.running]).toEqual([had, false]);
    writeFileSync(join(project, 'go'), '');
    await until(() => ends(session) >= 3);
  });

  it('one that ends without a word: said so, not what it said on the way taken for its answer', async () => {
    let memberAsks = 0;
    let leadAsks = 0;
    const { session } = setup(
      () => ((leadAsks += 1) === 1 ? said('', [{ tool: 'member', args: { task: 'Look.', name: 'w' } }]) : said('Ok.')),
      () => ((memberAsks += 1) === 1 ? said('The files first.', [{ tool: 'shell', args: { command: 'true' } }]) : said('')),
    );
    await session.send('go');
    const given = session.lines().find((line) => line.kind === 'result' && line.call === 'c1.1');
    expect(given?.kind === 'result' ? given.text : '').toBe('Member w: done, 1 step. It wrote no last answer; what follows is what it said on the way.\n\nThe files first.');
  });

  it.each([
    ['asked on, as its answer seemed to name a next step', said('All three are fixed; the tests pass. Let me check them again.'), said('That is all.'), 'That is all.', ''],
    ['asked on, and nothing came then: the lead is told that the step was not done', said('All three are fixed; the tests pass. Let me check them again.'), said(''), '', ' Its last answer named a next step, and nothing of that step was done.'],
    ['cut off at its length, and gone on from', { ...said('All three are fixed; the tests'), finish: 'cut' as const }, said('pass.'), 'pass.', ''],
  ])('all it said since its last step is its report: %s', async (_how, first, then, end, left) => {
    let memberAsks = 0;
    let leadAsks = 0;
    const { session } = setup(
      () => ((leadAsks += 1) === 1 ? said('', [{ tool: 'member', args: { task: 'Fix them.', name: 'w' } }]) : said('Ok.')),
      () => ((memberAsks += 1) === 1 ? said('The files first.', [{ tool: 'shell', args: { command: 'true' } }]) : memberAsks === 2 ? first : then),
    );
    await session.send('go');
    const given = session.lines().find((line) => line.kind === 'result' && line.call === 'c1.1');
    const report = first.said.flatMap((part) => (part.type === 'text' ? [part.text] : [])).join('');
    expect(given?.kind === 'result' ? given.text : '').toBe(`Member w: done, 1 step.${left}\n\n${report}${end === '' ? '' : `\n\n${end}`}`);
  });

  it.each([true, false])('sccode stopped while it worked (waited for: %s): opened again, the lead is told what became of it, once', async (wait) => {
    let leadAsks = 0;
    const { session, home, project, model } = setup(
      () => ((leadAsks += 1) === 1 ? said('', [{ tool: 'member', args: { task: 'Change it.', name: 'w', ...(wait ? {} : { wait: false }) } }]) : said('Ok.')),
      (request, signal) => (request.messages.some((one) => one.role === 'tool') ? new Promise((done) => signal.addEventListener('abort', () => done({ said: [], calls: [], cost: {}, finish: 'stopped' }), { once: true })) : said('', [{ tool: 'write', args: { path: 'by-member.txt', content: 'x' } }])),
    );
    const turn = session.send('go');
    await until(() => existsSync(join(project, 'by-member.txt')) && (wait || !session.running));
    // As a crash leaves it: the records as they stand now, in a home of their own.
    const crashed = join(mkdtempSync(join(tmpdir(), 'sccode-member-')), '.sccode');
    made.push(crashed);
    await until(() => session.members()[0]?.steps === 1 && session.members()[0]?.edited.length === 1);
    asCrashed(home.root, crashed);
    for (const id of [session.id, session.members()[0]!.session]) rmSync(sessionFolder(openHome(crashed, APP_SEED), id).lock, { force: true });
    await session.close();
    await turn;
    const again = openSession({ home: openHome(crashed, APP_SEED), id: session.id, project, model, confinement: notShutIn, snapshots: false, shell: posixShell, env: process.env, timeZone: 'UTC', now: still });
    open.push(again);
    await again.send('What became of it?');
    await again.send('And now?');
    const told = appSaid(again).filter((text) => text.startsWith('Member w: '));
    expect(told).toEqual(['Member w: lost (sccode stopped while it worked), 1 step. It edited by-member.txt.\n\nIt keeps all it did: given more in `to`, it goes on from there.']);
    if (wait) expect(again.lines().find((line) => line.kind === 'result' && line.call === 'c1.1')).toMatchObject({ lost: true, text: expect.stringContaining('it may have done part of its work') as unknown });
  });

  it('in the order they were given their work, however they ended; opened again too', async () => {
    let leadTurn = 0;
    const ended: string[] = [];
    const { home, project, session, model } = setup(
      () => {
        leadTurn += 1;
        return leadTurn === 1 ? said('', ['one', 'two', 'three'].map((name) => ({ tool: 'member', args: { task: `Look at ${name}.`, name } }))) : said('Looked.');
      },
      // The last to begin ends first.
      async (request) => {
        const name = /Look at (\w+)\./.exec(taskOf(request))![1]!;
        const after = { one: 2, two: 1, three: 0 }[name]!;
        await came(() => ended.length === after);
        // Its result is in the record before the next one's.
        await came(() => session.lines().filter((line) => line.kind === 'result').length === after);
        ended.push(name);
        return said('Seen.');
      },
    );
    await session.send('Look at the three.');
    expect(ended).toEqual(['three', 'two', 'one']);
    expect(session.members().map((one) => one.name)).toEqual(['one', 'two', 'three']);
    await session.close();
    const again = openSession({ home, project, model, id: session.id, confinement: notShutIn, snapshots: false, shell: posixShell, env: process.env, timeZone: 'UTC', now: still });
    open.push(again);
    expect(again.members().map((one) => one.name)).toEqual(['one', 'two', 'three']);
  });

  it('its report came back with a later call: opened again, the lead is not told of it once more', async () => {
    let leadAsks = 0;
    const { session, home, project, model } = setup(
      () => {
        leadAsks += 1;
        if (leadAsks === 1) return said('', [{ tool: 'member', args: { task: 'Count the files.', name: 'w', wait: false } }]);
        return leadAsks === 2 ? said('', [{ tool: 'member', args: { to: 'w', task: 'And the folders.' } }]) : said('Ok.');
      },
      async () => (await new Promise((wait) => setTimeout(wait, 100)), said('12 files, 3 folders.')),
    );
    await session.send('Count both.');
    expect(session.lines().find((line) => line.kind === 'result' && line.call === 'c1.2')).toMatchObject({ ok: true, text: expect.stringMatching(/^Member w: done/) as unknown });
    const before = appSaid(session).length;
    await session.close();
    const again = openSession({ home, id: session.id, project, model, confinement: notShutIn, snapshots: false, shell: posixShell, env: process.env, timeZone: 'UTC', now: still });
    open.push(again);
    await again.send('Thanks.');
    expect(appSaid(again)).toHaveLength(before);
  });

  it('given more as its turn is being closed: the call that waits comes back with the answer to that, not with the one before', async () => {
    // What follows the member's first turn is held until the lead has given it more.
    let closing!: () => void;
    const first = new Promise<void>((resolve) => (closing = resolve));
    let given!: () => void;
    const more = new Promise<void>((resolve) => (given = resolve));
    const spare = mkdtempSync(join(tmpdir(), 'sccode-member-'));
    made.push(spare);
    let session!: Session;
    const history: History = {
      ...openHistory(openHome(join(spare, '.sccode'), APP_SEED)),
      async keep(message) {
        if (message.startsWith('changes found after turn 1 ') && !message.includes(session.id)) {
          closing();
          await more;
        }
        return undefined;
      },
    };
    let leadTurn = 0;
    let memberTurn = 0;
    ({ session } = setup(
      async () => {
        leadTurn += 1;
        if (leadTurn === 1) return said('', [{ tool: 'member', args: { task: 'Count the files.', wait: false } }]);
        if (leadTurn === 2) {
          await first;
          setTimeout(given, 100);
          return said('', [{ tool: 'member', args: { to: 'm1', task: 'Now count the folders.' } }]);
        }
        return said('Done.');
      },
      () => {
        memberTurn += 1;
        return said(memberTurn === 1 ? '12 files.' : '3 folders.');
      },
      { history },
    ));
    await session.send('Count both.');
    const result = session.lines().find((line) => line.kind === 'result' && line.call === 'c1.2');
    expect(result).toMatchObject({ ok: true, text: 'Member m1: done, 0 steps.\n\n3 folders.' });
    // What came of its first task is told as well, once.
    expect(appSaid(session)).toEqual(['Member m1: done, 0 steps.\n\n12 files.']);
  });

  it('turns without a step while a member works are none of those a goal is paused for', async () => {
    let answers = 0;
    let done!: () => void;
    const working = new Promise<void>((resolve) => (done = resolve));
    const { session } = setup(
      () => {
        answers += 1;
        if (answers === 1) return said('', [{ tool: 'member', args: { task: 'Count the files.', wait: false } }]);
        // It ends in the fifth turn beside it.
        if (answers === 6) done();
        return said('Seen.');
      },
      async () => (await working, said('Twelve.')),
      { goalWaits: 30, now: () => new Date() },
    );
    session.setGoal('Count them.', {});
    await until(() => session.goal()?.state === 'paused' && !session.running);
    expect(session.goal()).toMatchObject({ why: 'three turns in a row took no step, now waiting for the person' });
    // Those five, and three; one more where the member took longer to end than the goal waited.
    const turns = session.lines().filter((line) => line.kind === 'turn-start').length;
    expect(turns).toBeGreaterThanOrEqual(8);
    expect(turns).toBeLessThanOrEqual(9);
  });

  it('a goal that waits for a member is paused by a stop, the member stopped with it', async () => {
    let leadTurn = 0;
    const { session } = setup(
      () => {
        leadTurn += 1;
        return leadTurn === 1 ? said('', [{ tool: 'member', args: { task: 'Count the files.', wait: false } }]) : said('Waiting.');
      },
      (_request, signal) => new Promise((over) => signal.addEventListener('abort', () => over({ said: [], calls: [], cost: {}, finish: 'stopped' }), { once: true })),
    );
    session.setGoal('Count the files.', { turns: 9 });
    await until(() => !session.running && leadTurn === 2 && session.members()[0]?.working === true);
    session.stop();
    await until(() => session.members()[0]?.working === false);
    await new Promise((wait) => setTimeout(wait, 100));
    expect(session.goal()).toMatchObject({ state: 'paused', why: 'the person stopped it' });
    expect(leadTurn).toBe(2);
  });

  it('a goal that waits for a member goes on when the person stops that member', async () => {
    let leadTurn = 0;
    const { session } = setup(
      () => {
        leadTurn += 1;
        if (leadTurn === 1) return said('', [{ tool: 'member', args: { task: 'Count the files.', wait: false } }]);
        if (leadTurn === 2) return said('Waiting.');
        return leadTurn === 3 ? said('', [{ tool: 'shell', args: { command: `sccode call goal.done '{"summary":"Counted."}'` } }]) : said('Done.');
      },
      (_request, signal) => new Promise((over) => signal.addEventListener('abort', () => over({ said: [], calls: [], cost: {}, finish: 'stopped' }), { once: true })),
    );
    session.setGoal('Count the files.', { turns: 9 });
    await until(() => !session.running && leadTurn === 2 && session.members()[0]?.working === true);
    session.stopMember(session.members()[0]!.session);
    await until(() => session.goal()?.state === 'done');
    expect(appSaid(session).filter((text) => text.startsWith('Member'))).toEqual(['Member m1: stopped, 0 steps.']);
  });

  it.skipIf(process.platform === 'win32')('told more while a command of its runs: what it was given stays, the command goes on without holding the words back, and what it did can be read on the way', async () => {
    let leadTurn = 0;
    let steps = 0;
    let heard = 0;
    const seen: string[] = [];
    let id = '';
    const { session } = setup(
      async (request) => {
        leadTurn += 1;
        const last = request.messages.at(-1)!;
        seen.push(last.role === 'tool' && last.parts?.[0]?.type === 'text' ? last.parts[0].text : '');
        if (leadTurn === 1) return said('', [{ tool: 'member', args: { name: 'api', task: 'Check the timeouts.', wait: false } }]);
        if (leadTurn === 2) {
          await came(() => steps === 1 && session.members()[0]!.lately.some((one) => one.began !== undefined && one.result === undefined));
          id = session.members()[0]!.session;
          return said('', [{ tool: 'recall', args: { session: id, turn: 1 } }]);
        }
        if (leadTurn === 3) return said('', [{ tool: 'member', args: { to: 'api', task: 'Hand in what you have.', wait: false } }]);
        return said('Ok.');
      },
      async (request) => {
        steps += 1;
        if (steps === 1) return said('', [{ tool: 'shell', args: { command: 'sleep 20' } }]);
        if (steps === 2) {
          heard = performance.now();
          expect(JSON.stringify(request.messages.at(-1))).toContain('Hand in what you have.');
          expect(session.members()[0]).toMatchObject({ task: 'Check the timeouts.', latest: { who: 'lead', text: 'Hand in what you have.', joins: true }, working: true });
        }
        return said('Half of it: 5 s and 10 s. Which one holds?');
      },
      { mode: 'trust', letGoMs: 200 },
    );
    const from = performance.now();
    await session.send('Go.');
    await came(() => heard > 0);
    expect(heard - from).toBeLessThan(15_000);
    expect(seen[2]).toContain('… still running');
    expect(seen[2]).not.toContain('✓');
    const gates = session.lines().flatMap((line) => (line.kind === 'gate' ? [line.rule] : []));
    expect(gates).toContain('own-member-at-work');
    session.stop();
  }, 40_000);

  it('told more, and then sent on: what came last is told, not what it was told before that', async () => {
    let leadTurn = 0;
    let turns = 0;
    const seen: unknown[] = [];
    const { home, session } = setup(
      async () => {
        leadTurn += 1;
        if (leadTurn === 1) return said('', [{ tool: 'member', args: { name: 'api', task: 'Check the timeouts.', wait: false } }]);
        if (leadTurn === 2) {
          await came(() => turns === 1);
          return said('', [{ tool: 'member', args: { to: 'api', task: 'The retries too.' } }]);
        }
        if (leadTurn === 3) return said('', [{ tool: 'member', args: { to: 'api', task: 'The 10 s hold.' } }]);
        return said('Done.');
      },
      async () => {
        turns += 1;
        if (turns === 1) {
          await came(() => session.members()[0]?.latest !== undefined);
          return said('', [{ tool: 'read', args: { path: 'a.md' } }]);
        }
        const { task, first, latest } = session.members()[0]!;
        seen.push({ task, first, latest });
        return said(turns === 2 ? '5 s or 10 s?' : 'All are 10 s now.');
      },
    );
    await session.send('Go.');
    // By the moment they were said the words are known to have reached the record: none stays on its way.
    const its = readRecord(sessionFolder(home, session.members()[0]!.session)).lines.filter((line) => line.kind === 'said' && line.who === 'lead');
    expect(its.map((line) => line.kind === 'said' && line.typedAt !== undefined)).toEqual([false, true, false]);
    expect(seen).toEqual([
      { task: 'Check the timeouts.', first: undefined, latest: { who: 'lead', text: 'The retries too.', joins: true } },
      { task: 'The 10 s hold.', first: 'Check the timeouts.', latest: { who: 'lead', text: 'The 10 s hold.', joins: false } },
    ]);
  });

  it('it ends with a question; answered in to, it goes on with all it had, and what it was made for is still told, opened again too', async () => {
    let leadTurn = 0;
    let turns = 0;
    const { home, project, session, model } = setup(
      () => {
        leadTurn += 1;
        if (leadTurn === 1) return said('', [{ tool: 'member', args: { name: 'api', task: 'Check the timeouts.' } }]);
        if (leadTurn === 2) return said('', [{ tool: 'member', args: { to: 'api', task: 'The 10 s hold.' } }]);
        return said('Done.');
      },
      (request) => {
        turns += 1;
        if (turns === 1) return said('5 s or 10 s?');
        expect(JSON.stringify(request.messages)).toContain('5 s or 10 s?');
        return said('All are 10 s now.');
      },
    );
    await session.send('Go.');
    const now = { task: 'The 10 s hold.', first: 'Check the timeouts.', latest: { who: 'lead', text: 'The 10 s hold.', joins: false }, last: 'All are 10 s now.' };
    expect(session.members()[0]).toMatchObject(now);
    expect(session.lines().flatMap((line) => (line.kind === 'gate' ? [line.rule] : []))).toEqual(['own-member', 'own-member']);
    await session.close();
    const again = openSession({ home, project, model, id: session.id, confinement: notShutIn, snapshots: false, shell: posixShell, env: process.env, timeZone: 'UTC', now: still });
    open.push(again);
    expect(again.members()[0]).toMatchObject(now);
  });

  it('words from the lead reach a working member as the lead\'s, never as the person\'s; a stop stops it', async () => {
    let leadTurn = 0;
    let memberAsked = 0;
    let memberId = '';
    const { home, session } = setup(
      () => {
        leadTurn += 1;
        if (leadTurn === 1) return said('', [{ tool: 'member', args: { task: 'Keep working.', wait: false } }]);
        if (leadTurn === 2) return said('', [{ tool: 'member', args: { to: 'm1', task: 'Also check the tests.', wait: false } }]);
        return said('Ok.');
      },
      async (_request, signal) => {
        memberAsked += 1;
        if (memberAsked === 1) return said('', [{ tool: 'shell', args: { command: 'sleep 0.6' } }]);
        await new Promise<void>((resolve) => signal.addEventListener('abort', () => resolve(), { once: true }));
        return { said: [], calls: [], cost: {}, finish: 'stopped' };
      },
    );
    await session.send('Start it, then add one thing.');
    await until(() => memberAsked >= 2);
    memberId = session.lines().flatMap((line) => (line.kind === 'result' && line.session !== undefined ? [line.session] : []))[0]!;
    session.stop();
    await until(() => readRecord(sessionFolder(home, memberId)).lines.some((line) => line.kind === 'turn-end'));
    const record = readRecord(sessionFolder(home, memberId)).lines;
    expect(record.find((line) => line.kind === 'said' && line.text === 'Also check the tests.')).toMatchObject({ who: 'lead' });
    expect(record.some((line) => line.kind === 'said' && line.who === 'person')).toBe(false);
    expect(record.find((line) => line.kind === 'turn-end')).toMatchObject({ reason: 'stopped' });
  });
});

describe('a member\'s model', () => {
  it('one of those set up, named when the task is given; the lead is told which there are; one not set up is said', async () => {
    const root = mkdtempSync(join(tmpdir(), 'sccode-member-'));
    made.push(root);
    const home = openHome(join(root, '.sccode'), APP_SEED);
    const project = join(root, 'project');
    mkdirSync(project);
    const lead: Request[] = [];
    const cheap: Request[] = [];
    let turn = 0;
    const main: Model = {
      async ask(request) {
        lead.push(request);
        turn += 1;
        if (turn === 1) return said('', [{ tool: 'member', args: { task: 'Count the files.', model: 'cheap' } }]);
        if (turn === 2) return said('', [{ tool: 'member', args: { task: 'Again.', model: 'nowhere' } }]);
        return said('Done.');
      },
    };
    const small: Model = { async ask(request) { cheap.push(request); return said('Three files.'); } };
    const session = openSession({
      home, project, model: main, modelName: 'main (m1)', confinement: notShutIn, snapshots: false, shell: posixShell, env: process.env, timeZone: 'UTC',
      modelChoices: {
        list: () => [{ name: 'main', model: 'm1', window: 200_000 }, { name: 'cheap', model: 'c1', window: 64_000 }],
        make: (name) => (name === 'cheap' ? { model: small, window: 64_000, label: 'cheap (c1)' } : { model: main, window: 200_000, label: 'main (m1)' }),
      },
    });
    open.push(session);
    await session.send('Count them.');
    expect(lead[0]!.system).toContain('- Models (member\'s model): main (m1, 200,000 tokens; yours now), cheap (c1, 64,000 tokens).');
    expect(cheap).toHaveLength(1);
    expect(taskOf(cheap[0]!)).toBe('Count the files.');
    const results = session.lines().filter((line) => line.kind === 'result');
    expect(results[0]).toMatchObject({ ok: true });
    const member = (results[0] as { session?: string }).session!;
    expect(readRecord(sessionFolder(home, member)).lines.find((line) => line.kind === 'said' && line.who === 'agent')).toMatchObject({ model: 'cheap (c1)' });
    // Shown by its name in the settings, as every model is.
    expect(session.members()[0]).toMatchObject({ session: member, model: 'cheap' });
    expect(results[1]).toMatchObject({ ok: false, text: 'There is no model "nowhere" set up; there are: main, cheap.' });
  });
});

describe('a member given this conversation', () => {
  it('sees the conversation so far, the person\'s words of this turn too, but not the step giving it the task', async () => {
    const root = mkdtempSync(join(tmpdir(), 'sccode-member-'));
    made.push(root);
    const home = openHome(join(root, '.sccode'), APP_SEED);
    const project = join(root, 'project');
    mkdirSync(project);
    const toMember: Request[] = [];
    let turn = 0;
    const model: Model = {
      async ask(request) {
        if (request.here?.includes('You are a member') === true) {
          toMember.push(request);
          return said('It is called notes.txt.');
        }
        turn += 1;
        if (turn === 1) return said('Noted.');
        if (turn === 2) return said('', [{ tool: 'shell', args: { command: 'echo looked' } }]);
        if (turn === 3) return said('Handing it on.', [{ tool: 'member', args: { task: 'Which file did the person mention?', conversation: true } }]);
        return said('Done.');
      },
    };
    const session = openSession({ home, project, model, confinement: notShutIn, snapshots: false, shell: posixShell, env: process.env, timeZone: 'UTC' });
    open.push(session);
    await session.send('The file is called notes.txt.');
    await session.send('Find out which file I meant, with a member.');
    const sent = JSON.stringify(toMember[0]!.messages);
    expect(sent).toContain('The file is called notes.txt.');
    expect(sent).toContain('Find out which file I meant, with a member.');
    expect(sent).toContain('looked');
    expect(sent).not.toContain('Handing it on.');
    const last = toMember[0]!.messages.at(-1)!;
    expect(last).toMatchObject({ role: 'user', who: 'lead' });
    const result = session.lines().find((line) => line.kind === 'result' && line.call === 'c2.2');
    const member = (result as { session?: string }).session!;
    expect(readRecord(sessionFolder(home, member)).lines[0]).toMatchObject({ kind: 'session', from: { session: session.id, turn: 2 } });
    expect(check(readRecord(sessionFolder(home, member)).lines).broken).toEqual([]);
  });
});

describe('a member in a folder of its own', () => {
  it('works in that folder, as its project; a folder outside the project, or not there, is said', async () => {
    const root = mkdtempSync(join(tmpdir(), 'sccode-member-'));
    made.push(root);
    const home = openHome(join(root, '.sccode'), APP_SEED);
    const project = join(root, 'project');
    mkdirSync(join(project, 'part'), { recursive: true });
    let turn = 0;
    let step = 0;
    const model: Model = {
      async ask(request) {
        if (request.here?.includes('You are a member') === true) {
          step += 1;
          if (step === 1) return said('', [{ tool: 'write', args: { path: 'inside.txt', content: 'in' } }]);
          return said('Wrote one.');
        }
        turn += 1;
        if (turn === 1) return said('', [{ tool: 'member', args: { task: 'Write the files.', folder: 'part' } }]);
        if (turn === 2) return said('', [{ tool: 'member', args: { task: 'x', folder: '..' } }, { tool: 'member', args: { task: 'x', folder: 'nowhere' } }]);
        return said('Done.');
      },
    };
    const session = openSession({ home, project, model, confinement: notShutIn, snapshots: false, shell: posixShell, env: process.env, timeZone: 'UTC' });
    open.push(session);
    await session.send('Split it.');
    expect(readFileSync(join(project, 'part', 'inside.txt'), 'utf8')).toBe('in');
    // Its project is the folder, which the lock's table is made from (how the table bounds writing: the lock's own
    // tests; here everything is in a temporary folder, which the lock lets any command write).
    const given = session.lines().find((line) => line.kind === 'result' && line.session !== undefined) as { session: string };
    const record = readRecord(sessionFolder(home, given.session)).lines;
    expect(record[0]).toMatchObject({ kind: 'session', project: realpathSync.native(join(project, 'part')) });
    const results = session.lines().filter((line) => line.kind === 'result' && line.session === undefined).map((line) => (line.kind === 'result' ? line.text : ''));
    const top = realpathSync.native(project);
    expect(results).toEqual([`Not given: ${realpathSync.native(root)} is not inside this project (${top}).`, `Not given: there is no folder ${join(top, 'nowhere')}.`]);
  });

  // The other way to write a folder that every disk here has: a link, whose name the project was opened by.
  it('is in the project whichever way the project or the folder is written', async () => {
    const root = mkdtempSync(join(tmpdir(), 'sccode-member-'));
    made.push(root);
    mkdirSync(join(root, 'project', 'part'), { recursive: true });
    symlinkSync(join(root, 'project'), join(root, 'other'), 'junction');
    // Where the disk takes any case for the same: in capitals too.
    const written = ['other', ...(existsSync(join(root, 'PROJECT')) ? ['PROJECT'] : [])].map((name) => join(root, name, 'part'));
    let turn = 0;
    const model: Model = {
      async ask(request) {
        if (request.here?.includes('You are a member') === true) return said('Looked.');
        turn += 1;
        return turn === 1 ? said('', written.map((folder) => ({ tool: 'member', args: { task: 'Look.', folder } }))) : said('Done.');
      },
    };
    const session = openSession({ home: openHome(join(root, '.sccode'), APP_SEED), project: join(root, 'project'), model, confinement: notShutIn, snapshots: false, shell: posixShell, env: process.env, timeZone: 'UTC' });
    open.push(session);
    await session.send('Split it.');
    expect(session.lines().flatMap((line) => (line.kind === 'result' ? [line.session !== undefined || line.text] : []))).toEqual(written.map(() => true));
  });
});

describe('what a member\'s report names', () => {
  it('the files as its turn left them: one it made and removed is not named, one of the project\'s it took away is said to be gone', async () => {
    let leadTurn = 0;
    let step = 0;
    const { session, project } = setup(
      () => {
        leadTurn += 1;
        return leadTurn === 1 ? said('', [{ tool: 'write', args: { path: 'old.js', content: '1\n' } }]) : leadTurn === 2 ? said('', [{ tool: 'member', args: { name: 'code', task: 'Tidy.' } }]) : said('Good.');
      },
      () => {
        step += 1;
        if (step === 1) return said('', [{ tool: 'write', args: { path: 'try.js', content: '1\n' } }, { tool: 'write', args: { path: 'kept.js', content: '1\n' } }, { tool: 'read', args: { path: 'old.js' } }]);
        if (step === 2) return said('', [{ tool: 'edit', args: { path: 'old.js', old_string: '1', new_string: '2' } }]);
        for (const name of ['try.js', 'old.js']) rmSync(join(project, name));
        return said('Tidied.');
      },
    );
    await session.send('Tidy up.');
    const report = session.lines().findLast((line) => line.kind === 'result');
    expect(report?.kind === 'result' ? report.text : '').toBe('Member code: done, 4 steps. It edited kept.js, old.js (gone now).\n\nTidied.');
  });
});

describe('a member sent back to its work', () => {
  const messages = (request: Request): string[] => request.messages.map((message) => message.parts.flatMap((part) => (part.type === 'text' ? [part.text] : [])).join(''));

  it('named in `to`, it goes on with all it did before it; what it edited comes back with its answer', async () => {
    let leadTurn = 0;
    const seen: string[][] = [];
    const { home, session } = setup(
      () => {
        leadTurn += 1;
        if (leadTurn === 1) return said('', [{ tool: 'member', args: { name: 'docs', task: 'Write notes.md.' } }]);
        if (leadTurn === 2) return said('', [{ tool: 'member', args: { to: 'docs', task: 'Add a title.' } }]);
        return said('Good.');
      },
      (request) => {
        seen.push(messages(request));
        return seen.length === 1 ? said('', [{ tool: 'write', args: { path: 'notes.md', content: 'one\n' } }]) : said(seen.length === 2 ? 'Written.' : 'Title added.');
      },
    );
    await session.send('Get the notes written.');
    const results = session.lines().flatMap((line) => (line.kind === 'result' ? [line] : []));
    expect(results.map((line) => line.text)).toEqual(['Member docs: done, 1 step. It edited notes.md.\n\nWritten.', 'Member docs: done, 0 steps.\n\nTitle added.']);
    expect(results[1]!.session).toBe(results[0]!.session);
    expect(seen[2]!.join('\n')).toContain('Write notes.md.');
    expect(seen[2]!.join('\n')).toContain('Written.');
    expect(seen[2]!.at(-1)).toBe('Add a title.');
    const record = readRecord(sessionFolder(home, results[0]!.session!)).lines;
    expect(record[0]).toMatchObject({ parent: { session: session.id, name: 'docs' } });
    expect(record.filter((line) => line.kind === 'turn-start').map((line) => (line.kind === 'turn-start' ? line.by : ''))).toEqual(['lead', 'lead']);
    expect(check(record).broken).toEqual([]);
  });

  it('after sccode has started again, too', async () => {
    let leadTurn = 0;
    const seen: string[][] = [];
    const made = setup(
      () => {
        leadTurn += 1;
        if (leadTurn === 1) return said('', [{ tool: 'member', args: { task: 'Look at the tests.' } }]);
        if (leadTurn === 3) return said('', [{ tool: 'member', args: { to: 'm1', task: 'Now fix them.' } }]);
        return said('Ok.');
      },
      (request) => {
        seen.push(messages(request));
        return said(seen.length === 1 ? 'Two fail.' : 'Fixed.');
      },
    );
    await made.session.send('Have the tests looked at.');
    await made.session.close();
    const again = openSession({ home: made.home, project: made.project, model: { ask: async (request, signal) => made.model.ask(request, signal, () => undefined) }, id: made.session.id, confinement: notShutIn, snapshots: false, shell: posixShell, env: process.env, timeZone: 'UTC', now: still });
    open.push(again);
    await again.send('Have them fixed.');
    expect(seen[1]!.join('\n')).toContain('Two fail.');
    expect(again.lines().findLast((line) => line.kind === 'result')).toMatchObject({ ok: true, text: 'Member m1: done, 0 steps.\n\nFixed.' });
  });

  it('it goes on under the lead\'s mode as it is then, not as it was when it last worked', async () => {
    let leadTurn = 0;
    const made = setup(
      () => {
        leadTurn += 1;
        if (leadTurn === 1) return said('', [{ tool: 'member', args: { task: 'Look.' } }]);
        if (leadTurn === 3) return said('', [{ tool: 'member', args: { to: 'm1', task: 'Write m.txt.' } }]);
        return said('Ok.');
      },
      (request) => {
        if (messages(request).at(-1)!.includes('Write m.txt.')) return said('', [{ tool: 'write', args: { path: 'm.txt', content: 'x' } }]);
        // Its record holds a mode of its own from here on.
        if (leadTurn === 1) made.session.setMode('careful');
        return said('Looked.');
      },
    );
    await made.session.send('Have it looked at.');
    await made.session.close();
    const questions: string[] = [];
    const again = openSession({ home: made.home, project: made.project, model: { ask: async (request, signal) => made.model.ask(request, signal, () => undefined) }, id: made.session.id, confinement: notShutIn, snapshots: false, shell: posixShell, env: process.env, timeZone: 'UTC', now: still, ask: async ({ why }) => (questions.push(why), false) });
    open.push(again);
    again.setMode('ask');
    await again.send('Have it written.');
    expect(questions).toEqual([]);
    expect(readFileSync(join(made.project, 'm.txt'), 'utf8')).toBe('x');
  });

  it('a name no member has, one already taken, and what only a new member can be given: said', async () => {
    let leadTurn = 0;
    const { session } = setup(
      () => {
        leadTurn += 1;
        if (leadTurn === 1) return said('', [{ tool: 'member', args: { name: 'api', task: 'One.' } }]);
        if (leadTurn === 2)
          return said('', [
            { tool: 'member', args: { name: 'api', task: 'Two.' } },
            { tool: 'member', args: { to: 'web', task: 'Three.' } },
            { tool: 'member', args: { to: 'api', folder: 'src', task: 'Four.' } },
            { tool: 'member', args: { name: 'a\nb', task: 'Five.' } },
          ]);
        return said('Ok.');
      },
      () => said('Done.'),
    );
    await session.send('Try the names.');
    const refused = session.lines().flatMap((line) => (line.kind === 'result' && !line.ok ? [line.text] : []));
    expect(refused).toEqual([
      'Not given: there is already a member api; to give it more, name it in to.',
      'Not given: there is no member web. Members of this session: api.',
      'Not given: to goes on with a member as it is; name, model, conversation and folder are for a new one.',
      'Not given: a name is up to 40 letters, digits, spaces, dots, dashes or underscores.',
    ]);
  });

  it('members at work at the same time are told of each other, once, as they begin', async () => {
    let leadTurn = 0;
    const systems: string[] = [];
    const { session } = setup(
      () => {
        leadTurn += 1;
        return leadTurn === 1 ? said('', [{ tool: 'member', args: { name: 'api', task: 'Change the API.\nAll of it.' } }, { tool: 'member', args: { name: 'web', task: 'Change the page.' } }]) : said('Ok.');
      },
      async (request) => {
        systems.push(request.here!);
        await new Promise((wait) => setTimeout(wait, 60));
        return said('Done.');
      },
    );
    await session.send('Change both.');
    const api = systems.find((text) => text.includes('You are a member named api'))!;
    const web = systems.find((text) => text.includes('You are a member named web'))!;
    expect(api).toContain('- Other members at work in this project as you begin: web (Change the page.)');
    expect(web).toContain('- Other members at work in this project as you begin: api (Change the API.)');
  });

  it('its spending counts once, however often it is sent back', async () => {
    let leadTurn = 0;
    const { session } = setup(
      () => {
        leadTurn += 1;
        if (leadTurn === 1) return said('', [{ tool: 'member', args: { task: 'One.' } }]);
        if (leadTurn <= 3) return said('', [{ tool: 'member', args: { to: 'm1', task: 'More.' } }]);
        return said('Ok.');
      },
      () => said('Done.'),
    );
    session.setGoal('Do it.', { turns: 1 });
    await came(() => session.goal()?.state !== 'active');
    // Four questions of the lead's and three of the member's, 110 tokens each.
    expect(session.goalUse()?.tokens).toBe(7 * 110);
  });
});

describe('the person and a session\'s members', () => {
  const until = async (check: () => boolean, ms = LONG_MS): Promise<void> => {
    const end = Date.now() + ms;
    while (!check()) {
      if (Date.now() > end) throw new Error('waited too long');
      await new Promise((wait) => setTimeout(wait, 20));
    }
  };

  it('each as a face shows it; told more by the person, it goes on, in their words, and the lead hears how it ended', async () => {
    let leadTurn = 0;
    let memberTurn = 0;
    const { home, session } = setup(
      () => {
        leadTurn += 1;
        return leadTurn === 1 ? said('', [{ tool: 'member', args: { name: 'docs', task: 'Write notes.md.' } }]) : said('Ok.');
      },
      () => {
        memberTurn += 1;
        return memberTurn === 1 ? said('', [{ tool: 'write', args: { path: 'notes.md', content: 'one\n' } }]) : said(memberTurn === 2 ? 'Written.' : 'Shorter now.');
      },
    );
    await session.send('Get the notes written.');
    const [docs] = session.members();
    expect(docs).toMatchObject({ name: 'docs', task: 'Write notes.md.', working: false, ended: 'done', steps: 1, tokens: 220, edited: ['notes.md'] });
    session.tellMember(docs!.session, 'Make it shorter.');
    expect(session.members()[0]).toMatchObject({ working: true, task: 'Make it shorter.' });
    await until(() => session.members()[0]!.working === false);
    const record = readRecord(sessionFolder(home, docs!.session)).lines;
    expect(record.filter((line) => line.kind === 'turn-start').map((line) => (line.kind === 'turn-start' ? line.by : ''))).toEqual(['lead', 'person']);
    expect(record.findLast((line) => line.kind === 'said' && line.who === 'person')).toMatchObject({ text: 'Make it shorter.' });
    await session.send('Anything new?');
    expect(session.lines().some((line) => line.kind === 'said' && line.who === 'app' && line.text === 'Member docs: done, 0 steps.\n\nShorter now.')).toBe(true);
  });

  it('how long it took, and its tokens with those read again from the cache apart: in what it comes back with, and in the list', async () => {
    let leadTurn = 0;
    let memberTurn = 0;
    let at = Date.UTC(2026, 11, 17, 9);
    const { session } = setup(
      () => {
        leadTurn += 1;
        return leadTurn === 1 ? said('', [{ tool: 'member', args: { name: 'docs', task: 'Write notes.md.' } }]) : leadTurn === 2 ? said('', [{ tool: 'shell', args: { command: 'sccode call member.list' } }]) : said('Ok.');
      },
      () => {
        memberTurn += 1;
        at += 126_000;
        return { ...(memberTurn === 1 ? said('', [{ tool: 'write', args: { path: 'notes.md', content: 'one\n' } }]) : said('Written.')), cost: memberTurn === 1 ? { in: 2_000, out: 500, cacheRead: 40_000, cacheWrite: 1_000 } : { in: 1_000, out: 500, cacheRead: 10_000, cacheWrite: 1_000, before: { tries: 1, ms: 9, why: 'service', in: 1_000, cacheRead: 30_000 } } };
      },
      { now: () => new Date(at) },
    );
    await session.send('Get the notes written, and tell me what it cost.');
    const results = session.lines().flatMap((line) => (line.kind === 'result' ? [line.text] : []));
    expect(results[0]).toBe('Member docs: done, 1 step. It took 4 min 12 s. It edited notes.md.\n\nWritten.');
    expect(session.members()[0]).toMatchObject({ tokens: 87_000, cached: 80_000 });
    expect(results[1]).toMatch(/^docs · ended \(done\) · 1 step in 4 min 12 s · 7,000 new tokens, and 80,000 read again from the cache · session \S+, turn 1 · Write notes\.md\.$/);
  });

  it('told more while its session is being closed: taken up once it is, and nothing said is lost', async () => {
    // What it left running takes a moment to end.
    class Slow extends Terminals {
      override async endOf(id: string): Promise<void> {
        await new Promise((wait) => setTimeout(wait, 150));
        await super.endOf(id);
      }
    }
    let leadTurn = 0;
    const { home, session } = setup(
      () => ((leadTurn += 1) === 1 ? said('', [{ tool: 'member', args: { name: 'docs', task: 'Write the notes.' } }]) : said('Ok.')),
      () => said('Done.'),
      { terminals: new Slow() },
    );
    await session.send('Get the notes written.');
    const { session: docs } = session.members()[0]!;
    const words = (): string[] => readRecord(sessionFolder(home, docs)).lines.flatMap((line) => (line.kind === 'said' && line.who === 'person' ? [line.text ?? ''] : []));
    session.tellMember(docs, 'Make it shorter.');
    await until(() => session.at(docs) === undefined);
    await Promise.all([session.tellMember(docs, 'And shorter.'), session.tellMember(docs, 'In English.')]);
    await until(() => words().length === 3 && session.members()[0]!.working === false);
    expect(words()).toEqual(['Make it shorter.', 'And shorter.', 'In English.']);
    expect(check(readRecord(sessionFolder(home, docs)).lines).broken).toEqual([]);
  });

  it('a face sees its latest steps in brief, since when it works, and what it came to', async () => {
    let leadTurn = 0;
    let memberTurn = 0;
    let goOn = (): void => {};
    const held = new Promise<void>((go) => (goOn = go));
    const { session } = setup(
      () => {
        leadTurn += 1;
        return leadTurn === 1 ? said('', [{ tool: 'member', args: { name: 'docs', task: 'Write the notes.' } }]) : said('Ok.');
      },
      async () => {
        memberTurn += 1;
        if (memberTurn <= 4) return said('', [{ tool: 'write', args: { path: `n${String(memberTurn)}.md`, content: 'x'.repeat(5000) } }]);
        await held;
        return said('Four notes written.\n\nEach has one part.');
      },
    );
    const done = session.send('Get the notes written.');
    await until(() => session.members()[0]?.steps === 4 && session.members()[0]?.lately.at(-1)?.result !== undefined);
    const [at] = session.members();
    expect(at!.lately.map((call) => [call.tool, (call.args as { path: string }).path, call.result?.ok])).toEqual([['write', 'n2.md', true], ['write', 'n3.md', true], ['write', 'n4.md', true]]);
    // Told several times a second: what a step was given is cut short, and what came back is not among it.
    expect(JSON.stringify(at!.lately).length).toBeLessThan(2000);
    expect(at!.lately.every((call) => call.result?.text === undefined && call.result?.parts === undefined)).toBe(true);
    expect(at!.lately.map((call) => [call.came?.removed, (call.came?.added ?? 0) > 0])).toEqual([[0, true], [0, true], [0, true]]);
    expect(at!.began).toMatch(/^2\d{3}-/);
    expect(at!.over).toBeUndefined();
    expect(at!.last).toBeUndefined();
    goOn();
    await done;
    const [ended] = session.members();
    expect(ended).toMatchObject({ working: false, ended: 'done', last: 'Four notes written.' });
    expect(Date.parse(ended!.over!)).toBeGreaterThanOrEqual(Date.parse(ended!.began!));
  });

  it('what a member does is told with whose it is, and so is what it asks', async () => {
    let leadTurn = 0;
    let memberTurn = 0;
    const root = mkdtempSync(join(tmpdir(), 'sccode-member-'));
    made.push(root);
    const project = join(root, 'project');
    mkdirSync(project);
    const asked: unknown[] = [];
    const model: Model = {
      async ask(request) {
        if (!isMember(request)) return (leadTurn += 1) === 1 ? said('', [{ tool: 'member', args: { name: 'api', task: 'Try it.' } }]) : said('Ok.');
        memberTurn += 1;
        if (memberTurn === 1) return said('', [{ tool: 'shell', args: { command: 'true', unconfined: true } }]);
        if (memberTurn === 2) return said('', [{ tool: 'ask', args: { question: 'Which one?' } }]);
        return said('Done.');
      },
    };
    const session = openSession({
      home: openHome(join(root, '.sccode'), APP_SEED),
      project,
      model,
      confinement: notShutIn,
      snapshots: false,
      shell: posixShell,
      env: process.env,
      timeZone: 'UTC',
      mode: 'careful',
      ask: async (question) => (asked.push([question.member, question.why]), true),
      answer: async (question, _signal, { member }) => (asked.push([member, question]), 'The first.'),
    });
    open.push(session);
    const told: string[] = [];
    session.on((event) => event.kind === 'member' && told.push(`${event.event.kind}`));
    await session.send('Go.');
    expect(asked).toEqual([
      ['api', expect.stringContaining('true')],
      ['api', 'Which one?'],
    ]);
    expect(told).toContain('fact');
    expect(told).toContain('turn');
  });
});
