import { describe, expect, it } from 'vitest';

import { Screen } from './screen.ts';

const B = '\x1b]133;B\x07';
const prompt = (code: number, at = '/work'): string => `\x1b]133;D;${String(code)}\x07\x1b]7;file://host${at}\x07\x1b]133;A\x07${at} % ${B}`;
const ran = '\r\n\x1b]133;C\x07';

function screen(cols = 40, rows = 10) {
  const replies: string[] = [];
  const made = new Screen({ cols, rows, reply: (data) => void replies.push(data) });
  return { made, replies, write: (text: string) => new Promise<void>((done) => made.write(text, done)) };
}

describe('what is on the screen, as text', () => {
  it('is the lines as they stand, not every byte that drew them', async () => {
    const { made, write } = screen();
    await write('building 10%\rbuilding 60%\rbuilding 100%\r\n\x1b[32mdone\x1b[0m in 2 s\r\n');
    expect(made.text()).toEqual(['building 100%', 'done in 2 s']);
  });

  it('a line the screen folded is one line; Chinese takes two cells and reads as it is written', async () => {
    const { made, write } = screen(10, 5);
    await write('src/components/list.tsx\r\n读取文件完成了没有\r\n');
    expect(made.text()).toEqual(['src/components/list.tsx', '读取文件完成了没有']);
  });

  it('a full-screen program: the rows as they are drawn, and what it drew reversed (the line chosen in a menu)', async () => {
    const { made, write } = screen(20, 6);
    await write('$ menu\r\n\x1b[?1049h\x1b[H\x1b[2JChoose:\r\n  Yes\r\n\x1b[7m  No\x1b[0m\r\n\x1b[6;1Henter: ok\x1b[?25l');
    expect(made.full).toBe(true);
    expect(made.text()).toEqual(['Choose:', '  Yes', '  No', '', '', 'enter: ok']);
    expect(made.marked()).toEqual([{ row: 3, text: '  No' }]);
    await write('\x1b[?1049l');
    expect(made.full).toBe(false);
    expect(made.text()).toEqual(['$ menu']);
  });

  it('what came since a place in it, and the last lines of all it keeps', async () => {
    const { made, write } = screen(40, 4);
    await write(Array.from({ length: 30 }, (_, n) => `old ${String(n)}\r\n`).join(''));
    const mark = made.mark();
    await write('one\r\ntwo\r\n');
    expect(made.since(mark)).toEqual({ lines: ['one', 'two'], lost: false, redrawn: false });
    expect(made.lines(2, 0)).toEqual({ lines: ['one', 'two'], from: 31, to: 32, of: 32 });
    expect(made.lines(3, 2)).toEqual({ lines: ['old 27', 'old 28', 'old 29'], from: 28, to: 30, of: 32 });
  });

  it('a program that goes back and writes over what stood above a place in it is told apart from one that prints on', async () => {
    const { made, write } = screen(40, 8);
    await write('Which one?\r\n> first\r\n  second\r\n');
    const mark = made.mark();
    await write('\x1b[2A\r  first\x1b[K\r\n> second\x1b[K\r\n');
    expect(made.since(mark)).toEqual({ lines: [], lost: false, redrawn: true });
    const next = made.mark();
    // Printed on until the screen scrolls: what stood above is as it was.
    await write(Array.from({ length: 12 }, (_, n) => `line ${String(n)}\r\n`).join(''));
    expect(made.since(next)).toMatchObject({ lost: false, redrawn: false });
  });

  it('one that writes the same words over them and moves only how they are drawn has written over them too', async () => {
    const { made, write } = screen(40, 8);
    const menu = (at: number, chosen: string): string => ['first', 'second'].map((item, n) => `${n === at ? chosen : ''}${item}\x1b[0m\x1b[K\r\n`).join('');
    for (const chosen of ['\x1b[7m', '\x1b[44m', '\x1b[36m', '\x1b[1m']) {
      await write(menu(0, chosen));
      const mark = made.mark();
      await write(`\x1b[2A\r${menu(1, chosen)}`);
      expect(made.since(mark)).toEqual({ lines: [], lost: false, redrawn: true });
      const next = made.mark();
      await write(`\x1b[2A\r${menu(1, chosen)}`);
      expect(made.since(next)).toMatchObject({ redrawn: false });
    }
  });
});

describe('a new size', () => {
  const sized = async (platform: NodeJS.Platform) => {
    const made = new Screen({ cols: 20, rows: 6, reply: () => undefined, platform });
    const write = (text: string) => new Promise<void>((done) => made.write(text, done));
    await write('one\r\ntwo\r\nthree\r\nfour\r\nfive\r\n$ ');
    made.resize(20, 3);
    made.resize(20, 6);
    return { made, write };
  };

  it('lower and taller again: the cursor is in the row the system’s terminal has it in, so what is drawn next is not drawn over older lines', async () => {
    // The lines that went up come back, and the cursor stands below them.
    const unix = await sized('linux');
    expect(unix.made.cursor).toEqual({ row: 6, col: 3 });
    expect(unix.made.text()).toEqual(['one', 'two', 'three', 'four', 'five', '$']);
    // Windows' console leaves it in the row it was in, with empty rows below; its shell draws by the number of the row.
    const windows = await sized('win32');
    expect(windows.made.cursor).toEqual({ row: 3, col: 3 });
    await windows.write('\x1b[3;1H$ echo hello\r\nhello\r\n$ ');
    expect(windows.made.text()).toEqual(['four', 'five', '$ echo hello', 'hello', '$']);
    expect(windows.made.lines(20, 0).lines).toEqual(['one', 'two', 'three', 'four', 'five', '$ echo hello', 'hello', '$']);
    // A window that begins from a picture of it has the same.
    const copy = new Screen({ cols: 20, rows: 6, reply: () => undefined, platform: 'win32' });
    await new Promise<void>((done) => copy.write(windows.made.snapshot(), done));
    expect(copy.text()).toEqual(windows.made.text());
    expect(copy.cursor).toEqual(windows.made.cursor);
  });
});

