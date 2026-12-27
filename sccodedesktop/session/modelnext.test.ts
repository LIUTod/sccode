/** A model chosen for a conversation too long for it waits for a handoff, also over sccode being closed, started again or ended by a crash (`host.ts`). */

import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterAll, describe, expect, it } from 'vitest';

import { check, type Line } from '@sccode/home/format';
import { openHome, readRecord, sessionFolder } from '@sccode/home/store';
import type { Answer, Failure, Request as Question } from '@sccode/kernel';

import { HANDOFF, HANDOFF_SMALLER } from './handoff.ts';
import { openHost, type Host } from './host.ts';
import type { Notice, Request } from './protocol.ts';
import { asCrashed, LONG_MS, posixShell, until as came } from './testing.ts';

const made: string[] = [];
const hosts: Host[] = [];
afterAll(async () => {
  for (const host of hosts) await host.close();
  for (const dir of made) rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
});

const said = (text: string, tokens: number): Answer => ({ said: text === '' ? [] : [{ type: 'text', text }], calls: [], cost: { in: tokens, out: 1 }, finish: 'end' });
const until = async (done: () => boolean): Promise<void> => expect(await came(done)).toBe(true);
const pause = (ms: number): Promise<void> => new Promise((wait) => setTimeout(wait, ms));

/** sccode on this home. What a model is asked is answered at once, but for a handoff: that is by hand (`write`). */
function running(home: string) {
  /** Who was asked, how hard to think, and whether for a handoff, in order. */
  const asked: string[] = [];
  const notices: Notice[] = [];
  let write: ((one: Answer | Failure) => void) | undefined;
  const ask = (model: string, { messages }: Question, signal: AbortSignal): Promise<Answer | Failure> => {
    const last = messages.at(-1)!.parts.flatMap((part) => (part.type === 'text' ? [part.text] : [])).join('\n');
    const handoff = [HANDOFF, HANDOFF_SMALLER].some((one) => last.includes(one));
    asked.push(`${model}${handoff ? ' writes' : ''}`);
    if (!handoff) return Promise.resolve(said('Done.', asked.length === 1 ? 50_000 : 3_000));
    return new Promise((done) => {
      write = done;
      signal.addEventListener('abort', () => done({ ...said('', 0), finish: 'stopped' }), { once: true });
    });
  };
  const host = openHost(
    {
      home,
      confinement: { kind: 'none', working: false, why: 'test', wrap: (argv) => [...argv] },
      connect: (name, { thinking, window }) => ({ ...(window === undefined ? {} : { window }), model: { ask: (question, signal) => ask([name, ...(thinking === undefined ? [] : [thinking])].join(' '), question, signal) } }),
      shell: posixShell,
      env: process.env,
      timeZone: 'UTC',
      scheduleEveryMs: 0,
    },
    (notice) => notices.push(notice),
  );
  hosts.push(host);
  return { host, asked, notices, writes: () => write !== undefined, write: (one: Answer | Failure) => write?.(one) };
}

interface Opened {
  readonly model: string;
  readonly modelNext?: string;
  readonly running: boolean;
}

/** A session in a home with `large` (in use), `other` as large, and `small` and `little`, which its conversation does not fit; and `small` chosen in it. */
async function begun() {
  const root = mkdtempSync(join(tmpdir(), 'sccode-modelnext-'));
  made.push(root);
  const project = join(root, 'project');
  mkdirSync(project);
  let [home, homes] = [join(root, 'home-0'), 0];
  let at = running(home);
  const ask = async <A = Record<string, unknown>>(request: Record<string, unknown>): Promise<A> => {
    const answer = await at.host.handle({ id: 1, ...request } as unknown as Request);
    expect(answer).toMatchObject({ ok: true });
    return answer as unknown as A;
  };
  const model = (window: number): object => ({ protocol: 'anthropic', model: 'm', window });
  await ask({ kind: 'save-settings', models: { default: 'large', models: { large: model(200_000), other: model(200_000), small: model(32_000), little: model(32_000) } } });
  const { session } = await ask<{ session: string }>({ kind: 'open', project });
  const lines = (): readonly Line[] => readRecord(sessionFolder(at.host.home, session)).lines;
  const over = (): boolean => at.notices.findLast((notice) => notice.notice === 'turn')?.running === false;
  const its = {
    session,
    ask: <A = Record<string, unknown>>(request: Record<string, unknown>) => ask<A>({ session, ...request }),
    open: () => ask<Opened>({ kind: 'open', session }),
    choose: (name: string) => ask({ kind: 'model', session, name }),
    connections: (change: object) => ask({ kind: 'connections', change }),
    /** Words to it, and its turn over; a handoff asked for on the way is written, or fails, as `written` says. */
    send: async (written: Answer | Failure = said('Handoff: read.', 60_000)): Promise<void> => {
      const before = at.asked.length;
      await ask({ kind: 'send', session, text: 'Go on.' });
      for (let had = before; !over() || at.asked.length === before; await pause(5)) {
        if (at.asked.length === had) continue;
        had = at.asked.length;
        if (at.asked.at(-1)!.endsWith(' writes')) at.write(written);
      }
    },
    over: () => until(over),
    write: (one: Answer | Failure = said('Handoff: read.', 60_000)) => at.write(one),
    writing: () => until(() => at.asked.at(-1)?.endsWith(' writes') === true),
    asked: () => at.asked,
    host: () => at.host,
    /** What was said of the model of the session, but how large its window is. */
    told: () => at.notices.flatMap((notice) => (notice.notice === 'model' ? [notice] : [])),
    lines,
    /** The lines about its model, in order. */
    sets: () => lines().flatMap((line) => (line.kind === 'set' && line.what.startsWith('model') ? [`${line.what} ${String(line.to)}`] : [])),
    /** sccode closed, and started again. */
    close: async () => {
      await at.host.close();
      at = running(home);
    },
    /** The same, from what is on the disk at this moment, as a crash leaves it. */
    crash: async () => {
      const was = at.host;
      const from = home;
      home = join(root, `home-${String((homes += 1))}`);
      asCrashed(from, home);
      rmSync(sessionFolder(openHome(home, ''), session).lock, { recursive: true, force: true });
      await was.close();
      at = running(home);
    },
  };
  await its.send();
  await its.over();
  expect(await its.choose('small')).toMatchObject({ waits: true });
  await its.writing();
  return its;
}

