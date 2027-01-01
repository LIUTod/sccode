/**
 * What the agent is told of the window (`session/about.ts`), held to the window: the names it gives to say where
 * something is are the window's, in both languages, and nothing the window has a place for is missing from it.
 */

import { readFileSync } from 'node:fs';

import { describe, expect, it } from 'vitest';

import { aboutHand, TOPICS, type AboutSetup } from '../../../../session/about.ts';
import { MODE_NAMES } from '../../../../session/prompt.ts';
import { scheduledSaid } from '../../../../session/schedule.ts';
import { EN } from './i18n.ts';
import { MODES } from './modes.ts';
import { ENTRIES, type EntryId, entryOf, SECTIONS } from './settings/entries.ts';
import { commandsOf } from './slash.ts';

const nowhere = '/nowhere/.sccode';
const hand = aboutHand({ home: { root: nowhere, settings: `${nowhere}/settings.json`, growth: `${nowhere}/growth.jsonl` } as unknown as AboutSetup['home'], mode: () => 'ask' });
const told = [...(await Promise.all([undefined, ...TOPICS.map((topic) => topic.name)].map(async (topic) => (await hand.run(topic === undefined ? {} : { topic }, {} as Parameters<typeof hand.run>[1])).text ?? ''))), scheduledSaid('window', true)].join('\n');
const pairs = [...new Set([...told.matchAll(/「([^」]*)」/g)].map((match) => match[1]!))].filter((name) => name !== '');
/** A word's English; one Chinese word may have two, told apart by where they stand. */
const english = (zh: string): string[] => Object.keys(EN).filter((key) => key.replace(/\|\w+$/, '') === zh).map((key) => EN[key]!);
const plain = (zh: string): string => zh.replace(/\|\w+$/, '');

/** Settings told of in words of their own, not by their names: several in one, or shorter so. */
const SAID_AS: Partial<Record<EntryId, string>> = {
  background: 'wallpaper',
  fit: 'how it lies',
  shadow: 'a shadow for the words on it',
  veil: 'the shade over it',
  blur: 'the shade over it',
  dim: 'the shade over it',
  saturation: 'the shade over it',
  zoom: 'sizes of the window, the conversation and code',
  text: 'sizes of the window, the conversation and code',
  code: 'sizes of the window, the conversation and code',
  density: 'spacing',
  systemBar: 'the system\'s title bar (Linux)',
  connections: 'connects models',
  connect: 'connects models',
  mode: 'the mode of new sessions',
  usualThinking: 'thinking for new sessions',
  tellKey: 'notifications when something waits or a turn ends',
  tellDone: 'notifications when something waits or a turn ends',
  login: 'at login',
  awake: 'keeping awake',
  tray: 'an icon by the clock with a small window',
  trayCount: 'an icon by the clock with a small window',
  trayWork: 'an icon by the clock with a small window',
  trayNext: 'an icon by the clock with a small window',
  trayAsk: 'an icon by the clock with a small window',
  trayUsed: 'an icon by the clock with a small window',
  version: 'the version',
  update: 'the version and updates',
  autoUpdate: 'fetched by itself',
  channel: 'previews',
  language: 'the window\'s language',
  send: 'the key that sends',
  keys: '/shortcuts',
  home: 'Sessions, notes, skills and settings are files on this computer',
  room: 'the room it takes',
  caches: 'the room it takes',
  report: 'facts to send with a report',
};

describe('the window as the agent is told of it', () => {
  it('calls everything what the window calls it, in both languages', () => {
    expect(pairs.length).toBeGreaterThan(40);
    const wrong = pairs.filter((pair) => {
      const [zh, en, ...more] = pair.split(' / ');
      return en === undefined || more.length > 0 || !english(zh!).includes(en);
    });
    expect(wrong, 'not the window\'s words').toEqual([]);
  });

  it('calls the modes what the window calls them', () => {
    for (const [mode, name] of Object.entries(MODE_NAMES)) expect(name).toBe(`${MODES[mode as keyof typeof MODES].name} / ${EN[MODES[mode as keyof typeof MODES].name]!}`);
  });

  it('gives only commands the input knows', () => {
    const known = new Set(commandsOf([], { session: true, turns: true, open: true, running: true }).map((one) => one.command));
    const given = [...told.matchAll(/(?<![\w./*])\/([a-z][a-z-]*)(?![\w/])/g)].map((match) => match[1]!);
    expect(given.length).toBeGreaterThan(20);
    expect(given.filter((command) => !known.has(command))).toEqual([]);
  });

  it('leaves out no command of the input', () => {
    const known = commandsOf([], { session: true, turns: true, open: true, running: true }).map((one) => one.command);
    expect(known.filter((command) => !new RegExp(`(?<![\\w./*])/${command}(?![\\w/-])`).test(told))).toEqual([]);
  });

  it('leaves out no setting', () => {
    const here = (Object.keys(ENTRIES) as EntryId[]).filter((id) => entryOf(id).within !== true);
    expect(here.filter((id) => !pairs.some((pair) => pair.startsWith(`${plain(ENTRIES[id].name)} / `)) && !told.includes(SAID_AS[id] ?? '\n\n'))).toEqual([]);
    // Nor is one kept here that is called by its name by now, or gone.
    expect(Object.keys(SAID_AS).filter((id) => !here.includes(id as EntryId))).toEqual([]);
  });

  it('leaves out no window and no section of the settings', () => {
    const source = readFileSync(new URL('./panels.tsx', import.meta.url), 'utf8');
    const windows = [...source.slice(source.indexOf('export const TITLES'), source.indexOf('};', source.indexOf('export const TITLES'))).matchAll(/phrase\('([^']+)'\)/g)].map((match) => plain(match[1]!));
    expect(windows.length).toBeGreaterThan(10);
    const named = new Set(pairs.map((pair) => pair.split(' / ')[0]!));
    expect([...windows, ...SECTIONS.map((section) => plain(section.name))].filter((name) => !named.has(name))).toEqual([]);
  });
});
