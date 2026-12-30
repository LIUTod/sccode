/** Which turns changed files, and how a changed file is named, read from the record alone. */

import { describe, expect, it, vi } from 'vitest';

import type { FileChange } from '@sccode/session/requests/changes';

import { besideName, finishedIn, inProject, instructionsAt, kindOf, namesIn, ofTurns, shareOf, turnsThatChanged, within } from './changed.ts';
import { latest } from './latest.ts';
import type { Line } from './store.ts';

const lines = (...facts: readonly object[]): Line[] => facts.map((fact, line) => ({ at: '2026-12-23T10:00:00.000Z', line, ...fact }) as Line);
const start = (n: number): object => ({ kind: 'turn-start', n, after: n - 1, by: 'person' });
const end = (n: number): object => ({ kind: 'turn-end', n, reason: 'done' });
const taken = (turn: number, edge: string, tree: string): object => ({ kind: 'snapshot', turn, edge, tree });
const result = (...paths: string[]): object => ({ kind: 'result', call: 'c', ok: true, changed: paths.map((path) => ({ path, after: 'files/x' })) });

describe('a file as its path is written', () => {
  it('in a folder worked in beside the project: by that folder’s name; elsewhere as it is', () => {
    const folders = ['/me/work/api', '/me/work/api/vendor/client'];
    expect(besideName('/me/work/api/src/a.ts', folders)).toBe('api/src/a.ts');
    expect(besideName('/me/work/api/vendor/client/b.ts', folders)).toBe('client/b.ts');
    expect(['/me/work/api-old/a.ts', 'src/a.ts', '../api/a.ts'].map((path) => besideName(path, folders))).toEqual(['/me/work/api-old/a.ts', 'src/a.ts', '../api/a.ts']);
    expect(besideName('D:\\work\\api\\src\\a.ts', ['D:\\work\\api'])).toBe('api/src/a.ts');
    expect(besideName('/b/api/x', ['/a/api', '/b/api'])).toBe('api — b/x');
  });
});

describe('the turns that changed files', () => {
  it('by the snapshots of the folders beside the project, those both of a turn’s have', () => {
    const also = (...trees: [string, string][]): object => ({ also: trees.map(([folder, tree]) => ({ folder, tree })) });
    const turn = (n: number, start: object, end: object): object[] => [{ ...taken(n, 'start', 'a'), ...start }, { kind: 'turn-start', n, after: n - 1, by: 'person' }, { kind: 'turn-end', n, reason: 'done' }, { ...taken(n, 'end', 'a'), ...end }];
    const lines = [...turn(1, also(['/api', 'x']), also(['/api', 'x'])), ...turn(2, also(['/api', 'x']), also(['/api', 'y'])), ...turn(3, {}, also(['/api', 'z']))].map((line, n) => ({ line: n, at: '2026-12-17T01:00:00.000Z', ...line })) as unknown as Parameters<typeof turnsThatChanged>[0];
    expect([...turnsThatChanged(lines, false).keys()]).toEqual([2]);
  });

  it('by their snapshots, or by what the hands recorded; over once the last picture is in', () => {
    // In the record's own order: a turn's first picture stands before the turn begins.
    const record = lines(taken(1, 'start', 'a'), start(1), end(1), taken(1, 'end', 'a'), taken(2, 'start', 'a'), start(2), end(2), taken(2, 'end', 'b'), taken(3, 'start', 'b'), start(3), result('/p/x.ts'), end(3));
    // The third has ended, but its last picture is still being taken.
    expect([...turnsThatChanged(record, true)]).toEqual([[2, { over: true, recorded: [], made: [] }], [3, { over: false, recorded: ['/p/x.ts'], made: [] }]]);
    // It never came (the snapshots failed): the session is at rest, so the turn is over all the same.
    expect(turnsThatChanged(record, false).get(3)).toEqual({ over: true, recorded: ['/p/x.ts'], made: [] });
    expect(turnsThatChanged([...record, ...lines(start(4)).map((line) => ({ ...line, line: 12 }))], true).get(3)?.over).toBe(true);
  });

  it('a turn at work is not over', () => {
    expect(turnsThatChanged(lines(start(1), result('/p/a')), true).get(1)).toEqual({ over: false, recorded: ['/p/a'], made: [] });
  });

  it('also one whose only trace is a finished file somewhere else', () => {
    const record = lines(taken(1, 'start', 'a'), start(1), end(1), { kind: 'made', turn: 1, files: ['/me/Desktop/a.docx'] }, taken(1, 'end', 'a'));
    expect([...turnsThatChanged(record, false)]).toEqual([[1, { over: true, recorded: [], made: ['/me/Desktop/a.docx'] }]]);
  });
});

describe('the finished files of a turn', () => {
  it('stand apart from what is read as a change, each once: documents before pictures and pages, those outside the project before those in it', () => {
    const file = (path: string, more: Partial<FileChange> = {}): FileChange => ({ path, after: 'git:1', ...more });
    const files = [file('/p/a.ts'), file('/p/chart.png'), file('/p/logo.png', { before: 'git:0' }), file('/p/out/报告.docx', { before: 'git:0' }), { path: '/p/old.docx', before: 'git:0' }, file('/me/Desktop/b.md')];
    const { docs, rest } = finishedIn(files, ['/me/Desktop/表.xlsx', '/me/Desktop/b.md'], '/p');
    expect(docs.map((doc) => [doc.path, doc.kind, doc.change !== undefined])).toEqual([['/me/Desktop/表.xlsx', 'sheet', false], ['out/报告.docx', 'document', true], ['/me/Desktop/b.md', 'note', true], ['chart.png', 'picture', true]]);
    // Gone, or changed in place: read as changes.
    expect(rest.map((one) => one.path)).toEqual(['/p/a.ts', '/p/logo.png', '/p/old.docx']);
  });

  it('a file the project ignores is named within it', () => {
    expect(finishedIn([], ['/p/out/a.pdf'], '/p').docs).toEqual([{ path: 'out/a.pdf', kind: 'document' }]);
  });
});

