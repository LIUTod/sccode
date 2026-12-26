/**
 * Updates, from looking for one to the first start of the new version. What it is told and what it may do
 * come with the setup, so the whole of it is tested with a file server and pretended apps.
 *
 * It looks once a day, when the app starts or its window comes to the front (no clock runs for it), and when asked.
 * A new version is fetched in the background if the person left that on, and is only taken when it is newer than this
 * one and its signature, size and SHA-256 hold. It is installed when the person says so, or the next time the app is
 * opened — then before the window, by the version known to work. One the person put off, and any while they want no
 * reminders, is installed only when they say so.
 */

import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { rm } from 'node:fs/promises';
import { join } from 'node:path';

import { renameOver } from '@sccode/session/over';

import { fetchFile, type Fetch } from './fetching.ts';
import type { Place } from './install.ts';
import { newer, readManifest, UpdateTrouble, type Channel, type Manifest, type Trouble } from './manifest.ts';

export interface UpdateState {
  readonly current: string;
  /** Fetched in the background when found, and looked for once a day. */
  readonly auto: boolean;
  readonly channel: Channel;
  /** There are previews to choose. */
  readonly previews: boolean;
  /** When it last looked and got an answer (ISO). */
  readonly checkedAt?: string;
  readonly phase: 'idle' | 'checking' | 'latest' | 'found' | 'fetching' | 'ready' | 'waiting' | 'failed';
  /** The version found, and its notes. */
  readonly version?: string;
  readonly notes?: Manifest['notes'];
  /** How far the fetching is (bytes). */
  readonly got?: number;
  readonly size?: number;
  readonly trouble?: Trouble;
  /** Opened by the person's hand on its page: this place cannot be replaced by the app. */
  readonly byHand: boolean;
  /** A new version is shown beside the window's pages, not only in the settings. */
  readonly remind: boolean;
  /** Put in place only when the person says so: they put this version off, or want no reminders. */
  readonly held: boolean;
  /** Not shown now, for the same reasons; one put off is shown again after a day. */
  readonly quiet: boolean;
}

/** What is kept between starts, in one file beside the downloads. */
interface Kept {
  readonly auto?: boolean;
  readonly channel?: Channel;
  readonly checkedAt?: string;
  readonly ready?: { readonly version: string; readonly file: string; readonly notes: Manifest['notes'] };
  /** Set just before the change; what starts next tells how it went. */
  readonly installing?: { readonly version: string };
  /** Versions that did not start here: not taken again by themselves. */
  readonly bad?: readonly string[];
  readonly remind?: boolean;
  /** The version put off, and when (ISO). */
  readonly later?: { readonly version: string; readonly at: string };
}

export interface UpdaterSetup {
  readonly current: string;
  /** `darwin-arm64`: which of a release's files is this computer's. */
  readonly slot: string;
  readonly place: Place;
  readonly key: string;
  readonly folder: string;
  readonly address: { manifest(channel: Channel): string; file(version: string, name: string): string };
  readonly fetch: Fetch;
  /** Previews are released too; without any, a choice of them made before counts as the stable ones. */
  readonly previews: boolean;
  readonly free?: (folder: string) => Promise<number>;
  readonly now?: () => Date;
  readonly tell: (state: UpdateState) => void;
  /** Makes the fetched file ready to be put in place, and says where that is. */
  prepare(file: string, version: string): Promise<string>;
  /** Changes the old for the new once this process is gone: starts what does it, and quits. */
  install(ready: string, version: string): void;
  /** Whether nothing is under way that installing would cut off (Windows; elsewhere always). */
  settled(): Promise<boolean>;
}

const HOUR_MS = 3_600_000;
const DAY_MS = 24 * HOUR_MS;

export class Updater {
  private readonly setup: UpdaterSetup;
  private kept: Kept;
  private state: UpdateState;
  private busy: Promise<void> | undefined;
  private found: Manifest | undefined;
  /** It is being put in place, and this process leaves for it. */
  private leaving = false;
  /** Old downloads being cleared away: a new one waits for it, or it would go with them. */
  private tidied: Promise<void> = Promise.resolve();

