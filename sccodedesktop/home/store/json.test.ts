/** The home's JSON files a person may change by hand, as other programs leave them: a mark before the first character, lines ending the Windows way, two bytes a character. */

import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterAll, describe, expect, it } from 'vitest';

import { openHome, type Home } from './home.ts';
import { changeModels, homeModels } from './models.ts';
import { addRule, readRules } from './rules.ts';
import { changeSchedule, readSchedules } from './schedules.ts';
import { changeService, readServices } from './services.ts';
import { changeSettings, readSettings } from './settings.ts';
import { keepSession, readShelf } from './shelf.ts';

const made: string[] = [];
afterAll(() => {
  for (const dir of made) rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
});

const now = new Date('2026-12-26T10:00:00.000Z');
const schedule = { id: 's-1', created: now.toISOString(), project: '/p', task: 'look', every: { kind: 'daily', at: '10:00' } };
const main = { protocol: 'openai', model: 'large' };

/** Each file with what it says, how it is read, and something changed in it that leaves the rest; `beside`: what else is there. */
interface Kept {
  readonly name: string;
  readonly says: unknown;
  readonly read: (home: Home) => unknown;
  readonly change: (home: Home) => unknown;
  readonly beside?: Readonly<Record<string, unknown>>;
}
const FILES: readonly Kept[] = [
  { name: 'models.json', says: { default: 'main', models: { main } }, read: homeModels, change: (home) => changeModels(home, (settings) => void (settings.models['more'] = main)) },
  { name: 'keys.json', says: { main: 'sk-first' }, read: homeModels, change: (home) => changeModels(home, (_settings, keys) => void (keys['more'] = 'sk-more')), beside: { 'models.json': { models: { main, more: main } } } },
  { name: 'rules.json', says: { rules: [{ deny: 'run', command: 'git push' }] }, read: readRules, change: (home) => addRule(home, { deny: 'browse' }) },
  { name: 'settings.json', says: { memory: { keep: false } }, read: readSettings, change: (home) => changeSettings(home, { background: { awake: 'never' } }) },
  { name: 'shelf.json', says: { sessions: { a: { title: 'one' } }, projects: {} }, read: readShelf, change: (home) => keepSession(home, 'b', { title: 'two' }) },
  { name: 'schedules.json', says: [schedule], read: readSchedules, change: (home) => changeSchedule(home, 's-1', { budget: 5000 }, now) },
  { name: 'mcp.json', says: { servers: { tracker: { command: 'npx' } } }, read: readServices, change: (home) => changeService(home, 'docs', { url: 'https://docs.example/mcp' }) },
];

describe('a file of the home saved by another program', () => {
  it.each(FILES)('$name reads the same, and keeps what it says when it is changed', ({ name, says, read, change, beside = {} }) => {
    const plain = JSON.stringify(says, null, 2);
    const windows = `\uFEFF${plain.replaceAll('\n', '\r\n')}\r\n`;
    const [expected, ...others] = [plain, `\uFEFF${plain}`, windows, Buffer.from(windows, 'utf16le')].map((text) => {
      const dir = mkdtempSync(join(tmpdir(), 'sccode-json-'));
      made.push(dir);
      const home = openHome(join(dir, '.sccode'), '');
      for (const [other, its] of Object.entries(beside)) writeFileSync(join(home.root, other), JSON.stringify(its));
      writeFileSync(join(home.root, name), text);
      const before = read(home);
      change(home);
      return { before, after: read(home) };
    });
    expect(expected!.after).not.toEqual(expected!.before);
    for (const other of others) expect(other).toEqual(expected);
  });
});
