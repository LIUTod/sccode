import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import type { HandResult } from '@sccode/kernel';
import type { Rule } from '@sccode/home/store';
import { afterAll, afterEach, describe, expect, it, vi } from 'vitest';

import { atLeast, patience, until } from '../../limits.ts';
import { findConfinement, type Confinement } from '../lock/confine.ts';
import { lockOf, type Mode } from '../lock/lock.ts';
import { placesFor, real, writeVerdict, type Places } from '../lock/places.ts';
import { wayTo } from '../servers/way.ts';
import { posixShell, takeAway } from '../testing.ts';
import { terminalHands } from './hands.ts';
import { personsStart, terminalEnvironment } from './shells.ts';
import { Terminals, type Terminal } from './terminals.ts';

const made: string[] = [];
const tables: Terminals[] = [];
afterEach(async () => {
  for (const table of tables.splice(0)) await table.closeAll();
});
afterAll(() => takeAway(made));

const windows = process.platform === 'win32';
const SHELL = windows ? posixShell : existsSync('/bin/zsh') ? '/bin/zsh' : '/bin/bash';
const node = `'${process.execPath}'`;
const none: Confinement = { kind: 'none', working: false, why: 'test', wrap: (argv) => [...argv] };

/**
 * A full-screen program: a menu moved with the arrows, chosen with Enter, left with q. It asks for its arrows in the
 * application's form (`?1h`), and takes no other. On Windows the console reads the keys and gives them on in the form
 * that the program's runtime asks for, so either is taken there. Several keys may come at once. What came stands on
 * the screen, above the last line.
 */
const MENU = `
const { stdin, stdout } = process;
const forms = process.platform === 'win32' ? ['\\x1bO', '\\x1b['] : ['\\x1bO'];
const items = ['Yes', 'No', 'Later'];
let at = 0;
const came = [];
const draw = () => stdout.write('\\x1b[H\\x1b[2JApply the patch?\\r\\n\\r\\n' + items.map((item, n) => (n === at ? '\\x1b[7m  ' + item + '  \\x1b[0m' : '  ' + item)).join('\\r\\n') + '\\x1b[23;1Hkeys ' + JSON.stringify(came) + '\\x1b[24;1Henter choose · q quit');
stdin.setRawMode(true);
stdout.write('\\x1b[?1049h\\x1b[?1h\\x1b[?25l');
draw();
stdin.on('data', (data) => {
  for (const key of data.toString().match(/\\x1b[O[][A-Z]|[^]/g)) {
    came.push(key);
    if (forms.some((form) => key === form + 'B')) at = Math.min(items.length - 1, at + 1);
    else if (forms.some((form) => key === form + 'A')) at = Math.max(0, at - 1);
    else if (key === '\\r' || key === 'q') { stdout.write('\\x1b[?1049l\\x1b[?1l\\x1b[?25h'); console.log(key === 'q' ? 'left' : 'chose ' + items[at]); process.exit(key === 'q' ? 1 : 0); }
  }
  draw();
});
`;

/** A menu drawn where the cursor is, not on a screen of its own: each key goes back up and draws it again. */
const INLINE = `
const { stdin, stdout } = process;
const items = ['Yes', 'No', 'Later'];
let at = 0;
const draw = () => stdout.write(items.map((item, n) => (n === at ? '> ' : '  ') + item + '\\x1b[K\\r\\n').join(''));
stdin.setRawMode(true);
stdout.write('Apply the patch?\\r\\n');
draw();
stdin.on('data', (data) => {
  const key = data.toString();
  if (key === '\\x1b[B') at = Math.min(items.length - 1, at + 1);
  else if (key === '\\r') { console.log('chose ' + items[at]); process.exit(0); }
  stdout.write('\\x1b[' + items.length + 'A\\r');
  draw();
});
`;

/** A choice that is erased line by line once it is made; what comes after is printed where it stood, a moment later. */
const ERASED = `
const { stdin, stdout } = process;
const items = ['React', 'Vue', 'Svelte'];
stdin.setRawMode(true);
stdout.write('? Select a framework:\\r\\n' + items.map((item) => '  ' + item).join('\\r\\n') + '\\r\\n');
stdin.once('data', () => {
  stdout.write('\\x1b[2K\\x1b[1A'.repeat(items.length + 1) + '\\x1b[2K\\x1b[G' + 'chosen: ' + items[0] + '\\r\\n');
  setTimeout(() => { stdout.write('Now run it.\\r\\n'); setTimeout(() => process.exit(0), 60000); }, 700);
});
`;

/**
 * A program with a box to write in, which takes several lines as one paste. Characters that come at once are taken for
 * a paste too: an Enter soon after them is a line break in it. Its box is drawn a moment after each key, and over and
 * over while it works. The time from the last character to each Enter stands under it.
 */
const BOX = `
const { stdin, stdout } = process;
stdin.setRawMode(true);
stdout.write('\\x1b[?2004h');
let text = '', at = 0, waits = [], pasting = false, drawn = 0, sent = [];
const draw = () => {
  const rows = [...sent.map((one) => 'sent: ' + JSON.stringify(one)), '-'.repeat(20), ...('> ' + text).split('\\n'), '-'.repeat(20), 'waited ' + waits.join(' ')];
  stdout.write((drawn > 0 ? '\\x1b[' + drawn + 'A\\r\\x1b[J' : '') + rows.join('\\r\\n') + '\\r\\n');
  drawn = rows.length;
};
draw();
stdin.on('data', (data) => {
  for (const key of data.toString().match(/\\x1b\\[20[01]~|[^]/g)) {
    if (key === '\\x1b[200~' || key === '\\x1b[201~') { pasting = key === '\\x1b[200~'; at = Date.now(); }
    else if (key !== '\\r') { text += key; at = Date.now(); }
    else if (pasting || Date.now() - at < 150) text += '\\n';
    else { waits.push(Date.now() - at); sent.push(text); text = ''; }
  }
  setTimeout(draw, Number(process.argv[2] ?? 0));
});
`;

