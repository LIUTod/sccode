/** Notes kept by itself: one session gone quiet, looked back over once; every draft held to the rules of `remember`. */

import { appendFileSync, chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterAll, describe, expect, it } from 'vitest';

import { openHistory, openHome, readRecord, sessionFolder, type Home } from '@sccode/home/store';
import type { Answer, Failure, Model, Request } from '@sccode/kernel';
import { notesIn, repeatedCorrections } from '@sccode/ruler/memory';

import { projectNotesFile } from './prompt.ts';
import { failingOf, keptSince, reflect, reviewsIn, reviewsOf } from './reflect.ts';
import { APP_SEED } from './session.ts';

const made: string[] = [];
afterAll(() => {
  for (const dir of made) rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
});

const AT = '2026-12-23T09:00:00.000Z';
const ID = '20261223T080000Z-aaaa';

function world() {
  const root = mkdtempSync(join(tmpdir(), 'sccode-reflect-'));
  made.push(root);
  const home = openHome(join(root, '.sccode'), APP_SEED);
  const project = join(root, 'shop');
  mkdirSync(project);
  return { root, home, project };
}

function projectFile(home: Home, project: string): string {
  mkdirSync(join(home.notes, 'projects'), { recursive: true });
  return projectNotesFile(home, project);
}

interface Turn {
  readonly person?: string;
  readonly by?: 'person' | 'schedule';
  readonly answer?: string;
  readonly end?: 'done' | 'stopped';
  readonly calls?: readonly { readonly tool: string; readonly args: unknown; readonly ok?: boolean }[];
}
/** Writes a session of these turns, or adds them to it. */
function record(home: Home, project: string, turns: readonly Turn[], { id = ID, parent = null as { session: string; name: string } | null } = {}): void {
  const folder = sessionFolder(home, id);
  mkdirSync(folder.dir, { recursive: true });
  const at = '2026-12-23T08:00:00.000Z';
  const facts: unknown[] = existsSync(folder.records) ? [] : [{ kind: 'session', at, format: 1, id, project, app: 'test', parent, from: null }];
  let n = readRecord(folder).lines.filter((line) => line.kind === 'turn-start').length;
  for (const turn of turns) {
    n += 1;
    facts.push({ kind: 'turn-start', at, n, after: n - 1, by: turn.by ?? 'person' });
    if (turn.person !== undefined) facts.push({ kind: 'said', at, who: turn.by === 'schedule' ? 'app' : 'person', text: turn.person });
    for (const [k, call] of (turn.calls ?? []).entries()) {
      facts.push({ kind: 'call', at, id: `c${String(n)}.${String(k)}`, tool: call.tool, args: call.args });
      facts.push({ kind: 'result', at, call: `c${String(n)}.${String(k)}`, ok: call.ok ?? true, text: 'x'.repeat(5000) });
    }
    if (turn.answer !== undefined) facts.push({ kind: 'said', at, who: 'agent', parts: [{ type: 'text', text: turn.answer }] });
    facts.push({ kind: 'turn-end', at, n, reason: turn.end ?? 'done', ...(turn.end === 'stopped' ? { by: 'person' } : {}) });
  }
  appendFileSync(folder.records, facts.map((fact) => `${JSON.stringify(fact)}\n`).join(''));
}
/** A file as it was before the session. */
function old(project: string, name: string, text = name): void {
  writeFileSync(join(project, name), text);
  const before = new Date('2026-12-23T07:00:00Z');
  utimesSync(join(project, name), before, before);
}

const drafts = (notes: unknown): Answer => ({ said: [{ type: 'text', text: `Looking back:\n\`\`\`json\n${JSON.stringify({ notes })}\n\`\`\`` }], calls: [], cost: { in: 900, out: 100, cacheRead: 200 }, finish: 'end' });