describe('a model that waits for a handoff as sccode ends', () => {
  for (const how of ['close', 'crash'] as const)
    it(`${how === 'close' ? 'closed' : 'in a crash'}: it waits on, nothing is asked by itself, and the next words have the handoff written before they go to it`, async () => {
      const its = await begun();
      await its[how]();
      expect(its.host().carryOn()).toEqual([]);
      expect(await its.open()).toMatchObject({ model: 'large (m)', window: 200_000, modelNext: 'small', running: false });
      await pause(100);
      expect(its.asked()).toEqual([]);
      expect(await its.open()).toMatchObject({ running: false });

      await its.send();
      expect(its.asked()).toEqual(['large writes', 'small']);
      expect(its.told()).toEqual([{ notice: 'model', session: its.session, name: 'small', model: 'small (m)', window: 32_000 }]);
      expect(its.sets()).toEqual(['model large (m)', 'model-next small (m)', 'model small (m)']);
      const after = await its.open();
      expect(after).toMatchObject({ model: 'small (m)', window: 32_000 });
      expect(after).not.toHaveProperty('modelNext');
      expect(check(its.lines()).broken).toEqual([]);

      await its[how]();
      expect(await its.open()).toMatchObject({ model: 'small (m)' });
      expect(await its.open()).not.toHaveProperty('modelNext');
    }, LONG_MS);

  it('closing says nothing of a change that did not come about; however often it is closed, it waits', async () => {
    const its = await begun();
    const told = its.told();
    await its.close();
    expect(told).toEqual([]);
    for (const _again of [1, 2]) {
      expect(await its.open()).toMatchObject({ modelNext: 'small' });
      await its.close();
    }
    expect(its.sets()).toEqual(['model large (m)', 'model-next small (m)']);
  });

  it('a window that comes while the handoff is written is told as well', async () => {
    const its = await begun();
    expect(await its.open()).toMatchObject({ model: 'large (m)', modelNext: 'small', running: true });
  });

  it('chosen again: the handoff is written at once', async () => {
    const its = await begun();
    await its.close();
    await its.open();
    expect(await its.choose('small')).toMatchObject({ waits: true });
    await its.writing();
    its.write();
    await its.over();
    expect(await its.open()).toMatchObject({ model: 'small (m)' });
  });

  it('a goal taken up again by itself: the handoff first, then it goes on with the other', async () => {
    const its = await begun();
    await its.ask({ kind: 'goal', set: { text: 'Read it all.', budget: { turns: 1 } } });
    await its.close();
    expect(its.host().carryOn()).toEqual([its.session]);
    await its.writing();
    its.write();
    await until(() => its.asked().length > 1);
    await its.over();
    expect(its.asked()).toEqual(['large writes', 'small']);
  });
});

