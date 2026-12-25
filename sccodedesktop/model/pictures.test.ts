/** Pictures never keep a conversation from going on: which go with a question, what stands for the others, what a refusal teaches. */

import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import type { Message as Said } from '@sccode/home/format';
import type { Request } from '@sccode/kernel';

import { connect, forgetAnswered, modelOf, takesPictures } from './connect.ts';
import { firstSent, MOST_PICTURES } from './pictures.ts';
import { APIRequestTooLargeError, APIStatusError } from './wire/errors.ts';
import type { Message } from './wire/message.ts';
import type { ChatProvider, StreamedMessage } from './wire/provider.ts';

const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(24)]);
const JPEG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(24)]);

let dir: string;
beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), 'sccode-pictures-'));
});
afterAll(() => rmSync(dir, { recursive: true, force: true }));
const file = (name: string, bytes: Buffer = PNG): string => {
  writeFileSync(join(dir, name), bytes);
  return join(dir, name);
};

const once = { retries: 0, sleep: async () => undefined };
const source = { session: 's', line: 0 };
const shows = (...paths: string[]): Said => ({ role: 'user', who: 'person', parts: [{ type: 'text', text: 'Look.' }, ...paths.map((path) => ({ type: 'image' as const, path, name: `my ${path.slice(dir.length + 1)}` }))], source });
const says = (text: string): Said => ({ role: 'user', who: 'person', parts: [{ type: 'text', text }], source });
const asked = (...messages: Said[]): Request => ({ system: 'S', tools: [], messages });

/** Answers `ok` to a question it likes; what it was sent each time: `P` for a picture, else the words. */
function service(refuse: (pictures: number, sent: readonly string[]) => Error | undefined) {
  const sent: string[][] = [];
  const provider: ChatProvider = {
    name: 'scripted',
    modelName: 'm',
    thinkingEffort: null,
    withThinking: () => provider,
    async generate(_system, _tools, history: Message[]): Promise<StreamedMessage> {
      const parts = history.flatMap((message) => message.content.map((part) => (part.type === 'image_url' ? 'P' : part.type === 'text' ? part.text : part.type)));
      sent.push(parts);
      const no = refuse(parts.filter((part) => part === 'P').length, parts);
      if (no !== undefined) throw no;
      return { async *[Symbol.asyncIterator]() { yield { type: 'text' as const, text: 'ok' }; }, id: 'r', model: 'm', usage: null, finishReason: 'completed', rawFinishReason: null };
    },
  };
  return { provider, sent };
}
const ask = (model: ReturnType<typeof modelOf>, ...messages: Said[]) => model.ask(asked(...messages), new AbortController().signal, () => undefined);