function world(mode: Mode = 'ask', more: { confinement?: Confinement; reads?: boolean; say?: boolean; rules?: Rule[]; shell?: string; scratch?: false; servers?: true } = {}) {
  const root = real(mkdtempSync(join(tmpdir(), 'sccode-terminal-hands-')));
  made.push(root);
  const project = join(root, 'project');
  const home = join(root, 'home');
  mkdirSync(project);
  mkdirSync(home);
  writeFileSync(join(project, 'menu.cjs'), MENU);
  writeFileSync(join(project, 'inline.cjs'), INLINE);
  writeFileSync(join(project, 'erased.cjs'), ERASED);
  writeFileSync(join(project, 'box.cjs'), BOX);
  let now = mode;
  const asked: string[] = [];
  const terminals = new Terminals();
  tables.push(terminals);
  const env = { ...(windows ? process.env : { PATH: process.env['PATH'] }), HOME: root, LANG: 'en_US.UTF-8' };
  const lock = lockOf({
    places: { ...placesFor({ project, home, user: join(root, 'user') }), ...(more.scratch === false ? { scratch: [] } : {}) },
    confinement: more.confinement ?? none,
    mode: () => now,
    ask: async ({ why }) => {
      asked.push(why);
      return more.say;
    },
    rules: () => more.rules ?? [],
    undo: { project, lost: async (paths) => paths.filter((path) => path.endsWith('.key')).map((path) => ({ path, why: 'ignored' })) },
  });
  // What stands for ssh says what it was asked, after the settings.
  const stand = join(root, 'stands-for-ssh.mjs');
  writeFileSync(stand, "console.log('there: ' + JSON.stringify(process.argv.slice(4)));\n");
  const way = more.servers === undefined ? undefined : wayTo(root, join(root, 'config'), { ssh: { program: process.execPath, first: [stand] } });
  const hands = terminalHands({ lock, terminals, project, session: 's1', shell: more.shell ?? SHELL, env, way: () => way, place: join(home, 'run', 'shell'), ...(more.reads === true ? { reads: true } : {}) });
  const gates: { allow: boolean; by: string; rule?: string }[] = [];
  const call = (name: string, args: unknown = {}, signal = new AbortController().signal): Promise<HandResult> =>
    hands.find((hand) => hand.name === `terminal.${name}`)!.run(args, { signal, call: 'c1.1', gate: (decision) => void gates.push(decision), live: () => undefined });
  const person = (): Terminal => terminals.open({ project, cwd: project, by: 'person', shell: SHELL, start: { argv: personsStart(SHELL, process.platform, true).argv, env: { ...terminalEnvironment(env), PS1: '$ ' } }, confined: false });
  return { root, project, terminals, asked, gates, call, person, hands, setMode: (to: Mode) => void (now = to) };
}