  constructor(setup: UpdaterSetup) {
    this.setup = setup;
    this.kept = this.read();
    const { installing, ready, bad = [] } = this.kept;
    this.state = { current: setup.current, auto: this.kept.auto !== false, channel: setup.previews && this.kept.channel === 'preview' ? 'preview' : 'stable', previews: setup.previews, phase: 'idle', byHand: setup.place.how === 'page', remind: true, held: false, quiet: false, ...(this.kept.checkedAt === undefined ? {} : { checkedAt: this.kept.checkedAt }) };
    if (installing !== undefined && installing.version !== setup.current) {
      // It was to be the new version that starts here, and it is not: the old one was brought back.
      this.keep({ installing: undefined, ready: undefined, bad: [...new Set([...bad, installing.version])] });
      this.state = { ...this.state, phase: 'failed', trouble: 'install', version: installing.version };
    } else if (ready !== undefined && newer(ready.version, setup.current)) {
      this.state = { ...this.state, phase: 'ready', version: ready.version, notes: ready.notes };
    } else if (ready !== undefined && installing === undefined) this.keep({ ready: undefined });
    this.state = { ...this.state, ...this.said(this.state.version) };
  }

  get now(): UpdateState {
    return this.state;
  }

  /** This is the first start of the version that was being installed. */
  get first(): boolean {
    return this.kept.installing?.version === this.setup.current;
  }

  /** This version was the one being installed, and it started: said once its window is drawn. */
  started(): boolean {
    const mine = this.first;
    if (mine) this.keep({ installing: undefined, ready: undefined, later: undefined });
    // Downloads of a version that is in place, or that did not work.
    if (this.kept.ready === undefined) this.tidied = rm(join(this.setup.folder, 'files'), { recursive: true, force: true }).catch(() => undefined);
    return mine;
  }

  /** Once a day, when there is a moment for it: at the start, when the window comes to the front. */
  daily(): void {
    // The day one was put off for may be over.
    if (this.said(this.state.version).quiet !== this.state.quiet) this.tell({});
    // One that is fetched comes with the next start, and a newer one after it; one held back may never: a newer one is looked for.
    if (!this.state.auto || this.busy !== undefined || (this.state.phase === 'ready' && !this.state.held) || this.state.phase === 'waiting') return;
    // One that did not start here is told until the person has seen to it.
    if (this.state.trouble === 'install') return;
    const last = Date.parse(this.kept.checkedAt ?? '');
    const age = this.time().getTime() - last;
    if (age >= 0 && age < DAY_MS) return;
    void this.look(false);
  }

  /** The person asks. */
  check(): Promise<void> {
    return this.look(true);
  }

  /** False: it could not be written, and holds until the app closes. */
  set(change: { readonly auto?: boolean; readonly channel?: Channel; readonly remind?: boolean }): boolean {
    const channel = this.setup.previews ? (change.channel ?? this.state.channel) : 'stable';
    // Reminders wanted again begin with the version there is.
    const kept = this.keep({ ...(change.auto === undefined ? {} : { auto: change.auto }), ...(change.remind === undefined ? {} : { remind: change.remind }), ...(change.remind === true ? { later: undefined } : {}), channel });
    const other = channel !== this.state.channel;
    this.tell({ ...(change.auto === undefined ? {} : { auto: change.auto }), channel, ...(other && ['latest', 'found', 'failed'].includes(this.state.phase) ? { phase: 'idle' as const, version: undefined, notes: undefined, trouble: undefined } : {}) });
    return kept;
  }

  /** Fetches the version that was found. */
  download(): Promise<void> {
    const found = this.found;
    if (found === undefined) return Promise.resolve();
    return this.once(() => this.take(found));
  }

  /** The person says now, of one that is found or fetched: it is fetched where it is not, then put in place. After a fault it is looked for again. */
  async install(): Promise<void> {
    if (this.state.phase === 'failed') await this.look(true);
    if (this.state.phase === 'found') await this.download();
    await this.restart();
  }

  /** The person says not now: it is not shown for a day, and stays until they say so. False: as with `set`. */
  later(): boolean {
    const { version } = this.state;
    if (version === undefined) return true;
    const kept = this.keep({ later: { version, at: this.time().toISOString() } });
    this.tell({});
    return kept;
  }

  /** At once, or when what runs has ended (Windows). */
  async restart(): Promise<void> {
    if (this.state.phase !== 'ready' && this.state.phase !== 'waiting') return;
    if (await this.setup.settled()) this.change();
    else this.tell({ phase: 'waiting' });
  }

