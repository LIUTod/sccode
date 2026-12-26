/** Pictures in a session: what is known of whether the model takes them, and a question's going without one, in the record once. */

import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { PICTURE_BYTES } from '@sccode/hands';
import { check } from '@sccode/home/format';
import { openHome } from '@sccode/home/store';
import type { Model, Request } from '@sccode/kernel';
import { PICTURE_BYTES as SENT_BYTES } from '@sccode/model';
import { afterEach, describe, expect, it } from 'vitest';

import { openHost } from './host.ts';
import type { Response } from './protocol.ts';
import { APP_SEED, openSession } from './session.ts';
import { posixShell } from './testing.ts';

const undo: (() => unknown)[] = [];
afterEach(async () => {
  for (const one of undo.splice(0).toReversed()) await one();
});
const folder = (): string => {
  const root = mkdtempSync(join(tmpdir(), 'sccode-pictures-'));
  undo.push(() => rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }));
  mkdirSync(join(root, 'project'));
  return root;
};
const notShutIn = { kind: 'none', working: false, why: 'test', wrap: (argv: readonly string[]) => [...argv] } as const;

describe('a picture a question went without', () => {
  it('is in the record once for each model, by its place in the session, however often it is asked', async () => {
    const root = folder();
    const home = openHome(join(root, '.sccode'), APP_SEED);
    // What the model side says of every picture it is given (`model/pictures.ts`).
    const blind: Model = {
      ask: async (request: Request) => ({ said: [{ type: 'text', text: 'ok' }], calls: [], finish: 'end', cost: { in: 1, out: 1, unseen: request.messages.flatMap((message) => message.parts.flatMap((part) => (part.type === 'image' ? [{ path: part.path, why: 'model' as const }] : []))) } }),
    };
    const options = { home, project: join(root, 'project'), confinement: notShutIn, shell: posixShell, env: process.env, timeZone: 'UTC', app: 'test', modelName: 'a (ma)' };
    const session = openSession({ ...options, model: blind });
    writeFileSync(join(session.folder.files, 'one.png'), 'x');
    const picture = (name: string) => ({ type: 'image' as const, path: `files/${name}.png` });
    await session.send('Look.', [picture('one')]);
    await session.send('And?');
    await session.send('This one too.', [picture('two')]);
    const unseen = (lines = session.lines()): unknown[] => lines.flatMap((line) => (line.kind === 'model' ? [line.unseen] : []));
    expect(unseen()).toEqual([[{ path: 'files/one.png', why: 'model' }], undefined, [{ path: 'files/two.png', why: 'model' }]]);
    session.setModel(blind, 'b (mb)');
    await session.send('And you?');
    expect(unseen().at(-1)).toEqual([{ path: 'files/one.png', why: 'model' }, { path: 'files/two.png', why: 'model' }]);
    expect(check(session.lines()).broken).toEqual([]);
    const { id } = session;
    await session.close();
    // Opened again: said before, not said again.
    const again = openSession({ ...options, model: blind, id, modelName: 'b (mb)' });
    undo.push(() => again.close());
    await again.send('Still there?');
    expect(unseen(again.lines()).at(-1)).toBeUndefined();
  });

  it('is told of a model chosen while another answered, though sccode closed before it was asked', async () => {
    const root = folder();
    const home = openHome(join(root, '.sccode'), APP_SEED);
    let chosen: (() => void) | undefined;
    const blind: Model = {
      ask: async (request: Request) => {
        chosen?.();
        return { said: [{ type: 'text', text: 'ok' }], calls: [], finish: 'end', cost: { in: 1, out: 1, unseen: request.messages.flatMap((message) => message.parts.flatMap((part) => (part.type === 'image' ? [{ path: part.path, why: 'model' as const }] : []))) } };
      },
    };
    const options = { home, project: join(root, 'project'), confinement: notShutIn, shell: posixShell, env: process.env, timeZone: 'UTC', app: 'test', model: blind };
    const session = openSession({ ...options, modelName: 'a (ma)' });
    writeFileSync(join(session.folder.files, 'one.png'), 'x');
    chosen = () => session.setModel(blind, 'b (mb)');
    await session.send('Look.', [{ type: 'image', path: 'files/one.png' }]);
    chosen = undefined;
    const { id } = session;
    await session.close();
    const again = openSession({ ...options, id, modelName: 'b (mb)' });
    undo.push(() => again.close());
    await again.send('And you?');
    expect(again.lines().flatMap((line) => (line.kind === 'model' ? [[line.asked, line.unseen?.length]] : []))).toEqual([['a (ma)', 1], ['b (mb)', 1]]);
  });
});

describe('whether a model takes pictures', () => {
  const model = (id: string, input: readonly string[]): Record<string, unknown> => ({ id, reasoning: false, modalities: { input, output: ['text'] } });
  const CATALOG = {
    one: { id: 'one', name: 'One', npm: '@ai-sdk/openai-compatible', api: 'https://one.example/v1', models: { sees: model('sees', ['text', 'image']), words: model('words', ['text']), either: model('either', ['text']) } },
    two: { id: 'two', name: 'Two', npm: '@ai-sdk/openai-compatible', api: 'https://two.example/v1', models: { 'maker/words': model('maker/words', ['text']), 'maker/either': model('maker/either', ['text', 'image']) } },
  };

  it('is what its connection says, else what the catalogue does: at its address, or everywhere the same', async () => {
    const root = folder();
    mkdirSync(join(root, '.sccode', 'derived'), { recursive: true });
    writeFileSync(join(root, '.sccode', 'derived', 'model-catalog.json'), JSON.stringify({ at: new Date().toISOString(), catalog: CATALOG }));
    const at = (id: string, baseUrl: string, more = {}) => ({ protocol: 'openai', model: id, baseUrl, ...more });
    const models = {
      sees: at('sees', 'https://one.example/v1'),
      words: at('words', 'https://one.example/v1'),
      corrected: at('words', 'https://one.example/v1', { pictures: true }),
      elsewhere: at('words', 'https://gateway.example/v1'),
      either: at('either', 'https://gateway.example/v1'),
      unknown: at('nobody-knows', 'http://127.0.0.1:1234/v1'),
    };
    writeFileSync(join(root, '.sccode', 'models.json'), JSON.stringify({ default: 'sees', models }));
    const made: Record<string, unknown> = {};
    const host = openHost({ home: join(root, '.sccode'), confinement: notShutIn, connect: (name, settings) => ((made[name] = settings.pictures), { model: { ask: async () => ({ failure: 'other', message: '' }) } }), shell: posixShell, env: process.env, timeZone: 'UTC', scheduleEveryMs: 0 }, () => {});
    undo.push(() => host.close());
    const { settings } = (await host.handle({ id: 1, kind: 'settings' })) as Extract<Response, { settings: unknown }>;
    const known = { sees: true, words: false, corrected: true, elsewhere: false, either: undefined, unknown: undefined };
    expect(Object.fromEntries(Object.entries(settings.models).map(([name, one]) => [name, one.sees]))).toEqual(known);
    // Not written into what the person set, and what the model is made with.
    expect(settings.models['words']?.pictures).toBeUndefined();
    const { session } = (await host.handle({ id: 2, kind: 'open', project: join(root, 'project') })) as Extract<Response, { lines: unknown }>;
    for (const name of Object.keys(models)) await host.handle({ id: 3, kind: 'model', session, name });
    expect(made).toMatchObject(known);
  });

  it('the largest picture a hand gives is one the model side sends', () => {
    expect(PICTURE_BYTES).toBe(SENT_BYTES);
  });
});