describe('what the shell’s marks say', () => {
  it('at the prompt, what is typed there; running, which command; done, how it ended', async () => {
    const { made, write } = screen();
    await write(prompt(0));
    expect(made.at).toBe('prompt');
    expect(made.cwd).toBe('/work');
    expect(made.typed()).toBe('');
    await write('git status --sh');
    expect(made.typed()).toBe('git status --sh');
    await write(`ort${ran}`);
    expect(made.at).toBe('running');
    expect(made.command).toEqual({ line: 'git status --short' });
    await write(` M a.ts\r\n${prompt(1, '/work/src')}`);
    expect(made.at).toBe('prompt');
    expect(made.command).toEqual({ line: 'git status --short', code: 1 });
    expect(made.cwd).toBe('/work/src');
    expect(made.typed()).toBe('');
  });

  it('a long command folds over the edge and is still one line; an empty Enter is no command', async () => {
    const { made, write } = screen(20, 6);
    await write(`${prompt(0)}echo aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa`);
    expect(made.typed()).toBe('echo aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa');
    const other = screen();
    await other.write(`${prompt(0)}\r\n${prompt(0)}`);
    expect(other.made.command).toBeUndefined();
    expect(other.made.at).toBe('prompt');
  });

  it('a line whose fold the shell drew itself is whole too, with the cursor anywhere in it; a history search is the line it found', async () => {
    const { made, write } = screen(20, 6);
    // The next row is written, erased and written again, which takes the terminal's own mark of the fold away.
    const again = (row: string): string => `${row[0] ?? ''}\r\x1b[K${row}`;
    const first = `echo ${'a'.repeat(20 - 5 - prompt(0).replace(/\x1b\][^\x07]*\x07/g, '').length)}`;
    await write(`${prompt(0)}${first}\r\n${again('bb git push')}\x1b[A`);
    expect(made.typed()).toBe(`${first}bb git push`);
    const search = screen();
    await search.write(`${prompt(0)}\r\x1b[K(reverse-i-search)\`git p': git push origin`);
    expect(search.made.typed()).toBe('git push origin');
  });

  it('a wide character without room at the edge leaves no gap in its line', async () => {
    const { made, write } = screen(9, 6);
    await write('你好世界文字');
    expect(made.text()).toEqual(['你好世界文字']);
  });

  it('a shell without marks says nothing, and what is typed is the cursor’s line', async () => {
    const { made, write } = screen();
    await write('me@host ~ $ git push');
    expect(made.at).toBe('unknown');
    expect(made.typed()).toBe('me@host ~ $ git push');
  });
});

describe('a program’s questions about the terminal', () => {
  it('are answered here: where the cursor is, what it is, its colours', async () => {
    const { made, replies, write } = screen();
    made.colors = { foreground: '#f1f3f8', background: '#14151a', dark: true };
    await write('ab\x1b[6n\x1b[c\x1b]11;?\x07\x1b]10;?\x1b\\\x1b[?996n');
    expect(replies[0]).toBe('\x1b[1;3R');
    expect(replies[1]).toMatch(/^\x1b\[\?[\d;]+c$/);
    expect(replies.slice(2)).toEqual(['\x1b]11;rgb:1414/1515/1a1a\x1b\\', '\x1b]10;rgb:f1f1/f3f3/f8f8\x1b\\', '\x1b[?997;1n']);
  });
});

describe('a picture of it to begin from elsewhere', () => {
  it('drawn in another terminal, everything stands as it does here and goes on the same', async () => {
    const here = screen(30, 8);
    await here.write('first\r\nsecond 中文\r\n\x1b[31mred\x1b[0m\r\n');
    await here.write('\x1b[?1049h\x1b[2J\x1b[2;6r\x1b[?1h\x1b[?2004h\x1b[?1002h\x1b[?1006h\x1b[?25l\x1b[5 q\x1b[6;3H\x1b[44mX');
    const there = screen(30, 8);
    await there.write(here.made.snapshot());
    // The same words from now on land in the same places: the region it scrolls in, its colours, its modes.
    const more = '\r\nnext\r\nlast';
    await here.write(more);
    await there.write(more);
    expect(there.made.text()).toEqual(here.made.text());
    expect(there.made.snapshot()).toBe(here.made.snapshot());
    expect(there.made.snapshot()).toContain('\x1b[?1006h');
    expect(there.made.snapshot()).toContain('\x1b[?25l');
    await here.write('\x1b[?1049l');
    await there.write('\x1b[?1049l');
    expect(there.made.text()).toEqual(here.made.text());
    expect(there.made.text()[1]).toBe('second 中文');
  });

  it('may leave out what scrolled away', async () => {
    const { made, write } = screen(20, 3);
    await write(Array.from({ length: 50 }, (_, n) => `line ${String(n)}\r\n`).join(''));
    expect(made.snapshot(0)).not.toContain('line 40');
    expect(made.snapshot()).toContain('line 40');
  });
});
