import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

import { afterEach, describe, expect, it, vi } from 'vitest';

import { atLeast } from '../../limits.ts';
import { lockOf } from '../lock/lock.ts';
import { placesFor, real } from '../lock/places.ts';
import { Browsing } from './browsing.ts';
import { chromeFor, complaintOf, endChrome } from './chrome.ts';
import { browserWorks, cleanUp, world } from './testing.ts';

describe('what the browser complains of', () => {
  it('is said in its own words, without where in its code', () => {
    const said = [
      '[1223/201255.740755:WARNING:third_party/crashpad/crashpad/util/process/process_memory_mac.cc:94] mach_vm_read(0x16d34c000, 0x8000): (os/kern) invalid address (1)',
      '[90063:28093079:1223/201255.740948:ERROR:content/browser/gpu/gpu_process_host.cc:1034] GPU process exited unexpectedly: exit_code=6',
      '',
    ];
    expect(complaintOf(said.join('\n'))).toBe('GPU process exited unexpectedly: exit_code=6');
    // Its last word, when it gives up, comes before what led to it.
    expect(complaintOf([...said, "[90063:28093079:1223/201255.740970:FATAL:content/browser/gpu/gpu_data_manager_impl_private.cc:387] GPU process isn't usable. Goodbye.", ''].join('\n'))).toBe("GPU process isn't usable. Goodbye");
  });

  it('its own sandbox that cannot run is the first cause, with what turns it off', () => {
    const said = 'sandbox initialization failed: Operation not permitted\naperitif: Failed to initialize sandbox\n[1:2:1223/201646.687852:ERROR:content/browser/gpu/gpu_process_host.cc:1034] GPU process exited unexpectedly: exit_code=6\n';
    expect(complaintOf(said)).toBe('sandbox initialization failed: Operation not permitted. Where the browser cannot run its own sandbox (a container), SCCODE_BROWSER_NO_SANDBOX=1 turns it off');
    expect(complaintOf('[1:2:1223/1.2:FATAL:content/browser/zygote_host/zygote_host_impl_linux.cc:128] No usable sandbox! If you are running on Ubuntu 23.10+, see the docs.')).toMatch(/^No usable sandbox! If you are running on Ubuntu 23\.10\+, see the docs\. Where the browser/);
  });

  it('is nothing when it only talks', () => {
    expect(complaintOf('')).toBeUndefined();
    expect(complaintOf('DevTools listening on …\n[1:2:1223/1.2:ERROR:ui/display/mac/cv_display_link_mac.mm:221] CVDisplayLinkCreateWithCGDisplay failed. CVReturn: -6670\n')).toBeUndefined();
  });
});

/** A program that answers over the pipe as a browser does, and says what it is told to say (`Test.say`): for what a real one does only now and then. */
const STAND_IN = `#!/usr/bin/env node
const { spawn } = require('node:child_process');
const { writeFileSync, writeSync } = require('node:fs');
const { Socket } = require('node:net');
if (process.argv.includes('--version')) { console.log('Browser 1.2.3'); process.exit(0); }
const say = (message) => writeSync(4, JSON.stringify(message) + '\\0');
writeFileSync(__filename + '.pid', String(process.pid));
// What it leaves behind is there before it goes.
const go = (code) => {
  if (LEAVES === '') process.exit(code);
  spawn(process.execPath, ['-e', LEAVES], { stdio: ['pipe', 'pipe', 'inherit'], env: { ...process.env, PID_FILE: __filename + '.left' } }).stdout.once('data', () => process.exit(code));
};
let held = '';
let pages = 0;
const take = ({ id, method, params }) => {
  if (method === 'Browser.close') return SLOW === 0 ? go(0) : setTimeout(() => { writeFileSync(__filename + '.kept', 'signed in'); go(0); }, SLOW);
  if (method === 'Test.die' || (DIES === 'starting' && method === 'Browser.getVersion')) return go(3);
  if (DIES === 'silent') return;
  if (method === 'Test.say') say(params);
  if (method === 'Target.createTarget') {
    pages += 1;
    if (DIES === 'opening') { say({ id, result: { targetId: 'page' + pages } }); return setTimeout(() => go(3), 50); }
    say({ method: 'Target.attachedToTarget', params: { sessionId: 's' + pages, targetInfo: { targetId: 'page' + pages } } });
    return say({ id, result: { targetId: 'page' + pages } });
  }
  say({ id, result: method === 'Browser.getVersion' ? { product: 'Browser/1.2.3' } : {} });
  if (method === 'Target.closeTarget') say({ method: 'Target.detachedFromTarget', params: { sessionId: params.targetId.replace('page', 's') } });
};
new Socket({ fd: 3 }).setEncoding('utf8').on('data', (text) => {
  held += text;
  for (let end = held.indexOf('\\0'); end !== -1; end = held.indexOf('\\0')) {
    const message = JSON.parse(held.slice(0, end));
    held = held.slice(end + 1);
    take(message);
  }
}).on('end', () => process.exit(0));
`;