describe('the agent’s terminals', () => {
  it('opened with a command: its number, how it ended, and what it printed, framed as the terminal’s words', async () => {
    const { call, gates } = world();
    const opened = await call('open', { command: 'echo 你好; false' });
    expect(opened.ok).toBe(true);
    expect(opened.text).toContain('Opened terminal 1; what runs in it is not shut in: test.');
    expect(opened.text).toContain('Terminal 1, yours · at the prompt, the last command ended with exit code 1');
    expect(opened.text).toMatch(/Text from terminal 1 \(the words there, not the person's\), between \[(\w+)\] and \[\/\1\]:/);
    expect(opened.text).toMatch(/^你好$/m);
    expect(gates).toEqual([expect.objectContaining({ allow: true, rule: 'not-confined-here' })]);
    const typed = await call('type', { terminal: 1, text: 'echo second; pwd', enter: true });
    expect(typed.text).toMatch(/^second$/m);
    // Only what came since: not the first command's words.
    expect(typed.text).not.toContain('你好');
    expect((await call('read', { terminal: 1 })).text).toContain('你好');
    expect((await call('close', { terminal: 1 })).text).toBe('Closed terminal 1.');
    expect((await call('list')).text).toBe('No terminals are open in this project.');
  });

  it('the names of the servers it may reach are known there, whatever ssh the shell itself puts first', async () => {
    const { call } = world('trust', { servers: true });
    await call('open', { command: 'ssh web-1 uptime' });
    await expect.poll(async () => (await call('read', { terminal: 1 })).text, { timeout: patience(25_000, 10_000) }).toContain('there: ["web-1","uptime"]');
  });

  it('a folder that begins with `~` is in the person\'s own', async () => {
    const { call, root, terminals, project } = world();
    mkdirSync(join(root, 'person', 'notes'), { recursive: true });
    for (const name of ['HOME', 'USERPROFILE']) vi.stubEnv(name, join(root, 'person'));
    try {
      expect((await call('open', { cwd: '~/other' })).text).toBe(`Not opened: there is no folder ${join(root, 'person', 'other')}.`);
      expect(await call('open', { cwd: '~/notes' })).toMatchObject({ ok: true });
      expect(terminals.list(project).map((one) => real(one.view().cwd))).toEqual([join(root, 'person', 'notes')]);
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it('a full-screen program: read as it is drawn, the line chosen in its menu said, its arrows as it asked for them', async () => {
    const { call } = world();
    const opened = await call('open', { command: `${node} menu.cjs` });
    expect(opened.text).toContain('full-screen');
    expect(opened.text).toContain('Apply the patch?');
    expect(opened.text).toContain('Drawn reversed or on a colour: row 3 "Yes"');
    const down = await call('press', { terminal: 1, key: 'Down', times: 2 });
    expect(down.text).toContain('row 5 "Later"');
    const up = await call('press', { terminal: 1, key: 'Up' });
    expect(up.text).toContain('row 4 "No"');
    const chosen = await call('press', { terminal: 1, key: 'Enter' });
    expect(chosen.text).toContain('chose No');
    expect(chosen.text).toContain('at the prompt, the last command ended with exit code 0');
  });

  it('a menu drawn again in place: a key that moves its choice comes back with the menu as it is now', async () => {
    const { call } = world();
    expect((await call('open', { command: `${node} inline.cjs` })).text).toMatch(/^> Yes$/m);
    const down = await call('press', { terminal: 1, key: 'Down' });
    expect(down.text).toMatch(/^> No$/m);
    expect(down.text).toContain('Apply the patch?');
    const chosen = await call('press', { terminal: 1, key: 'Enter' });
    expect(chosen.text).toContain('chose No');
  });

  it('an editor: opened, written in, saved, left', async () => {
    const { call, project, terminals } = world();
    if (!existsSync('/usr/bin/vim')) return;
    await call('open', { command: 'vim -u NONE notes.md' });
    // It may take a moment to draw itself where it was never started before.
    expect(await terminals.list()[0]!.settled({ until: () => terminals.list()[0]!.screen.full, maxMs: 15_000 })).toBe('until');
    expect((await call('read', { terminal: 1 })).text).toContain('full-screen');
    await call('press', { terminal: 1, key: 'i' });
    const written = await call('type', { terminal: 1, text: '# 标题\n\nsecond line' });
    expect(written.text).toContain('second line');
    await call('press', { terminal: 1, key: 'Escape' });
    const left = await call('type', { terminal: 1, text: ':wq', enter: true });
    expect(left.text).toContain('at the prompt');
    expect(readFileSync(join(project, 'notes.md'), 'utf8')).toBe('# 标题\n\nsecond line\n');
  });

  it('the computer’s clock set back after Escape holds the next key back no longer than ever', async () => {
    const { call } = world();
    await call('open', {});
    await call('press', { terminal: 1, key: 'Escape' });
    vi.useFakeTimers({ toFake: ['Date'] });
    try {
      vi.setSystemTime(Date.now() - 3_600_000);
      const typed = call('type', { terminal: 1, text: 'x' });
      expect(await Promise.race([typed.then(({ ok }) => ok), new Promise((done) => setTimeout(() => done('held back'), 4000))])).toBe(true);
    } finally {
      vi.useRealTimers();
    }
  });

  it('each line entered at the prompt is asked about as a command, however it came to stand there', async () => {
    const { call, asked, gates } = world('ask', { say: false });
    await call('open');
    const pushed = await call('type', { terminal: 1, text: 'git push origin main', enter: true });
    expect(pushed).toMatchObject({ ok: false, text: 'Not typed. The person said no: reaches beyond this computer: git push origin main' });
    // Typed in pieces, and entered with a key.
    await call('type', { terminal: 1, text: 'git ' });
    await call('type', { terminal: 1, text: 'push' });
    expect(await call('press', { terminal: 1, key: 'Enter' })).toMatchObject({ ok: false });
    expect(asked).toEqual(['reaches beyond this computer: git push origin main', 'reaches beyond this computer: git push']);
    expect((await call('read', { terminal: 1 })).text).toMatch(/git push$/m);
    await call('press', { terminal: 1, key: 'Ctrl+U' });
    // In a shell started in it, and several lines at once.
    await call('type', { terminal: 1, text: 'sh', enter: true });
    expect(await call('type', { terminal: 1, text: 'echo a\ngit push\n' })).toMatchObject({ ok: false });
    // While something runs, what is entered waits for the shell: it asks all the same.
    await call('press', { terminal: 1, key: 'Ctrl+D' });
    await call('type', { terminal: 1, text: 'sleep 30', enter: true });
    expect(await call('type', { terminal: 1, text: 'git push', enter: true })).toMatchObject({ ok: false });
    expect(gates.filter((gate) => !gate.allow)).toHaveLength(4);
  });

  it('a line entered while one that goes to another folder still runs is judged by that folder too, and by those of lines waiting behind it', async () => {
    const { call, asked, project } = world('ask', { say: false, scratch: false });
    mkdirSync(join(project, 'sub', 'deeper'), { recursive: true });
    for (const file of ['sub/b.key', 'sub/deeper/c.key']) writeFileSync(join(project, file), 'x');
    const wait = `node -e "setTimeout(() => {}, 60000)"`;
    await call('open', { command: `cd sub && ${wait}` });
    // Nothing is there by that name where the shell stood.
    expect((await call('type', { terminal: 1, text: 'rm b.key', enter: true })).ok).toBe(false);
    expect(asked).toHaveLength(1);
    expect(asked[0]).toContain('cannot be taken back');
    // What cannot be lost is entered as before, and is not asked about for what runs before it.
    expect((await call('type', { terminal: 1, text: 'echo here', enter: true })).ok).toBe(true);
    // Waiting for the shell as well: it goes on from there.
    expect((await call('type', { terminal: 1, text: 'cd deeper', enter: true })).ok).toBe(true);
    expect((await call('type', { terminal: 1, text: 'rm c.key', enter: true })).ok).toBe(false);
    expect(asked).toHaveLength(2);
  });

  it('however the line that runs goes to another folder, a line entered behind it is judged by that folder', async () => {
    const wait = `node -e "setTimeout(() => {}, 60000)"`;
    for (const goes of ['command cd sub', 'builtin cd sub', 'X=1 cd sub', 'D=sub; cd $D', 'export D=sub && cd "$D"', 'cd nowhere; cd sub']) {
      const { call, asked, project } = world('ask', { say: false, scratch: false });
      mkdirSync(join(project, 'sub'));
      writeFileSync(join(project, 'sub', 'b.key'), 'x');
      await call('open', { command: `${goes}; ${wait}` });
      expect([goes, (await call('type', { terminal: 1, text: 'rm b.key', enter: true })).ok]).toEqual([goes, false]);
      expect([goes, asked.length]).toEqual([goes, 1]);
    }
    // In a shell of its own it goes nowhere: the one the line waits for stays.
    const { call, asked, project } = world('ask', { say: false, scratch: false });
    mkdirSync(join(project, 'sub'));
    writeFileSync(join(project, 'sub', 'b.key'), 'x');
    await call('open', { command: `(cd sub; ${wait})` });
    expect((await call('type', { terminal: 1, text: 'rm b.key', enter: true })).ok).toBe(true);
    expect(asked).toEqual([]);
  });

  it.skipIf(windows)('in a shell that does not mark its prompt, what was entered so far says where it stands: also what it was opened with, and the way back', async () => {
    const { call, asked, project } = world('ask', { say: false, scratch: false, shell: '/bin/sh' });
    mkdirSync(join(project, 'sub', 'keys'), { recursive: true });
    for (const file of ['sub/b.key', 'sub/keys/c.key']) writeFileSync(join(project, file), 'x');
    await call('open', { command: 'cd sub' });
    expect((await call('type', { terminal: 1, text: 'rm b.key', enter: true })).ok).toBe(false);
    expect(asked).toHaveLength(1);
    await call('press', { terminal: 1, key: 'Ctrl+U' });
    // Back in the project, nothing there is lost.
    await call('type', { terminal: 1, text: 'cd -', enter: true });
    expect((await call('type', { terminal: 1, text: 'rm -rf keys', enter: true })).ok).toBe(true);
    expect(asked).toHaveLength(1);
    expect([existsSync(join(project, 'sub', 'b.key')), existsSync(join(project, 'sub', 'keys', 'c.key'))]).toEqual([true, true]);
  });

  it('of several lines entered at once, those behind the first count as waiting where the shell takes them one by one', async () => {
    for (const shell of [SHELL, ...(!windows && existsSync('/bin/bash') ? ['/bin/bash'] : [])]) {
      const { call, asked, project } = world('ask', { say: false, scratch: false, shell });
      mkdirSync(join(project, 'sub', 'deeper'), { recursive: true });
      for (const file of ['sub/b.key', 'sub/deeper/c.key']) writeFileSync(join(project, file), 'x');
      await call('open');
      const wait = `node -e "setTimeout(() => {}, 60000)"`;
      await call('type', { terminal: 1, text: `${wait}\ncd sub\ncd deeper`, enter: true });
      expect([shell, (await call('type', { terminal: 1, text: 'rm c.key', enter: true })).ok]).toEqual([shell, false]);
      expect([shell, asked.length]).toEqual([shell, 1]);
    }
  });

  it('what cannot be taken back is asked about however it gets into a terminal, and no rule answers for it', async () => {
    const { call, asked, project } = world('ask', { say: false, scratch: false, rules: [{ allow: 'run', command: 'rm' }, { allow: 'type' }] });
    mkdirSync(join(project, 'sub'));
    for (const file of ['a.key', 'sub/b.key', 'plain.txt']) writeFileSync(join(project, file), 'x');
    // The command it opens with.
    expect((await call('open', { command: 'rm a.key' })).ok).toBe(false);
    expect(asked).toEqual(['cannot be taken back: rm a.key']);
    // At the prompt, by where the shell stands now, not where it began.
    await call('open');
    await call('type', { terminal: 1, text: 'cd sub', enter: true });
    await call('wait', { terminal: 1, until: 'ended' });
    expect((await call('type', { terminal: 1, text: 'rm b.key', enter: true })).text).toContain('no rule answers for them');
    expect(asked.at(-1)).toBe('cannot be taken back: rm b.key');
    await call('press', { terminal: 1, key: 'Ctrl+U' });
    await call('type', { terminal: 1, text: 'cd ..', enter: true });
    // In a program the shell stands under: it gets the line if the program ends first.
    await call('type', { terminal: 1, text: 'cat', enter: true });
    expect((await call('type', { terminal: 1, text: 'rm a.key', enter: true })).ok).toBe(false);
    expect(asked).toHaveLength(3);
    await call('press', { terminal: 1, key: 'Ctrl+C' });
    // An everyday one is theirs to run without a question.
    expect((await call('type', { terminal: 1, text: 'rm plain.txt', enter: true })).ok).toBe(true);
    expect(asked).toHaveLength(3);
    // Typed is not done yet: the shell takes its time over it.
    await until(() => !existsSync(join(project, 'plain.txt')), patience(25_000, 5000)).catch(async (never: unknown) => {
      throw new Error(`${String(never)}\n${(await call('read', { terminal: 1 })).text}`);
    });
    expect([existsSync(join(project, 'a.key')), existsSync(join(project, 'sub', 'b.key')), existsSync(join(project, 'plain.txt'))]).toEqual([true, true, false]);
  });

  it('on another machine a line is asked about as it is from the command line: looking is not, changing is, by the rules for that machine', { timeout: atLeast(60_000) }, async () => {
    // A made-up program of that name: it reaches nowhere, and is a shell of this computer.
    const there = (mode: Mode, rules: Rule[] = []): ReturnType<typeof world> => {
      const made = world(mode, { say: true, scratch: false, rules });
      writeFileSync(join(made.project, 'ssh'), '#!/bin/sh\nPS1="box> " exec /bin/sh -i\n', { mode: 0o755 });
      return made;
    };
    const enter = async ({ call, asked }: ReturnType<typeof world>, text: string): Promise<readonly string[]> => {
      const before = asked.length;
      expect(await call('type', { terminal: 1, text, enter: true })).toMatchObject({ ok: true });
      return asked.slice(before);
    };
    const stands = async ({ call }: ReturnType<typeof world>): Promise<void> => {
      await call('open', { command: './ssh box' });
      expect(await call('wait', { terminal: 1, until: 'text', text: 'box>' })).toMatchObject({ ok: true });
    };
    const one = there('ask');
    await stands(one);
    expect(await enter(one, 'ls /srv-not-here')).toEqual([]);
    expect(await enter(one, 'systemctl restart not-here')).toEqual(["reaches beyond this computer: ssh box 'systemctl restart not-here'"]);
    expect(await enter(one, 'rm -rf /srv/not-here')).toEqual(["cannot be taken back: ssh box 'rm -rf /srv/not-here'"]);
    // A yes for that machine from now on answers for it, but not for what cannot be taken back; one for another does not.
    const known = there('ask', [{ allow: 'run', command: 'ssh box' }, { allow: 'run', command: 'rm' }]);
    await stands(known);
    expect(await enter(known, 'systemctl restart not-here')).toEqual([]);
    expect(await enter(known, 'rm -rf /srv/not-here')).toHaveLength(1);
    const other = there('ask', [{ allow: 'run', command: './ssh box' }, { allow: 'run', command: 'ssh web' }, { allow: 'run', command: 'systemctl' }]);
    await stands(other);
    expect(await enter(other, 'systemctl restart not-here')).toHaveLength(1);
    const careful = there('careful');
    await stands(careful);
    expect(await enter(careful, 'ls /srv-not-here')).toEqual(["run: ssh box 'ls /srv-not-here'"]);
  });

  it('careful asks for each command and each program typed into; stopping one of its own is not asked', async () => {
    const { call, asked } = world('careful', { say: true });
    await call('open', { command: 'cat' });
    await call('type', { terminal: 1, text: 'hello', enter: true });
    await call('press', { terminal: 1, key: 'Ctrl+C' });
    expect(asked).toEqual(['run: cat', 'type into a program: cat (terminal 1): hello ⏎']);
  });

  it('the person’s are read and waited on, never typed into or closed', async () => {
    const { call, person } = world('trust');
    const own = person();
    own.type('echo from the person\r');
    await own.settled({ until: () => own.screen.text().includes('from the person'), maxMs: patience(25_000, 5000) });
    const read = await call('read', { terminal: 1 });
    expect(read.text).toContain("Terminal 1, the person's · at the prompt");
    expect(read.text).toContain('from the person');
    for (const refused of [await call('type', { terminal: 1, text: 'x' }), await call('press', { terminal: 1, key: 'Enter' }), await call('close', { terminal: 1 })]) {
      expect(refused).toMatchObject({ ok: false });
      expect(refused.text).toContain("terminal 1 is the person's: it can be read, not typed into or closed");
    }
    expect((await call('list')).text).toContain("Terminal 1, the person's");
    expect(own.exited).toBeUndefined();
  });

  it('one the person took over takes nothing until they give it back', async () => {
    const { call, terminals } = world();
    await call('open', { command: 'cat' });
    const one = terminals.list()[0]!;
    one.type('mine');
    for (const refused of [await call('type', { terminal: 1, text: 'x' }), await call('press', { terminal: 1, key: 'Ctrl+C' }), await call('close', { terminal: 1 })]) {
      expect(refused).toMatchObject({ ok: false });
      expect(refused.text).toContain('the person has taken the keyboard of terminal 1');
    }
    expect((await call('read', { terminal: 1 })).text).toContain('the person has its keyboard');
    one.giveBack();
    expect(await call('type', { terminal: 1, text: ' and yours', enter: true })).toMatchObject({ ok: true });
  });

  it('read-only: they stay, are read and closed; none is opened or typed into', async () => {
    const { call, setMode } = world();
    await call('open', { command: 'echo here' });
    setMode('read-only');
    expect(await call('type', { terminal: 1, text: 'ls', enter: true })).toMatchObject({ ok: false });
    expect(await call('press', { terminal: 1, key: 'Up' })).toMatchObject({ ok: false, text: 'Not typed. Read-only: terminals are only read now.' });
    expect(await call('open')).toMatchObject({ ok: false, text: 'Not opened. Read-only: terminals are only read now.' });
    expect((await call('read', { terminal: 1 })).text).toContain('here');
    expect(await call('close', { terminal: 1 })).toMatchObject({ ok: true });
  });

  it('waits until a text appears, nothing is printed, or the program ends; the time running out is no failure', async () => {
    const { call } = world();
    await call('open', { command: 'sleep 0.6; echo ready on 5173; sleep 0.6; (exit 3)' });
    const ready = await call('wait', { terminal: 1, until: 'text', text: 'ready on' });
    expect(ready.text).toMatch(/^The text is there, after 0\.\d s\./);
    const ended = await call('wait', { terminal: 1, until: 'ended' });
    expect(ended.text).toContain('the last command ended with exit code 3');
    // The words it typed itself are not what it waits for.
    await call('type', { terminal: 1, text: 'sleep 0.8; echo "done $((40+2))"', enter: true });
    const late = await call('wait', { terminal: 1, until: 'text', text: '/^done/', timeout: 0.2 });
    expect(late).toMatchObject({ ok: true });
    expect(late.text).toMatch(/^Not yet after 0\.\d s\./);
    expect((await call('wait', { terminal: 1, until: 'text', text: '/^done \\d+$/' })).text).toContain('done 42');
    expect((await call('wait', { terminal: 1, until: 'quiet', quiet: 0.3 })).text).toMatch(/^Nothing was printed for 0 s\.|^Nothing was printed/);
    expect(await call('wait', { terminal: 1, until: 'text', text: '/(/' })).toMatchObject({ ok: false });
    // What it is given says what it waits for: a text, or else quiet.
    expect((await call('wait', { terminal: 1, text: 'done 42' })).text).toMatch(/^The text is there/);
    expect((await call('wait', { terminal: 1, quiet: 0.1 })).text).toMatch(/^Nothing was printed for/);
    // Milliseconds given for seconds would wait for what cannot come: said at once, not after ten minutes.
    expect(await call('wait', { terminal: 1, quiet: 800, timeout: 5000 })).toEqual({ ok: false, text: 'Not waited: timeout is in seconds, 600 at most.' });
    expect(await call('wait', { terminal: 1, quiet: 800 })).toEqual({ ok: false, text: 'Not waited: quiet is in seconds, and 800 of them do not pass within the timeout of 30.' });
    // The text itself is what one waits until.
    expect((await call('wait', { terminal: 1, until: 'done 42' })).text).toMatch(/^The text is there/);
    expect((await call('wait', { terminal: 1, until: '/^done \\d+$/' })).text).toMatch(/^The text is there/);
    expect((await call('wait', { terminal: 1, until: 'done 43', timeout: 0.1 })).text).toMatch(/^Not yet after/);
    expect((await call('wait', { terminal: 1, until: 'text' })).text).toBe('Give the text to wait for.');
    expect(await call('wait', { terminal: 9, until: 'quiet' })).toMatchObject({ ok: false, text: 'There is no terminal 9 in this project now; terminal.list shows those there are.' });
  });

  it('waits for a text printed where a menu stood, above where the key was pressed', async () => {
    const { call } = world();
    expect((await call('open', { command: `${node} erased.cjs` })).text).toContain('Svelte');
    expect((await call('press', { terminal: 1, key: 'Enter' })).text).toContain('chosen: React');
    expect((await call('wait', { terminal: 1, until: 'Now run it', timeout: 10 })).text).toMatch(/^The text is there, after \d\.\d s\./);
  });

  it('waits for a text in all that came, when more came than is kept; and on the screen, once a full-screen program is gone', async () => {
    const { call } = world();
    await call('open', { command: 'sleep 0.5; echo first of them; seq 1 5200; echo target; seq 1 200' });
    expect((await call('wait', { terminal: 1, until: '/^target$/', timeout: 5 })).text).toMatch(/^The text is there/);
    // Said before the program began, and gone from the screen since: not what is waited for now.
    await call('type', { terminal: 1, text: `echo said long ago; seq 1 60; ${node} menu.cjs`, enter: true });
    expect((await call('wait', { terminal: 1, until: 'Apply the patch?', timeout: 10 })).text).toMatch(/^The text is there/);
    await call('press', { terminal: 1, key: 'q' });
    expect((await call('wait', { terminal: 1, until: '/^said long ago$/', timeout: 0.2 })).text).toMatch(/^Not yet/);
    expect((await call('wait', { terminal: 1, until: '/^left$/', timeout: 2 })).text).toMatch(/^The text is there/);
  });

  it('the lines above the screen are there on asking, the last first cut', async () => {
    const { call } = world();
    await call('open', { command: 'for i in $(seq 1 400); do echo "row $i"; done' });
    const last = await call('read', { terminal: 1, lines: 3, skip: 1 });
    expect(last.text).toMatch(/Lines \d+ to \d+ of the \d+ kept:/);
    expect(last.text).toMatch(/row 398\nrow 399\nrow 400/);
  });

  it('a folder outside the project a program must write is asked for, and only that opens', async () => {
    const here = findConfinement();
    const { call, asked, root, gates } = world('ask', { say: true, scratch: false, ...(here.working ? { confinement: here } : {}) });
    const settings = join(root, 'user', '.review-bot');
    const other = join(root, 'user', 'other');
    mkdirSync(other, { recursive: true });
    await call('open', { command: `mkdir -p '${settings}' && echo ok > '${settings}/a'; echo no > '${other}/b'; echo over`, writable: [settings] });
    expect(asked).toEqual([`write in a folder outside the project: ${settings}`]);
    expect(gates).toEqual([expect.objectContaining({ allow: true, by: 'person' })]);
    expect((await call('wait', { terminal: 1, until: '/^over$/', timeout: 10 })).text).toMatch(/^The text is there/);
    expect(existsSync(join(settings, 'a'))).toBe(true);
    if (here.working) expect(existsSync(join(other, 'b'))).toBe(false);
  });

  it('a member only reads', () => {
    const { hands } = world('ask', { reads: true });
    expect(hands.map((hand) => hand.name)).toEqual(['terminal.list', 'terminal.read', 'terminal.wait']);
  });

  it.skipIf(windows)('a shell without marks of its own is known by what the system says (Windows does not say what a console waits for)', async () => {
    const { call } = world('ask', { shell: '/bin/sh' });
    await call('open', { command: 'cat' });
    await new Promise((done) => setTimeout(done, 600));
    expect((await call('list')).text).toContain('running cat');
    await call('press', { terminal: 1, key: 'Ctrl+D' });
    expect((await call('wait', { terminal: 1, until: 'ended', timeout: 5 })).text).toContain('at the prompt');
  });

  // Those that edit their line: where /bin/sh is dash the system keeps the line, and there are no arrows, history or completion.
  const SHELLS_HERE = ['/bin/zsh', '/bin/bash', '/bin/sh'].filter((shell) => !windows && existsSync(shell) && !realpathSync(shell).endsWith('dash'));
  it.each(SHELLS_HERE.flatMap((shell) => [60, 120].map((cols) => [shell, cols] as const)))('a line that folds is judged whole when Enter comes on its own: %s, %i columns', async (shell, cols) => {
    const { call, asked, terminals, project } = world('ask', { say: false, shell });
    await call('open');
    terminals.list()[0]!.resize(cols, 30);
    await new Promise((done) => setTimeout(done, 300));
    // The folds fall in a word, before a wide character that has no room left, and between the parts it is typed in.
    for (const [folder, wide] of [['a-long-folder-name/'.repeat(7), ''], ['一個很長的文件夾名字'.repeat(7), ''], ['一個很長的文件夾名字'.repeat(7), 'x']]) {
      const line = `git -C ${project}/${wide ?? ''}${folder ?? ''} push origin main`;
      await call('type', { terminal: 1, text: line.slice(0, 50) });
      await call('type', { terminal: 1, text: line.slice(50) });
      expect((await call('press', { terminal: 1, key: 'Enter' })).ok).toBe(false);
      expect(asked.splice(0)).toEqual([`reaches beyond this computer: ${line}`]);
      await call('press', { terminal: 1, key: 'Ctrl+U' });
    }
  }, atLeast(20_000));

  it.each(SHELLS_HERE)('what is entered is judged as the shell takes it, its prompt and the pieces it came in left out: %s', async (shell) => {
    const { call, asked } = world('ask', { say: false, shell });
    const last = (): string | undefined => asked.splice(0).join(' & ') || undefined;
    await call('open');
    // In one piece at the first prompt; in pieces, the last with its Enter; on a line that goes on from the one before.
    await call('type', { terminal: 1, text: 'git push', enter: true });
    expect(last()).toBe('reaches beyond this computer: git push');
    await call('type', { terminal: 1, text: 'git ' });
    await call('type', { terminal: 1, text: 'push origin', enter: true });
    expect(last()).toBe('reaches beyond this computer: git push origin');
    await call('press', { terminal: 1, key: 'Ctrl+U' });
    await call('type', { terminal: 1, text: 'git \\', enter: true });
    expect(last()).toBeUndefined();
    await call('type', { terminal: 1, text: 'push origin main', enter: true });
    expect(last()).toBe('reaches beyond this computer: git \\\npush origin main');
    await call('press', { terminal: 1, key: 'Ctrl+C' });
    // Mended: what stands there counts, not the letters taken back.
    await call('type', { terminal: 1, text: 'git pusx' });
    await call('press', { terminal: 1, key: 'Backspace' });
    await call('type', { terminal: 1, text: 'h', enter: true });
    expect(last()).toBe('reaches beyond this computer: git push');
    await call('press', { terminal: 1, key: 'Ctrl+U' });
    await call('type', { terminal: 1, text: 'git pussh' });
    await call('press', { terminal: 1, key: 'Left' });
    await call('press', { terminal: 1, key: 'Backspace' });
    expect((await call('press', { terminal: 1, key: 'Enter' })).ok).toBe(false);
    expect(last()).toBe('reaches beyond this computer: git push');
  }, atLeast(30_000));

  it.each(SHELLS_HERE)('history, completion and the keys that change a line bring no question of their own: %s', async (shell) => {
    const { call, asked, project } = world('ask', { say: false, shell });
    writeFileSync(join(project, 'a-file-with-a-name.txt'), 'the words in it\n');
    await call('open');
    await call('type', { terminal: 1, text: 'cat a-file' });
    await call('press', { terminal: 1, key: 'Tab' });
    expect((await call('press', { terminal: 1, key: 'Enter' })).text).toMatch(/^the words in it$/m);
    await call('press', { terminal: 1, key: 'Ctrl+R' });
    await call('type', { terminal: 1, text: 'cat a-f' });
    expect((await call('press', { terminal: 1, key: 'Enter' })).text).toMatch(/^the words in it$/m);
    await call('press', { terminal: 1, key: 'Up' });
    expect((await call('type', { terminal: 1, text: ' | wc -l', enter: true })).text).toMatch(/^\s*1$/m);
    await call('type', { terminal: 1, text: 'echo tow' });
    await call('press', { terminal: 1, key: 'Left', times: 2 });
    await call('press', { terminal: 1, key: 'Ctrl+D' });
    await call('press', { terminal: 1, key: 'Ctrl+E' });
    expect((await call('type', { terminal: 1, text: 'o', enter: true })).text).toMatch(/^two$/m);
    await call('type', { terminal: 1, text: 'git push' });
    await call('press', { terminal: 1, key: 'Ctrl+U' });
    expect((await call('type', { terminal: 1, text: 'echo 你好 "a  b"' })).ok).toBe(true);
    expect((await call('press', { terminal: 1, key: 'Enter' })).text).toMatch(/^你好 a {2}b$/m);
    expect(asked).toEqual([]);
  }, atLeast(30_000));

  it.skipIf(windows || !existsSync('/bin/dash'))('a line that does not show what was typed is asked about, with what is known of it', async () => {
    const { call, asked } = world('ask', { say: false, shell: '/bin/dash' });
    await call('open');
    await call('type', { terminal: 1, text: 'stty -echo', enter: true });
    await call('type', { terminal: 1, text: 'echo hidden' });
    expect(await call('press', { terminal: 1, key: 'Enter' })).toMatchObject({ ok: false });
    expect(asked.splice(0)).toEqual(['run in a terminal, whose line does not show all that was typed: echo hidden']);
    await call('press', { terminal: 1, key: 'Ctrl+C' });
    await call('type', { terminal: 1, text: 'git push' });
    expect(await call('press', { terminal: 1, key: 'Enter' })).toMatchObject({ ok: false });
    expect(asked).toEqual(['reaches beyond this computer: git push']);
  }, atLeast(20_000));

  it('every way to enter a line counts as entering it', async () => {
    const { call, asked, terminals } = world('ask', { say: false });
    expect(await call('open', { command: 'x\x15git push' })).toMatchObject({ ok: false, text: 'Not opened: the command has control characters in it; keys are pressed with terminal.press.' });
    expect(terminals.list()).toEqual([]);
    await call('open');
    await call('type', { terminal: 1, text: 'git push' });
    for (const key of ['Alt+a', 'Alt+Enter', 'Ctrl+J', 'Ctrl+M', 'Ctrl+O', 'Enter']) expect([key, (await call('press', { terminal: 1, key })).ok]).toEqual([key, false]);
    expect(asked).toHaveLength(6);
    // The same as one key after the other: the shell takes them together.
    await call('press', { terminal: 1, key: 'Escape' });
    expect((await call('type', { terminal: 1, text: 'a' })).ok).toBe(false);
    await call('press', { terminal: 1, key: 'Ctrl+X' });
    expect((await call('press', { terminal: 1, key: 'Ctrl+E' })).ok).toBe(false);
    // Each time another line of the history is entered: one yes cannot be for all of them.
    expect((await call('press', { terminal: 1, key: 'Ctrl+O', times: 3 })).text).toContain('once at a time');
    expect(asked).toHaveLength(8);
  });

  it('what a program was sent is judged when it is entered, whatever its screen makes of it', async () => {
    const { call, asked } = world('ask', { say: false });
    await call('open', { command: `${node} -e "process.stdin.setRawMode(true); process.stdout.write('> it\\'s empty'); process.stdin.on('data', () => process.stdout.write('*'))"` });
    await call('type', { terminal: 1, text: 'git push' });
    expect((await call('press', { terminal: 1, key: 'Enter' })).ok).toBe(false);
    expect(asked).toEqual(['reaches beyond this computer: git push']);
  });

  /** A program that says each byte it is given, and nothing else. */
  const SAYS = `${node} -e "process.stdin.setRawMode(true); console.log('ready'); process.stdin.on('data', (d) => { for (const b of d) process.stdout.write('<' + b + '>'); })"`;
  const said = (one: Terminal): number[] => [...one.screen.text().join('').matchAll(/<(\d+)>/g)].map(([, byte]) => Number(byte));

  it('stopped, or taken by the person, between two keys: none after that goes in, and how many went is said', async () => {
    const { call, terminals } = world();
    await call('open', { command: SAYS });
    const [one] = terminals.list();
    await call('wait', { terminal: 1, until: 'ready' });
    const stop = new AbortController();
    const pressed = call('press', { terminal: 1, key: 'x', times: 50 }, stop.signal);
    await one!.settled({ until: () => said(one!).length >= 3, maxMs: patience(25_000, 5000) });
    stop.abort();
    const stopped = await pressed;
    await one!.settled({ quietMs: 300, maxMs: 2000 });
    const went = said(one!).length;
    expect(went).toBeLessThan(20);
    expect(stopped).toEqual({ ok: false, text: `Pressed ${String(went)} of 50 times, then not: stopped.` });
    const more = call('press', { terminal: 1, key: 'x', times: 50 });
    await one!.settled({ until: () => said(one!).length >= went + 3, maxMs: patience(25_000, 5000) });
    one!.type('p');
    expect((await more).text).toMatch(/^Pressed \d+ of 50 times, then not: the person has taken the keyboard of terminal 1\./);
    await one!.settled({ quietMs: 300, maxMs: 2000 });
    // Theirs is the last key it got.
    expect(said(one!).at(-1)).toBe('p'.charCodeAt(0));
  });

  it('stopped between the text and Enter, or while the terminal comes up: nothing is entered', async () => {
    const { call, terminals, project } = world();
    await call('open');
    const [one] = terminals.list();
    const enter = one!.enter.bind(one);
    const stop = new AbortController();
    one!.enter = (data) => (enter(data), stop.abort());
    expect(await call('type', { terminal: 1, text: 'touch entered', enter: true }, stop.signal)).toEqual({ ok: false, text: 'The text was typed into terminal 1; Enter was not pressed: stopped.' });
    one!.enter = (data) => (enter(data), one!.type(' '));
    expect((await call('type', { terminal: 1, text: '-too', enter: true })).text).toMatch(/^The text was typed into terminal 1; Enter was not pressed: the person has taken the keyboard/);
    const early = new AbortController();
    const open = terminals.open.bind(terminals);
    terminals.open = (opening) => (setTimeout(() => early.abort(), 1), open(opening));
    expect(await call('open', { command: 'touch ran' }, early.signal)).toMatchObject({ ok: false, text: expect.stringMatching(/^Opened terminal 2.*Its command was not typed: stopped\.$/s) as string });
    await new Promise((done) => setTimeout(done, 500));
    expect([existsSync(join(project, 'entered')), existsSync(join(project, 'ran'))]).toEqual([false, false]);
  });

  it('a task given to a program with a box: Enter sends it, however slow it draws, and what comes back is its screen', async () => {
    const { call, terminals } = world();
    await call('open', { command: `${node} box.cjs 400` });
    await call('wait', { terminal: 1, until: 'waited' });
    const one = await call('type', { terminal: 1, text: 'fix the test in a.ts', enter: true });
    expect(one.text).toContain('sent: "fix the test in a.ts"');
    expect(one.text).toMatch(/^>$/m);
    const more = await call('type', { terminal: 1, text: 'first line\nsecond line', enter: true });
    expect(more.text).toContain('sent: "first line\\nsecond line"');
    // The first is still on the screen: all of it came back, not only what was printed since.
    expect(more.text).toContain('sent: "fix the test in a.ts"');
    const waits = /waited ([\d ]+)/.exec(terminals.list()[0]!.screen.text().join('\n'))![1]!.trim().split(' ').map(Number);
    expect(waits).toHaveLength(2);
    for (const wait of waits) expect(wait).toBeGreaterThanOrEqual(190);
    for (const wait of waits) expect(wait).toBeLessThan(900);
    // At a shell's prompt Enter waits no longer than before.
    await call('open');
    const shell = terminals.list()[1]!;
    const went: number[] = [];
    const enter = shell.enter.bind(shell);
    shell.enter = (data) => (went.push(performance.now()), enter(data));
    await call('type', { terminal: 2, text: 'echo here', enter: true });
    expect(went[1]! - went[0]!).toBeLessThan(180);
  }, atLeast(20_000));

  it('text with control characters is not typed; an unknown key is no key', async () => {
    const { call } = world();
    await call('open');
    expect(await call('type', { terminal: 1, text: 'a\x1b[201~b' })).toMatchObject({ ok: false });
    expect(await call('press', { terminal: 1, key: 'Hyper' })).toMatchObject({ ok: false });
  });
});

describe('a program with a folder of its own in the person\'s folder', () => {
  /** Shut in: where a write goes is refused in the system's words, unless the table lets it. */
  const shutIn = (seen: Places[]): Confinement => ({ kind: 'none', working: true, wrap: (argv, places) => (seen.push(places), [...argv]) });
  const refusal = (path: string): string => `echo "Error: listen EPERM: operation not permitted ${path}"; false`;

  it('refused: where it could not write is said after its own words, and what opens a folder; a yes opens that one to its terminal', async () => {
    const seen: Places[] = [];
    const { call, asked, root, gates } = world('ask', { say: true, scratch: false, confinement: shutIn(seen) });
    const own = join(root, 'user', '.own');
    mkdirSync(join(own, 'run'), { recursive: true });
    const socket = join(own, 'run', 'a.sock');
    const first = await call('open', { command: refusal(socket) });
    expect(first.text).toMatch(/\]\n\(the lock lets nothing be written at [^\n]*a\.sock, outside the project; writable opens the folders it names\)$/);
    expect(first.text).toContain(socket);
    expect(asked).toEqual([]);
    const second = await call('open', { command: refusal(socket), writable: [own] });
    expect(asked).toEqual([`write in a folder outside the project: ${own}`]);
    expect(gates.at(-1)).toMatchObject({ allow: true, by: 'person' });
    expect(second.text).not.toContain('the lock lets nothing');
    expect(seen.map((places) => writeVerdict(socket, places))).toEqual(['outside', 'writable']);
    // It holds for that terminal: an everyday line is not asked about, deleting what is in the folder is.
    await call('type', { terminal: 2, text: 'echo hi', enter: true });
    expect(asked).toHaveLength(1);
    await call('type', { terminal: 2, text: `rm -rf '${own}/run'`, enter: true });
    expect(asked.slice(1)).toEqual([`cannot be taken back: rm -rf '${own}/run'`]);
  });

  it('opened without the lock by the person\'s yes: what is entered in it after is not asked about again; what cannot be taken back or reaches out is', async () => {
    const { call, asked, project } = world('ask', { say: true, confinement: shutIn([]) });
    await call('open', { command: 'echo start', unconfined: true });
    await call('type', { terminal: 1, text: 'echo one', enter: true });
    await call('type', { terminal: 1, text: 'echo two > "$HOME/two"', enter: true });
    expect(asked).toEqual(['open a terminal without the lock: echo start']);
    await call('type', { terminal: 1, text: 'git push', enter: true });
    writeFileSync(join(project, 'x.key'), 'x');
    await call('type', { terminal: 1, text: 'rm x.key', enter: true });
    expect(asked.slice(1)).toEqual(['reaches beyond this computer: git push', 'cannot be taken back: rm x.key']);
  });

  it('one opened when nothing was asked has no yes to go on; careful asks for each line as before', async () => {
    const trusted = world('trust', { say: true, confinement: shutIn([]) });
    await trusted.call('open', { unconfined: true });
    trusted.setMode('ask');
    await trusted.call('type', { terminal: 1, text: 'echo one', enter: true });
    expect(trusted.asked).toEqual(['run without the lock: echo one']);
    // Asked for what the command does, which is what the card said.
    const other = world('ask', { say: true, confinement: shutIn([]) });
    await other.call('open', { command: 'git push', unconfined: true });
    await other.call('type', { terminal: 1, text: 'echo one', enter: true });
    expect(other.asked).toEqual(['reaches beyond this computer: git push', 'run without the lock: echo one']);
    const careful = world('careful', { say: true, confinement: shutIn([]) });
    await careful.call('open', { command: 'echo start', unconfined: true });
    await careful.call('type', { terminal: 1, text: 'echo one', enter: true });
    expect(careful.asked).toEqual(['open a terminal without the lock: echo start', 'run without the lock: echo one']);
  });
});
