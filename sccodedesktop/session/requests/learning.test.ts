/** What grew here and how it is learnt, through what a face asks of the host and what the host does on its beat. */

import { appendFileSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterAll, describe, expect, it, vi } from 'vitest';

import { openHistory, openHome } from '@sccode/home/store';

import { atLeast } from '../../limits.ts';
import type { Notice } from '../protocol.ts';
import type { Session } from '../session.ts';
import { openSkillBook } from '../skillbook.ts';
import { learning, type Answers, type LearningParts, type Requests } from './learning.ts';

vi.setConfig({ testTimeout: atLeast(60_000) });

const made: string[] = [];
afterAll(() => {
  for (const dir of made) rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
});

describe('the tree, asked for', () => {
  function setup() {
    const root = realpathSync.native(mkdtempSync(join(tmpdir(), 'sccode-learning-')));
    made.push(root);
    const home = openHome(join(root, '.sccode'), '- First.\n- Second.\n');
    const history = openHistory(home);
    const notices: Notice[] = [];
    const now = (): Date => new Date('2026-12-28T02:00:00Z');
    const parts: LearningParts = { home, history, confinement: { kind: 'none', working: false, wrap: (argv) => [...argv] }, now, book: openSkillBook({ home, history, confined: true }), tell: (notice) => void notices.push(notice), summary: () => { throw new Error('gone'); }, sessions: () => [], model: () => undefined, learn: () => undefined, setup: { timeZone: 'UTC' } };
    const area = learning(parts);
    const ask = async <T extends Answers>(request: Requests): Promise<T> => (await area.handle(request)) as T;
    return { home, area, ask, notices, now };
  }
  type Tree = Extract<Answers, { readonly tree: unknown }>;

  it('light, then one of it with where it came from; cut and put back; one that is gone is said so', async () => {
    const { home, ask, notices } = setup();
    const { tree } = await ask<Tree>({ kind: 'tree' });
    expect(tree.limbs.map(({ name, state }) => [name, state])).toEqual([['First.', 'on'], ['Second.', 'on']]);
    const { id } = tree.limbs[1]!;
    expect(await ask({ kind: 'limb', limb: id })).toEqual({ limb: { id, from: [], path: home.seed } });
    expect((await ask<Tree>({ kind: 'limb-cut', limb: id })).tree.limbs.map(({ name, state }) => [name, state])).toEqual([['First.', 'on'], ['Second.', 'cut']]);
    expect(notices.map((one) => one.notice)).toEqual(['growth', 'learning']);
    await expect(ask({ kind: 'limb-cut', limb: id })).rejects.toThrow('it is not in use already');
    await ask({ kind: 'limb-back', limb: id });
    expect(readFileSync(home.seed, 'utf8')).toBe('- First.\n- Second.\n');
    await expect(ask({ kind: 'limb-back', limb: id })).rejects.toThrow('it cannot be put back here');
    await expect(ask({ kind: 'limb', limb: 'skill:none' })).rejects.toThrow('that is not there any more');
    expect(await ask({ kind: 'limbs-of', session: 'none' })).toEqual({ limbs: { turn: 0, used: [], made: [] } });
  });

  it('a change of anything it is read from is told, once, to a face that asked for it', async () => {
    const { home, area, ask, notices, now } = setup();
    const changed = async (): Promise<number> => {
      notices.length = 0;
      await area.beat!(now());
      area.heard!({ lines: () => [] } as unknown as Session, { kind: 'turn', running: false });
      return notices.filter((one) => one.notice === 'learning').length;
    };
    appendFileSync(home.seed, '- Third.\n');
    expect(await changed()).toBe(0);
    await ask({ kind: 'tree' });
    expect(await changed()).toBe(0);
    appendFileSync(home.seed, '- Fourth.\n');
    expect(await changed()).toBe(1);
    mkdirSync(join(home.notes, 'projects'), { recursive: true });
    writeFileSync(join(home.notes, 'projects', 'shop-12345678.md'), 'Built with pnpm.\n');
    expect(await changed()).toBe(1);
    mkdirSync(join(home.skills, 'release'));
    writeFileSync(join(home.skills, 'release', 'SKILL.md'), '---\nname: release\ndescription: Releases.\n---\n');
    expect(await changed()).toBe(1);
    expect(await changed()).toBe(0);
    // A note of a project no session was ever of: there, and nothing to do with it from here.
    const { tree } = await ask<Tree>({ kind: 'tree' });
    expect(tree.limbs.find((one) => one.name === 'Built with pnpm.')).toMatchObject({ kind: 'note', project: 'shop', state: 'on' });
  });
});
