/** A new seed drafted by itself: what begins it, what the program checks, and the breaker, over a whole life. */

import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterAll, describe, expect, it, vi } from 'vitest';

import { placesFor, writeVerdict } from '@sccode/hands';
import type { Fact } from '@sccode/home/format';
import { growthNow, keepGrowth, openHistory, openHome, readGrowth, setSkill, type Home } from '@sccode/home/store';
import type { Answer, Model, Request } from '@sccode/kernel';

import { atLeast } from '../limits.ts';
import { draftSeed, explainSeed, FRESH_NOTES, MOST_CHANGED, noticeSeed, toDraft, type Evidence } from './grow.ts';
import { APP_SEED } from './session.ts';
import { FORMER, pastSession } from './testing.ts';
import { apart, beginTrial, judgeTrial, seedHash, TRIAL_TURNS, trialOf } from './trial.ts';

// Every change is several git processes: on a computer at work, more than the usual five seconds.
vi.setConfig({ testTimeout: atLeast(30_000) });

const made: string[] = [];
afterAll(() => {
  for (const dir of made) rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
});

const zone = 'Asia/Shanghai';
function setup(seed = 'Seed.\n') {
  const root = mkdtempSync(join(tmpdir(), 'sccode-grow-'));
  made.push(root);
  const home = openHome(join(root, '.sccode'), seed);
  let clock = Date.parse('2026-12-10T01:00:00Z');
  return { root, home, history: openHistory(home), zone, now: () => new Date(clock), to: (iso: string) => void (clock = Date.parse(iso)) };
}
/** A session of the person's, one turn a minute from `from`. */
function record(home: Home, id: string, from: string, turns: number, end: (k: number) => 'done' | 'stopped' = () => 'done') {
  const at = (step: number): string => new Date(Date.parse(from) + step * 30_000).toISOString();
  const writer = pastSession(home, id, { kind: 'session', at: at(0), format: 1, id, project: '/p', app: 'test', parent: null, from: null } as Fact);
  for (let k = 1; k <= turns; k += 1) {
    writer.append({ kind: 'turn-start', at: at(k * 2), n: k, after: k - 1, by: 'person' });
    writer.append({ kind: 'said', at: at(k * 2), who: 'person', text: `task ${String(k)}` });
    const reason = end(k);
    writer.append({ kind: 'turn-end', at: at(k * 2 + 1), n: k, reason, ...(reason === 'stopped' ? { by: 'person' as const } : {}) });
  }
  writer.close();
}
const note = (date: string, kind: string, text: string, quote: string, from: string): string => `- ${date} · ${kind} · ${text} · said "${quote}" · from ${from}`;
const notes = (home: Home, file: string, ...lines: string[]): void => writeFileSync(join(home.notes, file), `${lines.join('\n')}\n`);
const LIST = note('2026-12-08', 'correction', 'List the files to be changed before changing more than three.', 'tell me which files first', 'old#3');
const AGAIN = note('2026-12-09', 'correction', 'List the files to be changed before changing more than two.', 'which files first, I said', 'old#9 · again old#3');
const TESTS = note('2026-12-09', 'decision', 'Run the tests after each change.', 'run the tests every time', 'old#5');
const SHORT = note('2026-12-09', 'correction', 'Answer in Chinese, conclusion first.', 'conclusion first please', 'old#7');

function answering(...answers: (string | Answer)[]): { model: Model; asked: Request[] } {
  const asked: Request[] = [];
  return {
    asked,
    model: {
      async ask(request) {
        asked.push(request);
        const next = answers.shift();
        if (next === undefined) throw new Error('the script ran out');
        return typeof next === 'string' ? { said: [{ type: 'text', text: next }], calls: [], cost: { in: 900, out: 100 }, finish: 'end' } : next;
      },
    },
  };
}
const draft = (seed: string, lines: { line: string; notes: number[] }[], why = 'They asked for the files first, twice.'): string => JSON.stringify({ seed, lines, why });
const evidence = (home: ReturnType<typeof setup>): Evidence => {
  const found = toDraft(home);
  if ('waits' in found) throw new Error(`it waits: ${found.waits}`);
  return found;
};

