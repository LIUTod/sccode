/** A model chosen in a conversation is the one asked from then on, however long that is for it; and a record from when one waited for a handoff first (`host.ts`). */

import { appendFileSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterAll, describe, expect, it } from 'vitest';

import { check, type Line } from '@sccode/home/format';
import { readRecord, sessionFolder } from '@sccode/home/store';
import type { Answer, Request as Question } from '@sccode/kernel';

import { HANDOFF } from './handoff.ts';
import { openHost, type Host } from './host.ts';
import type { Notice, Request } from './protocol.ts';
import { posixShell, until } from './testing.ts';

const made: string[] = [];
const hosts: Host[] = [];
afterAll(async () => {
  for (const host of hosts) await host.close();
  for (const dir of made) rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
});

const said = (text: string, tokens: number): Answer => ({ said: text === '' ? [] : [{ type: 'text', text }], calls: [], cost: { in: tokens, out: 1 }, finish: 'end' });

/** sccode on this home. The first answer is counted as 50,000 tokens. */
function running(home: string) {
  /** Who was asked, and whether for a handoff, in order. */
  const asked: string[] = [];
  const notices: Notice[] = [];
  const ask = (model: string, { messages }: Question): Promise<Answer> => {
    const last = messages.at(-1)!.parts.flatMap((part) => (part.type === 'text' ? [part.text] : [])).join('\n');
    const handoff = last.includes(HANDOFF);
    asked.push(`${model}${handoff ? ' writes' : ''}`);
    return Promise.resolve(handoff ? said('Handoff: read.', 9_000) : said('Done.', asked.length === 1 ? 50_000 : 3_000));
  };
  const host = openHost(
    {
      home,
      confinement: { kind: 'none', working: false, why: 'test', wrap: (argv) => [...argv] },
      connect: (name, { window }) => ({ ...(window === undefined ? {} : { window }), model: { ask: (question) => ask(name, question) } }),
      shell: posixShell,
      env: process.env,
      timeZone: 'UTC',
      scheduleEveryMs: 0,
    },
    (notice) => notices.push(notice),
  );
  hosts.push(host);
  return { host, asked, notices };
}

/** A session in a home with `large`, in use, and `small`, whose window its conversation is over. */
async function begun() {
  const root = mkdtempSync(join(tmpdir(), 'sccode-modelnext-'));
  made.push(root);
  const project = join(root, 'project');
  mkdirSync(project);
  const home = join(root, 'home');
  let at = running(home);
  const ask = async <A = Record<string, unknown>>(request: Record<string, unknown>): Promise<A> => {
    const answer = await at.host.handle({ id: 1, ...request } as unknown as Request);
    expect(answer).toMatchObject({ ok: true });
    return answer as unknown as A;
  };
  const model = (window: number): object => ({ protocol: 'anthropic', model: 'm', window });
  await ask({ kind: 'save-settings', models: { default: 'large', models: { large: model(200_000), small: model(32_000) } } });
  const { session } = await ask<{ session: string }>({ kind: 'open', project });
  const folder = sessionFolder(at.host.home, session);
  const lines = (): readonly Line[] => readRecord(folder).lines;
  const its = {
    ask,
    open: () => ask({ kind: 'open', session }),
    choose: (name: string) => ask({ kind: 'model', session, name }),
    send: async (): Promise<void> => {
      const turns = (): number => at.notices.filter((notice) => notice.notice === 'turn' && !notice.running).length;
      const before = turns();
      await ask({ kind: 'send', session, text: 'Go on.' });
      expect(await until(() => turns() > before)).toBe(true);
    },
    asked: () => at.asked,
    lines,
    /** The lines about its model, in order. */
    sets: () => lines().flatMap((line) => (line.kind === 'set' && line.what.startsWith('model') ? [`${line.what} ${String(line.to)}`] : [])),
    /** sccode closed, with one more line in the record as an older version left it, and started again. */
    older: async (to: string) => {
      await at.host.close();
      appendFileSync(folder.records, `${JSON.stringify({ line: lines().at(-1)!.line + 1, at: new Date().toISOString(), kind: 'set', what: 'model-next', to, by: 'person' })}\n`);
      at = running(home);
    },
  };
  await its.send();
  return its;
}

describe('another model chosen, whose window the conversation is over', () => {
  it('is taken at once, and nothing is asked of either', async () => {
    const its = await begun();
    expect(await its.choose('small')).toEqual({ id: 1, ok: true, window: 32_000 });
    expect(await its.open()).toMatchObject({ model: 'small (m)', window: 32_000, running: false });
    expect(its.asked()).toEqual(['large']);
    expect(its.sets()).toEqual(['model large (m)', 'model small (m)']);
  });

  it('is asked from the next words on, and makes room for itself as any model does', async () => {
    const its = await begun();
    await its.choose('small');
    await its.send();
    expect(its.asked()).toEqual(['large', 'small writes', 'small']);
    expect(check(its.lines()).broken).toEqual([]);
  });

  it('to and fro: the last one chosen is asked, and nothing was set aside', async () => {
    const its = await begun();
    for (const name of ['small', 'large', 'small', 'large']) await its.choose(name);
    await its.send();
    expect(its.asked()).toEqual(['large', 'large']);
    expect(its.lines().some((line) => line.kind === 'forgot')).toBe(false);
  });
});

describe('a record in which one waits, from before', () => {
  it('it is the one in use as the session is opened, with no turn begun for it', async () => {
    const its = await begun();
    await its.older('small (m)');
    expect(await its.open()).toMatchObject({ model: 'small (m)', window: 32_000, running: false });
    expect(its.asked()).toEqual([]);
    await its.send();
    expect(its.asked()).toEqual(['small writes', 'small']);
  });

  it('not in the settings any more: the one before stays', async () => {
    const its = await begun();
    await its.older('gone (m)');
    expect(await its.open()).toMatchObject({ model: 'large (m)', window: 200_000, running: false });
  });
});
