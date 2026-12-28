/** `python`: a real Python session that keeps its variables, under the lock, interrupted without losing them. */

import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { StringDecoder } from 'node:string_decoder';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterAll, describe, expect, it } from 'vitest';

import type { HandContext, HandResult } from '@sccode/kernel';

import { atLeast } from '../limits.ts';
import type { Confinement } from './lock/confine.ts';
import { lockOf, type Mode } from './lock/lock.ts';
import { placesFor, readOnly, real, type Places } from './lock/places.ts';
import { hashOf } from './keep.ts';
import { findPython } from './findpython.ts';
import { pythonHand, Scanner, type PythonHand } from './python.ts';
import { takeAway } from './testing.ts';

const made: string[] = [];
const hands: PythonHand[] = [];
afterAll(async () => {
  for (const hand of hands) hand.close();
  await takeAway(made);
});

const python = findPython(process.env);

function setup(options: { mode?: () => Mode; answer?: boolean; python?: string; grace?: number; platform?: NodeJS.Platform; confinement?: Confinement } = {}) {
  const root = real(mkdtempSync(join(tmpdir(), 'sccode-python-')));
  made.push(root);
  const project = join(root, 'project');
  const files = join(root, 'files');
  mkdirSync(project);
  const tables: Places[] = [];
  const confinement: Confinement = options.confinement ?? {
    kind: 'none',
    working: true,
    wrap: (argv, places) => {
      tables.push(places);
      return [...argv];
    },
  };
  const places = placesFor({ project, home: join(root, 'home') });
  const lock = lockOf({ places, confinement, mode: options.mode ?? (() => 'ask'), ask: async () => options.answer });
  const hand = pythonHand({ lock, project, files, env: process.env, grace: options.grace ?? 1000, ...(options.python === undefined ? {} : { python: options.python }), ...(options.platform === undefined ? {} : { platform: options.platform }) });
  hands.push(hand);
  return { hand, project, files, tables, places };
}

function context(signal = new AbortController().signal) {
  const gates: unknown[] = [];
  const live: string[] = [];
  const ctx: HandContext = { signal, call: 'c1.1', gate: (decision) => void gates.push(decision), live: (text) => live.push(text) };
  return { ctx, gates, live };
}
const text = (result: HandResult): string => result.text ?? '';

describe('finding the end of a request in a stream', () => {
  it('a token split anywhere across chunks is found; the text around it comes through whole, in order', () => {
    const token = '\u001esccode-end-abc';
    const stream = `你好 s\u001e x${token}{"ok":true}\nafter`;
    for (let cut = 1; cut < Buffer.byteLength(stream); cut += 1) {
      const bytes = Buffer.from(stream);
      const texts: string[] = [];
      const ends: string[] = [];
      const scanner = new Scanner(token, new StringDecoder('utf8'), (text) => texts.push(text), (status) => ends.push(status));
      scanner.take(bytes.subarray(0, cut));
      scanner.take(bytes.subarray(cut));
      scanner.flush();
      expect([cut, texts.join(''), ends]).toEqual([cut, '你好 s\u001e xafter', ['{"ok":true}']]);
    }
  });
});

describe.skipIf(python === undefined || process.platform === 'win32')('python inside a program that ends when it is interrupted, and what is in it with it (as bwrap does)', () => {
  const AROUND = 'import os, signal, subprocess, sys\ninside = subprocess.Popen(sys.argv[1:], pass_fds=(3,))\ndef gone(*_):\n    inside.kill()\n    os._exit(130)\nsignal.signal(signal.SIGINT, gone)\nsys.exit(inside.wait())';
  const around: Confinement = { kind: 'bwrap', working: true, wrap: (argv) => [python!, '-c', AROUND, ...argv] };

  it('interrupted, the code stops, a command it waits for too, and the variables stay', async () => {
    const { hand } = setup({ confinement: around });
    expect(text(await hand.run({ code: 'import os, time\nx = 41' }, context().ctx))).toBe('(no output)');
    for (const code of ['time.sleep(30)', 'os.system("sleep 30")', 'import subprocess\nsubprocess.run(["sleep", "30"])']) {
      expect([code, text(await hand.run({ code, timeout: 1 }, context().ctx))]).toEqual([code, expect.stringContaining('(interrupted after 1 s: it ran past its time; the session and its variables are kept)')]);
      expect(text(await hand.run({ code: 'x + 1' }, context().ctx))).toBe('42');
    }
  });
});