describe('what begins a new seed', () => {
  it('nothing the person said about working together, or too little of it: nothing begins', () => {
    const s = setup();
    record(s.home, 'old', '2026-12-08T01:00:00Z', TRIAL_TURNS);
    expect(toDraft(s)).toEqual({ waits: 'notes' });
    notes(s.home, 'self.md', TESTS, SHORT);
    expect(toDraft(s)).toEqual({ waits: 'notes' });
    // Facts, however many, are not corrections or decisions.
    notes(s.home, 'person.md', ...Array.from({ length: 5 }, (_, n) => note('2026-12-09', 'fact', `Fact number ${String(n)} about them.`, 'a fact about me', 'old#1')));
    expect(toDraft(s)).toEqual({ waits: 'notes' });
  });

  it('a correction said a second time begins one by itself', () => {
    const s = setup();
    record(s.home, 'old', '2026-12-08T01:00:00Z', TRIAL_TURNS);
    notes(s.home, 'person.md', LIST, AGAIN);
    expect(toDraft(s)).toMatchObject({ began: 'again', notes: [{ line: LIST }, { line: AGAIN }], again: [[0, 1]] });
  });

  it('three corrections and decisions about working together begin one', () => {
    const s = setup();
    record(s.home, 'old', '2026-12-08T01:00:00Z', TRIAL_TURNS);
    notes(s.home, 'self.md', LIST, TESTS, SHORT);
    expect(FRESH_NOTES).toBe(3);
    expect(toDraft(s)).toMatchObject({ began: 'gathered', notes: [{ file: 'self.md', line: LIST }, { line: TESTS }, { line: SHORT }] });
  });

  it('whichever of the two files they were put in: about the person, or about working together; one project\'s do not count', () => {
    const s = setup();
    record(s.home, 'old', '2026-12-08T01:00:00Z', TRIAL_TURNS);
    notes(s.home, 'person.md', LIST);
    notes(s.home, 'self.md', TESTS);
    notes(s.home, 'projects/shop-1.md', note('2026-12-09', 'decision', 'Prices are kept in cents.', 'keep them in cents', 'old#6'));
    expect(toDraft(s)).toEqual({ waits: 'notes' });
    notes(s.home, 'person.md', LIST, SHORT);
    expect(toDraft(s)).toMatchObject({ began: 'gathered', notes: [{ file: 'person.md', line: LIST }, { file: 'person.md', line: SHORT }, { file: 'self.md', line: TESTS }] });
  });

  it('only what was said since the seed last changed for good: the person\'s own edit settles what came before it', async () => {
    const s = setup();
    record(s.home, 'old', '2026-12-08T01:00:00Z', TRIAL_TURNS);
    notes(s.home, 'self.md', LIST, TESTS, SHORT);
    s.to('2026-12-10T01:00:00Z');
    keepGrowth(s.home, { kind: 'seed', at: '2026-12-09T12:00:00.000Z', by: 'person', hash: 'x', changed: '2026-12-09T12:00:00.000Z' });
    // The notes of that same day: said before the edit (their turns ended before it).
    record(s.home, 'day', '2026-12-09T13:00:00Z', 3);
    expect(toDraft(s)).toEqual({ waits: 'notes' });
    notes(s.home, 'self.md', ...['1', '2', '3'].map((turn) => note('2026-12-09', 'decision', `Something decided after it, number ${turn}.`, 'after the edit I said', `day#${turn}`)));
    expect(toDraft(s)).toMatchObject({ began: 'gathered' });
  });

  it('not when paused, on trial, already tried today, or with too few turns to judge a change by', () => {
    const s = setup();
    notes(s.home, 'person.md', LIST, AGAIN);
    record(s.home, 'old', '2026-12-08T01:00:00Z', TRIAL_TURNS - 1);
    expect(toDraft(s)).toEqual({ waits: 'turns' });
    record(s.home, 'more', '2026-12-09T01:00:00Z', 1);
    expect(toDraft(s)).toMatchObject({ began: 'again' });
    keepGrowth(s.home, { kind: 'refused', at: '2026-12-10T00:30:00.000Z', why: 'x', given: [], tokens: 1 });
    expect(toDraft(s)).toEqual({ waits: 'today' });
    // Another day where the person is: 16:00 UTC is midnight in Shanghai.
    s.to('2026-12-10T16:01:00Z');
    expect(toDraft(s)).toMatchObject({ began: 'again' });
    keepGrowth(s.home, { kind: 'paused', at: '2026-12-10T16:02:00.000Z' });
    expect(toDraft(s)).toEqual({ waits: 'paused' });
  });

  it('the same notes are drafted from twice at most; something new said begins again', () => {
    const s = setup();
    record(s.home, 'old', '2026-12-08T01:00:00Z', TRIAL_TURNS);
    notes(s.home, 'self.md', LIST, TESTS, SHORT);
    for (const day of ['05', '06']) keepGrowth(s.home, { kind: 'refused', at: `2026-12-${day}T01:00:00.000Z`, why: 'x', given: [LIST, TESTS, SHORT], tokens: 1 });
    expect(toDraft(s)).toEqual({ waits: 'tried' });
    notes(s.home, 'self.md', LIST, TESTS, SHORT, note('2026-12-10', 'decision', 'Commit in small steps.', 'commit in small steps', 'old#2'));
    expect(toDraft(s)).toMatchObject({ began: 'gathered' });
    // A model that did not answer tried nothing.
    const t = setup();
    record(t.home, 'old', '2026-12-08T01:00:00Z', TRIAL_TURNS);
    notes(t.home, 'self.md', LIST, TESTS, SHORT);
    for (const day of ['05', '06']) keepGrowth(t.home, { kind: 'refused', at: `2026-12-${day}T01:00:00.000Z`, why: 'x', given: [LIST, TESTS, SHORT], tokens: 0, answered: false });
    expect(toDraft(t)).toMatchObject({ began: 'gathered' });
  });
});

