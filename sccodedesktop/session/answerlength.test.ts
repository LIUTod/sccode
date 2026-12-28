/**
 * How long an answer may be in a long conversation, from the session to the wire: by what the service itself counted,
 * so that a turn does not end for want of room while the window has it.
 */

import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterAll, afterEach, describe, expect, it, vi } from 'vitest';

import { openHome } from '@sccode/home/store';
import { connect, forgetAnswered } from '@sccode/model';

import { APP_SEED, openSession, type Session } from './session.ts';
import { openSide } from './side.ts';
import { posixShell } from './testing.ts';

const made: string[] = [];
const open: Session[] = [];
afterEach(() => (vi.unstubAllGlobals(), forgetAnswered()));
afterAll(async () => {
  for (const session of open) await session.close();
  for (const dir of made) rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
});

const WINDOW = 200_000;
/** What the instructions and the tools take, near enough. */
const BESIDE = 8_000;
/** Tokens the model thinks before its first word. */
const THINKS = 6_000;
/** As one service says it counts: 0.3 of a token a letter, 0.6 a Chinese character. */
const LETTER = 0.3;
const HANZI = 0.6;
const tokensIn = (text: string): number => {
  const letters = text.replace(/[^\0-\x7f]/g, '').length;
  return Math.round(letters * LETTER + (text.length - letters) * HANZI);
};

interface Asked {
  readonly used: number;
  readonly most: number | undefined;
  readonly cut: boolean;
}

/** A service that ends an answer at the length asked for, and refuses one its window has no room for. `counts`: what it says it counted, of what it did; undefined: it says nothing of it. */
function service(protocol: 'anthropic' | 'openai', counts: (used: number) => number | undefined = (used) => used): Asked[] {
  const asked: Asked[] = [];
  vi.stubGlobal('fetch', async (...args: Parameters<typeof fetch>) => {
    const body = (await new Request(...args).json()) as { readonly messages: unknown; readonly max_tokens?: number; readonly max_completion_tokens?: number };
    const used = tokensIn(JSON.stringify(body.messages)) + BESIDE;
    const most = body.max_tokens ?? body.max_completion_tokens;
    if (used + (most ?? 0) > WINDOW) {
      const message = `input length and \`max_tokens\` exceed context limit: ${used} + ${most ?? 0} > ${WINDOW}, decrease input length or \`max_tokens\` and try again`;
      asked.push({ used, most, cut: false });
      return new Response(JSON.stringify({ type: 'error', error: { type: 'invalid_request_error', message } }), { status: 400, headers: { 'content-type': 'application/json' } });
    }
    const gives = Math.min(most ?? 32_000, WINDOW - used);
    const cut = gives < THINKS;
    asked.push({ used, most, cut });
    const out = cut ? gives : THINKS;
    const counted = counts(used);
    const anthropic = [
      { type: 'message_start', message: { id: 'm', model: 'm', ...(counted === undefined ? {} : { usage: { input_tokens: counted, output_tokens: 1 } }) } },
      { type: 'content_block_start', index: 0, content_block: cut ? { type: 'thinking', thinking: '', signature: '' } : { type: 'text', text: '' } },
      { type: 'content_block_delta', index: 0, delta: cut ? { type: 'thinking_delta', thinking: '想' } : { type: 'text_delta', text: '好' } },
      { type: 'content_block_stop', index: 0 },
      { type: 'message_delta', delta: { stop_reason: cut ? 'max_tokens' : 'end_turn' }, ...(counted === undefined ? {} : { usage: { output_tokens: out } }) },
      { type: 'message_stop' },
    ].map((data) => `event: ${data.type}\ndata: ${JSON.stringify(data)}\n\n`);
    const openai = [
      { id: 'c', model: 'm', choices: [{ index: 0, delta: cut ? { reasoning_content: '想' } : { content: '好' }, finish_reason: null }] },
      { id: 'c', choices: [{ index: 0, delta: {}, finish_reason: cut ? 'length' : 'stop' }] },
      { id: 'c', choices: [], ...(counted === undefined ? {} : { usage: { prompt_tokens: counted, completion_tokens: out } }) },
    ].map((data) => `data: ${JSON.stringify(data)}\n\n`);
    return new Response((protocol === 'anthropic' ? anthropic : [...openai, 'data: [DONE]\n\n']).join(''), { status: 200, headers: { 'content-type': 'text/event-stream' } });
  });
  return asked;
}

function talk(protocol: 'anthropic' | 'openai'): Session {
  const root = mkdtempSync(join(tmpdir(), 'sccode-length-'));
  made.push(root);
  const project = join(root, 'project');
  mkdirSync(project);
  const { model } = connect({ protocol, model: 'm', baseUrl: 'https://service.example/v1', key: 'k', output: 65_536, window: WINDOW }, { retries: 0, sleep: async () => {} });
  const session = openSession({
    home: openHome(join(root, '.sccode'), APP_SEED),
    project,
    model,
    window: WINDOW,
    snapshots: false,
    confinement: { kind: 'none', working: false, why: 'test', wrap: (argv) => [...argv] },
    shell: posixShell,
    env: process.env,
    timeZone: 'UTC',
    app: 'sccode test',
  });
  open.push(session);
  return session;
}