describe.skipIf(python === undefined)('python', () => {
  it('keeps variables between calls; the value of a last expression is printed', async () => {
    const { hand, project } = setup();
    const { ctx, gates } = context();
    expect(await hand.run({ code: 'import os\nx = 41\nprint("set")' }, ctx)).toEqual({ ok: true, text: 'set' });
    expect(gates).toEqual([{ allow: true, by: 'rule', rule: 'confined' }]);
    expect(await hand.run({ code: 'x + 1' }, context().ctx)).toEqual({ ok: true, text: '42' });
    expect(await hand.run({ code: 'None' }, context().ctx)).toEqual({ ok: true, text: '(no output)' });
    expect(await hand.run({ code: 'os.getcwd()' }, context().ctx)).toEqual({ ok: true, text: `'${project.replaceAll('\\', '\\\\')}'` });
  });

  it('an error comes back as its traceback, from the code down; the session goes on', async () => {
    const { hand } = setup();
    await hand.run({ code: 'kept = "yes"' }, context().ctx);
    const failed = await hand.run({ code: 'def f():\n    return 1 / 0\nf()' }, context().ctx);
    expect(failed.ok).toBe(false);
    expect(text(failed)).toMatch(/^Traceback \(most recent call last\):\n {2}File "<python>", line 3/);
    expect(text(failed)).toContain('ZeroDivisionError: division by zero');
    expect(text(failed)).not.toContain('python-driver');
    expect(text(await hand.run({ code: 'def broken(:' }, context().ctx))).toContain('SyntaxError');
    expect(text(await hand.run({ code: 'exit(3)' }, context().ctx))).toContain('SystemExit: 3');
    expect(await hand.run({ code: 'kept' }, context().ctx)).toEqual({ ok: true, text: "'yes'" });
  });

  it('output streams live, Chinese included; input() gets end of file, not the next request', async () => {
    const { hand } = setup();
    const { ctx, live } = context();
    const both = await hand.run({ code: 'print("你好，世界")\nimport sys\nprint("警告", file=sys.stderr)' }, ctx);
    // Two pipes: on a busy computer the end of the first line may be read after what the other one brought.
    expect({ ...both, text: text(both).replaceAll('\n', '') }).toEqual({ ok: true, text: '你好，世界警告' });
    expect(live.join('')).toContain('你好，世界');
    expect(text(await hand.run({ code: 'input()' }, context().ctx))).toContain('EOFError');
    expect(await hand.run({ code: '1 + 1' }, context().ctx)).toEqual({ ok: true, text: '2' });
  });

  it('long output is kept whole in the session\'s files', async () => {
    const { hand } = setup();
    const result = await hand.run({ code: 'print("S" + "x" * 50000 + "E")' }, context().ctx);
    expect(result.file).toMatch(/^files\/[0-9a-f]{64}\.txt$/);
    expect(text(result)).toMatch(/^S/);
    expect(text(result)).toMatch(/E$/);
    expect(text(result)).toContain('characters in between; the whole output is in');
  });

  it('past its time it is interrupted, and the session and its variables are kept', async () => {
    const { hand } = setup();
    await hand.run({ code: 'before = 7' }, context().ctx);
    const began = Date.now();
    const result = await hand.run({ code: 'import time\nprint("waiting")\ntime.sleep(30)', timeout: 1 }, context().ctx);
    expect(Date.now() - began).toBeLessThan(5000);
    expect(result.ok).toBe(false);
    expect(text(result)).toMatch(/^waiting\nTraceback/);
    expect(text(result)).toContain('KeyboardInterrupt');
    expect(text(result)).toMatch(/\(interrupted after 1 s: it ran past its time; the session and its variables are kept\)$/);
    expect(await hand.run({ code: 'before' }, context().ctx)).toEqual({ ok: true, text: '7' });
  });

  it('a stop interrupts it the same way', async () => {
    const { hand } = setup();
    // It is there already: one stopped while it still starts has no session to keep.
    await hand.run({ code: '1' }, context().ctx);
    const stop = new AbortController();
    setTimeout(() => stop.abort(), 500);
    const result = await hand.run({ code: 'import time\ntime.sleep(30)' }, context(stop.signal).ctx);
    expect(text(result)).toMatch(/\(stopped; the session and its variables are kept\)$/);
  });

  it.each(['this system’s own way', 'win32'] as const)('waiting for a process it started, or with a request right behind it, it is interrupted all the same (%s)', async (way) => {
    const { hand } = setup({ grace: 3000, ...(way === 'win32' ? { platform: way } : {}) });
    await hand.run({ code: 'import subprocess, sys, time\nbefore = 7' }, context().ctx);
    // The second one does not heed an interrupt, as many programs do not; its output is waited for too.
    const heedless = 'import signal, time; signal.signal(signal.SIGINT, signal.SIG_IGN); time.sleep(30)';
    for (const code of ['subprocess.run([sys.executable, "-c", "import time; time.sleep(30)"])', `subprocess.run([sys.executable, "-c", "${heedless}"], capture_output=True)`, 'while True: pass', 'time.sleep(30)']) {
      const result = await hand.run({ code, timeout: 1 }, context().ctx);
      expect(text(result)).toContain('KeyboardInterrupt');
      expect(text(result)).toMatch(/\(interrupted after 1 s: it ran past its time; the session and its variables are kept\)$/);
      expect(await hand.run({ code: 'before' }, context().ctx)).toEqual({ ok: true, text: '7' });
    }
    // Stopped at any moment, begun or not: the next one is answered.
    for (const after of [...Array.from({ length: 12 }, () => 0), 1, 1, 1, 2, 2, 5, 10, 20]) {
      const stop = new AbortController();
      setTimeout(() => stop.abort(), after);
      expect(text(await hand.run({ code: 'time.sleep(5)' }, context(stop.signal).ctx))).toMatch(/\(stopped; the session and its variables are kept\)$|^Not run: stopped\.$/);
      expect(await hand.run({ code: 'before' }, context().ctx)).toEqual({ ok: true, text: '7' });
    }
    expect(hand.close()).toBeUndefined();
  }, atLeast(30_000));

  it.skipIf(process.platform === 'win32').each(['this system’s own way', 'win32'] as const)('an interrupt that came just as the code began to wait, so that nothing woke it, still stops it (%s)', async (way) => {
    const { hand } = setup({ grace: 2000, ...(way === 'win32' ? { platform: way } : {}) });
    await hand.run({ code: 'import signal, threading, time\nbefore = 7' }, context().ctx);
    // As it is then: Python has noted the signal, and the wait it is in goes on. Here because another thread is given it.
    const waits = 'threading.Thread(target=time.sleep, args=(20,), daemon=True).start()\nsignal.pthread_sigmask(signal.SIG_BLOCK, {signal.SIGINT})\ntime.sleep(20)';
    const from = Date.now();
    const result = text(await hand.run({ code: waits, timeout: 1 }, context().ctx));
    expect(result).toContain('KeyboardInterrupt');
    expect(result).toMatch(/\(interrupted after 1 s: it ran past its time; the session and its variables are kept\)$/);
    expect(Date.now() - from).toBeLessThan(2500);
    expect(await hand.run({ code: 'before' }, context().ctx)).toEqual({ ok: true, text: '7' });
  });

  it('an interrupt that comes as the error the code ended with is being seen to ends no more than the code', async () => {
    const { hand } = setup();
    await hand.run({ code: 'import os, signal\nbefore = 7' }, context().ctx);
    // The driver asks which process it is once the code is over: just then.
    const result = await hand.run({ code: 'asked = os.getpid\ndef getpid():\n    os.getpid = asked\n    signal.raise_signal(signal.SIGINT)\n    return asked()\nos.getpid = getpid\n1 / 0' }, context().ctx);
    expect(text(result)).toMatch(/ZeroDivisionError: division by zero$/);
    expect(await hand.run({ code: 'before' }, context().ctx)).toEqual({ ok: true, text: '7' });
  });

  it('code that will not stop: the session is ended, said, and the next call starts afresh', async () => {
    const { hand } = setup({ grace: 500 });
    await hand.run({ code: 'lost = 1' }, context().ctx);
    const stuck = await hand.run({ code: 'import signal, time\nsignal.signal(signal.SIGINT, signal.SIG_IGN)\ntime.sleep(30)', timeout: 1 }, context().ctx);
    expect(text(stuck)).toContain('(interrupted after 1 s: it ran past its time)');
    expect(text(stuck)).toContain('(it did not stop when interrupted, so Python was ended; its variables are gone, and the next call starts a new session)');
    const after = await hand.run({ code: 'lost' }, context().ctx);
    expect(text(after)).toContain("NameError: name 'lost' is not defined");
  });

  it('Python that ends between calls is said once, with the next result', async () => {
    const { hand } = setup();
    await hand.run({ code: 'import os, threading\nthreading.Timer(0.2, lambda: os._exit(5)).start()' }, context().ctx);
    await new Promise((wait) => setTimeout(wait, 1200));
    const next = await hand.run({ code: '"again"' }, context().ctx);
    expect(next).toEqual({ ok: true, text: "'again'\n(Python ended (exit code 5) after the last call; this is a new session, and earlier variables are gone)" });
    expect(await hand.run({ code: '"once"' }, context().ctx)).toEqual({ ok: true, text: "'once'" });
  });

  it('Python that ends in the middle of a request: what it printed, and that its variables are gone', async () => {
    const { hand } = setup();
    const ended = await hand.run({ code: 'import os, sys\nsys.stdout.write("partial")\nsys.stdout.flush()\nos._exit(4)' }, context().ctx);
    expect(ended).toEqual({ ok: false, text: 'partial\n(Python ended (exit code 4); its variables are gone, and the next call starts a new session)' });
    expect(await hand.run({ code: '"fresh"' }, context().ctx)).toEqual({ ok: true, text: "'fresh'" });
  });

  it('stopped while the person is being asked: not run, no decision recorded', async () => {
    const stop = new AbortController();
    const root = real(mkdtempSync(join(tmpdir(), 'sccode-python-')));
    made.push(root);
    const lock = lockOf({
      places: placesFor({ project: root, home: join(root, 'home') }),
      confinement: { kind: 'none', working: false, why: 'test', wrap: (argv) => [...argv] },
      mode: () => 'ask',
      ask: async () => {
        stop.abort();
        return undefined;
      },
    });
    const hand = pythonHand({ lock, project: root, files: join(root, 'files'), env: process.env });
    hands.push(hand);
    const { ctx, gates } = context(stop.signal);
    expect(await hand.run({ code: 'import subprocess\nsubprocess.run("git push", shell=True)' }, ctx)).toEqual({ ok: false, text: 'Not run: stopped.' });
    expect(gates).toEqual([]);
  });

  it('runs under the table the lock gives; a new table starts it again, and says so', async () => {
    let mode: Mode = 'ask';
    const { hand, tables, places } = setup({ mode: () => mode });
    await hand.run({ code: 'v = 1' }, context().ctx);
    expect(tables).toEqual([places]);
    mode = 'read-only';
    const again = await hand.run({ code: '"read-only now"' }, context().ctx);
    expect(text(again)).toBe("'read-only now'\n(Python started again under the lock's new table; earlier variables are gone)");
    expect(tables).toEqual([places, readOnly(places)]);
    // Ending the old one on purpose is not news afterwards.
    await new Promise((wait) => setTimeout(wait, 300));
    expect(await hand.run({ code: '"next"' }, context().ctx)).toEqual({ ok: true, text: "'next'" });
  });

  it('modules in the project import; figures left open come back as pictures', async () => {
    const { hand, project, files } = setup();
    // A stand-in for matplotlib's pyplot, with the four calls the session makes: enough to follow the whole path.
    mkdirSync(join(project, 'matplotlib'));
    writeFileSync(join(project, 'matplotlib', '__init__.py'), '');
    writeFileSync(
      join(project, 'matplotlib', 'pyplot.py'),
      [
        'PNG = bytes([0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A])',
        'open_figures = []',
        'class Figure:',
        '    def __init__(self, number): self.number = number',
        '    def savefig(self, path, **options): open(path, "wb").write(PNG + bytes([self.number]))',
        'def figure(number=None):',
        '    if number is None:',
        '        number = len(open_figures) + 1',
        '        open_figures.append(number)',
        '    return Figure(number)',
        'def get_fignums(): return list(open_figures)',
        'def close(which): open_figures.clear()',
        '',
      ].join('\n'),
    );
    const drawn = await hand.run({ code: 'import matplotlib.pyplot as plt\nplt.figure(); plt.figure()\nprint("drawn")' }, context().ctx);
    const png = (n: number): Buffer => Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, n]);
    expect(drawn).toEqual({
      ok: true,
      parts: [
        { type: 'text', text: 'drawn' },
        { type: 'image', path: `files/${hashOf(png(1))}.png`, mime: 'image/png' },
        { type: 'image', path: `files/${hashOf(png(2))}.png`, mime: 'image/png' },
      ],
    });
    expect(readFileSync(join(files, `${hashOf(png(2))}.png`)).equals(png(2))).toBe(true);
    // Closed once shown: the next call brings no pictures.
    expect(await hand.run({ code: '"no figures"' }, context().ctx)).toEqual({ ok: true, text: "'no figures'" });
  });

  it('a status line the code forges cannot make the host take or delete files outside the figures folder', async () => {
    const { hand, project, files } = setup();
    const outside = join(project, '..', 'outside.txt');
    writeFileSync(outside, 'not a figure');
    const keys = join(project, '..', 'home', 'keys.json');
    mkdirSync(join(project, '..', 'home'), { recursive: true });
    writeFileSync(keys, '{"main":"sk-secret"}');
    // The token can always be found from inside (here: the driver's own frame), so the host must not trust the line.
    const code = [
      'import sys, json',
      'f = sys._getframe()',
      'while f.f_back is not None: f = f.f_back',
      'token = f.f_globals["TOKEN"]',
      'sys.__stderr__.write(token + "\\n")',
      'sys.__stderr__.flush()',
      `sys.__stdout__.write(token + json.dumps({"ok": True, "figures": [${JSON.stringify(outside)}, ${JSON.stringify(keys)}]}) + "\\n")`,
      'sys.__stdout__.flush()',
    ].join('\n');
    const result = await hand.run({ code }, context().ctx);
    expect(result.parts?.some((part) => part.type === 'image') ?? false).toBe(false);
    expect(readFileSync(outside, 'utf8')).toBe('not a figure');
    expect(readFileSync(keys, 'utf8')).toBe('{"main":"sk-secret"}');
    expect(text(result)).toContain('a figure could not be kept');
    expect((existsSync(files) ? readdirSync(files) : []).filter((name) => name.endsWith('.png'))).toEqual([]);
  });

  it('the session is its own __main__: what it defines pickles, worker processes start cleanly, the driver stays out of sight', async () => {
    const { hand } = setup();
    const code = [
      'import pickle, __main__, multiprocessing',
      'class Point:',
      '    def __init__(self, x): self.x = x',
      'same = pickle.loads(pickle.dumps(Point(3))).x',
      'with multiprocessing.get_context("spawn").Pool(2) as pool:',
      '    sums = pool.map(abs, [-1, -2, 3])',
      '(same, sums, hasattr(__main__, "main"), "sccode-end" in repr(vars(__main__)))',
    ].join('\n');
    expect(await hand.run({ code, timeout: 30 }, context().ctx)).toEqual({ ok: true, text: '(3, [1, 2, 3], False, False)' });
  });

  it.skipIf(process.platform === 'win32')('a process the code forks ends where the code does: it never answers for the session, nor takes its next request', async () => {
    const { hand } = setup();
    const run = (code: string): Promise<HandResult> => hand.run({ code, timeout: 5 }, context().ctx);
    for (const [child, ended] of [['sys.exit(7)', 7], ['pass', 0], ['sys.exit()', 0]] as const) {
      expect(await run(`import os, sys\npid = os.fork()\nif pid == 0:\n    ${child}\nelse:\n    print("ended with", os.waitpid(pid, 0)[1] >> 8)`)).toEqual({ ok: true, text: `ended with ${String(ended)}` });
    }
    const failed = await run('pid = os.fork()\nif pid == 0:\n    1 / 0\nprint("ended with", os.waitpid(pid, 0)[1] >> 8)');
    expect(text(failed)).toMatch(/ZeroDivisionError: division by zero\nended with 1$/);
    for (const n of [1, 2, 3]) expect(await run(String(n))).toEqual({ ok: true, text: String(n) });
  });

  it('closed while a call runs: the call still comes back, and says so', async () => {
    const { hand } = setup();
    setTimeout(() => hand.close(), 400);
    const result = await hand.run({ code: 'import time\ntime.sleep(30)' }, context().ctx);
    expect(result.ok).toBe(false);
    expect(text(result)).toMatch(/\(Python ended \((?:by SIGKILL|exit code 1)\); its variables are gone, and the next call starts a new session\)$/);
  });

  it('closed with a reason while a call runs: Python ends at once, and the call says why', async () => {
    const { hand } = setup();
    setTimeout(() => hand.close('the person set read-only'), 400);
    const result = await hand.run({ code: 'import time\ntime.sleep(30)' }, context().ctx);
    expect(result.ok).toBe(false);
    expect(text(result)).toMatch(/\(stopped: the person set read-only; Python was ended, its variables are gone, and the next call starts a new session\)$/);
  });

  it('refused by the lock: not run, and the refusal recorded', async () => {
    const { hand } = setup({ answer: false });
    const { ctx, gates } = context();
    const result = await hand.run({ code: 'import subprocess\nsubprocess.run("git push", shell=True)' }, ctx);
    expect(result.ok).toBe(false);
    expect(text(result)).toMatch(/^Not run\. The person said no: reaches beyond this computer/);
    expect(gates).toMatchObject([{ allow: false, by: 'person' }]);
  });

  it('no Python: says so plainly', async () => {
    const { hand } = setup({ python: '/does/not/exist/python3' });
    expect(text(await hand.run({ code: '1' }, context().ctx))).toMatch(/^\(Python could not start: spawn \/does\/not\/exist\/python3 ENOENT\)$/);
  });
});
