/**
 * What the agent is told of the window (`session/about.ts`), held to the window: the names it gives to say where
 * something is are the window's, in both languages, and nothing the window has a place for is missing from it.
 */

import { readFileSync } from 'node:fs';

import { describe, expect, it } from 'vitest';

import { aboutHand, TOPICS, type AboutSetup } from '../../../../session/about.ts';
import { MODE_NAMES } from '../../../../session/prompt.ts';
import { EN } from './i18n.ts';
import { MODES } from './modes.ts';
import { SECTIONS } from './settings/entries.ts';
import { commandsOf } from './slash.ts';

const nowhere = '/nowhere/.sccode';
const hand = aboutHand({ home: { root: nowhere, settings: `${nowhere}/settings.json`, growth: `${nowhere}/growth.jsonl` } as unknown as AboutSetup['home'], mode: () => 'ask' });
const told = (await Promise.all([undefined, ...TOPICS.map((topic) => topic.name)].map(async (topic) => (await hand.run(topic === undefined ? {} : { topic }, {} as Parameters<typeof hand.run>[1])).text ?? ''))).join('\n');
const pairs = [...new Set([...told.matchAll(/「([^」]*)」/g)].map((match) => match[1]!))].filter((name) => name !== '');
/** A word's English; one Chinese word may have two, told apart by where they stand. */
const english = (zh: string): string[] => Object.keys(EN).filter((key) => key.replace(/\|\w+$/, '') === zh).map((key) => EN[key]!);
const plain = (zh: string): string => zh.replace(/\|\w+$/, '');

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

  it('leaves out no window and no section of the settings', () => {
    const source = readFileSync(new URL('./panels.tsx', import.meta.url), 'utf8');
    const windows = [...source.slice(source.indexOf('export const TITLES'), source.indexOf('};', source.indexOf('export const TITLES'))).matchAll(/phrase\('([^']+)'\)/g)].map((match) => plain(match[1]!));
    expect(windows.length).toBeGreaterThan(10);
    const named = new Set(pairs.map((pair) => pair.split(' / ')[0]!));
    expect([...windows, ...SECTIONS.map((section) => plain(section.name))].filter((name) => !named.has(name))).toEqual([]);
  });
});