  /** What ran has ended: the person had said now. */
  async settledNow(): Promise<void> {
    if (this.state.phase !== 'waiting' || !(await this.setup.settled())) return;
    // Put off while that was asked: it stays ready.
    if (this.now.phase === 'waiting') this.change();
  }

  /** Not now after all. */
  wait(): void {
    if (this.state.phase === 'waiting') this.tell({ phase: 'ready' });
  }

  /** Opened again with a new version waiting: it is put in place before there is a window. Whether it will be. */
  async beforeWindow(): Promise<boolean> {
    if (this.state.phase !== 'ready' || this.state.held || !(await this.setup.settled())) return false;
    return this.change();
  }

  private time(): Date {
    return this.setup.now?.() ?? new Date();
  }

  /** What the person said of being told, for a version. */
  private said(version: string | undefined): Pick<UpdateState, 'remind' | 'held' | 'quiet'> {
    const remind = this.kept.remind !== false;
    const later = this.kept.later?.version === version ? this.kept.later : undefined;
    // A clock set back does not make the day longer.
    const age = later === undefined ? DAY_MS : this.time().getTime() - Date.parse(later.at);
    return { remind, held: !remind || later !== undefined, quiet: !remind || (age >= 0 && age < DAY_MS) };
  }

  private change(): boolean {
    const ready = this.kept.ready;
    if (this.leaving || ready === undefined) return this.leaving;
    if (!existsSync(ready.file)) {
      // Cleared away since it was fetched. Nothing leaves for what is not there.
      this.keep({ ready: undefined });
      this.tell({ phase: 'failed', trouble: 'damaged' });
      return false;
    }
    // Before anything is touched: what starts next must be able to tell how it went.
    if (!this.keep({ installing: { version: ready.version } })) {
      this.tell({ phase: 'failed', trouble: 'space' });
      return false;
    }
    try {
      this.leaving = true;
      this.setup.install(ready.file, ready.version);
      return true;
    } catch {
      this.leaving = false;
      this.keep({ installing: undefined, ready: undefined, bad: [...new Set([...(this.kept.bad ?? []), ready.version])] });
      this.tell({ phase: 'failed', trouble: 'install' });
      return false;
    }
  }

  /** One thing at a time: asked again meanwhile, it is the same one. */
  private once(work: () => Promise<void>): Promise<void> {
    this.busy ??= work()
      .catch((error: unknown) => this.tell({ phase: 'failed', trouble: error instanceof UpdateTrouble ? error.trouble : 'network' }))
      .finally(() => (this.busy = undefined));
    return this.busy;
  }

  private look(asked: boolean): Promise<void> {
    return this.once(async () => {
      const before = this.state;
      this.tell({ phase: 'checking', trouble: undefined });
      let best: Manifest | undefined;
      try {
        best = await this.manifest();
      } catch (error) {
        // By itself it says nothing of a network that is not there: it looks again the next time.
        if (!asked && error instanceof UpdateTrouble && error.trouble === 'network') return this.tell({ ...before });
        // Without a network the one that is fetched is as ready as it was. A signature that does not hold is said instead.
        if (before.phase === 'ready' && error instanceof UpdateTrouble && error.trouble === 'network') return this.tell({ ...before, trouble: 'network' });
        throw error;
      }
      const checkedAt = this.time().toISOString();
      this.keep({ checkedAt });
      const { bad = [], ready } = this.kept;
      // Never an older one, whatever a release says; one that did not start here only when the person asks.
      const fits = best !== undefined && newer(best.version, this.setup.current) && (asked || !bad.includes(best.version)) ? best : undefined;
      if (ready !== undefined && (fits === undefined || !newer(fits.version, ready.version))) return this.tell({ checkedAt, phase: 'ready', version: ready.version, notes: ready.notes });
      this.found = fits;
      if (fits === undefined) return this.tell({ checkedAt, phase: 'latest', version: undefined, notes: undefined });
      this.tell({ checkedAt, phase: 'found', version: fits.version, notes: fits.notes });
      if (!this.state.auto || this.setup.place.how === 'page') return;
      try {
        await this.take(fits);
      } catch (error) {
        // Cut off on the way: not a whole day until it goes on.
        if (error instanceof UpdateTrouble && error.trouble === 'network') this.keep({ checkedAt: new Date(this.time().getTime() - DAY_MS + HOUR_MS).toISOString() });
        throw error;
      }
    });
  }

