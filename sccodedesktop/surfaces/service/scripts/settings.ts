/** The fake model's part of one area: settings, models, the look of the window. */

import type { HostSetup } from '@sccode/session';

import type { Asked, Connect, Outcome, Script, ScriptKit } from './kit.ts';

export const script: Script = () => undefined;

type Settings = Parameters<Connect>[1];
/**
 * The one short question of a test (`session/connecting.ts`): answered soon, or refused as a service refuses, by the
 * key or the address it is given (`bad` in the key, `nowhere` in the address); late, from an address with `slow` in it.
 */
export function tried(settings: Settings, request: Asked, kit: Pick<ScriptKit, 'wait' | 'cost'>): Promise<Outcome> | undefined {
  if (request.system !== 'Answer with one word.') return undefined;
  return (async () => {
    await kit.wait(settings.baseUrl?.includes('slow') === true ? 2500 : 700);
    if (settings.key?.includes('bad') === true) return { failure: 'other', message: '401 {"error":{"message":"Incorrect API key provided.","type":"invalid_request_error","code":"invalid_api_key"}}' };
    if (settings.baseUrl?.includes('nowhere') === true) return { failure: 'other', message: 'Connection error. getaddrinfo ENOTFOUND' };
    return { said: [{ type: 'text', text: 'OK' }], calls: [], cost: kit.cost(2, 620), finish: 'end' };
  })();
}

/** A service that is overloaded (`down.` in the address): asked again and again, each time after a wait, until it is left. */
export function down(settings: Settings, kit: Pick<ScriptKit, 'wait' | 'live' | 'signal'>): Promise<Outcome> | undefined {
  if (settings.baseUrl?.includes('//down.') !== true) return undefined;
  const message = '529 · overloaded_error: Overloaded';
  return (async (): Promise<Outcome> => {
    for (let attempt = 1; attempt <= 5; attempt += 1) {
      await kit.wait(300);
      kit.live({ kind: 'retry', attempt, of: 5, inMs: 1000, why: 'overloaded', reason: message });
      if (!kit.signal.aborted) await kit.wait(1000);
      if (kit.signal.aborted) return { said: [], calls: [], finish: 'stopped', cost: {} };
    }
    return { failure: 'other', kind: 'overloaded', message, transient: true };
  })();
}

/** What is left of a plan, made up: the program on this computer that knows is never asked in a self-test. Less each time it is asked. */
let planAsked = 0;
export const fakePlanQuota: NonNullable<HostSetup['planQuota']> = async () => {
  planAsked += 1;
  const soon = (hours: number): string => new Date(Date.now() + hours * 3_600_000).toISOString();
  return { program: 'Another agent', quota: { at: new Date().toISOString(), plan: 'plus', email: 'ada@example.com', limits: [{ minutes: 300, left: planAsked === 1 ? 62 : 8, resetsAt: soon(4.2) }, { minutes: 10_080, left: 81, resetsAt: soon(90) }], resets: 1 } };
};
/** What addresses answer with in the self-test: one server on this computer, one gateway, two services that say what is left; nothing else is there. */
export const fakeFetchJson: NonNullable<HostSetup['fetchJson']> = async (url) => {
  await new Promise((done) => setTimeout(done, 500));
  if (url.startsWith('http://127.0.0.1:11434/')) return { data: [{ id: 'local-coder-30b' }, { id: 'local-small-8b' }] };
  if (url.startsWith('https://gateway.example.com/')) return { data: Array.from({ length: 9 }, (_, n) => ({ id: `gateway-model-${String(n + 1)}` })) };
  if (url === 'https://api.deepseek.com/user/balance') return { is_available: true, balance_infos: [{ currency: 'USD', total_balance: '0.00' }, { currency: 'CNY', total_balance: '110.00' }] };
  if (url === 'https://todapi.work/v1/models') return { data: ['deepseek-v4-flash', 'deepseek-v4-pro', 'kimi-k2.6', 'MiniMax-M3'].map((id) => ({ id })) };
  if (url === 'https://todapi.work/v1/usage') return { mode: 'unrestricted', remaining: 12.345, unit: 'USD', balance: 12.345 };
  throw new Error('fetch failed');
};
