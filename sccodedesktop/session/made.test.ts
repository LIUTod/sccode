/** Finished files a turn made that no snapshot shows: found by their names in the turn's record and their time on the disk. */

import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { setTimeout } from 'node:timers/promises';

import { afterAll, describe, expect, it } from 'vitest';

import type { Line } from '@sccode/home/format';

import { documentKind, handedOver } from './documents.ts';
import { madeIn, readings } from './made.ts';

const roots: string[] = [];
afterAll(() => {
  for (const dir of roots) rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
});

function computer() {
  const root = realpathSync.native(mkdtempSync(join(tmpdir(), 'sccode-made-')));
  roots.push(root);
  const places = { person: join(root, 'me'), project: join(root, 'me', 'work', 'shop'), temp: join(root, 'temp'), home: join(root, 'me', '.sccode') };
  for (const dir of Object.values(places)) mkdirSync(dir, { recursive: true });
  const put = (path: string): string => {
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, 'x');
    return path;
  };
  let since = 0;
  /** The turn begins: what was put before is not its own. */
  const begins = async (): Promise<void> => {
    await setTimeout(30);
    since = Date.now();
    await setTimeout(30);
  };
  const find = (facts: readonly object[], hidden: readonly string[] = []) =>
    madeIn(facts.map((fact, line) => ({ at: '2026-12-23T10:00:00.000Z', line, ...fact }) as Line), { ...places, temp: [places.temp], since, leftOut: (paths) => Promise.resolve(new Set(paths.filter((path) => hidden.includes(path)))) });
  return { ...places, put, find, begins };
}
const ran = (command: string, text = ''): object[] => [
  { kind: 'call', id: 'c1.1', tool: 'shell', args: { command } },
  { kind: 'result', call: 'c1.1', ok: true, text },
];
const says = (text: string): object => ({ kind: 'said', who: 'agent', parts: [{ type: 'text', text }] });

describe('a turn’s finished files outside the project', () => {
  it('are those it names that were written while it ran, wherever the name stands', async () => {
    const { person, put, find, begins } = computer();
    put(join(person, 'Desktop', '去年.docx'));
    await begins();
    const report = put(join(person, 'Desktop', '季度 报告.docx'));
    const sheet = put(join(person, 'Documents', '数据', '2026 sales.xlsx'));
    // One the turn only read, and one it never wrote.
    expect(await find([...ran(`python3 - <<'E'\nopen("${person}/Desktop/去年.docx")\ndoc.save("${report}")\nE`, `saved to: ${sheet}\n`), says('没有写 ~/Desktop/none.docx。')])).toEqual([report, sheet]);
    // As people and commands write them: from the home, with escaped spaces, right after other words, as an address.
    expect(await find([says('已保存到~/Desktop/季度 报告.docx。')])).toEqual([report]);
    expect(await find(ran('cp a.docx ~/Desktop/季度\\ 报告.docx'))).toEqual([report]);
    expect(await find(ran('cp a.docx "$HOME/Desktop/季度 报告.docx"'))).toEqual([report]);
    expect(await find([says(`见 [报告](file://${encodeURI(report)})`)])).toEqual([report]);
  });

  it('by its name alone, in a folder of the person’s the turn also names', async () => {
    const { person, put, find } = computer();
    const slides = put(join(person, 'Desktop', '方案.pptx'));
    expect(await find(ran("python3 -c \"prs.save(Path.home() / 'Desktop' / '方案.pptx')\""))).toEqual([slides]);
    // The folder is not spoken of: a file there of the same name is not this turn's to claim.
    expect(await find(ran("python3 -c \"prs.save('方案.pptx')\""))).toEqual([]);
  });

  it('pictures, pages and notes only when the agent’s own words name them; nothing it only tried out in the temporary folder', async () => {
    const { person, temp, put, find } = computer();
    const chart = put(join(person, 'Desktop', 'chart.png'));
    const trial = put(join(temp, 'trial.pdf'));
    expect(await find(ran(`plot > ${chart}; make > ${trial}`))).toEqual([]);
    expect(await find([...ran(`plot > ${chart}; make > ${trial}`), says(`图在 ${chart}，样张在 \`${trial}\`。`)])).toEqual([chart, trial]);
  });

  it('never what sccode keeps for itself, and nothing that is not there or is a folder', async () => {
    const { home, person, put, find } = computer();
    const kept = put(join(home, 'notes', 'a.pdf'));
    mkdirSync(join(person, 'Desktop', 'bundle.pages'), { recursive: true });
    expect(await find([says(`${kept} ${person}/Desktop/bundle.pages ${person}/Desktop/x.pdf`)])).toEqual([]);
  });
});

it('a path as a shell writes it; on Windows a stroke is part of the path, unless Git’s bash put it before a sign', () => {
  expect(readings('~/Desktop/Q3\\ report\\(1\\).docx', false)).toEqual(['~/Desktop/Q3 report(1).docx']);
  expect(readings('/c/Users/ana/Q3\\ report\\(1\\).docx', true)).toContain('c:/Users/ana/Q3 report(1).docx');
  expect(readings('C:\\Users\\ana\\report.docx', true)).toEqual(['C:\\Users\\ana\\report.docx']);
  expect(readings('C:\\\\Users\\\\ana\\\\report.docx', true)).toEqual(['C:\\Users\\ana\\report.docx']);
  // A folder may begin with a sign.
  expect(readings('C:\\work\\(old)\\report.docx', true)).toContain('C:\\work\\(old)\\report.docx');
});

describe('inside the project', () => {
  it('only what its snapshots leave out: the others are among the turn’s changes', async () => {
    const { project, put, find } = computer();
    const [ignored, seen] = [put(join(project, 'out', 'report.pdf')), put(join(project, 'report.pdf'))];
    expect(await find(ran('make out/report.pdf report.pdf'), [ignored])).toEqual([ignored]);
    expect(await find(ran('make out/report.pdf report.pdf'), [ignored, seen])).toEqual([ignored, seen]);
  });
});

describe('a finished file among a turn’s changes', () => {
  it('a document whenever it was written; pictures, pages and tables of text only when new, and not among the sources', () => {
    const of = (path: string, fresh: boolean): boolean => handedOver(path, { fresh, outside: false });
    expect([of('报告.docx', false), of('test/data/a.xlsx', false), of('deck.pptx', true)]).toEqual([true, true, true]);
    expect([of('chart.png', true), of('chart.png', false), of('src/logo.png', true), of('index.html', true), of('public/index.html', true), of('out/data.csv', true)]).toEqual([true, false, false, true, false, true]);
    // Text and code are read as changes.
    expect([of('README.md', true), of('a.txt', true), of('src/a.ts', true), of('run.sh', true), of('.docx', true)]).toEqual([false, false, false, false, false]);
    // Outside of the project there is no difference to look at: a note is a file like the others.
    expect([handedOver('/me/Desktop/a.md', { fresh: false, outside: true }), handedOver('/me/a.ts', { fresh: true, outside: true })]).toEqual([true, false]);
  });

  it('is told by its kind, whatever the case', () => {
    expect(['a.DOCX', 'a.xlsx', 'a.key', 'a.pdf', 'a.png', 'a.html', 'a.mp4', 'a.mp3', 'a.zip', 'a.md', 'a.ts', 'a'].map(documentKind)).toEqual(['document', 'sheet', 'slides', 'document', 'picture', 'page', 'film', 'sound', 'archive', 'note', undefined, undefined]);
  });
});