describe('a service that refuses pictures', () => {
  it('that takes none is asked again without them, and never sent one again', async () => {
    const { provider, sent } = service((pictures) => (pictures > 0 ? new APIStatusError(400, 'This model does not support image input.', null) : undefined));
    const model = modelOf(provider, once);
    const shot = file('shot.png');
    const answer = await ask(model, shows(shot));
    expect(answer).toMatchObject({ said: [{ type: 'text', text: 'ok' }], cost: { unseen: [{ path: shot, why: 'model' }] } });
    expect(sent.map((parts) => parts.includes('P'))).toEqual([true, false]);
    expect(sent[1]![1]).toBe(`(picture "my shot.png": ${shot}; not sent: the model service refused it (This model does not support image input.))`);
    // From here on it is known of the model, whatever the picture.
    await ask(model, shows(shot), shows(file('other.png')));
    expect(sent).toHaveLength(3);
    expect(sent[2]!.at(-1)).toContain('not sent: this model takes no pictures');
  });

  it('that says so without naming pictures is found out the same way', async () => {
    const { provider, sent } = service((pictures) => (pictures > 0 ? new APIStatusError(400, 'messages[0].content: input should be a valid string', null) : undefined));
    const model = modelOf(provider, once);
    expect(await ask(model, shows(file('a.png')))).toMatchObject({ said: [{ text: 'ok' }] });
    // One refusal may have been that picture's; a second with none ever taken is the model's.
    expect(await ask(model, shows(file('a.png')), shows(file('b.png')))).toMatchObject({ said: [{ text: 'ok' }] });
    await ask(model, shows(file('c.png')));
    expect(sent.map((parts) => parts.includes('P'))).toEqual([true, false, true, false, false]);
  });

  it('refuses one of them: that one alone is left out, those it took before go on', async () => {
    const bad = file('bad.png');
    const { provider, sent } = service((_, parts) => (parts.length > 3 && parts.at(-1) === 'P' && parts.length === 4 ? new APIStatusError(400, 'image exceeds 8000 pixels', null) : undefined));
    const model = modelOf(provider, once);
    await ask(model, shows(file('good.png')));
    const answer = await ask(model, shows(file('good.png')), shows(bad));
    expect(answer).toMatchObject({ said: [{ text: 'ok' }], cost: { unseen: [{ path: bad, why: 'refused' }] } });
    expect(sent.at(-1)![1]).toBe('P');
    expect(sent.at(-1)![3]).toContain('refused it (image exceeds 8000 pixels)');
  });

  it('a conversation too long, said through a gateway, is not laid on its pictures', async () => {
    const raw = JSON.stringify({ error: { message: 'prompt is too long: 210000 tokens > 200000 maximum' } });
    const no = Object.assign(new APIStatusError(400, '400 Provider returned error', null), { cause: { error: { message: 'Provider returned error', code: 400, metadata: { raw } } } });
    const { provider, sent } = service(() => no);
    expect(await ask(modelOf(provider, once), shows(file('a.png')))).toMatchObject({ failure: 'full', kind: 'too-large' });
    expect(sent).toHaveLength(1);
  });

  it('takes fewer at a time: as many as it says', async () => {
    const { provider, sent } = service((pictures) => (pictures > 5 ? new APIStatusError(400, 'At most 5 images may be provided in one request.', null) : undefined));
    const model = modelOf(provider, once);
    const paths = Array.from({ length: 8 }, (_, n) => file(`n${String(n)}.png`));
    expect(await ask(model, ...paths.map((path) => shows(path)))).toMatchObject({ said: [{ text: 'ok' }] });
    expect(sent.at(-1)!.at(-1)).toBe('P');
    const count = sent.at(-1)!.filter((part) => part === 'P').length;
    expect(count).toBeGreaterThan(0);
    expect(count).toBeLessThanOrEqual(5);
  });

  it('finds the request too large: half as much goes, and the answer comes', async () => {
    const { provider, sent } = service((pictures) => (pictures > 2 ? new APIRequestTooLargeError(413, '413 Request Entity Too Large', null) : undefined));
    const model = modelOf(provider, once);
    expect(await ask(model, ...['w', 'x', 'y', 'z'].map((name) => shows(file(`${name}.png`))))).toMatchObject({ said: [{ text: 'ok' }] });
    expect(sent.at(-1)!.at(-1)).toBe('P');
  });

  it('a failure that is not the pictures\' is told as it is: the key, a model that is not there, too long for its window', async () => {
    for (const [status, words, failure] of [[401, 'invalid key', 'unavailable'], [402, 'no credit', 'other'], [400, 'maximum context length is 1000 tokens', 'full']] as const) {
      const { provider, sent } = service(() => new APIStatusError(status, words, null));
      expect(await ask(modelOf(provider, once), shows(file('a.png')))).toMatchObject({ failure });
      expect(sent).toHaveLength(1);
    }
    // Refused with and without them: the refusal is what is told.
    const { provider, sent } = service(() => new APIStatusError(400, 'temperature is not allowed', null));
    expect(await ask(modelOf(provider, once), shows(file('a.png')))).toMatchObject({ failure: 'refused', message: expect.stringContaining('temperature') });
    expect(sent).toHaveLength(2);
  });
});

