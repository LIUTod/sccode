import { spawn, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterAll, beforeEach, describe, expect, it } from 'vitest';

import { atLeast } from '../../../../../../limits.ts';
import { runnable, swapCommand } from './install.ts';
import { makeKeys, signed, type Channel, type Manifest } from './manifest.ts';
import { Updater, type UpdaterSetup, type UpdateState } from './updater.ts';

const root = mkdtempSync(join(tmpdir(), 'sccode-updater-'));
const { publicKey, privateKey } = makeKeys();
const until = async (what: () => boolean, ms = 15_000): Promise<void> => {
  for (const end = Date.now() + ms; !what(); ) {
    if (Date.now() > end) throw new Error('it did not come to that');
    await new Promise((done) => setTimeout(done, 10));
  }
};

/** The releases, as a file server holds them: by path. What is missing is 404. */
const files = new Map<string, string | Buffer>();
const asked: string[] = [];
let down = false;
const base = 'https://releases.test';
/** Asked as a file server is, without one: how a file comes over the network is `fetching.test.ts`. */
const web = (async (url: string) => {
  const path = url.slice(base.length);
  asked.push(path);
  if (down) throw new TypeError('fetch failed');
  const file = files.get(path);
  return file === undefined ? new Response('no', { status: 404 }) : new Response(typeof file === 'string' ? file : new Uint8Array(file));
}) as unknown as UpdaterSetup['fetch'];
afterAll(() => {
  rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
});

let folder = '';
let clock = Date.parse('2026-12-23T10:00:00Z');
let made = 0;
beforeEach(() => {
  files.clear();
  asked.length = 0;
  down = false;
  clock = Date.parse('2026-12-23T10:00:00Z');
  folder = join(root, String((made += 1)));
});

const release = (version: string, content = `the app ${version}`, channel: Channel = 'stable', key = privateKey): Manifest => {
  const manifest: Manifest = { version, channel, date: '2026-12-23', notes: { zh: `${version} 的说明`, en: `Notes of ${version}` }, files: { 'linux-x64': { name: `sccode-${version}.AppImage`, size: Buffer.byteLength(content), sha256: createHash('sha256').update(content).digest('hex') } } };
  files.set(`/${channel}/latest.json`, signed(manifest, key));
  files.set(`/v${version}/sccode-${version}.AppImage`, content);
  return manifest;
};
const app = (current: string, more: Partial<UpdaterSetup> = {}): { readonly updater: Updater; readonly told: UpdateState[]; readonly installed: string[] } => {
  const told: UpdateState[] = [];
  const installed: string[] = [];
  const updater = new Updater({
    current,
    slot: 'linux-x64',
    place: { how: 'image', app: join(folder, 'sccode.AppImage') },
    key: publicKey,
    folder,
    address: { manifest: (channel) => `${base}/${channel}/latest.json`, file: (version, name) => `${base}/v${version}/${name}` },
    fetch: web,
    previews: true,
    now: () => new Date(clock),
    tell: (state) => told.push(state),
    prepare: async (file) => file,
    install: (_ready, version) => void installed.push(version),
    settled: async () => true,
    ...more,
  });
  return { updater, told, installed };
};
/** Fetched by an app before this one, and kept. */
const fetched = (version: string): void => {
  const file = join(folder, 'files', version, `sccode-${version}.AppImage`);
  mkdirSync(join(folder, 'files', version), { recursive: true });
  writeFileSync(file, `the app ${version}`);
  writeFileSync(join(folder, 'updates.json'), JSON.stringify({ ready: { version, file, notes: { zh: '', en: '' } } }));
};
const phases = (told: readonly UpdateState[]): string[] => told.map((state) => state.phase).filter((phase, at, all) => phase !== all[at - 1]);