  /** The newest release of the person's channel; someone on previews also gets a stable one that is newer. */
  private async manifest(): Promise<Manifest | undefined> {
    const read = async (channel: Channel): Promise<Manifest | undefined> => {
      let answer: Response;
      let text: string;
      try {
        answer = await this.setup.fetch(this.setup.address.manifest(channel), { headers: { 'Cache-Control': 'no-cache' }, signal: AbortSignal.timeout(20_000) });
        text = await answer.text();
      } catch (error) {
        throw new UpdateTrouble('network', String(error));
      }
      // No release of this kind yet.
      if (answer.status === 404) return undefined;
      if (!answer.ok) throw new UpdateTrouble('network', `latest.json: ${String(answer.status)}`);
      const manifest = readManifest(text, this.setup.key);
      // A preview put where stable ones are looked for is not one.
      if (channel === 'stable' && manifest.channel !== 'stable') throw new UpdateTrouble('signature', 'a preview among the stable releases');
      return manifest;
    };
    const all = await Promise.all(this.state.channel === 'preview' ? [read('stable'), read('preview')] : [read('stable')]);
    return all.reduce((best, one) => (best === undefined || (one !== undefined && newer(one.version, best.version)) ? one : best), undefined);
  }

  private async take(manifest: Manifest): Promise<void> {
    const file = manifest.files[this.setup.slot];
    // This computer's file is not in this release: its page says what is.
    if (file === undefined) return this.tell({ phase: 'found', byHand: true });
    const folder = join(this.setup.folder, 'files', manifest.version);
    this.tell({ phase: 'fetching', trouble: undefined, version: manifest.version, notes: manifest.notes, got: 0, size: file.size });
    await this.tidied;
    let said = 0;
    const fetched = await fetchFile({
      fetch: this.setup.fetch,
      url: this.setup.address.file(manifest.version, file.name),
      file,
      to: join(folder, file.name),
      // A bundle is unpacked beside its zip, about two and a half times as large.
      room: this.setup.place.how === 'bundle' ? file.size * 3 : 0,
      ...(this.setup.free === undefined ? {} : { free: this.setup.free }),
      progress: (got) => {
        // The window draws a hundredth at a time, not each piece that comes.
        if (got !== file.size && got - said < file.size / 100) return;
        said = got;
        this.tell({ got });
      },
    });
    const ready = await this.setup.prepare(fetched, manifest.version);
    if (ready !== fetched) await rm(fetched, { force: true });
    this.keep({ ready: { version: manifest.version, file: ready, notes: manifest.notes }, bad: (this.kept.bad ?? []).filter((one) => one !== manifest.version) });
    this.tell({ phase: 'ready', got: undefined, size: undefined });
  }

  private tell(change: { [K in keyof UpdateState]?: UpdateState[K] | undefined }): void {
    const next: Record<string, unknown> = { ...this.state, ...change };
    for (const [name, value] of Object.entries(next)) if (value === undefined) delete next[name];
    this.state = { ...(next as unknown as UpdateState), ...this.said(next['version'] as string | undefined) };
    this.setup.tell(this.state);
  }

  private get file(): string {
    return join(this.setup.folder, 'updates.json');
  }

  private read(): Kept {
    try {
      const kept = JSON.parse(readFileSync(this.file, 'utf8')) as unknown;
      return typeof kept === 'object' && kept !== null && !Array.isArray(kept) ? (kept as Kept) : {};
    } catch {
      return {};
    }
  }

  /** Whether it could be kept. */
  private keep(change: { [K in keyof Kept]?: Kept[K] | undefined }): boolean {
    this.kept = Object.fromEntries(Object.entries({ ...this.kept, ...change }).filter(([, value]) => value !== undefined)) as Kept;
    const aside = `${this.file}.new`;
    try {
      mkdirSync(this.setup.folder, { recursive: true });
      writeFileSync(aside, JSON.stringify(this.kept, null, 2));
      renameOver(aside, this.file);
      return true;
    } catch {
      rmSync(aside, { force: true });
      return false;
    }
  }
}
