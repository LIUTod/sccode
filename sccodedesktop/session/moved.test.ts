/** A project's folder renamed or moved: what is known of it goes along; another folder by its old name knows nothing. */

import { existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterAll, describe, expect, it, vi } from 'vitest';

/** How far apart two moments must be for the system to tell them apart (ns); undefined: as this one does. */
const clock = vi.hoisted(() => ({ tick: undefined as bigint | undefined }));
vi.mock('node:fs', async (original) => {
  const real = await original<typeof import('node:fs')>();
  const statSync = ((path: string, options?: { readonly bigint?: true }) => {
    const found = real.statSync(path, options as { readonly bigint: true });
    const { tick } = clock;
    if (tick === undefined || options?.bigint !== true) return found;
    return Object.assign(found, { birthtimeNs: found.birthtimeNs - (found.birthtimeNs % tick), ctimeNs: found.ctimeNs - (found.ctimeNs % tick) });
  }) as typeof real.statSync;
  return { ...real, statSync };
});

import type { Fact } from '@sccode/home/format';
import { openHistory, openHome, openSearch, openWriter } from '@sccode/home/store';

import { earlier } from './earlier.ts';
import { formerly } from './foldersknown.ts';
import { knowFolder } from './moved.ts';
import { projectNotesFile } from './prompt.ts';

const made: string[] = [];
afterAll(() => {
  for (const dir of made) rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
});

function world() {
  const root = mkdtempSync(join(tmpdir(), 'sccode-moved-'));
  made.push(root);
  const home = openHome(join(root, '.sccode'), '');
  const folder = (name: string): string => {
    mkdirSync(join(root, name));
    writeFileSync(join(root, name, 'README.md'), name);
    return join(root, name);
  };
  const note = (project: string, text: string): void => {
    mkdirSync(join(home.notes, 'projects'), { recursive: true });
    writeFileSync(projectNotesFile(home, project), `- 2026-12-20 · decision · ${text} · by the person\n`);
  };
  const notes = (project: string): string => (existsSync(projectNotesFile(home, project)) ? readFileSync(projectNotesFile(home, project), 'utf8') : '');
  return { root, home, folder, note, notes };
}

describe('a project’s folder', () => {
  it('renamed: its notes are under the new name, said in the history; its earlier sessions are found', async () => {
    const { root, home, folder, note, notes } = world();
    const history = openHistory(home);
    const shop = folder('shop');
    knowFolder(home, shop, history);
    note(shop, 'Ships on Tuesdays.');
    const at = '2026-12-20T08:00:00.000Z';
    const writer = openWriter(home, 'old', { kind: 'session', at, format: 1, id: 'old', project: shop, app: 'test', parent: null, from: null } as Fact);
    writer.append({ kind: 'turn-start', at, n: 1, after: 0, by: 'person' });
    writer.append({ kind: 'said', at, who: 'person', text: '登录接口偶尔超时，查一下原因' });
    writer.append({ kind: 'turn-end', at, n: 1, reason: 'done' });
    writer.close();

    const store = join(root, 'store');
    renameSync(shop, store);
    knowFolder(home, store, history);
    expect(notes(store)).toContain('Ships on Tuesdays.');
    expect(existsSync(projectNotesFile(home, shop))).toBe(false);
    expect(formerly(home, store)).toEqual([shop]);
    // Changes are kept one after the other: once this one is, that one is there.
    await history.keep('nothing more');
    expect((await history.log())[0]!.message).toBe('notes went along with their project: shop to store');
    const search = openSearch(home);
    await search.refresh();
    const found = (project: string | readonly string[]): string[] => earlier(search, '登录接口又超时了', { project, session: 'new' }).map((one) => one.session);
    expect(found(store)).toEqual([]);
    expect(found([store, ...formerly(home, store)])).toEqual(['old']);
    expect(search.find('超时', { project: [store, shop] }).hits).toHaveLength(1);
    await search.close();
  });

  it('moved again, with notes there already: all of them, each once; every path it had is known', () => {
    const { root, home, folder, note, notes } = world();
    const [a, b, c] = [folder('a'), join(root, 'b'), join(root, 'c')];
    knowFolder(home, a);
    note(a, 'One.');
    renameSync(a, b);
    knowFolder(home, b);
    note(c, 'Two.');
    renameSync(b, c);
    knowFolder(home, c);
    knowFolder(home, c);
    expect(notes(c).trim().split('\n').map((line) => line.split(' · ')[2])).toEqual(['One.', 'Two.']);
    expect(formerly(home, c)).toEqual([b, a]);
  });

  it('opened in the moment it was made, as a slow clock counts moments: known all the same', () => {
    const { root, home, folder, note, notes } = world();
    clock.tick = 3_600_000_000_000n;
    try {
      const [first, second] = [folder('untitled'), join(root, 'named')];
      knowFolder(home, first);
      note(first, 'One.');
      renameSync(first, second);
      knowFolder(home, second);
      expect(notes(second)).toContain('One.');
      expect(formerly(home, second)).toEqual([first]);
    } finally {
      clock.tick = undefined;
    }
  });

  it('opened by a link to it: along when the folder is renamed, and when the link is', () => {
    const { root, home, folder, note, notes } = world();
    const [real, later, link, other] = [folder('real'), join(root, 'later'), join(root, 'link'), join(root, 'other')];
    symlinkSync(real, link, 'junction');
    knowFolder(home, link);
    note(link, 'One.');
    renameSync(real, later);
    knowFolder(home, later);
    expect(notes(later)).toContain('One.');
    // By a link again, and that one renamed.
    symlinkSync(later, other, 'junction');
    knowFolder(home, other);
    note(other, 'Two.');
    renameSync(other, join(root, 'named'));
    knowFolder(home, join(root, 'named'));
    expect(notes(join(root, 'named'))).toContain('Two.');
    expect(notes(later)).toContain('One.');
  });

  it('another one: a new folder by the old name, a copy, a link to it, take nothing', () => {
    const { root, home, folder, note, notes } = world();
    const shop = folder('shop');
    knowFolder(home, shop);
    note(shop, 'Ships on Tuesdays.');
    // Beside it, or by a link to it, while it is still there.
    for (const other of [folder('copy'), join(root, 'link')]) {
      if (!existsSync(other)) symlinkSync(shop, other, 'junction');
      knowFolder(home, other);
      expect(notes(other)).toBe('');
      expect(notes(shop)).toContain('Tuesdays');
    }
    // Gone, and another made elsewhere.
    rmSync(shop, { recursive: true });
    const fresh = folder('fresh');
    knowFolder(home, fresh);
    expect(notes(fresh)).toBe('');
    expect(notes(shop)).toContain('Tuesdays');
  });
});