const program = (dies = '', leaves = '', slow = 0): string => STAND_IN.replaceAll('DIES', JSON.stringify(dies)).replaceAll('LEAVES', JSON.stringify(leaves)).replaceAll('SLOW', String(slow));
/** Says why once the browser itself has gone. */
const SPEAKS = "process.stdout.write('here'); process.stdin.on('end', () => console.error('[1:2:1223/1.2:FATAL:content/gpu.cc:1] No GPU process is left.')).resume()";
/** Says nothing, and holds what the browser said it to open. */
const HOLDS = "require('node:fs').writeFileSync(process.env.PID_FILE, String(process.pid)); process.stdout.write('here'); setTimeout(() => {}, 30_000)";

describe.skipIf(process.platform === 'win32')('the browser and the pages of a session', () => {
  const made: string[] = [];
  const profiles: string[] = [];
  afterEach(async () => {
    vi.useRealTimers();
    for (const profile of profiles.splice(0)) await endChrome(profile);
    for (const dir of made.splice(0)) rmSync(dir, { recursive: true, force: true, maxRetries: 3 });
  });
  function standIn({ dies = '', leaves = '', slow = 0 }: { readonly dies?: 'starting' | 'opening' | 'silent' | ''; readonly leaves?: string; readonly slow?: number } = {}) {
    const root = real(mkdtempSync(join(tmpdir(), 'sccode-chrome-')));
    made.push(root);
    const [profile, files, project, path] = [join(root, 'home', 'browser'), join(root, 'home', 'files'), join(root, 'project'), join(root, 'browser')];
    for (const dir of [profile, files, project]) mkdirSync(dir, { recursive: true });
    writeFileSync(path, program(dies, leaves, slow), { mode: 0o755 });
    profiles.push(profile);
    const found = { name: 'Browser', path };
    const browsing = new Browsing({ profile, found, env: {}, ...(dies === 'silent' ? { answers: 1500 } : {}) });
    const lock = lockOf({ places: placesFor({ project, home: join(root, 'home') }), confinement: { kind: 'none', working: false, why: 'test', wrap: (argv) => [...argv] }, mode: () => 'ask', ask: async () => true });
    const agent = browsing.agent({ lock, files });
    const chrome = () => chromeFor({ found, profile, env: {} });
    const says = async (method: string, params: unknown): Promise<void> => void (await (await chrome()).cdp.send('Test.say', { method, params }));
    return { root, profile, files, browsing, agent, chrome, says };
  }

  it('a file that is still coming in is brought to its end, though its page is closed and none is open', async () => {
    const { profile, browsing, agent, chrome, says } = standIn();
    const page = await browsing.open(agent);
    const its = await chrome();
    await says('Browser.downloadWillBegin', { frameId: page.target, guid: 'g1', url: 'https://a.example/big.zip', suggestedFilename: 'big.zip' });
    await says('Browser.downloadProgress', { guid: 'g1', state: 'inProgress', receivedBytes: 10, totalBytes: 100 });
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    browsing.close(page.number);
    await says('Browser.downloadProgress', { guid: 'g1', state: 'inProgress', receivedBytes: 20, totalBytes: 100 });
    vi.advanceTimersByTime(40_000);
    expect(its.ending).toBe(false);
    writeFileSync(join(profile, 'sccode-downloads', 'g1'), 'whole');
    await says('Browser.downloadProgress', { guid: 'g1', state: 'completed', receivedBytes: 100, totalBytes: 100 });
    const [told] = await browsing.downloads(agent);
    expect(told).toMatch(/^Downloaded "big\.zip" \(5 bytes\): /);
    expect(readFileSync(told!.split(': ').at(-1)!, 'utf8')).toBe('whole');
    // Then it goes as it does when its last page has closed.
    vi.advanceTimersByTime(40_000);
    expect(its.ending).toBe(true);
  }, atLeast(20_000));

  // On Windows what looks for viruses has a file just written open; here, nothing may be taken from the folder it is in.
  it.skipIf(process.platform === 'win32' || process.getuid?.() === 0)('one that came whole is there, also when it cannot be taken away from where the browser put it', async () => {
    const { profile, browsing, agent, says } = standIn();
    const page = await browsing.open(agent);
    await says('Browser.downloadWillBegin', { frameId: page.target, guid: 'g1', url: 'https://a.example/big.zip', suggestedFilename: 'big.zip' });
    const stage = join(profile, 'sccode-downloads');
    writeFileSync(join(stage, 'g1'), 'whole');
    chmodSync(stage, 0o555);
    await says('Browser.downloadProgress', { guid: 'g1', state: 'completed', receivedBytes: 5, totalBytes: 5 });
    const [told] = await browsing.downloads(agent);
    chmodSync(stage, 0o755);
    expect(told).toMatch(/^Downloaded "big\.zip" \(5 bytes\): /);
    expect(readFileSync(told!.split(': ').at(-1)!, 'utf8')).toBe('whole');
  }, atLeast(20_000));

  it.skipIf(process.platform === 'win32' || process.getuid?.() === 0)('one left from before that cannot be taken away yet keeps the browser from nothing', async () => {
    const { profile, browsing, agent } = standIn();
    const left = join(profile, 'sccode-downloads', 'left');
    mkdirSync(left, { recursive: true });
    writeFileSync(join(left, 'g0'), 'old');
    chmodSync(left, 0o555);
    const opened = await browsing.open(agent).then(() => 'open', (error: Error) => error.message);
    chmodSync(left, 0o755);
    expect(opened).toBe('open');
  }, atLeast(20_000));

  it('and is given up with the session it was for', async () => {
    const { browsing, agent, chrome, says } = standIn();
    const page = await browsing.open(agent);
    const its = await chrome();
    await says('Browser.downloadWillBegin', { frameId: page.target, guid: 'g1', url: 'https://a.example/big.zip', suggestedFilename: 'big.zip' });
    await browsing.end();
    expect(its.ending).toBe(true);
  }, atLeast(20_000));

  it('a download the browser went away in the middle of has failed, and is said once', async () => {
    const { browsing, agent, chrome, says } = standIn();
    const page = await browsing.open(agent);
    await says('Browser.downloadWillBegin', { frameId: page.target, guid: 'g1', url: 'https://a.example/big.zip', suggestedFilename: 'big.zip' });
    (await chrome()).cdp.tell('Test.die');
    await vi.waitFor(() => expect(browsing.size).toBe(0));
    expect(await browsing.downloads(agent, 200)).toEqual(['The download of "big.zip" did not finish.']);
    expect(await browsing.downloads(agent, 200)).toEqual([]);
    expect(browsing.view().downloads).toMatchObject([{ name: 'big.zip', state: 'failed' }]);
  }, atLeast(20_000));

  it('a session closed while its page is on the way leaves no page open', async () => {
    const { browsing, agent, chrome } = standIn();
    const opening = browsing.open(agent).then(() => 'open', () => 'not');
    await browsing.end();
    await opening;
    expect((await chrome()).used).toBe(false);
  }, atLeast(20_000));

  it('a browser that goes while a page is on the way is said, not waited for', async () => {
    const { browsing, agent } = standIn({ dies: 'opening' });
    await expect(Promise.race([browsing.open(agent), new Promise((done) => setTimeout(done, 15_000, 'still waiting'))])).rejects.toThrow('the browser ended (exit code 3)');
  }, atLeast(20_000));

  it.each(['starting', 'opening'] as const)('what it said last is told with that, also when it comes once the browser has gone: %s', async (dies) => {
    const { browsing, agent } = standIn({ dies, leaves: SPEAKS });
    await expect(browsing.open(agent)).rejects.toThrow('the browser ended (exit code 3): No GPU process is left');
  }, atLeast(20_000));

  /** What the browser left behind, ended; whether it was still there. */
  const endLeft = (root: string): boolean => process.kill(Number(readFileSync(join(root, 'browser.left'), 'utf8')), 'SIGKILL');

  it('nothing said, and what it started still holds that open: it is told all the same', async () => {
    const { root, browsing, agent } = standIn({ dies: 'opening', leaves: HOLDS });
    const why = await browsing.open(agent).then(() => 'open', (error: Error) => error.message);
    expect([why, endLeft(root)]).toEqual(['the browser ended (exit code 3)', true]);
  }, atLeast(20_000));

  it('a page asked for before that is told is opened in a new browser, not in the one that has gone', async () => {
    const { root, browsing, agent, chrome } = standIn({ leaves: HOLDS });
    await browsing.open(agent);
    const pid = (): number => Number(readFileSync(join(root, 'browser.pid'), 'utf8'));
    const [first, was] = [await chrome(), pid()];
    first.cdp.tell('Test.die');
    await vi.waitFor(() => expect(() => process.kill(was, 0)).toThrow(), { timeout: 10_000, interval: 5 });
    const page = await browsing.open(agent);
    expect([await chrome() === first, pid() === was, browsing.size]).toEqual([false, false, 1]);
    expect(page.number).toBe(2);
    endLeft(root);
  }, atLeast(20_000));

  it('one ended on purpose is not waited for once it has gone, whatever holds what it said open', async () => {
    const { root, profile, browsing, agent } = standIn({ leaves: HOLDS });
    await browsing.open(agent);
    await endChrome(profile, 'cleared');
    expect([browsing.size, endLeft(root)]).toEqual([0, true]);
  }, atLeast(20_000));

  it('one that takes a while to go has written what it holds, on a computer with much to do too: what its pages were signed in with', async () => {
    const { root, profile, browsing, agent } = standIn({ slow: 4000 });
    await browsing.open(agent);
    await endChrome(profile);
    expect(existsSync(join(root, 'browser.kept'))).toBe(true);
  }, atLeast(20_000));

  it('a browser that does not answer is ended and said, and the next page has a new one', async () => {
    const { root, browsing, agent } = standIn({ dies: 'silent' });
    await expect(Promise.race([browsing.open(agent), new Promise((done) => setTimeout(done, 15_000, 'still waiting'))])).rejects.toThrow('the browser did not answer within 1.5 s and was ended');
    writeFileSync(join(root, 'browser'), program(), { mode: 0o755 });
    expect((await browsing.open(agent)).number).toBe(1);
  }, atLeast(20_000));

  it('the computer\'s clock set back holds nothing up: the page in front, its picture, the person\'s hands', async () => {
    const { browsing, agent } = standIn();
    const [one, two] = [await browsing.open(agent), await browsing.open(agent)];
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date', 'performance'] });
    const frames: number[] = [];
    browsing.on((event) => void (event.kind === 'picture' && frames.push(event.frame)));
    browsing.look('window', { width: 640, height: 450 });
    browsing.works(agent, one);
    browsing.works(agent, two);
    let drawn = 0;
    const draw = (jpeg: string): void => {
      browsing.picture(one, jpeg, () => (drawn += 1));
      browsing.drawn(frames.at(-1)!);
    };
    draw('first');
    vi.advanceTimersByTime(100);
    expect([browsing.front, drawn]).toEqual([1, 1]);

    vi.setSystemTime(Date.now() - 3_600_000);
    draw('second');
    vi.advanceTimersByTime(1000);
    expect(drawn).toBe(2);
    vi.advanceTimersByTime(4000);
    expect(browsing.front).toBe(2);
    vi.advanceTimersByTime(8000);
    expect(browsing.inHand(1)).toBe(one);
    // What is shown with a time has the computer's own.
    browsing.take();
    expect(browsing.view().held?.since).toBe(new Date().toISOString());
    vi.advanceTimersByTime(2000);
    expect(browsing.heldFor()).toBe(2);
  }, atLeast(20_000));

  it('a file is kept under a name every disk takes, its ending with it', async () => {
    const { files, browsing, agent } = standIn();
    const kept = (name: string): string => {
      const its = browsing.file(agent);
      its.write(Buffer.from('x'));
      return its.keep(name).slice(join(files, 'downloads').length + 1);
    };
    expect(kept('報告.pdf')).toBe('報告.pdf');
    for (const name of [`${'年度總結報告'.repeat(30)}.pdf`, `${'a'.repeat(300)}.pdf`, `${'🎈'.repeat(100)}.pdf`]) {
      const [first, second] = [kept(name), kept(name)];
      expect(first).toMatch(/[^\ufffd]\.pdf$/);
      expect(second).toMatch(/ \(2\)\.pdf$/);
      expect(Buffer.byteLength(second)).toBeLessThanOrEqual(255);
      expect(Buffer.from(first).toString()).toBe(first);
    }
  });
});

const works = process.platform === 'darwin' && (await browserWorks());
describe.skipIf(!works)('the browser of this Mac', () => {
  afterEach(cleanUp);
  it('starts without a copy of itself in the temporary folder: with one coming and going, the person\'s own may not open', async () => {
    const place = join(dirname(real(tmpdir())), 'X');
    const copies = (): string[] => (existsSync(place) ? readdirSync(place).flatMap((app) => readdirSync(join(place, app))) : []);
    const before = copies();
    expect((await world().call('open', { url: 'data:text/html,<title>ok</title>' })).ok).toBe(true);
    expect(copies().filter((one) => !before.includes(one))).toEqual([]);
  });
});
