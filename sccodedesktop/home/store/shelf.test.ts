/** What the person sets about sessions and projects (`shelf.json`), and a session deleted: moved aside, then gone. */

import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterAll, describe, expect, it } from 'vitest';

import { openHome, type Home } from './home.ts';
import { listSessions, openWriter } from './records.ts';
import { bringBack, keepProject, keepSession, moveAside, purge, readShelf, settleShelf } from './shelf.ts';

const made: string[] = [];
afterAll(() => {
  for (const dir of made) rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
});
const home = (): Home => {
  const dir = mkdtempSync(join(tmpdir(), 'sccode-shelf-'));
  made.push(dir);
  return openHome(join(dir, '.sccode'), '');
};
const session = (at: Home, id: string): void => openWriter(at, id, { kind: 'session', at: '2026-12-20T00:00:00.000Z', format: 1, id, project: '/p', app: 'test', parent: null, from: null }).close();
const file = (at: Home): string => join(at.root, 'shelf.json');

describe('what the person sets about a session', () => {
  it('is kept in a file of its own, a field at a time; taken away with null; nothing left takes the entry away', () => {
    const at = home();
    expect(readShelf(at)).toEqual({ sessions: {}, projects: {} });
    keepSession(at, 'a', { title: '修复登录', titleBy: 'person' });
    keepSession(at, 'a', { pinned: '2026-12-20T00:00:00.000Z' });
    keepSession(at, 'b', { archived: '2026-12-21T00:00:00.000Z' });
    expect(JSON.parse(readFileSync(file(at), 'utf8'))).toEqual({
      sessions: { a: { title: '修复登录', titleBy: 'person', pinned: '2026-12-20T00:00:00.000Z' }, b: { archived: '2026-12-21T00:00:00.000Z' } },
      projects: {},
    });
    expect(keepSession(at, 'a', { pinned: null })).toEqual({ title: '修复登录', titleBy: 'person' });
    keepSession(at, 'b', { archived: null });
    expect(readShelf(at).sessions).toEqual({ a: { title: '修复登录', titleBy: 'person' } });
  });

  it('fields and entries another version wrote are kept as they are', () => {
    const at = home();
    writeFileSync(file(at), JSON.stringify({ sessions: { a: { title: 'x', colour: 'red' } }, later: [1] }));
    keepSession(at, 'a', { pinned: '2026-12-20T00:00:00.000Z' });
    keepProject(at, '/w/api', { pinned: '2026-12-20T00:00:00.000Z' });
    expect(JSON.parse(readFileSync(file(at), 'utf8'))).toEqual({
      sessions: { a: { title: 'x', colour: 'red', pinned: '2026-12-20T00:00:00.000Z' } },
      later: [1],
      projects: { '/w/api': { pinned: '2026-12-20T00:00:00.000Z' } },
    });
  });

  it('a file that cannot be read is said, and never written over', () => {
    const at = home();
    writeFileSync(file(at), '{ "sessions": { broken');
    expect(() => readShelf(at)).toThrow(/shelf\.json is not valid JSON/);
    expect(() => keepSession(at, 'a', { title: 'x' })).toThrow(/shelf\.json is not valid JSON/);
    expect(readFileSync(file(at), 'utf8')).toBe('{ "sessions": { broken');
  });

  it('a change made to the file by hand is seen', () => {
    const at = home();
    keepSession(at, 'a', { title: 'one' });
    writeFileSync(file(at), JSON.stringify({ sessions: { a: { title: 'by hand, longer' } }, projects: {} }));
    expect(readShelf(at).sessions['a']?.title).toBe('by hand, longer');
  });
});

describe('a session deleted', () => {
  it('is moved aside with its members, comes back whole, and is gone after thirty days', () => {
    const at = home();
    for (const id of ['lead', 'member', 'other']) session(at, id);
    moveAside(at, 'lead', ['member'], new Date('2026-12-01T00:00:00Z'));
    expect(listSessions(at)).toEqual(['other']);
    expect(existsSync(join(at.root, 'trash', 'lead', 'records.jsonl'))).toBe(true);
    expect(readShelf(at).sessions).toEqual({ lead: { deleted: '2026-12-01T00:00:00.000Z' }, member: { deleted: '2026-12-01T00:00:00.000Z', lead: 'lead' } });

    expect(bringBack(at, 'lead')).toBe(true);
    expect(listSessions(at)).toEqual(['lead', 'member', 'other']);
    expect(readShelf(at).sessions).toEqual({});
    expect(bringBack(at, 'other')).toBe(false);

    moveAside(at, 'lead', ['member'], new Date('2026-12-01T00:00:00Z'));
    expect(purge(at, new Date('2026-12-30T23:00:00Z'))).toEqual([]);
    expect(purge(at, new Date('2026-12-31T00:00:01Z'))).toEqual(['lead', 'member']);
    expect(existsSync(join(at.root, 'trash', 'lead'))).toBe(false);
    expect(readShelf(at).sessions).toEqual({});
    expect(listSessions(at)).toEqual(['other']);
  });

  // On Windows a file that a program has open does not go; here, one in a folder nothing may be taken from.
  it.skipIf(process.platform === 'win32' || process.getuid?.() === 0)('one that cannot be removed yet waits for another night, and keeps none of the others', () => {
    const at = home();
    for (const id of ['a', 'b']) session(at, id);
    moveAside(at, 'a', ['b'], new Date('2026-12-01T00:00:00Z'));
    chmodSync(join(at.root, 'trash', 'a'), 0o555);
    expect(purge(at, new Date('2026-12-31T00:00:01Z'))).toEqual(['b']);
    expect(Object.keys(readShelf(at).sessions)).toEqual(['a']);
    chmodSync(join(at.root, 'trash', 'a'), 0o755);
    expect(purge(at, new Date('2026-12-31T00:00:01Z'))).toEqual(['a']);
  });

  it('a move cut short is finished later: what the file says is what holds', () => {
    const at = home();
    session(at, 'a');
    // Said deleted, and the program stopped before its folder was moved.
    keepSession(at, 'a', { deleted: '2026-12-01T00:00:00.000Z' });
    settleShelf(at);
    expect(listSessions(at)).toEqual([]);
    expect(existsSync(join(at.root, 'trash', 'a'))).toBe(true);
    // Brought back in the file, and stopped before the folder was.
    keepSession(at, 'a', { deleted: null });
    settleShelf(at);
    expect(listSessions(at)).toEqual(['a']);
  });
});

describe('a session whose folder could not be moved', () => {
  it('stays deleted, and is not put back by the purge', () => {
    const at = home();
    session(at, 'a');
    keepSession(at, 'a', { deleted: '2026-11-01T00:00:00.000Z' });
    expect(purge(at, new Date('2026-12-31T00:00:00Z'))).toEqual([]);
    expect(readShelf(at).sessions['a']?.deleted).toBeDefined();
    settleShelf(at);
    expect(purge(at, new Date('2026-12-31T00:00:00Z'))).toEqual(['a']);
  });
});

describe('what the person sets about a project', () => {
  it('pinned, taken out of the list, added', () => {
    const at = home();
    mkdirSync(join(at.root, 'x'), { recursive: true });
    keepProject(at, 'C:\\工作\\商店', { added: '2026-12-20T00:00:00.000Z' });
    keepProject(at, 'C:\\工作\\商店', { removed: '2026-12-21T00:00:00.000Z', pinned: null });
    expect(readShelf(at).projects).toEqual({ 'C:\\工作\\商店': { added: '2026-12-20T00:00:00.000Z', removed: '2026-12-21T00:00:00.000Z' } });
  });
});