describe('no longer waited for once sccode is there again', () => {
  const reopened = async (its: Awaited<ReturnType<typeof begun>>): Promise<Opened> => {
    await its.crash();
    const opened = await its.open();
    expect(opened).not.toHaveProperty('modelNext');
    expect(its.told()).toEqual([]);
    await its.send();
    return opened;
  };

  it('stopped by the person', async () => {
    const its = await begun();
    await its.ask({ kind: 'stop' });
    await its.over();
    expect(its.told()).toEqual([{ notice: 'model', session: its.session, name: 'small', stays: 'stopped' }]);
    expect(await reopened(its)).toMatchObject({ model: 'large (m)' });
    expect(its.asked()).toEqual(['large']);
  });

  it('no handoff could be written', async () => {
    const its = await begun();
    its.write({ failure: 'other', message: 'the service is down' });
    await its.over();
    expect(its.told()).toMatchObject([{ name: 'small', stays: 'failed' }]);
    expect(await reopened(its)).toMatchObject({ model: 'large (m)' });
    expect(its.asked()).toEqual(['large']);
  });

  it('another it fits chosen instead, also the one in use', async () => {
    for (const name of ['other', 'large']) {
      const its = await begun();
      await its.choose(name);
      await its.over();
      expect(await reopened(its)).toMatchObject({ model: `${name} (m)` });
      expect(its.asked()).toEqual([name]);
    }
  });
});

describe('what the person changes while it waits', () => {
  it('another that waits: that one', async () => {
    const its = await begun();
    expect(await its.choose('little')).toMatchObject({ waits: true });
    await its.crash();
    expect(await its.open()).toMatchObject({ modelNext: 'little' });
    await its.send();
    expect(its.asked()).toEqual(['large writes', 'little']);
  });

  it('how hard it thinks: it waits on, over a restart too, and the other thinks so', async () => {
    const its = await begun();
    await its.close();
    await its.open();
    await its.ask({ kind: 'thinking', level: 'high' });
    await its.crash();
    expect(await its.open()).toMatchObject({ model: 'large (m)', modelNext: 'small', thinking: 'high' });
    await its.send();
    expect(its.asked()).toEqual(['large high writes', 'small high']);
    await its.close();
    expect(await its.open()).toMatchObject({ model: 'small (m)', thinking: 'high' });
  });

  it('the one in use, set to another model of its service: it waits on', async () => {
    for (const open of [false, true]) {
      const its = await begun();
      await its.close();
      if (open) await its.open();
      await its.connections({ put: 'large', settings: { protocol: 'anthropic', model: 'm-2', window: 200_000 } });
      expect(await its.open()).toMatchObject({ model: 'large (m-2)', modelNext: 'small' });
      await its.ask({ kind: 'send', text: 'Go on.' });
      await its.writing();
      // The record says by now which it is.
      expect(its.sets().at(-1)).toBe('model-next small (m)');
      await its.crash();
      expect(await its.open()).toMatchObject({ model: 'large (m-2)', modelNext: 'small' });
    }
  });

  const large = { put: 'small', settings: { protocol: 'anthropic', model: 'm', window: 200_000 } };

  it('its window, large enough by now: taken without a handoff, whether sccode was closed at the time or not', async () => {
    for (const open of [false, true]) {
      const its = await begun();
      await its.close();
      if (open) await its.open();
      await its.connections(large);
      expect(await its.open()).toMatchObject({ model: 'small (m)', window: 200_000 });
      expect(await its.open()).not.toHaveProperty('modelNext');
      expect(its.told()).toEqual(open ? [{ notice: 'model', session: its.session, name: 'small', model: 'small (m)', window: 200_000 }] : []);
      await its.send();
      expect(its.asked()).toEqual(['small']);
    }
  });

  it('taken from the settings: not waited for, the one before stays, and that is said once', async () => {
    for (const open of [false, true]) {
      const its = await begun();
      await its.close();
      if (open) await its.open();
      await its.connections({ remove: 'small' });
      for (const _again of [1, 2]) {
        const opened = await its.open();
        expect(opened).toMatchObject({ model: 'large (m)' });
        expect(opened).not.toHaveProperty('modelNext');
        expect(its.told()).toEqual([{ notice: 'model', session: its.session, name: 'small', stays: 'removed', error: 'the model "small" is no longer in the settings' }]);
      }
      await its.send();
      expect(its.asked()).toEqual(['large']);
      await its.close();
      await its.open();
      expect(its.told()).toEqual([]);
    }
  });

  it('taken from the settings while the handoff is written: the one before goes on', async () => {
    const its = await begun();
    await its.connections({ remove: 'small' });
    its.write();
    await its.over();
    expect(its.told()).toMatchObject([{ name: 'small', stays: 'removed' }]);
    expect(await its.open()).toMatchObject({ model: 'large (m)' });
    await its.send();
    expect(its.asked().at(-1)).toBe('large');
  });

  it('the one in use taken from the settings: there is none to write the handoff, and the other is taken at once and writes it itself', async () => {
    for (const open of [false, true]) {
      const its = await begun();
      await its.close();
      if (open) await its.open();
      await its.connections({ remove: 'large' });
      expect(await its.open()).toMatchObject({ model: 'small (m)' });
      expect(await its.open()).not.toHaveProperty('modelNext');
      expect(its.asked()).toEqual([]);
      await its.send();
      expect(its.asked()).toEqual(['small writes', 'small']);
    }
  });
});
