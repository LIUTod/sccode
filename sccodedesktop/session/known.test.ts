/** What the model is told of the notes: whether the files under them still say so, and which of many it is given. */

import { appendFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';

import { afterAll, describe, expect, it } from 'vitest';

import { writeNote, type Note } from '@sccode/home/format';
import { openHome } from '@sccode/home/store';
import { real, type Confinement } from '@sccode/hands';
import type { Answer, Model, Request } from '@sccode/kernel';

import { NOTES_CHARACTERS, notesShown } from './known.ts';
import { hashOfBytes } from './notes.ts';
import { projectNotesFile } from './prompt.ts';
import { APP_SEED, openSession, type Session } from './session.ts';
import { posixShell } from './testing.ts';
import { tidyNotes } from './tidy.ts';

const made: string[] = [];
const open: Session[] = [];
afterAll(async () => {
  for (const session of open) await session.close();
  for (const dir of made) rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
});
function folder(): string {
  const root = mkdtempSync(join(tmpdir(), 'sccode-known-'));
  made.push(root);
  return root;
}
const line = (note: Partial<Note>): string => writeNote({ date: '2026-12-01', kind: 'fact', text: 'x', session: 's', turn: 1, ...note });

describe('notes that rest on files', () => {
  it('whose file changed, or is gone, say so; the rest stand as they are, the file of notes untouched', () => {
    const project = folder();
    writeFileSync(join(project, 'same.json'), 'one');
    writeFileSync(join(project, 'other.json'), 'one');
    const files = (...names: string[]): Partial<Note> => ({ kind: 'environment', files: names.map((path) => ({ path, hash: hashOfBytes(Buffer.from('one')) })) });
    const lines = [line({ text: 'A.', ...files('same.json') }), line({ text: 'B.', ...files('same.json', 'other.json') }), line({ text: 'C.', ...files('gone.json') }), line({ text: 'D.', quote: 'said in so many words' }), 'A line of my own.'];
    const shown = (): string[] => notesShown([{ path: '/n/shop.md', text: lines.join('\n'), base: project }])[0]!.split('\n');
    expect(shown()).toEqual([lines[0], lines[1], `${lines[2]!} · its file is gone`, lines[3], lines[4]]);
    writeFileSync(join(project, 'other.json'), 'two!');
    expect(shown()[1]).toBe(`${lines[1]!} · its file has changed since`);
    expect(shown()[0]).toBe(lines[0]);
    writeFileSync(join(project, 'other.json'), 'one');
    expect(shown()[1]).toBe(lines[1]);
    // Kept away from the project it names files of, there is no telling which they are.
    expect(notesShown([{ path: '/n/person.md', text: lines[2]! }])).toEqual([lines[2]]);
  });
});

describe('many notes', () => {
  it('as many as fit: the person’s own, then corrections and decisions, then the newest; in the order of the file, the rest counted with where they are', () => {
    const long = 'word '.repeat(70).trim();
    const facts = Array.from({ length: 60 }, (_, k) => line({ date: `2026-11-${String((k % 30) + 1).padStart(2, '0')}`, text: `fact ${String(k)} ${long}` }));
    const person = ['My own line.', line({ date: '2026-01-01', kind: 'correction', text: `the oldest correction ${long}` }), ...facts, line({ date: '2026-01-02', kind: 'decision', text: 'an old decision' })];
    const project = [line({ date: '2026-12-20', text: `the newest ${long}` }), line({ date: '2026-01-03', text: 'an old fact', by: 'person' })];
    const [one, two] = notesShown([{ path: '/n/person.md', text: person.join('\n') }, { path: '/n/shop.md', text: project.join('\n'), base: '/p' }]);
    expect(one!.length + two!.length).toBeLessThan(NOTES_CHARACTERS + 200);
    expect(one!.length + two!.length).toBeGreaterThan(NOTES_CHARACTERS * 0.9);
    const kept = one!.split('\n');
    expect(kept.slice(0, 2)).toEqual(person.slice(0, 2));
    expect(kept.at(-2)).toBe(person.at(-1));
    const count = kept.length - 4;
    expect(kept.at(-1)).toBe(`(${String(60 - count)} more in /n/person.md)`);
    // The facts kept are the newest, in the order they stand in.
    const days = kept.slice(2, -2).map((each) => each.slice(2, 12));
    expect(Math.min(...days.map((day) => Number(day.slice(-2))))).toBeGreaterThan(30 - count);
    expect(kept.slice(2, -2)).toEqual(facts.filter((fact) => kept.includes(fact)));
    expect(two).toBe(project.join('\n'));
  });

  it('that fit are given exactly as the file has them, blank lines and all', () => {
    const text = `# Mine\n\n${line({})}\n\nA line of my own.\n`;
    expect(notesShown([{ path: '/n/person.md', text }])).toEqual([text]);
  });
});

describe('notes that change while a session goes on', () => {
  const notShutIn: Confinement = { kind: 'none', working: false, why: 'test', wrap: (argv) => [...argv] };
  it('only what came and went is said, and a file changed meanwhile says nothing; the head of the request stays', async () => {
    const root = folder();
    const home = openHome(join(root, '.sccode'), APP_SEED);
    const project = real(join(root, 'shop'));
    mkdirSync(project);
    writeFileSync(join(project, 'package.json'), 'one');
    const person = join(home.notes, 'person.md');
    const shop = projectNotesFile(home, project);
    const [stays, goes, comes] = [line({ text: 'Lives in Lisbon.' }), line({ text: 'Uses the old laptop.' }), line({ text: 'Works in the evening.' })];
    writeFileSync(person, `${stays}\n${goes}\n`);
    writeFileSync(shop, `${line({ kind: 'environment', text: 'Uses pnpm.', files: [{ path: 'package.json', hash: hashOfBytes(Buffer.from('one')) }] })}\n`);
    const requests: Request[] = [];
    const model: Model = {
      async ask(request) {
        requests.push(request);
        return { said: [{ type: 'text', text: 'Done.' }], calls: [], cost: {}, finish: 'end' } satisfies Answer;
      },
    };
    const session = openSession({ home, project, model, confinement: notShutIn, snapshots: false, shell: posixShell, env: process.env, timeZone: 'UTC' });
    open.push(session);
    const told = (): string[] => session.lines().flatMap((each) => (each.kind === 'said' && each.who === 'app' ? [each.text ?? ''] : []));
    await session.send('hello');
    expect(requests[0]!.here).toMatch(/Uses pnpm\..*package\.json@[0-9a-f]{8}\n/);
    writeFileSync(join(project, 'package.json'), 'two!');
    await session.send('again');
    expect(told()).toEqual([]);
    writeFileSync(person, `${stays}\n${comes}\n`);
    await session.send('and again');
    expect(told()).toHaveLength(1);
    expect(told()[0]).toContain(comes);
    expect(told()[0]).toContain(goes);
    expect(told()[0]).not.toContain('Lisbon');
    expect(told()[0]).not.toContain('pnpm');
    expect(told()[0]!.indexOf(comes!)).toBeLessThan(told()[0]!.indexOf(goes!));
    expect([requests.at(-1)!.system, requests.at(-1)!.here]).toEqual([requests[0]!.system, requests[0]!.here]);
    // A session that begins now is told the file changed.
    const next = openSession({ home, project, model, confinement: notShutIn, snapshots: false, shell: posixShell, env: process.env, timeZone: 'UTC' });
    open.push(next);
    await next.send('hello');
    expect(requests.at(-1)!.here).toContain('· its file has changed since');
    expect(readFileSync(shop, 'utf8')).not.toContain('has changed since');
  });

  it('who changed them is said: sccode tidying them, or looking back over a session; the person; and what the model itself kept meanwhile is not, though the rest still is', async () => {
    const root = folder();
    const home = openHome(join(root, '.sccode'), APP_SEED);
    const project = real(join(root, 'shop'));
    mkdirSync(project);
    const person = join(home.notes, 'person.md');
    const shop = projectNotesFile(home, project);
    const [stays, moves, same, late] = [line({ text: 'Lives in Lisbon.' }), line({ text: 'Answers in Chinese.' }), line({ text: 'Lives in Lisbon now.' }), line({ text: 'On holiday this week.' })] as [string, string, string, string];
    writeFileSync(person, `${stays}\n${same}\n${late}\n`);
    mkdirSync(join(home.notes, 'projects'), { recursive: true });
    writeFileSync(shop, `${moves}\n`);
    const answers: Answer[] = [];
    const model: Model = { ask: async () => answers.shift() ?? ({ said: [{ type: 'text', text: 'Done.' }], calls: [], cost: {}, finish: 'end' } satisfies Answer) };
    const session = openSession({ home, project, model, confinement: notShutIn, snapshots: false, shell: posixShell, env: process.env, timeZone: 'UTC' });
    open.push(session);
    const told = (): string[] => session.lines().flatMap((each) => (each.kind === 'said' && each.who === 'app' ? [each.text ?? ''] : []));
    await session.send('hello');
    const ops = [{ op: 'move', from: `projects/${basename(shop)}`, line: moves, to: 'person.md' }, { op: 'merge', file: 'person.md', keep: stays, drop: [same] }, { op: 'retire', file: 'person.md', line: late }];
    await tidyNotes({ home, model: { ask: async () => ({ said: [{ type: 'text', text: JSON.stringify({ ops }) }], calls: [], cost: {}, finish: 'end' }) } });
    const [reviewed, own, other] = [line({ text: 'Works in the evening.', by: 'review' }), line({ text: 'Tea, not coffee.', by: 'person' }), line({ text: 'Is learning Dutch.' })];
    appendFileSync(person, `${reviewed}\n${own}\n${other}\n`);
    // The model keeps one of its own before it hears of them.
    answers.push({ said: [], calls: [{ tool: 'remember', args: { kind: 'decision', about: 'project', note: 'Ships on Fridays.', quote: 'we ship on Fridays' } }], cost: {}, finish: 'calls' });
    await session.send('Mind that we ship on Fridays.');
    expect(told()).toHaveLength(1);
    const news = told()[0]!;
    expect(news).toContain(`About the person, moved here by sccode, tidying the notes:\n${moves}`);
    expect(news).toContain(`About the person, kept by sccode, looking back over a session:\n${reviewed}`);
    expect(news).toContain(`About the person, written by the person:\n${own}`);
    expect(news).toContain(`About the person, new:\n${other}`);
    expect(news).toContain(`About the person, let go by sccode, tidying the notes (another says the same):\n${same}`);
    expect(news).toContain(`About the person, let go by sccode, tidying the notes:\n${late}`);
    expect(news).toContain(`About this project, moved to other notes by sccode, tidying the notes:\n${moves}`);
    expect(news).not.toContain('Ships on Fridays');
    await session.send('anything else?');
    expect(told()).toHaveLength(1);
  });

  it('the model\'s own note is not said back, the first of its kind or in place of an older one', async () => {
    const root = folder();
    const home = openHome(join(root, '.sccode'), APP_SEED);
    const project = real(join(root, 'shop'));
    mkdirSync(project);
    const config = join(project, 'package.json');
    writeFileSync(config, 'one');
    const keep = { tool: 'remember', args: { kind: 'environment', about: 'project', note: 'Uses pnpm.', files: ['package.json'] } };
    const answers: Answer[] = [];
    let meanwhile = (): void => undefined;
    const model: Model = { ask: async () => (meanwhile(), answers.shift()) ?? ({ said: [{ type: 'text', text: 'Done.' }], calls: [], cost: {}, finish: 'end' } satisfies Answer) };
    const session = openSession({ home, project, model, confinement: notShutIn, snapshots: false, shell: posixShell, env: process.env, timeZone: 'UTC' });
    open.push(session);
    for (const held of ['one', 'two!']) {
      writeFileSync(config, held);
      answers.push({ said: [], calls: [keep], cost: {}, finish: 'calls' });
      await session.send('look');
      await session.send('go on');
    }
    expect(readFileSync(projectNotesFile(home, project), 'utf8').trim().split('\n')).toHaveLength(1);
    const told = (): string[] => session.lines().flatMap((each) => (each.kind === 'said' && each.who === 'app' ? [each.text ?? ''] : []));
    expect(told()).toEqual([]);
    // Another session keeps one between its own and its next question: that one is told, its own still not.
    const other = line({ text: 'Has a cat.' });
    meanwhile = () => {
      meanwhile = () => undefined;
      appendFileSync(join(home.notes, 'person.md'), `${other}\n`);
    };
    answers.push({ said: [], calls: [{ tool: 'remember', args: { kind: 'decision', about: 'person', note: 'Ships on Fridays.', quote: 'we ship on Fridays' } }], cost: {}, finish: 'calls' });
    await session.send('Mind that we ship on Fridays.');
    expect(readFileSync(join(home.notes, 'person.md'), 'utf8')).toContain('Ships on Fridays.');
    expect(told()).toEqual([expect.stringContaining(`About the person, new:\n${other}`) as unknown]);
    expect(told()[0]).not.toContain('Fridays');
  });
});