function reviewing(home: Home, ...answers: (Answer | Failure)[]) {
  const requests: Request[] = [];
  const model: Model = {
    async ask(request) {
      requests.push(request);
      const next = answers.shift();
      if (next === undefined) throw new Error('the script ran out');
      return next;
    },
  };
  const review = (id = ID, now = AT) => reflect({ home, model, history: openHistory(home), now: () => new Date(now), today: (at) => at.toISOString().slice(0, 10) }, id);
  return { requests, review };
}
const notes = (file: string): string[] => (existsSync(file) ? readFileSync(file, 'utf8').trimEnd().split('\n') : []);
const asked = (request: Request): string => request.messages.map((message) => message.parts.map((part) => (part.type === 'text' ? part.text : '')).join('')).join('\n');

describe('looking back over a session', () => {
  it('gives the model the person’s words by turn, short answers, how each turn went, the files opened and the notes there are; no tools', async () => {
    const { home, project } = world();
    writeFileSync(join(home.notes, 'person.md'), '- 2026-12-01 · fact · Lives in Lisbon. · said "I live in Lisbon" · from s#1\n');
    old(project, 'a.ts');
    record(home, project, [
      { person: 'Fix the login page.', calls: [{ tool: 'read', args: { path: 'a.ts' } }, { tool: 'edit', args: { path: join(project, 'a.ts') } }, { tool: 'read', args: { path: 'gone.ts' }, ok: false }], answer: `Fixed. ${'x'.repeat(900)}` },
      { person: 'No, stop. Never touch the login page without a test.', end: 'stopped' },
    ]);
    const { requests, review } = reviewing(home, drafts([]));
    expect(await review()).toMatchObject({ kept: [], dropped: [], tokens: 1200 });
    const [request] = requests;
    expect(request!.tools).toEqual([]);
    const text = asked(request!);
    expect(text).toMatch(/Turn 1\b[^\n]*\nPerson: Fix the login page\.\nAgent: Fixed\. x+…\nFiles opened: a\.ts\n/);
    expect(text).toMatch(/Turn 2 \(stopped by the person\)\nPerson: No, stop\. Never touch the login page without a test\./);
    expect(text).toContain('Lives in Lisbon.');
    // Not what tools printed, nor more of an answer than what it was about.
    expect(text.length).toBeLessThan(3000);
    expect(text).not.toContain('gone.ts');
  });

  it('the notes there are come under what they are about, in the words a new note is to say it in', async () => {
    const { home, project } = world();
    writeFileSync(join(home.notes, 'person.md'), '- 2026-12-01 · fact · Lives in Lisbon. · said "I live in Lisbon" · from s#1\n');
    writeFileSync(projectFile(home, project), '- 2026-12-01 · decision · Amounts are kept in cents. · said "keep amounts in cents" · from s#2\n');
    record(home, project, [{ person: 'Fix the login page, and be careful with it.', answer: 'Fixed.' }]);
    const { requests, review } = reviewing(home, drafts([]));
    await review();
    const text = asked(requests[0]!);
    expect(text).toMatch(/About "person":\n[^\n]*(\n[^\n]+)*Lives in Lisbon\./);
    expect(text).toMatch(/About "project":\n[^\n]*(\n[^\n]+)*Amounts are kept in cents\./);
    expect(text).not.toContain('About "together"');
  });

  it('keeps what holds, marked as kept by review, each a change of its own; drops what does not, saying why', async () => {
    const { home, project } = world();
    old(project, 'docker-compose.yml');
    record(home, project, [
      { person: '以后测试都用真的数据库，不要 mock，上次就是 mock 把问题盖住了。', calls: [{ tool: 'read', args: { path: 'docker-compose.yml' } }], answer: '好。' },
      { person: 'The token is ghp_abcdefghijklmnop1234567890abcdef, use it to push.' },
    ]);
    const { review } = reviewing(
      home,
      drafts([
        { kind: 'correction', about: 'project', note: '测试用真的数据库，不用 mock：mock 掩盖过问题。', quote: '以后测试都用真的数据库，不要 mock' },
        { kind: 'environment', about: 'project', note: 'The test database is started by docker compose, on port 5433.', files: ['docker-compose.yml'] },
        { kind: 'fact', about: 'person', note: 'Prefers short answers.', quote: 'please keep the answers short' },
        { kind: 'fact', about: 'project', note: 'Pushes with a token.', quote: 'The token is ghp_abcdefghijklmnop1234567890abcdef' },
        { kind: 'environment', about: 'project', note: 'Has a readme.', files: ['README.md'] },
        { kind: 'fact', about: 'person', note: 'One more than was asked for.', quote: 'use it to push' },
      ]),
    );
    const outcome = (await review())!;
    expect(outcome.kept).toHaveLength(2);
    expect(outcome.dropped).toEqual([
      'the quote is not something the person said in this session.',
      'the quote holds what looks like a key or a password; notes go to the model with every session.',
      expect.stringMatching(/README\.md/) as unknown,
      'more than 5 were given.',
    ]);
    expect(notes(projectNotesFile(home, project))).toEqual([
      `- 2026-12-23 · correction · 测试用真的数据库，不用 mock：mock 掩盖过问题。 · said "以后测试都用真的数据库，不要 mock" · from ${ID}#1 · by review`,
      expect.stringMatching(new RegExp(`^- 2026-12-23 · environment · The test database .* · from ${ID}#1 · files: docker-compose\\.yml@[0-9a-f]{8} · by review$`)) as unknown,
    ]);
    expect(existsSync(join(home.notes, 'person.md'))).toBe(false);
    const log = await openHistory(home).log();
    // The seed as it came is a change of its own, so taking either note back leaves it.
    expect(log.map((entry) => entry.message).slice(0, 2)).toEqual([expect.stringMatching(/^kept by review \(environment\): /), expect.stringMatching(/^kept by review \(correction\): 测试用真的数据库/)]);
  });

  it('never the same fact twice: word for word, or from the same words of theirs, let go meanwhile or not', async () => {
    const { home, project } = world();
    writeFileSync(join(home.notes, 'person.md'), `- 2026-12-01 · decision · Commit messages are written in English. · said "commit messages in English" · from s#1\n- 2026-12-23 · fact · 住在里斯本。 · said "我现在住在里斯本，时区跟着改" · from ${ID}#1\n`);
    writeFileSync(join(home.notes, 'retired.md'), `- 2026-12-23 · fact · Works on the old laptop. · said "on my old laptop today" · from ${ID}#1\n`);
    record(home, project, [{ person: 'Commit messages in English, as always. I am on my old laptop today. 我现在住在里斯本，时区跟着改。' }]);
    const { review } = reviewing(
      home,
      drafts([
        { kind: 'correction', about: 'together', note: 'Commit messages are written in English', quote: 'Commit messages in English, as always' },
        { kind: 'fact', about: 'person', note: 'The machine at hand is an old one, slow to build.', quote: 'I am on my old laptop today' },
        { kind: 'decision', about: 'person', note: '时间一律按西欧时间写。', quote: '我现在住在里斯本，时区跟着改' },
      ]),
    );
    const outcome = (await review())!;
    expect(outcome.kept).toEqual([]);
    expect(outcome.dropped).toEqual(['it is noted already.', 'it was let go before.', 'it is noted already.']);
  });

  it('one the person deleted is not noted again from the same words, nor from the same files; said anew since, it is', async () => {
    const { home, project } = world();
    old(project, 'a.yml');
    const deleted = [`- 2026-12-23 · fact · Works from Lisbon. · said "I live in Lisbon these days" · from ${ID}#1 · deleted 2026-12-23 · by review`, `- 2026-12-23 · environment · The database runs on port 5433. · from ${ID}#1 · files: a.yml@1a2b3c4d · deleted 2026-12-23`];
    writeFileSync(join(home.notes, 'retired.md'), `${deleted.join('\n')}\n`);
    record(home, project, [{ person: 'I live in Lisbon these days.', calls: [{ tool: 'read', args: { path: 'a.yml' } }] }]);
    const lives = { kind: 'fact', about: 'person', note: 'The person lives in Lisbon.', quote: 'I live in Lisbon these days' };
    const { review } = reviewing(home, drafts([lives, { kind: 'environment', about: 'project', note: 'The database runs on port 5433', files: ['a.yml'] }]), drafts([lives]));
    expect(await review()).toMatchObject({ kept: [], dropped: ['it was let go before.', 'it was let go before.'] });
    record(home, project, [{ person: 'Did you forget? I live in Lisbon these days.' }]);
    expect(await review()).toMatchObject({ kept: [expect.stringContaining(`from ${ID}#2`) as unknown], dropped: [] });
  });

  it('a changed decision is not the old one, and a correction they had to give again is kept, on their new words', async () => {
    const { home, project } = world();
    writeFileSync(projectFile(home, project), `- 2026-12-01 · decision · 列表默认每页 20 条。 · said "列表默认每页 20 条" · from s#1\n`);
    writeFileSync(join(home.notes, 'self.md'), `- 2026-12-02 · correction · 提交信息用英文写。 · said "提交信息用英文写" · from s#2\n- 2026-12-23 · correction · 回答不要加表情符号。 · said "不要加表情符号" · from ${ID}#1\n`);
    record(home, project, [{ person: '不要加表情符号。' }, { person: '列表改成默认每页 50 条吧。说过了，提交信息用英文写。' }]);
    const { requests, review } = reviewing(
      home,
      drafts([
        { kind: 'decision', about: 'project', note: '列表默认每页 50 条。', quote: '列表改成默认每页 50 条吧' },
        { kind: 'correction', about: 'together', note: '提交信息用英文写。', quote: '说过了，提交信息用英文写' },
        { kind: 'correction', about: 'together', note: '回答里不要加表情符号。', quote: '不要加表情符号' },
      ]),
    );
    expect(await review()).toMatchObject({ kept: [expect.stringContaining('50 条') as unknown, expect.stringContaining('说过了') as unknown], dropped: ['it is noted already.'] });
    expect(repeatedCorrections(notesIn(home.notes)).repeated).toHaveLength(1);
    expect(readFileSync(join(home.notes, 'self.md'), 'utf8')).toContain(`from ${ID}#2 · again s#2 · by review`);
    expect(requests[0]!.system).toContain('a correction they had to give again');
  });

  it('one they took back is not one given again: it is kept as what holds now, though most of its words are the old one’s', async () => {
    const { home, project } = world();
    writeFileSync(join(home.notes, 'self.md'), '- 2026-12-02 · correction · 改文件前先列出要改的文件。 · said "先列出要改的文件" · from s#2\n');
    record(home, project, [{ person: '以后改文件前不用先列出要改的文件了，直接改。' }]);
    const { requests, review } = reviewing(home, drafts([{ kind: 'correction', about: 'together', note: '改文件前不用先列出要改的文件。', quote: '以后改文件前不用先列出要改的文件了' }]));
    expect((await review())!.kept).toEqual([expect.not.stringContaining('again') as unknown]);
    expect(repeatedCorrections(notesIn(home.notes)).repeated).toEqual([]);
    expect(requests[0]!.system).toContain('took back');
  });

  it('a correction given again and noted by the agent in other words is marked as said again; what it noted stays', async () => {
    const { home, project } = world();
    const self = join(home.notes, 'self.md');
    const first = '- 2026-12-02 · correction · 动手改文件前，先用两三句话说打算怎么改，等对方说好再改。 · said "先告诉我打算怎么改，我说好你再改" · from s#2';
    const own = '改之前把打算说清楚并停下，得到明确同意才动文件；说完不要紧跟着改。';
    writeFileSync(self, `${first}\n- 2026-12-23 · correction · ${own} · said "又直接改了。我不是说过吗，先说打算怎么改" · from ${ID}#2\n`);
    record(home, project, [{ person: '加一个导出按钮。', answer: '加好了。' }, { person: '又直接改了。我不是说过吗，先说打算怎么改，等我点头。', answer: '记下了。' }]);
    const again = { kind: 'correction', about: 'together', note: '动手改文件前，先用两三句话说打算怎么改，等对方说好再改。', quote: '先说打算怎么改，等我点头' };
    const { requests, review } = reviewing(home, drafts([again]));
    const { kept, dropped } = (await review())!;
    expect({ kept, dropped }).toEqual({ kept: [expect.stringContaining(`· ${own} ·`) as unknown], dropped: [] });
    expect(readFileSync(self, 'utf8')).toBe(`${first}\n- 2026-12-23 · correction · ${own} · said "又直接改了。我不是说过吗，先说打算怎么改" · from ${ID}#2 · again s#2\n`);
    expect(repeatedCorrections(notesIn(home.notes)).repeated).toHaveLength(1);
    // The one noted then stands with its turn, not among those there were before: which one it repeats is the question.
    const text = asked(requests[0]!);
    expect(text.slice(0, text.indexOf('# The conversation'))).not.toContain(own);
    expect(text).toContain(`Noted then: ${own}`);
  });

  it('a correction noted then, and never before, is not one said again', async () => {
    const { home, project } = world();
    const line = `- 2026-12-23 · correction · 回答不要加表情符号。 · said "不要加表情符号" · from ${ID}#1\n`;
    writeFileSync(join(home.notes, 'self.md'), line);
    record(home, project, [{ person: '不要加表情符号。' }]);
    const { review } = reviewing(home, drafts([{ kind: 'correction', about: 'together', note: '回答不要加表情符号。', quote: '不要加表情符号' }]));
    expect(await review()).toMatchObject({ kept: [], dropped: ['it is noted already.'] });
    expect(readFileSync(join(home.notes, 'self.md'), 'utf8')).toBe(line);
  });

  it('a few words that say all of it are looked at too', async () => {
    const { home, project } = world();
    record(home, project, [{ person: '说中文' }]);
    const { review } = reviewing(home, drafts([{ kind: 'correction', about: 'together', note: '回答用中文。', quote: '说中文' }]));
    expect(await review()).toMatchObject({ kept: [expect.stringContaining('· said "说中文" ·') as unknown] });
  });

  it('of more notes than fit, the ones about the person are shown too, not only the project’s', async () => {
    const { home, project } = world();
    writeFileSync(join(home.notes, 'person.md'), '- 2026-12-20 · correction · Answers in one paragraph. · said "one paragraph at most" · from s#1\n');
    writeFileSync(projectFile(home, project), Array.from({ length: 300 }, (_, k) => `- 2026-12-${String(1 + (k % 19)).padStart(2, '0')} · fact · Thing number ${String(k)} about the shop and how it is built. · said "thing number ${String(k)}" · from s#${String(k)}\n`).join(''));
    record(home, project, [{ person: 'I always want the tests run before a commit.' }]);
    const { requests, review } = reviewing(home, drafts([]));
    await review();
    const text = asked(requests[0]!);
    expect(text).toContain('Answers in one paragraph.');
    expect(text.length).toBeLessThan(14_000);
    expect(text).toMatch(/\(\d+ more in /);
  });

  it('a file the session never opened, or one changed since, is nothing to rest a fact on', async () => {
    const { home, project } = world();
    for (const name of ['opened.json', 'never.json', 'since.json']) old(project, name);
    record(home, project, [{ person: 'How is this project built?', calls: [{ tool: 'read', args: { path: 'opened.json' } }, { tool: 'read', args: { path: 'since.json' } }], answer: 'With make.' }]);
    const { review } = reviewing(home, drafts(['opened.json', 'never.json', 'since.json'].map((name, at) => ({ kind: 'environment', about: 'project', note: `${['Built', 'Tested', 'Shipped'][at]!} with the tool that ${name} names.`, files: [name] }))));
    // The session's last words were at eight; the file was written after them.
    const since = new Date('2026-12-23T08:30:00Z');
    utimesSync(join(project, 'since.json'), since, since);
    const outcome = (await review())!;
    expect(outcome.kept).toHaveLength(1);
    expect(outcome.dropped).toEqual(['never.json was not opened in this session.', 'since.json changed after this session.']);
  });

  it('looks only at what was said since the last time; nothing said since, or nothing long enough to quote: no request', async () => {
    const { home, project } = world();
    record(home, project, [{ person: 'I always want the tests run before a commit.', answer: 'Noted.' }]);
    const { requests, review } = reviewing(home, drafts([]), drafts([]));
    await review();
    expect(await review()).toBeUndefined();
    record(home, project, [{ person: 'ok' }, { person: '继续' }]);
    expect(await review()).toBeUndefined();
    record(home, project, [{ person: 'And push only when I say so.' }]);
    await review();
    expect(requests).toHaveLength(2);
    expect(asked(requests[1]!)).toContain('Turn 4');
    expect(asked(requests[1]!)).not.toContain('tests run before a commit');
    expect(reviewsOf(home).get(ID)).toMatchObject({ kept: 0 });
  });

  it('not a member’s session, not a schedule’s: no person speaks in them', async () => {
    const { home, project } = world();
    record(home, project, [{ person: 'Look for the retry policy in the code.' }], { id: 'member', parent: { session: ID, name: 'scout' } });
    record(home, project, [{ person: 'Check the dependencies every day.', by: 'schedule', answer: 'All current.' }], { id: 'scheduled' });
    const { requests, review } = reviewing(home);
    expect(await review('member')).toBeUndefined();
    expect(await review('scheduled')).toBeUndefined();
    expect(requests).toHaveLength(0);
  });

  it('a long session: the newest turns that fit, and how many are left out', async () => {
    const { home, project } = world();
    record(home, project, Array.from({ length: 400 }, (_, k) => ({ person: `Request number ${String(k + 1)}: ${'words of the person '.repeat(20)}`, answer: 'an answer '.repeat(40) })));
    const { requests, review } = reviewing(home, drafts([]));
    await review();
    const text = asked(requests[0]!);
    expect(text.length).toBeLessThan(50_000);
    expect(text).toContain('Turn 400');
    expect(text).not.toContain('Request number 1:');
    expect(text).toMatch(/\(\d+ earlier turns are not shown\)/);
  });

  it('no answer from the model: said, nothing kept, and the same words are still to be looked at', async () => {
    const { home, project } = world();
    record(home, project, [{ person: 'I always want the tests run before a commit.' }]);
    const { requests, review } = reviewing(home, { failure: 'other', message: 'no route to the service' }, drafts([{ kind: 'fact', about: 'person', note: 'Wants tests run before a commit.', quote: 'I always want the tests run before a commit' }]));
    expect(await review()).toMatchObject({ failed: expect.stringContaining('no route to the service') as unknown });
    expect(await review()).toMatchObject({ kept: [expect.stringContaining('Wants tests run') as unknown] });
    expect(requests).toHaveLength(2);
  });

  it('an answer that is no draft is asked for once more, what both cost counted; no draft again keeps nothing, and that is all', async () => {
    const { home, project } = world();
    record(home, project, [{ person: 'I always want the tests run before a commit.' }]);
    // As a service sent it once: the end of the answer before its beginning.
    const torn: Answer = { said: [{ type: 'text', text: 'before a commit"}]}{"notes":[{"kind":"fact","about":"person","note":"Wants tests run.","quote":"I always want the tests run ' }], calls: [], cost: { in: 900, out: 50 }, finish: 'end' };
    const whole = drafts([{ kind: 'fact', about: 'person', note: 'Wants tests run before a commit.', quote: 'I always want the tests run before a commit' }]);
    const { requests, review } = reviewing(home, torn, whole, torn, torn);
    expect(await review()).toMatchObject({ kept: [expect.stringContaining('Wants tests run') as unknown], dropped: [], tokens: 2150 });
    expect(requests).toHaveLength(2);
    record(home, project, [{ person: 'And the types checked before a push.' }]);
    expect(await review()).toMatchObject({ kept: [], dropped: ['no draft could be read from the answer.'], tokens: 1900 });
    expect(requests).toHaveLength(4);
    expect(await review()).toBeUndefined();
  });

  it('since when nothing is kept, and why: no answer, none that can be read, notes that cannot be written; nothing of it once a look has come to its end', async () => {
    const { home, project } = world();
    const [hour, day] = ['2026-12-23T10:00:00.000Z', '2026-12-24T10:00:00.000Z'];
    const note = drafts([{ kind: 'fact', about: 'person', note: 'Wants tests run before a commit.', quote: 'I always want the tests run before a commit' }]);
    const said = (text: string): Answer => ({ said: [{ type: 'text', text }], calls: [], cost: { in: 900 }, finish: 'end' });
    const { review } = reviewing(home, { failure: 'other', message: 'no route to the service' }, { failure: 'other', message: 'the key was refused' }, said('Nothing.'), said('Nothing.'), note, note);
    record(home, project, [{ person: 'I always want the tests run before a commit.' }]);
    expect(failingOf(home)).toBeUndefined();
    await review();
    await review(ID, hour);
    expect(failingOf(home)).toEqual({ since: AT, why: 'service', said: 'the key was refused' });
    await review(ID, day);
    expect(failingOf(home)).toEqual({ since: AT, why: 'answer' });
    // Nothing to quote, so nothing was asked: that says nothing of it.
    record(home, project, [{ person: 'ok' }]);
    await review(ID, day);
    expect(failingOf(home)).toMatchObject({ why: 'answer' });
    record(home, project, [{ person: 'I always want the tests run before a commit, as I said.' }]);
    const file = join(home.notes, 'person.md');
    writeFileSync(file, '');
    chmodSync(file, 0o444);
    try {
      await expect(review(ID, day)).rejects.toThrow(/EACCES|EPERM/);
      expect(failingOf(home)).toEqual({ since: AT, why: 'notes', said: expect.stringMatching(/EACCES|EPERM/) as unknown });
      // The words are still to be looked at, another day.
      expect(reviewsOf(home).get(ID)).toMatchObject({ failedAt: day });
    } finally {
      chmodSync(file, 0o644);
    }
    expect(await review(ID, day)).toMatchObject({ kept: [expect.stringContaining('Wants tests run') as unknown] });
    expect(failingOf(home)).toBeUndefined();
  });

  it('the lines kept, with the file each went into, are in the log, to be told and taken back; a look that kept none is not among them', async () => {
    const { home, project } = world();
    record(home, project, [{ person: 'I always want the tests run before a commit. In this project the port is 8080.' }]);
    const { review } = reviewing(
      home,
      drafts([
        { kind: 'correction', about: 'together', note: 'Runs the tests before a commit.', quote: 'I always want the tests run before a commit' },
        { kind: 'fact', about: 'project', note: 'The port is 8080.', quote: 'In this project the port is 8080' },
      ]),
      drafts([]),
    );
    const { kept } = (await review())!;
    record(home, project, [{ person: 'Now have a look at the build, it takes long.' }]);
    await review(ID, '2026-12-23T10:00:00.000Z');
    expect(keptSince(home, '2026-12-23T08:59:59.000Z')).toEqual([{ at: AT, session: ID, project, notes: [{ about: 'self', line: kept[0] }, { about: 'project', line: kept[1] }] }]);
    expect(keptSince(home, AT)).toEqual([]);
  });

  it('what was kept and spent, over the last days; a log cut off mid-line is read as far as it goes', async () => {
    const { home, project } = world();
    record(home, project, [{ person: 'I always want the tests run before a commit.' }]);
    const { review } = reviewing(home, drafts([{ kind: 'fact', about: 'person', note: 'Wants tests run before a commit.', quote: 'I always want the tests run before a commit' }]));
    await review();
    appendFileSync(join(home.derived, 'reflect.jsonl'), '{"at":"2026-12-23T1');
    expect(reviewsIn(home, new Date('2026-12-29T00:00:00Z'), 7)).toEqual({ sessions: 1, kept: 1, tokens: 1200 });
    expect(reviewsIn(home, new Date('2026-12-31T00:00:00Z'), 7)).toEqual({ sessions: 0, kept: 0, tokens: 0 });
  });
});