describe('a changed file', () => {
  it('is named within its project, on any system', () => {
    expect(within('/p/src/a.ts', '/p')).toBe('src/a.ts');
    expect(within('C:\\work\\p\\src\\a b.ts', 'C:\\work\\p')).toBe('src/a b.ts');
    expect(within('C:\\else\\a.ts', 'C:\\work\\p')).toBe('C:\\else\\a.ts');
    expect(within('/project-2/a.ts', '/p')).toBe('/project-2/a.ts');
    expect(within('src/a.ts', '/p')).toBe('src/a.ts');
    // On a server: by the path that stands for it here, and by the one there.
    const far = '/Users/a/.sccode/far/web-1.3f2a/root/srv/shop';
    expect(within(`${far}/src/a.ts`, far)).toBe('src/a.ts');
    expect(within('/srv/shop/src/a.ts', far)).toBe('src/a.ts');
    expect(within('/Users/a/.sccode/far/web-1.3f2a/root/etc/hosts', far)).toBe('/etc/hosts');
    expect(besideName('/Users/a/.sccode/far/web-1.3f2a/root/etc/hosts', ['/me/api'])).toBe('/Users/a/.sccode/far/web-1.3f2a/root/etc/hosts');
    expect(within('/etc/hosts', far)).toBe('/etc/hosts');
    expect(namesIn('src/auth/session.ts')).toEqual({ folder: 'src/auth/', name: 'session.ts' });
    expect(namesIn('a.ts')).toEqual({ folder: '', name: 'a.ts' });
  });

  it('named from the top of the repository is named from the project, also one outside it', () => {
    expect([inProject('a.ts'), inProject('web/a.ts', 'web/'), inProject('b.ts', 'web/'), inProject('web/b.ts', 'web/app/')]).toEqual(['a.ts', 'a.ts', '../b.ts', '../../web/b.ts']);
  });

  it('is new, gone, renamed, or changed in its permission only', () => {
    expect(kindOf({ path: 'a', after: 'git:1' })).toBe('new');
    expect(kindOf({ path: 'a', before: 'git:1' })).toBe('gone');
    expect(kindOf({ path: 'a', from: 'b', before: 'git:1', after: 'git:2' })).toBe('renamed');
    expect(kindOf({ path: 'a', before: 'git:1', after: 'git:1+x' })).toBe('mode');
    expect(kindOf({ path: 'a', before: 'git:1', after: 'git:2' })).toBeUndefined();
  });

  it('has a share of lines added and removed; something changed always shows', () => {
    expect(shareOf(48, 12)).toEqual({ added: 80, removed: 20 });
    expect(shareOf(0, 9)).toEqual({ added: 0, removed: 100 });
    expect(shareOf(999, 1)).toEqual({ added: 92, removed: 8 });
    expect(shareOf(0, 0)).toEqual({ added: 0, removed: 0 });
  });
});

it('turns read as people write them', () => {
  expect(ofTurns([3], '、')).toBe('3');
  expect(ofTurns([3, 4], '、')).toBe('3–4');
  expect(ofTurns([2, 4, 5, 6, 9], '、')).toBe('2、4–6、9');
});

describe('asking for what may change all the time', () => {
  it('one at a time, the last asking answered, with a rest as long as the work deserves', async () => {
    vi.useFakeTimers();
    try {
      const given: number[] = [];
      let asked = 0;
      let answer: (() => void) | undefined;
      const follow = latest(
        () => ((asked += 1), new Promise<number>((done) => (answer = () => done(asked)))),
        (value) => given.push(value),
        () => {},
      );
      follow.want();
      follow.want();
      follow.want();
      expect(asked).toBe(1);
      answer!();
      await vi.advanceTimersByTimeAsync(0);
      expect(given).toEqual([1]);
      // Asked again meanwhile: once more, after a rest.
      await vi.advanceTimersByTimeAsync(700);
      expect(asked).toBe(1);
      await vi.advanceTimersByTimeAsync(200);
      expect(asked).toBe(2);
      answer!();
      await vi.advanceTimersByTimeAsync(5000);
      // Nothing asked: nothing done, no timer left.
      expect(asked).toBe(2);
      expect(vi.getTimerCount()).toBe(0);
    } finally {
      vi.useRealTimers();
    }
  });
});

it('says where a file of instructions is opened; one there above its project is on no disk here', () => {
  const far = '/Users/a/.sccode/far/web-1.3f2a/root/srv/shop';
  const mine = '/Users/a/.agents/AGENTS.md';
  expect(instructionsAt(mine, far, mine)).toBe('settings');
  expect(instructionsAt('/srv/shop/AGENTS.md', far, mine)).toBe('project');
  expect(instructionsAt('/srv/AGENTS.md', far, mine)).toBe('server');
  expect(instructionsAt('/work/shop/AGENTS.md', '/work/shop', mine)).toBe('project');
  expect(instructionsAt('/work/AGENTS.md', '/work/shop', mine)).toBe('beside');
});
