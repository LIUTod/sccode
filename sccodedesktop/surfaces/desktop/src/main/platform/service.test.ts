import { existsSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterAll, describe, expect, it } from 'vitest';

import { startService, type Service } from '@sccode/service';
import { connectService } from '@sccode/service/client';

import { atWork, gone } from './service.ts';

const root = mkdtempSync(join(tmpdir(), 'scp-'));
const services: Service[] = [];
afterAll(async () => {
  for (const service of services) await service.close();
  rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
});
let made = 0;
const homeOf = (): string => join(root, String((made += 1)));
/** A model that answers once it is let. */
const starts = async (home: string, answers: Promise<void>): Promise<Service> => {
  const ask = async (): Promise<never> => {
    await answers;
    return { said: [{ type: 'text', text: 'done' }], calls: [], cost: { in: 1, out: 1 }, finish: 'end' } as never;
  };
  const service = await startService({ home, stay: true, host: { connect: () => ({ model: { ask } }), scheduleEveryMs: 0 } });
  services.push(service);
  return service;
};

describe('the service, before the program it runs from is replaced', () => {
  it('none there: nothing is at work, and nothing has to leave', async () => {
    const home = homeOf();
    expect(await atWork(home)).toBe(0);
    expect(await gone(home)).toBe(true);
  });

  it('says whether a turn is under way, and leaves when asked with nothing under way', async () => {
    const home = homeOf();
    const project = join(root, 'p');
    mkdirSync(project, { recursive: true });
    let finish!: () => void;
    const service = await starts(home, new Promise((done) => (finish = done)));
    const heard: { id?: number; session?: string; notice?: string; running?: unknown }[] = [];
    const link = await connectService(service.socket, (message) => heard.push(message as never), () => undefined);
    const until = async (what: () => boolean): Promise<void> => {
      for (const end = Date.now() + 5000; !what() && Date.now() < end; ) await new Promise((done) => setTimeout(done, 10));
      expect(what()).toBe(true);
    };
    link.send({ id: 0, kind: 'save-settings', models: { default: 'm', models: { m: { protocol: 'anthropic', model: 'x' } } } });
    await until(() => heard.some((one) => one.id === 0));
    link.send({ id: 1, kind: 'open', project });
    await until(() => heard.some((one) => one.id === 1));
    link.send({ id: 2, kind: 'send', session: heard.find((one) => one.id === 1)!.session, text: 'hi' });
    await until(() => heard.some((one) => one.notice === 'turn' && one.running === true));
    expect(await atWork(home)).toBe(1);
    // It does not leave in the middle of it.
    expect(await gone(home, 300)).toBe(false);
    finish();
    await until(() => !existsSync(join(home, 'service.lock')));
    expect(await atWork(home)).toBe(0);
    link.close();
  });
});