describe('what is known before it is asked', () => {
  it('a connection that takes no pictures is not sent any; one that does is; both are remembered', async () => {
    const bodies: string[] = [];
    const server = createServer((request, response) => {
      const chunks: Buffer[] = [];
      request.on('data', (chunk: Buffer) => chunks.push(chunk));
      request.on('end', () => {
        const body = Buffer.concat(chunks).toString();
        bodies.push(body);
        if (body.includes('"image_url"') && body.includes('text-model')) {
          response.writeHead(400, { 'content-type': 'application/json' });
          return response.end('{"error":{"message":"unknown variant `image_url`, expected `text`","type":"invalid_request_error"}}');
        }
        response.writeHead(200, { 'content-type': 'text/event-stream' });
        return response.end('data: {"id":"1","choices":[{"index":0,"delta":{"content":"ok"},"finish_reason":"stop"}]}\n\ndata: [DONE]\n\n');
      });
    });
    await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
    try {
      const baseUrl = `http://127.0.0.1:${String((server.address() as AddressInfo).port)}/v1`;
      const shot = file('shot.png');
      const blind = { protocol: 'openai', model: 'blind', baseUrl, key: 'k', pictures: false } as const;
      expect(await ask(connect(blind, once).model, shows(shot))).toMatchObject({ cost: { unseen: [{ path: shot, why: 'model' }] } });
      expect(bodies.at(-1)).not.toContain('image_url');
      const seeing = { ...blind, model: 'seeing', pictures: true } as const;
      await ask(connect(seeing, once).model, shows(shot));
      expect(bodies.at(-1)).toContain('data:image/png;base64');
      // Nothing known of it: sent once, refused, and known from then on, in every session.
      const other = { protocol: 'openai', model: 'text-model', baseUrl, key: 'k' } as const;
      expect(takesPictures(other)).toBeUndefined();
      expect(await ask(connect(other, once).model, shows(shot))).toMatchObject({ said: [{ text: 'ok' }] });
      expect(takesPictures(other)).toBe(false);
      const before = bodies.length;
      await ask(connect(other, once).model, shows(shot));
      expect(bodies.length - before).toBe(1);
      forgetAnswered();
      expect(takesPictures(other)).toBeUndefined();
    } finally {
      server.close();
    }
  });

  it('a picture that is gone, too large, or no picture is said in words, and the question goes', async () => {
    const { provider, sent } = service(() => undefined);
    const answer = await ask(modelOf(provider, once), shows(join(dir, 'gone.png'), file('heavy.png', Buffer.concat([PNG, Buffer.alloc(4_000_000)])), file('text.png', Buffer.from('hello, not a picture'))));
    expect(answer).toMatchObject({ said: [{ text: 'ok' }], cost: { unseen: [{ why: 'gone' }, { why: 'large' }, { why: 'format' }] } });
    expect(sent[0]!.slice(1)).toEqual([expect.stringContaining('not there any more'), expect.stringContaining('4.0 MB; the model services take at most 3.8 MB'), expect.stringContaining('not a PNG, JPEG, GIF or WebP file')]);
  });

  it('goes as what it is, whatever its name says; a drive is not an address', async () => {
    const kinds: string[] = [];
    const { provider } = service(() => undefined);
    const watching: ChatProvider = { ...provider, generate: (system, tools, history, options) => (kinds.push(...history.flatMap((message) => message.content.map((part) => (part.type === 'image_url' ? part.imageUrl.url.slice(0, 22) : part.type === 'text' ? part.text : '')))), provider.generate(system, tools, history, options)) };
    await ask(modelOf(watching, once), shows(file('really.png', JPEG), 'https://example.com/a.png', 'C:\\Users\\me\\files\\a.png'));
    expect(kinds.slice(1)).toEqual(['data:image/jpeg;base64', 'https://example.com/a.', expect.stringContaining('not there any more')]);
  });
});

describe('the newest go', () => {
  const alone = (count: number, bytes = 1) => Array.from({ length: count }, (_, message) => ({ message, bytes }));
  it('at most so many, and the same ones for question after question', () => {
    const starts = Array.from({ length: 61 }, (_, count) => firstSent(alone(count), MOST_PICTURES, 1e9));
    for (const [count, from] of starts.entries()) expect(count - from).toBeLessThanOrEqual(MOST_PICTURES);
    // Sixty pictures, one a question: what goes first changed four times, not forty.
    expect(new Set(starts)).toEqual(new Set([0, 11, 22, 33, 44]));
  });
  it('at most so heavy', () => {
    expect(firstSent(alone(7, 3), 20, 20)).toBe(4);
    expect(firstSent(alone(1, 30), 20, 20)).toBe(0);
  });
  it('what came with the same words stays together while it fits', () => {
    const before = alone(8);
    const together = Array.from({ length: 15 }, () => ({ message: 100, bytes: 1 }));
    expect(firstSent([...before, ...together], 20, 1e9)).toBe(8);
    expect(firstSent(Array.from({ length: 25 }, () => ({ message: 1, bytes: 1 })), 20, 1e9)).toBe(5);
  });
  it('the older ones are named in words, the same words each time', async () => {
    const { provider, sent } = service(() => undefined);
    const model = modelOf(provider, once);
    const messages = Array.from({ length: 23 }, (_, n) => shows(file(`p${String(n)}.png`)));
    await ask(model, ...messages);
    const answer = await ask(model, ...messages, says('And?'));
    expect(sent[1]!.slice(0, sent[0]!.length)).toEqual(sent[0]);
    expect(sent[0]!.filter((part) => part === 'P')).toHaveLength(12);
    expect(sent[0]![1]).toContain('only the newest pictures of the conversation go with a question');
    expect('cost' in answer && answer.cost?.unseen).toBeFalsy();
  });
});