/** So much of the window filled, with the instructions and tools: in Chinese, or as code is written. */
const filled = (part: number, of: 'hanzi' | 'letters'): string => (of === 'hanzi' ? '字'.repeat(Math.round((WINDOW * part - BESIDE) / HANZI)) : 'x'.repeat(Math.round((WINDOW * part - BESIDE) / LETTER)));

describe('how long an answer may be in a long conversation', () => {
  for (const protocol of ['anthropic', 'openai'] as const) {
    for (const of of ['hanzi', 'letters'] as const) {
      it(`${protocol}, ${of}: what the window has room for by the count of the service, and the turn comes to its end`, async () => {
        for (const part of [0.6, 0.7, 0.75]) {
          forgetAnswered();
          const asked = service(protocol);
          const session = talk(protocol);
          await session.send(filled(part, of));
          const from = asked.length;
          expect(await session.send('继续，把剩下的做完。')).toEqual({ reason: 'done' });
          const second = asked.slice(from);
          expect(second, `at ${part}`).toHaveLength(1);
          const { used, most, cut } = second[0]!;
          expect(cut).toBe(false);
          // Rather less than all of it: what it thought before is counted, though it may not go back.
          expect(most, `at ${part}`).toBeGreaterThan(Math.min(65_536, WINDOW - used) * 0.75);
          expect(used + most!).toBeLessThanOrEqual(WINDOW);
        }
      });
    }
  }

  it('the handoff, asked for when the window is nearly full, has the room that is left', async () => {
    const asked = service('anthropic');
    const session = talk('anthropic');
    await session.send(filled(0.76, 'hanzi'));
    const from = asked.length;
    expect(await session.send('字'.repeat(16_000))).toEqual({ reason: 'done' });
    const handoff = asked[from]!;
    expect(session.lines().some((line) => line.kind === 'forgot' && line.by === 'agent')).toBe(true);
    expect(handoff.cut).toBe(false);
    expect(handoff.used).toBeGreaterThan(WINDOW * 0.8);
    expect(handoff.most).toBeGreaterThan((WINDOW - handoff.used) * 0.6);
    expect(asked.filter(({ cut }) => cut)).toHaveLength(asked.slice(0, from).filter(({ cut }) => cut).length);
  });

  it('a service that counts less than it takes: refused with the length, the same question is asked with a careful one', async () => {
    const asked = service('anthropic', (used) => Math.round(used / 3));
    const session = talk('anthropic');
    await session.send(filled(0.75, 'letters'));
    const from = asked.length;
    expect(await session.send('go on')).toEqual({ reason: 'done' });
    const [first, second, ...rest] = asked.slice(from);
    expect(first!.used + first!.most!).toBeGreaterThan(WINDOW);
    expect(second!.used + second!.most!).toBeLessThanOrEqual(WINDOW);
    expect(second!.cut).toBe(false);
    expect(rest).toEqual([]);
  });

  it('a side question has the room its conversation has, and one that follows it in the same line has what is left beside all said there', async () => {
    for (const protocol of ['anthropic', 'openai'] as const) {
      for (const part of [0.6, 0.7, 0.75]) {
        forgetAnswered();
        const asked = service(protocol);
        const session = talk(protocol);
        await session.send(filled(part, 'hanzi'));
        await session.send('继续。');
        const side = openSide(session.aside(), () => {});
        // The second is so long itself that the window would not hold the answer were it left out of the count.
        for (const words of ['做到哪了？', '字'.repeat(25_000)]) {
          const from = asked.length;
          expect.soft(await side.ask(words), `${protocol} at ${part}`).toEqual({ reason: 'done' });
          expect.soft(asked.slice(from), `${protocol} at ${part}`).toHaveLength(1);
          const { used, most = 65_536, cut } = asked[from]!;
          expect.soft(cut, `${protocol} at ${part}`).toBe(false);
          // What was thought before is counted, though it may not go back; what the service has not counted yet goes by its length, rather more than it is.
          expect.soft(most, `${protocol} at ${part}`).toBeGreaterThan(Math.min(65_536, WINDOW - used - THINKS - words.length * (1 - HANZI)) * 0.75);
          expect.soft(used + (asked[from]!.most ?? 0), `${protocol} at ${part}`).toBeLessThanOrEqual(WINDOW);
        }
        await side.close();
      }
    }
  });

  for (const protocol of ['anthropic', 'openai'] as const) {
    it(`${protocol}: a service that says nothing of what it counted is worked with, up to the handoff and past it`, async () => {
      const asked = service(protocol, () => undefined);
      const session = talk(protocol);
      const forgot = (): boolean => session.lines().some((line) => line.kind === 'forgot');
      // By its length alone the conversation is thought larger than it is: that is what the handoff is asked for by.
      const more = 'x'.repeat(Math.round((WINDOW * 0.02) / LETTER));
      await session.send(filled(0.6, 'letters'));
      for (let n = 0; n < 12 && !forgot(); n += 1) expect(await session.send(more)).toEqual({ reason: 'done' });
      expect(forgot()).toBe(true);
      expect(asked.filter(({ cut }) => cut)).toEqual([]);
      expect(Math.min(...asked.map(({ most }) => most ?? Infinity))).toBeGreaterThan(8_000);
    });
  }
});
