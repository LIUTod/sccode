/**
 * Homes that released versions left (`home/format/kept`), opened by this one: a person who updates finds what they had.
 * What each version showed of its own home, after its program was ended in the middle of a turn, is what is held against
 * this one; it may show more. What is meant to be another is in `MEANT`, with why.
 */

import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterAll, describe, expect, it } from 'vitest';

import { check } from '@sccode/home/format';
import { openHome, readRecord, sessionFolder } from '@sccode/home/store';
import { real } from '@sccode/hands';

import { answersOf, layOut, VERSIONS } from '../home/format/kept/open.ts';
import { openHost, type Host } from './host.ts';
import type { Request, Response } from './protocol.ts';
import { posixShell, until } from './testing.ts';

const made: string[] = [];
const hosts: Host[] = [];
afterAll(async () => {
  for (const host of hosts) await host.close();
  for (const dir of made) rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
});

/** What is of the computer, not of the home: what is installed, how much room things take on this disk. */
const OF_THE_COMPUTER = new Set(['computer', 'terminal-shells', 'room']);

interface Other {
  readonly at: string;
  readonly was: unknown;
  readonly now: unknown;
}
const MEANT: readonly ((other: Other, version: string) => boolean)[] = [
  // How long the project's own path is counts in the size of what the model is told, in tokens.
  ({ at, was, now }) => /^composition\.composition\.(?:system|known|talk)$/.test(at) && Math.abs(Number(was) - Number(now)) < 60,
  // The history is a repository, and holds the name a file had where the home was made.
  ({ at, was, now }) => /^(?:history\.|growth-steps\.)/.test(at) && [was, now].every((one) => /^notes\/projects\/shop-[0-9a-f]{8}\.md$/.test(String(one))),
  // Where the programs a preset needs are, and the folders it writes in, are of the computer.
  ({ at }) => /^services\.serviceList\.presets\[\d+\]\.(?:program\.at|needs\[\d+\]\.at|writes\[\d+\])$/.test(at),
  // 1.0.1: one in which the person said nothing is called by its goal.
  ({ at, was, now }, version) => version === '1.0.0' && at.endsWith('.title') && was === '' && now === '把文档补全',
  // 1.0.1: a member's model goes by the name it has in the settings.
  ({ at, was, now }, version) => version === '1.0.0' && /^members\.members\[\d+\]\.model$/.test(at) && was === 'large' && now === 'main',
];

/** What was there, and is not or is another. */
function others(was: unknown, now: unknown, at: string): Other[] {
  if (Object.is(was, now)) return [];
  if (typeof was !== 'object' || was === null || typeof now !== 'object' || now === null || Array.isArray(was) !== Array.isArray(now)) return [{ at, was, now }];
  if (Array.isArray(was)) return was.length === (now as unknown[]).length ? was.flatMap((one, n) => others(one, (now as unknown[])[n], `${at}[${String(n)}]`)) : [{ at, was, now }];
  return Object.entries(was).flatMap(([name, one]) => others(one, (now as Record<string, unknown>)[name], `${at}.${name}`));
}

function setup(version: string) {
  const root = real(mkdtempSync(join(tmpdir(), 'sccode-older-')));
  made.push(root);
  const places = layOut(version, root);
  const before = answersOf(version, root);
  /** The sessions whose turns ended, one by one: a goal in one of them goes on while another is asked. */
  const ended: string[] = [];
  const host = openHost(
    {
      home: places.home,
      user: join(root, 'person'),
      oldHome: join(root, 'none'),
      agents: join(root, 'none'),
      env: { ...process.env, GIT_CONFIG_GLOBAL: join(root, 'none'), GIT_CONFIG_NOSYSTEM: '1' },
      shell: posixShell,
      timeZone: 'Asia/Shanghai',
      scheduleEveryMs: 0,
      confinement: { kind: 'none', working: false, why: 'test', wrap: (argv) => [...argv] },
      connect: () => ({ window: 200_000, model: { ask: async () => ({ said: [{ type: 'text', text: '好的。' }], calls: [], cost: { in: 1, out: 1 }, finish: 'end' }) } }),
      pullCatalog: () => Promise.reject(new Error('no network here')),
      now: () => new Date(before.now),
    },
    (notice) => void (notice.notice === 'turn' && !notice.running && ended.push(notice.session)),
  );
  hosts.push(host);
  let id = 0;
  const ask = async (kind: string, more: Readonly<Record<string, unknown>> = {}): Promise<Response> => host.handle({ id: (id += 1), kind, ...more } as Request);
  const titled = (title: string): string => (before.asked.find((one) => one.kind === 'sessions')!.answer['sessions'] as readonly { readonly id: string; readonly title: string }[]).find((one) => one.title === title)!.id;
  return { ...places, ask, before, titled, turns: (session: string) => ended.filter((one) => one === session).length };
}

describe.each(VERSIONS)('a home that %s left', (version) => {
  it('is shown as it was then: its sessions, turns, members, goal, schedules, notes, rules, models, and what an undo would do', async () => {
    const { ask, before, titled } = setup(version);
    // That a turn was cut off is found, and written down, when its session is first opened again.
    const linesOf = (session: string) => (before.asked.find((one) => one.kind === 'open' && one.with?.['session'] === session)!.answer as { readonly lines: readonly { readonly at: string }[] }).lines;
    const found = [titled('整理目录'), titled('建一个文件夹')].map((session) => linesOf(session).at(-1)!.at);
    const differ: Other[] = [];
    for (const { kind, with: more, answer } of before.asked) if (!OF_THE_COMPUTER.has(kind)) differ.push(...others({ ok: true, ...answer }, await ask(kind, more), kind));
    expect(differ.filter((one) => !found.includes(one.was as string) && !MEANT.some((meant) => meant(one, version)))).toEqual([]);
  });

  it('goes on: a turn is put back, those cut off are taken up, and the records are whole', async () => {
    const { ask, home, shop, titled, turns } = setup(version);
    const [main, cut, waiting] = [titled('清单'), titled('整理目录'), titled('建一个文件夹')];
    await ask('open', { session: main });
    expect(await ask('undo', { session: main, to: 0 })).toMatchObject({ ok: true });
    expect([existsSync(join(shop, 'list.md')), existsSync(join(shop, 'made.txt')), readFileSync(join(shop, 'readme.md'), 'utf8')]).toEqual([false, false, '# 商店\n']);
    for (const session of [main, cut, waiting]) {
      await ask('open', { session });
      const had = turns(session);
      expect(await ask('send', { session, text: '继续' })).toMatchObject({ ok: true });
      expect(await until(() => turns(session) > had)).toBe(true);
      const { lines } = readRecord(sessionFolder(openHome(home, ''), session));
      expect(lines.findLast((one) => one.kind === 'turn-end')).toMatchObject({ reason: 'done' });
      expect(check(lines).broken).toEqual([]);
    }
  });
});