describe('the draft', () => {
  const ready = (seed?: string) => {
    const s = setup(seed);
    record(s.home, 'old', '2026-12-08T01:00:00Z', TRIAL_TURNS);
    notes(s.home, 'person.md', LIST, AGAIN);
    return s;
  };
  const FILES = '- List the files to be changed before changing more than two.';

  it('the model is given the seed, the notes in the person\'s words and no tools; each new line says which notes it rests on', async () => {
    const s = ready('# Work\n- Mine.\n');
    const { model, asked } = answering(draft(`# Work\n- Mine.\n${FILES}\n`, [{ line: FILES, notes: [1, 2] }]));
    const made = await draftSeed(s, evidence(s), model);
    expect(made).toEqual({ was: expect.any(String) as unknown, text: `# Work\n- Mine.\n${FILES}\n`, why: 'They asked for the files first, twice.', lines: [{ put: FILES, notes: [0, 1] }], tokens: 1000, cost: { in: 900, out: 100 } });
    expect(asked[0]!.tools).toEqual([]);
    const given = asked[0]!.messages[0]!;
    const text = given.role === 'user' ? given.parts.flatMap((part) => (part.type === 'text' ? [part.text] : [])).join('') : '';
    expect(text).toContain('which files first, I said');
    expect(text).toContain('- Mine.');
    expect(text).toContain('Said again: note 2 says again what note 1 said.');
  });

  it('the skills that came of learning and are in use are named with what each is for; where there are none nothing is said', async () => {
    const s = ready();
    const told = async (): Promise<string> => {
      const { model, asked } = answering('{"seed":null,"why":"Nothing."}');
      await draftSeed(s, evidence(s), model);
      const given = asked[0]!.messages[0]!;
      return given.role === 'user' ? given.parts.flatMap((part) => (part.type === 'text' ? [part.text] : [])).join('') : '';
    };
    for (const name of ['release', 'yes', 'no', 'waits', 'off', 'hers', 'shop']) {
      mkdirSync(join(s.home.skills, name));
      writeFileSync(join(s.home.skills, name, 'SKILL.md'), `---\nname: ${name}\ndescription: What ${name} does.\n${name === 'shop' ? 'project: shop\n' : ''}---\n\nSteps.\n`);
    }
    expect((await told()).match(/^## .*$/gm)).toEqual(['## The seed now', "## Lines of it that are the person's own", '## Notes']);
    const at = '2026-12-09T10:00:00.000Z';
    const by = { at, session: 'learns' };
    keepGrowth(s.home, { kind: 'learnt', ...by, began: at, by: 'app', web: true, tokens: 1, ended: 'finished', dropped: 0, made: [{ id: 'skill:release', name: 'release' }, { id: 'skill:off', name: 'off' }, { id: 'skill:shop', name: 'shop' }, { id: 'note:1', name: 'A note.' }, { name: 'yes' }] });
    for (const skill of ['yes', 'no', 'waits']) keepGrowth(s.home, { kind: 'found', ...by, id: `f-${skill}`, skill, name: skill, why: '', version: 'v', pages: [] });
    for (const skill of ['yes', 'no']) keepGrowth(s.home, { kind: 'found-answer', at, found: `f-${skill}`, yes: skill === 'yes' });
    setSkill(s.home, join(s.home.skills, 'off'), { off: at });
    expect(await told()).toContain('\n\n## Skills in use that it wrote from how the work went\n\nIt is told of each in every session, and reads one when a task calls for it.\n- release: What release does.\n- yes: What yes does.');
    expect(await told()).not.toMatch(/What (?:no|waits|off|hers|shop) does/);
  });

  it('text in comment marks at the top is the person\'s: not shown to the model, and still there after', async () => {
    const s = ready('<!--\nFor you.\n-->\n');
    const { model, asked } = answering(draft(FILES, [{ line: FILES, notes: [1] }]));
    const made = await draftSeed(s, evidence(s), model);
    expect(made).toMatchObject({ text: `<!--\nFor you.\n-->\n${FILES}\n` });
    expect(JSON.stringify(asked[0]!.messages)).not.toContain('For you.');
  });

  it('a slip of form in the answer is not a reason to refuse it: a line named without its list mark, the heading the seed was shown under', async () => {
    const s = ready('# Work\n- Mine.\n');
    const bare = FILES.replace(/^- /, '');
    expect(await draftSeed(s, evidence(s), answering(draft(`## The seed now\n\n# Work\n- Mine.\n${FILES}`, [{ line: bare, notes: [1] }])).model)).toMatchObject({ text: `# Work\n- Mine.\n${FILES}\n`, lines: [{ put: FILES, notes: [0] }] });
  });

  const refused = async (answer: string, seed = '# Work\n- Mine.\n', before?: (s: ReturnType<typeof ready>) => void): Promise<string> => {
    const s = ready(seed);
    before?.(s);
    const made = await draftSeed(s, evidence(s), answering(answer, answer).model);
    if (!('refused' in made)) throw new Error('it was taken');
    return made.refused;
  };
  it('anything the program cannot stand behind, and none of it is used', async () => {
    expect(await refused('I think the seed is fine.')).toBe('no draft could be read from the answer');
    expect(await refused(JSON.stringify({ seed: null, why: 'It is about one project.' }))).toBe('nothing in the notes belongs in it: It is about one project.');
    expect(await refused(draft('# Work\n- Mine.\n', []))).toBe('it changes nothing');
    expect(await refused(draft(`# Work\n${FILES}\n`, [{ line: FILES, notes: [1] }]))).toBe('it takes out a line the person wrote: "- Mine."');
    expect(await refused(draft(`# Work\n- Mine.\n${FILES}\n`, []))).toBe(`a new line names no note: "${FILES}"`);
    expect(await refused(draft(`# Work\n- Mine.\n${FILES}\n`, [{ line: FILES, notes: [3] }]))).toBe(`a new line names note 3, which it was not given: "${FILES}"`);
    const many = Array.from({ length: MOST_CHANGED + 1 }, (_, n) => `- Line ${String(n)}.`);
    expect(await refused(draft(`# Work\n- Mine.\n${many.join('\n')}\n`, many.map((line) => ({ line, notes: [1] }))))).toBe(`it changes ${String(MOST_CHANGED + 1)} lines; at most ${String(MOST_CHANGED)}`);
    const long = `- ${'x'.repeat(1200)}`;
    expect(await refused(draft(`# Work\n- Mine.\n${long}\n`, [{ line: long, notes: [1] }]))).toMatch(/^it adds 1202 characters; at most /);
  });

  it('a line of the agent\'s own may be taken out or reworded; one taken back before may not come again word for word', async () => {
    const own = (s: ReturnType<typeof ready>): void => {
      keepGrowth(s.home, { kind: 'trial', at: '2026-12-01T01:00:00.000Z', id: 't-1', by: 'program', began: 'gathered', why: 'w', hash: 'a', lines: [{ put: '- Its own.', notes: [0] }] });
      keepGrowth(s.home, { kind: 'verdict', at: '2026-12-02T01:00:00.000Z', trial: 't-1', to: 'kept', by: 'ruler', hash: 'a' });
      keepGrowth(s.home, { kind: 'trial', at: '2026-12-03T01:00:00.000Z', id: 't-2', by: 'program', began: 'gathered', why: 'w', hash: 'b', lines: [{ put: '- Tried before.', notes: [0] }] });
      keepGrowth(s.home, { kind: 'verdict', at: '2026-12-04T01:00:00.000Z', trial: 't-2', to: 'back', by: 'ruler', hash: 'a' });
    };
    const s = ready('- Mine.\n- Its own.\n');
    own(s);
    expect(await draftSeed(s, evidence(s), answering(draft(`- Mine.\n${FILES}\n`, [{ line: FILES, notes: [1] }])).model)).toMatchObject({ lines: [{ take: '- Its own.' }, { put: FILES, notes: [0] }] });
    expect(await refused(draft('- Mine.\n- Its own.\n- Tried before.\n', [{ line: '- Tried before.', notes: [1] }]), '- Mine.\n- Its own.\n', own)).toBe('it puts back a line taken back before: "- Tried before."');
  });

  it('an answer that is no draft is asked for once more; what both cost is counted', async () => {
    const s = ready();
    const { model, asked } = answering('nothing."}{"seed":null,"why":"', draft(`Seed.\n${FILES}`, [{ line: FILES, notes: [1] }]));
    expect(await draftSeed(s, evidence(s), model)).toMatchObject({ text: `Seed.\n${FILES}\n`, tokens: 2000, cost: { in: 1800, out: 200 } });
    expect(asked).toHaveLength(2);
  });

  it('no answer from the model: said, and not counted as a try', async () => {
    const s = ready();
    const { model } = answering({ failure: 'failed', message: 'the service is down', cost: {} } as unknown as Answer);
    expect(await draftSeed(s, evidence(s), model)).toEqual({ refused: 'the model did not answer: the service is down', tokens: 0, cost: {}, answered: false });
  });
});

describe('the person edits the seed', () => {
  it('as it came: noted, and settles nothing; changed by them: kept, and what was said before it is settled', async () => {
    const s = setup('As it came.\n');
    await noticeSeed(s, 'As it came.\n');
    expect(growthNow(s.home)).toMatchObject({ settled: '' });
    expect(readGrowth(s.home)).toMatchObject([{ kind: 'seed', by: 'app' }]);
    writeFileSync(s.home.seed, 'Mine now.\n');
    await noticeSeed(s, 'As it came.\n');
    await noticeSeed(s, 'As it came.\n');
    expect(readGrowth(s.home)).toMatchObject([{ by: 'app' }, { kind: 'seed', by: 'person', change: (await s.history.log())[0]!.id }]);
    expect((await s.history.log())[0]).toMatchObject({ message: 'the person changed the seed', files: ['seed.md'] });
    expect(growthNow(s.home).settled).not.toBe('');
  });
});

describe('a home from a version whose seed was explained in other words', () => {
  it('is as the app gave it: what stands between the comment marks is no change of the person\'s', async () => {
    const s = setup('<!--\nFormer words.\n-->\n');
    await noticeSeed(s, '<!--\nWords of now.\n-->\n');
    expect(readGrowth(s.home)).toMatchObject([{ kind: 'seed', by: 'app' }]);
    const other = setup('<!--\nFormer words.\n-->\n- Mine.\n');
    await noticeSeed(other, '<!--\nWords of now.\n-->\n');
    expect(readGrowth(other.home)).toMatchObject([{ kind: 'seed', by: 'person' }]);
  });
});

describe('what the seed says of itself, in the words of an earlier version', () => {
  const explained = async (seed: string, before: (s: ReturnType<typeof setup>) => unknown = () => undefined) => {
    const s = setup(seed);
    await noticeSeed(s, APP_SEED);
    await before(s);
    const known = readGrowth(s.home).length;
    const done = await explainSeed(s, APP_SEED);
    return { s, done, seed: readFileSync(s.home.seed, 'utf8'), lines: readGrowth(s.home).slice(known) };
  };

  it('is put in the words of now, the lines below as they are: kept as a change of the app, which settles nothing', async () => {
    const { s, done, seed, lines } = await explained(`${FORMER}- Mine.\n`);
    expect([done, seed]).toEqual([true, `${apart(APP_SEED).head}- Mine.\n`]);
    const [last] = await s.history.log();
    expect(last).toMatchObject({ message: 'the seed explains itself in the words of this version', files: ['seed.md'] });
    expect(lines).toEqual([expect.objectContaining({ kind: 'seed', by: 'app', hash: seedHash(seed), change: last!.id })]);
    // The next look finds nothing changed by anyone, and there is nothing more to put.
    const settled = growthNow(s.home).settled;
    expect([await noticeSeed(s, APP_SEED), await explainSeed(s, APP_SEED), growthNow(s.home).settled]).toEqual([false, false, settled]);
  });

  it('also where the file has the line ends of Windows, which it keeps', async () => {
    const { done, seed } = await explained(`${FORMER}- Mine.\n`.replaceAll('\n', '\r\n'));
    expect([done, seed]).toEqual([true, `${apart(APP_SEED).head}- Mine.\n`.replaceAll('\n', '\r\n')]);
  });

  it('stays where it holds a word of the person, where a trial runs, and where they changed the file since it was looked at', async () => {
    const own = `${FORMER.replace('-->', 'Ask Ann.\n-->')}- Mine.\n`;
    expect(await explained(own)).toMatchObject({ done: false, seed: own, lines: [] });
    const tried = await explained(`${FORMER}- Mine.\n`, (s) => beginTrial(s, `${FORMER}- Mine.\n- Shorter.\n`, { by: 'agent', began: 'asked', why: 'w' }));
    expect([tried.done, tried.seed.startsWith(FORMER)]).toEqual([false, true]);
    const since = await explained(`${FORMER}- Mine.\n`, (s) => writeFileSync(s.home.seed, `${FORMER}- Mine now.\n`));
    expect(since).toMatchObject({ done: false, seed: `${FORMER}- Mine now.\n`, lines: [] });
  });

  it('what this version gives is known by its digest: with other words in it, the digest here joins EXPLAINED_BEFORE', () => {
    expect(seedHash(apart(APP_SEED).head.trim())).toBe('945e9813fb4c8095e07dd030675ec9de27c962edf8ed40876d5109d104205f96');
  });
});

describe('a look at the seed in the moment a trial ends', () => {
  it('the old seed put back by the judgement is not taken for the person\'s edit: it counts as one taken back, and settles nothing', async () => {
    const s = setup('- Mine.\n');
    record(s.home, 'old', '2026-12-08T01:00:00Z', TRIAL_TURNS + 2);
    await beginTrial(s, '- Mine.\n- Worse.\n', { by: 'agent', began: 'asked', why: 'w' });
    record(s.home, 'new', '2026-12-10T02:00:00Z', 5, () => 'stopped');
    s.to('2026-12-10T05:00:00Z');
    await Promise.all([judgeTrial(s.home, s.history, s.now), noticeSeed(s, 'As it came.\n')]);
    expect(readFileSync(s.home.seed, 'utf8')).toBe('- Mine.\n');
    expect(readGrowth(s.home).map((line) => line.kind)).toEqual(['trial', 'verdict']);
    expect(growthNow(s.home).settled).toBe('');
  });
});

describe('the file it is kept in', () => {
  it('is a wall to the agent, in every mode', () => {
    const s = setup();
    const places = placesFor({ project: join(s.root, 'project'), home: s.home.root });
    expect(writeVerdict(join(s.home.root, 'growth.jsonl'), places)).toBe('wall');
    expect(trialOf(s.home)).toBeUndefined();
    expect(readFileSync(s.home.seed, 'utf8')).toBe('Seed.\n');
  });
});
