import { pbkdf2 } from 'node:crypto';
import { closeSync, existsSync, fstatSync, mkdirSync, mkdtempSync, openSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { getPriority, tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterAll, afterEach, describe, expect, it, vi } from 'vitest';

import { atLeast, patience, until } from '../../limits.ts';
import { real } from '../lock/places.ts';
import { folderPrinted, posixShell, printFolder, takeAway } from '../testing.ts';
import { Screen } from './screen.ts';
import { agentsStart, personsStart, terminalEnvironment } from './shells.ts';
import { commandName, printedBy, Terminals, type Opening, type Terminal, type TerminalEvent, type Told } from './terminals.ts';

const made: string[] = [];
const tables: Terminals[] = [];
afterEach(async () => {
  for (const table of tables.splice(0)) await table.closeAll();
});
afterAll(() => takeAway(made));

const windows = process.platform === 'win32';
const SHELL = windows ? posixShell : existsSync('/bin/zsh') ? '/bin/zsh' : '/bin/bash';
function world() {
  const root = real(mkdtempSync(join(tmpdir(), 'sccode-terminals-')));
  made.push(root);
  const project = join(root, '项目');
  mkdirSync(project);
  const table = new Terminals();
  tables.push(table);
  const events: TerminalEvent[] = [];
  table.on((event) => void events.push(event));
  const env = terminalEnvironment({ ...(windows ? process.env : { PATH: process.env['PATH'] }), HOME: root, LANG: 'en_US.UTF-8' });
  const person = (more: Partial<Opening> = {}): Terminal => table.open({ project, cwd: project, by: 'person', shell: SHELL, start: { argv: personsStart(SHELL, process.platform, true).argv, env: { ...env, PS1: '$ ' } }, confined: false, cols: 80, rows: 24, ...more });
  const agent = (more: Partial<Opening> = {}): Terminal => table.open({ project, cwd: project, by: 'agent', session: 's1', shell: SHELL, start: agentsStart(SHELL, join(root, 'shell'), env), confined: false, cols: 80, rows: 24, ...more });
  return { root, project, table, events, person, agent };
}
/** Prints the system's number of a process the shell knows by its own. */
const numberOf = (own: string): string => (windows ? `cat /proc/${own}/winpid` : `echo ${own}`);
/** What a terminal is waited for: a computer lent by a test farm may stand still meanwhile. */
const SOON = patience(25_000, 8000);
const shows = (one: Terminal, text: string, maxMs = SOON): Promise<string> => one.settled({ until: () => one.screen.text().join('\n').includes(text), maxMs });
const prompted = (one: Terminal): Promise<string> => one.settled({ until: () => one.screen.at === 'prompt', maxMs: SOON });

describe('asking a program of the system', () => {
  it('one that cannot be run says nothing, whether that is known at once or later; it takes nothing down with it', async () => {
    expect(await printedBy(process.execPath, ['-e', 'process.stdout.write("said")'])).toBe('said');
    expect(await printedBy('no-such-program-of-the-system', [])).toBe('');
    // Refused at once, as `ps` is where it may not run: thrown, not told to the callback.
    expect(await printedBy(process.execPath, ['a\0b'])).toBe('');
  });
});

describe('terminals kept beside the sessions', () => {
  it('one that prints without end has a share of the time, a smaller one out of view, and answers a key all the same', async () => {
    const { person } = world();
    const one = person();
    await one.settled({ quietMs: 300, maxMs: 5000 });
    const busy = async (ms: number): Promise<number> => {
      const from = performance.eventLoopUtilization();
      await new Promise((done) => setTimeout(done, ms));
      return performance.eventLoopUtilization(from).utilization;
    };
    one.type("yes 'a line printed over and over 0123456789 0123456789 0123456789'\r");
    // Past what is printed at full speed.
    await new Promise((done) => setTimeout(done, 3000));
    expect(await busy(2000)).toBeLessThan(0.3);
    one.type('\x03');
    // What is typed behind it is thrown away with what it interrupts, until the prompt is back.
    expect(await one.settled({ quietMs: 500, maxMs: SOON })).toBe('quiet');
    one.type('echo e""nded\r');
    expect(await shows(one, 'ended')).toBe('until');
  }, atLeast(20_000));

  it('a terminal of the person runs as their own programs do: not behind them, as commands of the agent are', async () => {
    const { person } = world();
    const one = person();
    // In front: one started with `&` is put behind by some shells themselves.
    one.type(`echo shell=$(${numberOf('$$')})=\rsh -c 'echo typed=$(${numberOf('$$')})=; sleep 20'\r`);
    const numbers = (): number[] => [...one.screen.text().join('\n').matchAll(/(?:shell|typed)=(\d+)=/g)].map(([, pid]) => Number(pid));
    expect(await one.settled({ until: () => numbers().length === 2, maxMs: SOON })).toBe('until');
    expect(numbers().map((pid) => getPriority(pid))).toEqual([getPriority(), getPriority()]);
  });

  it('what is typed runs in the project’s folder, and its screen says what a person would see', async () => {
    const { person, project } = world();
    const one = person();
    one.type(`${printFolder}; echo 中文 $COLORTERM $TERM; printf "a\\rb\\n"\r`);
    expect(await shows(one, 'truecolor xterm-256color')).toBe('until');
    await one.settled({ quietMs: 200, maxMs: 3000 });
    const text = one.screen.text().join('\n');
    expect(text).toContain(folderPrinted(project));
    expect(text).toContain('中文 truecolor');
    expect(text).toMatch(/^b$/m);
  });

  it('numbers go up and are not used again; a folder that is not there opens nothing', async () => {
    const { person, agent, table, project } = world();
    const one = person();
    const two = agent();
    expect([one.n, two.n]).toEqual([1, 2]);
    await table.close(two.id, 'agent');
    expect(agent().n).toBe(3);
    expect(table.find(project, 2)).toBeUndefined();
    expect(() => person({ cwd: join(project, 'gone') })).toThrow(/there is no folder/);
    // Another project counts its own.
    const other = world();
    expect(other.person().n).toBe(1);
  });

  it.skipIf(windows)('one whose folder is deleted goes on, and can be closed; another does not open there (Windows deletes no folder something stands in)', async () => {
    const { person, project, table } = world();
    const cwd = join(project, 'branch');
    mkdirSync(cwd);
    const one = person({ cwd });
    one.type('echo here-$((1+1))\r');
    expect(await shows(one, 'here-2')).toBe('until');
    rmSync(cwd, { recursive: true });
    one.type('echo still-$((2+2)); cd ..; echo up-$((3+3))\r');
    expect(await shows(one, 'up-6')).toBe('until');
    expect(one.screen.text().join('\n')).toContain('still-4');
    expect(one.view().exited).toBeUndefined();
    expect(() => person({ cwd })).toThrow(/there is no folder/);
    await table.close(one.id, 'person');
    expect(table.list(project)).toEqual([]);
  });

  it.skipIf(windows)('what runs in front is known when something changed, and that nothing does (Windows does not say what a console waits for)', async () => {
    const { person } = world();
    const one = person();
    await one.settled({ until: () => !one.busy && one.screen.text().length > 0, quietMs: 500, maxMs: SOON });
    expect(one.view()).toMatchObject({ busy: false, name: SHELL.split('/').at(-1), by: 'person' });
    one.type('sleep 30\r');
    expect(await one.settled({ until: () => one.busy, maxMs: SOON })).toBe('until');
    expect(one.front).toBe('sleep 30');
    expect(one.view().name).toBe('sleep 30');
    one.type('\x03');
    expect(await one.settled({ until: () => !one.busy, maxMs: SOON })).toBe('until');
  });

  describe.skipIf(windows)('what runs in front, as the system lists it', () => {
    /**
     * A `ps` that says that a program is in front until the file `runs` is gone, then the shell; its first answer comes
     * once there is a file `answer`, where it is `held`. It notes in `asked` that it was asked, in `told` that it answers.
     */
    const listing = (root: string, held = false): { readonly asked: () => number; readonly told: () => number } => {
      const bin = join(root, 'bin');
      mkdirSync(bin);
      writeFileSync(join(root, 'runs'), '');
      writeFileSync(join(bin, 'ps'), `#!/bin/sh\ncd '${root}'\nif [ -e runs ]; then says='7 7 7 /bin/sh ./build.sh'; else says='7 7 9 other'; fi\necho asked >> asked\nif [ "$(wc -l < asked)" -eq 1 ]; then ${held ? 'while [ ! -e answer ]; do sleep 0.05; done' : ':'}; fi\necho told >> told\necho "$says"\n`, { mode: 0o755 });
      vi.stubEnv('PATH', `${bin}:${process.env['PATH'] ?? ''}`);
      const lines = (name: string): number => (existsSync(join(root, name)) ? readFileSync(join(root, name), 'utf8').split('\n').length - 1 : 0);
      return { asked: () => lines('asked'), told: () => lines('told') };
    };
    afterEach(() => vi.unstubAllEnvs());

    it('a script of the shell’s own name is in front while it runs, and no longer once it ended', async () => {
      const { person, root } = world();
      const one = person();
      await one.settled({ quietMs: 300, maxMs: SOON });
      listing(root);
      // Run by the shell itself, it has its name. It runs until it was seen: on a busy computer that takes a while.
      writeFileSync(join(root, 'build.sh'), `while [ ! -e '${root}/seen' ]; do sleep 0.05; done\nrm '${root}/runs'\necho bui""lt\n`);
      one.type(`${SHELL} '${root}/build.sh'\r`);
      expect(await one.settled({ until: () => one.busy, maxMs: SOON })).toBe('until');
      expect(one.view().name).toBe('build.sh');
      writeFileSync(join(root, 'seen'), '');
      expect(await shows(one, 'built')).toBe('until');
      expect(await one.settled({ until: () => !one.busy, maxMs: SOON })).toBe('until');
    }, atLeast(30_000));

    it('an answer that comes after the program ended does not stand for what was asked since', async () => {
      const { person, root } = world();
      const one = person();
      await one.settled({ quietMs: 300, maxMs: SOON });
      const { asked, told } = listing(root, true);
      // It ends once it was asked about, before the answer.
      one.type(`while [ ! -e '${root}/asked' ]; do sleep 0.05; done; rm '${root}/runs'; echo bui""lt\r`);
      expect(await shows(one, 'built')).toBe('until');
      // The answer comes when nothing is printed any more: what comes after it would be asked about anyway.
      expect(await one.settled({ quietMs: 600, maxMs: SOON })).toBe('quiet');
      expect(told()).toBe(0);
      writeFileSync(join(root, 'answer'), '');
      const until = Date.now() + 20_000;
      while ((asked() < 2 || told() < 1 || one.busy) && Date.now() < until) await new Promise((done) => setTimeout(done, 50));
      await new Promise((done) => setTimeout(done, 300));
      expect(asked()).toBeGreaterThanOrEqual(2);
      expect(one.view().busy).toBe(false);
    }, atLeast(30_000));
  });

  it('the agent’s own shell says which command ran, how it ended, and where it is', async () => {
    const { agent, project } = world();
    mkdirSync(join(project, 'src'));
    const one = agent();
    await prompted(one);
    one.enter('cd src && false\r');
    await one.settled({ until: () => one.screen.ended === 1 && one.screen.at === 'prompt', maxMs: SOON });
    expect(one.view()).toMatchObject({ busy: false, code: 1, cwd: join(project, 'src'), name: 'cd src && false' });
    one.enter('sleep 30\r');
    await one.settled({ until: () => one.busy, maxMs: SOON });
    expect(one.view()).toMatchObject({ busy: true, name: 'sleep 30' });
    expect(one.view().code).toBeUndefined();
  });

  it('the person’s first key in an agent’s terminal takes it; giving it back ends that', async () => {
    const { agent, person, events } = world();
    const one = agent();
    await prompted(one);
    one.enter('x');
    expect(one.taken).toBe(false);
    one.type('y');
    one.type('z');
    expect(one.taken).toBe(true);
    expect(events.filter((event) => event.kind === 'took')).toHaveLength(1);
    one.giveBack();
    expect(one.view().taken).toBe(false);
    expect(events.filter((event) => event.kind === 'gave')).toHaveLength(1);
    const own = person();
    own.type('a');
    expect(own.taken).toBe(false);
  });

  it('a face that begins late has the same screen as one that was there, whatever was being written then', async () => {
    const { person } = world();
    const one = person({ cols: 60, rows: 12 });
    const window = () => {
      const copy = new Screen({ cols: 10, rows: 5, reply: () => undefined });
      let drawn = 0;
      const follower = one.follow((event: Told) => {
        if ('screen' in event) {
          copy.write('\x1bc');
          copy.write('', () => copy.resize(event.cols, event.rows));
          copy.write(event.screen, () => follower.seen((drawn += event.screen.length)));
        } else if ('data' in event) copy.write(event.data, () => follower.seen((drawn += event.data.length)));
        else if ('cols' in event) copy.write('', () => copy.resize(event.cols, event.rows));
      });
      return copy;
    };
    const first = window();
    one.type('for i in $(seq 1 3000); do echo "line $i 中"; done; echo FINISHED\r');
    await one.settled({ until: () => one.screen.text().some((line) => /^line \d\d\d/.test(line)), maxMs: SOON });
    const second = window();
    one.resize(50, 14);
    await shows(one, '\nFINISHED');
    await one.settled({ quietMs: 400, maxMs: 5000 });
    await new Promise((done) => setTimeout(done, 100));
    expect(first.lines(5000, 0)).toEqual(one.screen.lines(5000, 0));
    expect(second.lines(5000, 0)).toEqual(one.screen.lines(5000, 0));
    expect(first.snapshot()).toBe(one.screen.snapshot());
    expect(second.snapshot()).toBe(one.screen.snapshot());
    expect(one.screen.cols).toBe(50);
  });

  it.skipIf(windows)('a flood of output is held back: memory stays small, the face is not flooded, and it ends at the end (not measured on Windows, where the system’s console draws in between)', async () => {
    const { person } = world();
    const one = person();
    let told = 0;
    let last: Told | undefined;
    const follower = one.follow((event) => {
      told += 'data' in event ? event.data.length : 'screen' in event ? event.screen.length : 0;
      last = event;
      const at = told;
      // A window's worth in this time is less than the slowest computer that passes here writes in it: it falls behind on every one.
      setTimeout(() => follower.seen(at), 800);
    });
    const before = process.memoryUsage().rss;
    one.type('yes "a line of output that goes on and on" | head -c 20000000; echo; echo FINISHED\r');
    // It ran to its end: a computer too slow for that is not what the rest would then report.
    expect(await shows(one, '\nFINISHED', 75_000)).toBe('until');
    await vi.waitFor(() => expect(last !== undefined && 'screen' in last && last.whole && last.screen.includes('FINISHED')).toBe(true), { timeout: 5000, interval: 50 });
    expect(process.memoryUsage().rss - before).toBeLessThan(250 * 1024 * 1024);
    expect(told).toBeLessThan(10_000_000);
  }, 90_000);

  it('closing one ends what runs in it; what the agent left behind goes too', async () => {
    const { agent, person, table, project } = world();
    writeFileSync(join(project, 'stay.sh'), `trap "" HUP\n${numberOf('$$')} > "$1"\nsleep 60 & wait\n`);
    const theirs = agent();
    await prompted(theirs);
    theirs.enter('sh stay.sh a.pid\r');
    const own = person();
    own.type(`sleep 61 & ${numberOf('$!')} > b.pid\r`);
    const pid = async (name: string): Promise<number> => {
      // The file is there before the number is in it: the shell makes it, and only then starts what writes.
      const written = (): string => (existsSync(join(project, name)) ? readFileSync(join(project, name), 'utf8') : '');
      for (let n = 0; n < 200 && !written().includes('\n'); n += 1) await new Promise((done) => setTimeout(done, 50));
      return Number(written().trim());
    };
    const [a, b] = [await pid('a.pid'), await pid('b.pid')];
    const alive = (one: number): boolean => {
      try {
        process.kill(one, 0);
        return true;
      } catch {
        return false;
      }
    };
    expect([alive(a), alive(b)]).toEqual([true, true]);
    await Promise.all([table.close(theirs.id, 'agent'), table.close(own.id)]);
    await expect.poll(() => [alive(a), alive(b)], { timeout: 3000 }).toEqual([false, false]);
    expect(table.list(project)).toEqual([]);
  });

  // The file a closed terminal had is the lowest number free again, so the next one opened gets it.
  const nextFiles = (root: string): { readonly sizes: () => number[] } => {
    const files = Array.from({ length: 20 }, (_, n) => openSync(join(root, `next-${String(n)}`), 'w'));
    return { sizes: () => files.map((file) => [fstatSync(file).size, closeSync(file)][0] ?? 0) };
  };

  it.skipIf(windows)('a paste nobody read ends with its terminal: none of it goes into a file opened after (on Windows it is a pipe of its own)', async () => {
    const said = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const { person, table, root } = world();
    const one = person();
    one.type('trap "" HUP; stty raw -echo; echo READY; sleep 2\r');
    expect(await shows(one, '\nREADY')).toBe('until');
    one.type('x'.repeat(200_000));
    await new Promise((done) => setTimeout(done, 100));
    await table.close(one.id);
    const next = nextFiles(root);
    await new Promise((done) => setTimeout(done, 200));
    expect(Math.max(...next.sizes())).toBe(0);
    expect(said).not.toHaveBeenCalled();
    said.mockRestore();
  });

  it.skipIf(windows)('nor when the shell ended by itself, something it left behind still holding the terminal', async () => {
    // macOS takes the terminal from everyone with its shell, and the library says so of what it was writing.
    const said = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const { person, root } = world();
    const one = person();
    one.type('trap "" HUP; stty raw -echo; echo READY; sleep 2 & sleep 0.5; kill -9 $$\r');
    expect(await shows(one, '\nREADY')).toBe('until');
    one.type('x'.repeat(200_000));
    expect(await one.settled({ until: () => false, maxMs: SOON })).toBe('ended');
    const next = nextFiles(root);
    await new Promise((done) => setTimeout(done, 200));
    expect(Math.max(...next.sizes())).toBe(0);
    said.mockRestore();
  });

  it.skipIf(windows)('nor what was already handed to the system when the terminal closed, and is written late', async () => {
    const said = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const { person, root } = world();
    const one = person();
    one.type('trap "" HUP; stty raw -echo; echo READY; sleep 3 & sleep 0.5; kill -9 $$\r');
    expect(await shows(one, '\nREADY')).toBe('until');
    one.type('x'.repeat(200_000));
    // Everything that writes for this process is busy for longer than the shell lives.
    const busy = Array.from({ length: 16 }, () => new Promise((done) => pbkdf2('x', 'y', 1_500_000, 64, 'sha512', done)));
    expect(await one.settled({ until: () => false, maxMs: SOON })).toBe('ended');
    const next = nextFiles(root);
    await Promise.all(busy);
    await new Promise((done) => setTimeout(done, 200));
    expect(Math.max(...next.sizes())).toBe(0);
    said.mockRestore();
  }, atLeast(30_000));

  it('a shell that ends stays to be read, with how it ended', async () => {
    const { person, table, project } = world();
    const one = person();
    one.type('echo bye; exit 3\r');
    expect(await one.settled({ until: () => false, maxMs: SOON })).toBe('ended');
    expect(one.view()).toMatchObject({ exited: { code: 3 }, busy: false });
    expect(one.screen.text().join('\n')).toContain('bye');
    expect(table.list(project)).toHaveLength(1);
  });

  it('how long nothing was printed does not go by the computer’s clock, which may be set back', async () => {
    const { person } = world();
    const one = person();
    one.type('echo said\r');
    await shows(one, 'said');
    vi.useFakeTimers({ toFake: ['Date'] });
    try {
      vi.setSystemTime(Date.now() - 3_600_000);
      expect(await one.settled({ quietMs: 300, maxMs: 4000 })).toBe('quiet');
      expect(one.quiet).toBeGreaterThanOrEqual(300);
      expect(one.quiet).toBeLessThan(10_000);
    } finally {
      vi.useRealTimers();
    }
  });

  it('many closed at once, one of them ending by itself meanwhile: all of them end, and nothing else does', async () => {
    const { table, person, agent } = world();
    // Not its prompt: a person's own shell on Windows does not always say when it is there.
    const answers = (one: Terminal): Promise<string> => {
      one.type('echo re""ady\r');
      return shows(one, 'ready');
    };
    const stays = person();
    expect(await answers(stays)).toBe('until');
    // What went wrong on Windows did so now and then.
    for (let round = 0; round < (windows ? 10 : 2); round += 1) {
      const all = [...Array.from({ length: 6 }, () => person()), agent()];
      expect(await Promise.all(all.map(answers))).toEqual(all.map(() => 'until'));
      all[2]!.type('exit\r');
      await Promise.all(all.map((one) => table.close(one.id)));
      await until(() => all.every((one) => one.exited !== undefined), SOON);
      expect(table.list()).toEqual([stays]);
    }
    stays.type('echo st""ays\r');
    expect(await shows(stays, 'stays')).toBe('until');
  }, atLeast(180_000));

  it('a session’s end takes its agent’s terminals, and leaves the person’s', async () => {
    const { agent, person, table, project } = world();
    agent();
    agent({ session: 's2' });
    person();
    await table.endOf('s1');
    expect(table.list(project).map((one) => one.n)).toEqual([2, 3]);
  });

  it('what the agent does is marked while it does it, and a moment after', async () => {
    const { agent } = world();
    const one = agent();
    const done = one.use('reading');
    expect(one.view().using).toBe('reading');
    done();
    expect(one.view().using).toBe('reading');
    await new Promise((resolve) => setTimeout(resolve, 1400));
    expect(one.view().using).toBeUndefined();
  });
});

describe('a command as a person names it', () => {
  it('a script by its own name, not by what runs it', () => {
    expect(commandName('node /usr/local/bin/pnpm dev')).toBe('pnpm dev');
    expect(commandName('/opt/homebrew/bin/python3.12 /p/tools/serve.py --port 80')).toBe('serve.py --port 80');
    expect(commandName('/usr/bin/vim src/a.ts')).toBe('vim src/a.ts');
    expect(commandName('node -e 1')).toBe('node -e 1');
    expect(commandName('-zsh')).toBe('zsh');
  });
});