describe('updates', () => {
  it('a newer one is found, fetched, kept over a restart, and put in place the next time the app is opened', async () => {
    release('0.2.0');
    const first = app('0.1.0');
    await first.updater.check();
    expect(phases(first.told)).toEqual(['checking', 'found', 'fetching', 'ready']);
    expect(first.updater.now).toMatchObject({ phase: 'ready', version: '0.2.0', notes: { zh: '0.2.0 的说明', en: 'Notes of 0.2.0' }, checkedAt: '2026-12-23T10:00:00.000Z' });
    expect(first.installed).toEqual([]);

    const again = app('0.1.0');
    expect(again.updater.now).toMatchObject({ phase: 'ready', version: '0.2.0' });
    expect(await again.updater.beforeWindow()).toBe(true);
    expect(again.installed).toEqual(['0.2.0']);

    // The new version starts: it is known that it did, and what was fetched is cleared away.
    const next = app('0.2.0');
    expect(next.updater.now.phase).toBe('idle');
    expect(next.updater.started()).toBe(true);
    await until(() => !existsSync(join(folder, 'files')));
    expect(next.updater.started()).toBe(false);
    expect(await app('0.2.0').updater.beforeWindow()).toBe(false);
  });

  it('an older one is never taken, nor the same', async () => {
    for (const version of ['0.1.9', '0.2.0', '0.2.0-preview.4']) {
      release(version);
      const { updater, told } = app('0.2.0');
      await updater.check();
      expect(phases(told)).toEqual(['checking', 'latest']);
    }
    // One fetched for an older app, when the person has put a newer one in place by hand.
    release('0.2.1');
    await app('0.2.0').updater.check();
    expect(app('0.3.0').updater.now.phase).toBe('idle');
  });

  it('a wrong signature, a changed file and a full disk are told apart, and nothing is kept as ready', async () => {
    release('0.2.0', 'the app', 'stable', makeKeys().privateKey);
    const forged = app('0.1.0');
    await forged.updater.check();
    expect(forged.updater.now).toMatchObject({ phase: 'failed', trouble: 'signature' });
    expect(asked).toEqual(['/stable/latest.json']);

    release('0.2.0', 'the app');
    files.set('/v0.2.0/sccode-0.2.0.AppImage', 'the ape');
    const changed = app('0.1.0');
    await changed.updater.check();
    expect(changed.updater.now).toMatchObject({ phase: 'failed', trouble: 'damaged' });

    release('0.2.0', 'the app');
    const full = app('0.1.0', { free: async () => 3 });
    await full.updater.check();
    expect(full.updater.now).toMatchObject({ phase: 'failed', trouble: 'space' });
    expect(app('0.1.0').updater.now.phase).toBe('idle');

    // The person tries again, with room: it goes through.
    const { updater } = app('0.1.0');
    await updater.check();
    expect(updater.now.phase).toBe('ready');
  });

  it('looks by itself once a day, and not at all when that is off', async () => {
    release('0.1.0');
    const { updater } = app('0.1.0');
    updater.daily();
    await until(() => updater.now.phase === 'latest');
    clock += 23 * 3_600_000;
    updater.daily();
    expect(asked.length).toBe(1);
    clock += 2 * 3_600_000;
    updater.daily();
    await until(() => asked.length === 2);

    clock += 48 * 3_600_000;
    const off = app('0.1.0');
    off.updater.set({ auto: false });
    off.updater.daily();
    expect(asked.length).toBe(2);
    // Asked, it looks, and leaves the fetching to the person.
    release('0.2.0');
    await off.updater.check();
    expect(phases(off.told)).toEqual(['idle', 'checking', 'found']);
    await off.updater.download();
    expect(off.updater.now.phase).toBe('ready');
    expect(app('0.1.0').updater.now.auto).toBe(false);
  });

  it('by itself it says nothing of a network that is not there; asked, it does', async () => {
    down = true;
    const { updater, told } = app('0.1.0');
    updater.daily();
    await until(() => asked.length === 1 && updater.now.phase === 'idle');
    expect(phases(told)).toEqual(['checking', 'idle']);
    await updater.check();
    expect(updater.now).toMatchObject({ phase: 'failed', trouble: 'network' });
  });

  it('one that is fetched stays ready when a later look comes to nothing, and says why', async () => {
    release('0.2.0');
    const { updater, installed } = app('0.1.0');
    await updater.check();
    expect(updater.now.phase).toBe('ready');
    down = true;
    await updater.check();
    expect(updater.now).toMatchObject({ phase: 'ready', version: '0.2.0', trouble: 'network' });
    await updater.restart();
    expect(installed).toHaveLength(1);
  });

  it('previews are for who asked for them, who also get a stable one that is newer', async () => {
    release('0.2.0');
    release('0.3.0-preview.1', 'preview', 'preview');
    const stable = app('0.1.0');
    await stable.updater.check();
    expect(stable.updater.now.version).toBe('0.2.0');

    folder = join(root, 'previews');
    const preview = app('0.1.0');
    preview.updater.set({ channel: 'preview' });
    await preview.updater.check();
    expect(preview.updater.now.version).toBe('0.3.0-preview.1');
    release('0.3.0');
    const next = app('0.3.0-preview.1');
    expect(next.updater.now.channel).toBe('preview');
    await next.updater.check();
    expect(next.updater.now.version).toBe('0.3.0');
    // A preview where the stable ones are.
    files.set('/stable/latest.json', files.get('/preview/latest.json')!);
    next.updater.set({ channel: 'stable' });
    const wrong = app('0.1.0');
    await wrong.updater.check();
    expect(wrong.updater.now).toMatchObject({ phase: 'failed', trouble: 'signature' });
  });

  it('with no previews to be had there is one channel; who chose them before is on the stable one again', async () => {
    release('0.2.0');
    mkdirSync(folder, { recursive: true });
    writeFileSync(join(folder, 'updates.json'), JSON.stringify({ channel: 'preview' }));
    const { updater } = app('0.1.0', { previews: false, fetch: async (url, init) => (expect(url).not.toContain('preview'), web(url, init)) });
    expect(updater.now).toMatchObject({ channel: 'stable', previews: false });
    updater.set({ channel: 'preview' });
    await updater.check();
    expect(updater.now).toMatchObject({ channel: 'stable', version: '0.2.0' });
  });

  it('on Windows it waits for what runs, and goes on when that has ended', async () => {
    release('0.2.0');
    let runs = true;
    const { updater, installed } = app('0.1.0', { place: { how: 'installer' }, settled: async () => !runs });
    await updater.check();
    await updater.restart();
    expect([updater.now.phase, installed]).toEqual(['waiting', []]);
    await updater.settledNow();
    expect(installed).toEqual([]);
    updater.wait();
    expect(updater.now.phase).toBe('ready');
    await updater.restart();
    runs = false;
    await updater.settledNow();
    expect(installed).toEqual(['0.2.0']);
    // Opened again while something runs: the window comes first.
    runs = true;
    rmSync(join(folder, 'updates.json'));
  });

  it('not now: it is not shown for a day and not put in place by itself, until the person says so', async () => {
    fetched('0.2.0');
    const first = app('0.1.0');
    expect(first.updater.now).toMatchObject({ phase: 'ready', remind: true, held: false, quiet: false });
    first.updater.later();
    expect(first.told.at(-1)).toMatchObject({ phase: 'ready', version: '0.2.0', held: true, quiet: true });
    // Opened again: the app opens as it is.
    const again = app('0.1.0');
    expect(await again.updater.beforeWindow()).toBe(false);
    clock += 23 * 3_600_000;
    again.updater.daily();
    expect(again.updater.now.quiet).toBe(true);
    // A day later it is shown again, and still waits for a word.
    clock += 2 * 3_600_000;
    again.updater.daily();
    expect(again.told.at(-1)).toMatchObject({ version: '0.2.0', held: true, quiet: false });
    const later = app('0.1.0');
    expect(later.updater.now).toMatchObject({ phase: 'ready', held: true, quiet: false });
    expect([await later.updater.beforeWindow(), later.installed]).toEqual([false, []]);
    await later.updater.install();
    expect(later.installed).toEqual(['0.2.0']);
  });

  it('of one put off a newer one is still looked for, and shown at once', async () => {
    release('0.2.0');
    const { updater } = app('0.1.0');
    await updater.check();
    updater.later();
    release('0.3.0');
    clock += 25 * 3_600_000;
    updater.daily();
    await until(() => updater.now.phase === 'ready' && updater.now.version === '0.3.0');
    expect(updater.now).toMatchObject({ held: false, quiet: false });
    // Nobody said anything of this one: it comes the next time the app is opened.
    expect(await app('0.1.0').updater.beforeWindow()).toBe(true);
  });

  it('no more reminders: none is shown nor put in place by itself, until they are on again', async () => {
    release('0.2.0');
    const first = app('0.1.0');
    await first.updater.check();
    expect(first.updater.set({ remind: false })).toBe(true);
    expect(first.updater.now).toMatchObject({ phase: 'ready', remind: false, held: true, quiet: true });
    release('0.3.0');
    const next = app('0.1.0');
    expect(await next.updater.beforeWindow()).toBe(false);
    clock += 25 * 3_600_000;
    next.updater.daily();
    await until(() => next.updater.now.phase === 'ready' && next.updater.now.version === '0.3.0');
    expect(next.updater.now).toMatchObject({ remind: false, held: true, quiet: true });
    // Another setting changed leaves this one as it is.
    next.updater.set({ auto: false });
    expect(next.updater.now.remind).toBe(false);
    next.updater.later();
    next.updater.set({ remind: true });
    expect(next.updater.now).toMatchObject({ remind: true, held: false, quiet: false });
    expect(await app('0.1.0').updater.beforeWindow()).toBe(true);
  });

  it('now, of one that is only found: it is fetched, then put in place; one that cannot be fetched says so', async () => {
    release('0.2.0');
    const { updater, told, installed } = app('0.1.0');
    updater.set({ auto: false });
    await updater.check();
    down = true;
    await updater.install();
    expect([updater.now.phase, updater.now.trouble, installed]).toEqual(['failed', 'network', []]);
    down = false;
    told.length = 0;
    await updater.install();
    expect(phases(told)).toEqual(['checking', 'found', 'fetching', 'ready']);
    expect(installed).toEqual(['0.2.0']);
  });

  it('now, on Windows, waits for what runs; not now after all, it waits for a word again', async () => {
    fetched('0.2.0');
    const { updater, installed } = app('0.1.0', { place: { how: 'installer' }, settled: async () => false });
    updater.later();
    await updater.install();
    expect([updater.now.phase, installed]).toEqual(['waiting', []]);
    updater.wait();
    expect(updater.now).toMatchObject({ phase: 'ready', held: true });
  });

  it('put off while it was being asked whether anything still runs: it is not put in place', async () => {
    fetched('0.2.0');
    let runs = true;
    const { updater, installed } = app('0.1.0', { place: { how: 'installer' }, settled: async () => !runs });
    await updater.restart();
    runs = false;
    const asking = updater.settledNow();
    updater.wait();
    await asking;
    expect([updater.now.phase, installed]).toEqual(['ready', []]);
  });

  it('is put in place once, however often that is asked for before this app is gone', async () => {
    fetched('0.2.0');
    const twice = app('0.1.0');
    await Promise.all([twice.updater.restart(), twice.updater.restart()]);
    await twice.updater.restart();
    expect(twice.installed).toEqual(['0.2.0']);

    folder = join(root, 'waited for');
    fetched('0.2.0');
    let runs = true;
    const waited = app('0.1.0', { place: { how: 'installer' }, settled: async () => !runs });
    await waited.updater.restart();
    runs = false;
    // Told each time something ends.
    await Promise.all([waited.updater.settledNow(), waited.updater.settledNow()]);
    await waited.updater.settledNow();
    expect(waited.installed).toEqual(['0.2.0']);
  });

  it('one that was cleared away from the disk is not put in place: the app opens as it is, and it is not kept', async () => {
    fetched('0.2.0');
    rmSync(join(folder, 'files'), { recursive: true });
    const { updater, installed } = app('0.1.0');
    expect(await updater.beforeWindow()).toBe(false);
    expect(installed).toEqual([]);
    expect(updater.now).toMatchObject({ phase: 'failed', trouble: 'damaged' });
    expect(app('0.1.0').updater.now.phase).toBe('idle');
  });

  it('where the app cannot replace itself, the version is told and nothing is fetched', async () => {
    release('0.2.0');
    const { updater } = app('0.1.0', { place: { how: 'page' } });
    await updater.check();
    expect(updater.now).toMatchObject({ phase: 'found', version: '0.2.0', byHand: true });
    expect(asked).toEqual(['/stable/latest.json']);
    // A release without this computer's file.
    const other = app('0.1.0', { slot: 'linux-arm64' });
    await other.updater.check();
    expect(other.updater.now).toMatchObject({ phase: 'found', byHand: true });
  });

  it.runIf(process.platform !== 'win32')('from a file server to the first start of the new version; one that does not start leaves the old one, and is not taken again', async () => {
    const image = join(folder, 'sccode.AppImage');
    const mark = join(folder, 'started');
    const ran = join(folder, 'ran');
    const program = (version: string, starts: boolean): string => `#!/bin/sh\necho ${version} >> '${ran}'\n${starts ? `: > '${mark}'\n` : 'exit 1\n'}`;
    mkdirSync(folder, { recursive: true });
    writeFileSync(image, program('0.1.0', true));
    chmodSync(image, 0o755);
    const lines = (): string[] => (existsSync(ran) ? readFileSync(ran, 'utf8').trim().split('\n') : []);
    const pid = spawnSync('/bin/sh', ['-c', 'exit 0']).pid;
    const real: Partial<UpdaterSetup> = {
      prepare: (file) => runnable(file),
      install: (fresh) => {
        const { command, args } = swapCommand({ pid, place: { how: 'image', app: image }, fresh, mark, patience: 30 });
        spawn(command, args, { detached: true, stdio: 'ignore' }).unref();
      },
    };
    release('0.2.0', program('0.2.0', true));
    const { updater } = app('0.1.0', real);
    await updater.check();
    await updater.restart();
    await until(() => lines().length === 1 && !existsSync(join(folder, '.sccode.AppImage.old')) && !existsSync(mark));
    expect(lines()).toEqual(['0.2.0']);
    const second = app('0.2.0', real);
    expect(second.updater.started()).toBe(true);

    release('0.3.0', program('0.3.0', false));
    await second.updater.check();
    expect(second.updater.now.phase).toBe('ready');
    await second.updater.restart();
    await until(() => lines().length === 3);
    expect(lines()).toEqual(['0.2.0', '0.3.0', '0.2.0']);
    const back = app('0.2.0', real);
    expect(back.updater.now).toMatchObject({ phase: 'failed', trouble: 'install', version: '0.3.0' });
    back.updater.started();
    // It clears the downloads away while it runs; the next one is opened after it, and fetches into the same folder.
    await until(() => !existsSync(join(folder, 'files')));
    clock += 48 * 3_600_000;
    const later = app('0.2.0', real);
    later.updater.daily();
    await until(() => later.updater.now.phase === 'latest');
    // The person asks for it all the same.
    await later.updater.check();
    expect([later.updater.now.phase, later.updater.now.trouble, later.updater.now.version]).toEqual(['ready', undefined, '0.3.0']);
  }, atLeast(40_000));
});
