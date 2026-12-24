/** Moving over from the earlier app: its connections, outside services and schedules. Every old home here is made up. */

import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { check, constantFrom, property } from 'fast-check';
import { afterAll, describe, expect, it } from 'vitest';

import type { Confinement } from '@sccode/hands';
import { next } from '@sccode/home/store';

import { everyOf } from '../from-scream-code-setup.ts';
import { openHost, type Host } from '../host.ts';
import type { Notice, Request, Response } from '../protocol.ts';

const made: string[] = [];
const hosts: Host[] = [];
afterAll(async () => {
  for (const host of hosts) await host.close();
  for (const dir of made) rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
});

const NOW = new Date('2026-12-23T04:00:00.000Z');
/** Everything in the old home that no answer, notice or problem may hold. */
const SECRETS = ['sk-ant-first', 'sk-ant-second', 'sk-relay', 'sk-from-env', 'tok-env', 'tok-args', 'tok-header', 'tok-url', 'refresh-me', 'hdr-secret', 'google-key'];

function world(old: { readonly config?: string; readonly mcp?: string; readonly jobs?: string } = {}) {
  const root = mkdtempSync(join(tmpdir(), 'sccode-moving-'));
  made.push(root);
  const oldHome = join(root, 'old');
  const project = join(root, 'shop');
  mkdirSync(join(oldHome, 'host'), { recursive: true });
  mkdirSync(project);
  if (old.config !== undefined) writeFileSync(join(oldHome, 'config.toml'), old.config);
  if (old.mcp !== undefined) writeFileSync(join(oldHome, 'mcp.json'), old.mcp);
  if (old.jobs !== undefined) writeFileSync(join(oldHome, 'host', 'jobs.json'), old.jobs.replaceAll('PROJECT', JSON.stringify(project).slice(1, -1)));
  const home = join(root, 'home');
  const told: Notice[] = [];
  const confinement: Confinement = { kind: 'none', working: false, wrap: (command) => [...command] };
  const host = openHost({ home, oldHome, confinement, now: () => NOW, timeZone: 'Asia/Shanghai' }, (notice) => void told.push(notice));
  hosts.push(host);
  let id = 0;
  const answers: unknown[] = [];
  const ask = async (request: Record<string, unknown> & { readonly kind: string }): Promise<Response> => {
    id += 1;
    const answer = await host.handle({ id, ...request } as unknown as Request);
    answers.push(answer);
    return answer;
  };
  const file = (name: string): unknown => JSON.parse(readFileSync(join(home, name), 'utf8')) as unknown;
  /** Nothing the faces were told holds a key. */
  const clean = (): void => {
    const all = JSON.stringify([answers, told]);
    for (const secret of SECRETS) expect(all).not.toContain(secret);
  };
  return { root, oldHome, home, project, told, ask, file, clean };
}

const CONFIG = `# written by hand
default_model = "relay/large"
default_provider = "relay"

[providers.anthropic]
type = "anthropic"
api_key = ["sk-ant-first", "sk-ant-second"]

[providers.relay]
type = "openai"
base_url = "https://user:sk-relay@relay.example/v1"
api_key = "sk-relay"
custom_headers = { "X-Team" = "hdr-secret" }

[providers.google]
type = "google-genai"
env = { GOOGLE_API_KEY = "google-key" }

[providers.own]
type = "scream"
api_key = "sk-from-env"

[providers.signed]
type = "openai_responses"
oauth = { storage = "file", key = "signed" }

[models."relay/large"]
provider = "relay"
model = "vendor-large"
max_context_size = 200000
max_output_size = 16000
capabilities = ["image_in", "thinking"]

[models."claude (main)"]
provider = "anthropic"
model = "claude-opus-5-6"
max_context_size = 200000

[models.gem]
provider = "google"
model = "gemini-x"
maxContextSize = 1000000

[models.gateway]
provider = "own"
model = "k"
max_context_size = 1000

[models.signed]
provider = "signed"
model = "r"
max_context_size = 1000

[models.lost]
provider = "gone"
model = "x"
max_context_size = 1000
`;

describe('model connections', () => {
  it('listed by name, where they lead and whether a key comes along; never a key', async () => {
    const { ask, clean, home } = world({ config: CONFIG });
    const { setup } = (await ask({ kind: 'old-setup' })) as Extract<Response, { setup: unknown }>;
    expect(setup.connections).toEqual([
      { id: 'relay/large', name: 'relay/large', about: ['vendor-large', 'relay.example'], state: 'new', key: true, without: ['sign-in', 'headers'] },
      { id: 'claude (main)', name: 'claude main', about: ['claude-opus-5-6', 'api.anthropic.com'], state: 'new', key: true, without: ['other-keys'] },
      { id: 'gem', name: 'gem', about: ['gemini-x', 'generativelanguage.googleapis.com'], state: 'new', key: true },
      { id: 'gateway', name: 'gateway', about: ['k'], state: 'cannot', why: 'interface' },
      { id: 'signed', name: 'signed', about: ['r', 'api.openai.com'], state: 'new', without: ['sign-in'] },
      { id: 'lost', name: 'lost', about: ['x'], state: 'cannot', why: 'unfinished' },
    ]);
    // Looking changes nothing.
    expect(existsSync(join(home, 'models.json'))).toBe(false);
    clean();
  });

  it('the chosen ones brought in, keys into the keys file alone; what is there stays as it is', async () => {
    const { ask, clean, file, home } = world({ config: CONFIG });
    writeFileSync(join(home, 'models.json'), JSON.stringify({ default: 'gem', models: { gem: { protocol: 'openai', model: 'another', baseUrl: 'http://127.0.0.1:1/v1' }, mine: { protocol: 'anthropic', model: 'claude-opus-5-6', note: 'kept' } } }));
    writeFileSync(join(home, 'keys.json'), JSON.stringify({ gem: 'sk-mine' }));
    const { setup } = (await ask({ kind: 'old-setup' })) as Extract<Response, { setup: unknown }>;
    // The same model at the same place is there already, by whatever name; another by a name that is taken gets its own.
    expect(setup.connections.map(({ id, name, state }) => [id, name, state])).toEqual([
      ['relay/large', 'relay/large', 'new'], ['claude (main)', 'claude main', 'there'], ['gem', 'gem 2', 'new'], ['gateway', 'gateway', 'cannot'], ['signed', 'signed', 'new'], ['lost', 'lost', 'cannot'],
    ]);
    const answer = (await ask({ kind: 'import-setup', what: 'connections', ids: ['relay/large', 'claude (main)', 'gem', 'gateway'] })) as Extract<Response, { took: unknown }>;
    expect(answer.took).toEqual(['relay/large', 'gem 2']);
    expect(answer.settings?.models?.['gem 2']).toMatchObject({ hasKey: true, keyMask: '····' });
    expect(file('models.json')).toEqual({
      default: 'gem',
      models: {
        gem: { protocol: 'openai', model: 'another', baseUrl: 'http://127.0.0.1:1/v1' },
        mine: { protocol: 'anthropic', model: 'claude-opus-5-6', note: 'kept' },
        'relay/large': { protocol: 'openai', model: 'vendor-large', baseUrl: 'https://relay.example/v1', window: 200000, output: 16000, pictures: true, thinks: true },
        'gem 2': { protocol: 'google-genai', model: 'gemini-x', window: 1000000 },
      },
    });
    expect(file('keys.json')).toEqual({ gem: 'sk-mine', 'relay/large': 'sk-relay', 'gem 2': 'google-key' });
    // Again: nothing twice.
    expect((await ask({ kind: 'import-setup', what: 'connections', ids: ['relay/large', 'gem'] })) as object).toMatchObject({ took: [] });
    clean();
  });

  it('with none here yet, the old default is the default', async () => {
    const { ask, file } = world({ config: CONFIG });
    await ask({ kind: 'import-setup', what: 'connections', ids: ['gem', 'relay/large'] });
    expect(file('models.json')).toMatchObject({ default: 'relay/large' });
  });

  it('a file that cannot be read is said by its line, without a word of it', async () => {
    const { ask, clean } = world({ config: 'a = 1\n[providers.x]\napi_key = "sk-relay\n', mcp: '{ "mcpServers": sk-relay }', jobs: 'tok-env' });
    const { setup } = (await ask({ kind: 'old-setup' })) as Extract<Response, { setup: unknown }>;
    expect(setup).toEqual({ connections: [], services: [], schedules: [], problems: [{ file: 'config.toml', line: 3 }, { file: 'mcp.json' }, { file: 'host/jobs.json' }] });
    clean();
  });

  it('an old home that is not there holds nothing', async () => {
    const { ask, oldHome } = world();
    rmSync(oldHome, { recursive: true });
    expect((await ask({ kind: 'old-setup' })) as object).toMatchObject({ setup: { connections: [], services: [], schedules: [], problems: [] } });
  });
});

const signedKey = `notes-${createHash('sha256').update('notes').update('\0').update('https://notes.example/mcp').digest('hex').slice(0, 24)}`;
const MCP = JSON.stringify({
  mcpServers: {
    tracker: { command: '/opt/tools/npx', args: ['-y', 'tracker-mcp', '--token=tok-args'], env: { TRACKER_TOKEN: 'tok-env' }, enabledTools: ['list'] },
    'my docs': { transport: 'http', url: 'https://docs.example/mcp?key=tok-url', headers: { 'X-Key': 'tok-header' }, enabled: false },
    ci: { url: 'https://ci.example/mcp', bearerTokenEnvVar: 'CI_TOKEN' },
    notes: { url: 'https://notes.example/mcp' },
    broken: { args: ['x'] },
  },
});

describe('outside services', () => {
  it('listed by name and what runs or where; the names of their variables, never what is in them', async () => {
    const { ask, clean, oldHome } = world({ mcp: MCP });
    mkdirSync(join(oldHome, 'credentials', 'mcp'), { recursive: true });
    writeFileSync(join(oldHome, 'credentials', 'mcp', `${signedKey}-tokens.json`), '{"refresh_token":"refresh-me"}');
    const { setup } = (await ask({ kind: 'old-setup' })) as Extract<Response, { setup: unknown }>;
    expect(setup.services).toEqual([
      { id: 'tracker', name: 'tracker', about: ['npx', 'TRACKER_TOKEN'], state: 'new', key: true, without: ['tools'] },
      { id: 'my docs', name: 'my_docs', about: ['docs.example', 'X-Key'], state: 'new', key: true, off: true },
      { id: 'ci', name: 'ci', about: ['ci.example', 'Authorization'], state: 'new' },
      { id: 'notes', name: 'notes', about: ['notes.example'], state: 'new', without: ['sign-in'] },
      { id: 'broken', name: 'broken', about: [], state: 'cannot', why: 'unfinished' },
    ]);
    clean();
  });

  it('the chosen ones brought in as they were, one turned off still off; one by a taken name is left', async () => {
    const { ask, clean, file, home, told } = world({ mcp: MCP });
    writeFileSync(join(home, 'mcp.json'), JSON.stringify({ servers: { ci: { command: 'mine' } } }));
    const answer = (await ask({ kind: 'import-setup', what: 'services', ids: ['tracker', 'my docs', 'ci', 'broken'] })) as Extract<Response, { took: unknown }>;
    expect(answer.took).toEqual(['tracker', 'my_docs', 'ci-2']);
    expect(file('mcp.json')).toEqual({
      servers: {
        ci: { command: 'mine' },
        tracker: { command: '/opt/tools/npx', args: ['-y', 'tracker-mcp', '--token=tok-args'], env: { TRACKER_TOKEN: 'tok-env' } },
        my_docs: { url: 'https://docs.example/mcp?key=tok-url', headers: { 'X-Key': 'tok-header' }, disabled: true },
        'ci-2': { url: 'https://ci.example/mcp', headers: { Authorization: 'Bearer ${CI_TOKEN}' } },
      },
    });
    expect(told).toContainEqual({ notice: 'services' });
    expect((await ask({ kind: 'old-setup' })) as object).toMatchObject({ setup: { services: [{ state: 'there' }, { state: 'there' }, { state: 'there' }, { state: 'new' }, { state: 'cannot' }] } });
    clean();
  });
});

const job = (more: Record<string, unknown>): Record<string, unknown> => ({ id: 'job-1', title: 'Morning check', prompt: 'Run the tests.', starts: { kind: 'cron', cron: '0 9 * * 1-5' }, does: 'act', until: { kind: 'stopped' }, workDir: 'PROJECT', createdBy: 'person', createdAt: 1, enabled: true, consecutiveFailures: 0, notes: '', runs: [], ...more });
const at = Date.parse('2026-12-31T01:30:00.000Z');
const JOBS = JSON.stringify({
  version: 1,
  jobs: [
    job({}),
    job({ id: 'job-2', title: 'Report', does: 'report', starts: { kind: 'cron', cron: '30 8 * * *' }, until: { kind: 'outcome', criterion: 'the release is out' } }),
    job({ id: 'job-3', title: 'Once', starts: { kind: 'once', at } }),
    job({ id: 'job-4', title: 'Past', starts: { kind: 'once', at: 5 } }),
    job({ id: 'job-5', title: 'Quarterly', starts: { kind: 'cron', cron: '0 9 1 1,4,7,10 *' } }),
    job({ id: 'job-6', title: 'Moved', workDir: '/nowhere/else', enabled: false, starts: { kind: 'cron', cron: '15 * * * *' }, until: { kind: 'date', at } }),
    job({ id: 'job-7', title: 'Bad', starts: { kind: 'cron', cron: 'whenever' } }),
  ],
});

describe('schedules', () => {
  it('listed with when they run; what cannot be written here is said', async () => {
    const { ask, project } = world({ jobs: JOBS });
    const { setup } = (await ask({ kind: 'old-setup' })) as Extract<Response, { setup: unknown }>;
    expect(setup.schedules).toEqual([
      { id: 'job-1', name: 'Morning check', about: [project], state: 'new', every: { kind: 'rule', rule: 'FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR;BYHOUR=9;BYMINUTE=0' } },
      { id: 'job-2', name: 'Report', about: [project], state: 'new', every: { kind: 'day', at: '08:30' }, without: ['report-only'] },
      { id: 'job-3', name: 'Once', about: [project], state: 'new', every: { kind: 'once', at: '2026-12-31T09:30' } },
      { id: 'job-4', name: 'Past', about: [project], state: 'cannot', why: 'past' },
      { id: 'job-5', name: 'Quarterly', about: [project], state: 'cannot', why: 'months' },
      { id: 'job-6', name: 'Moved', about: ['/nowhere/else'], state: 'new', off: true, every: { kind: 'rule', rule: 'FREQ=HOURLY;BYMINUTE=15;UNTIL=20261231T013000Z' }, without: ['folder'] },
      { id: 'job-7', name: 'Bad', about: [project], state: 'cannot', why: 'unfinished' },
    ]);
  });

  it('arrive set aside: none runs until the person sets it going', async () => {
    const { ask, file, project, told } = world({ jobs: JOBS });
    expect((await ask({ kind: 'import-setup', what: 'schedules', ids: ['job-1', 'job-2', 'job-4', 'job-6'] })) as object).toMatchObject({ took: ['Morning check', 'Report', 'Moved'] });
    const kept = file('schedules.json') as { paused?: string }[];
    expect(kept).toEqual([
      { id: expect.stringMatching(/^s-/) as unknown, created: NOW.toISOString(), project, name: 'Morning check', task: 'Run the tests.', every: { kind: 'rule', rule: 'FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR;BYHOUR=9;BYMINUTE=0' }, budget: 200_000, timeZone: 'Asia/Shanghai', paused: NOW.toISOString() },
      { id: expect.stringMatching(/^s-/) as unknown, created: NOW.toISOString(), project, name: 'Report', task: 'Run the tests.\n\nUntil: the release is out\n\nReport only: change nothing.', every: { kind: 'day', at: '08:30' }, budget: 200_000, timeZone: 'Asia/Shanghai', paused: NOW.toISOString() },
      expect.objectContaining({ project: '/nowhere/else', paused: NOW.toISOString() }) as unknown,
    ]);
    expect(told).toContainEqual({ notice: 'schedules-changed' });
    expect((await ask({ kind: 'import-setup', what: 'schedules', ids: ['job-1'] })) as object).toMatchObject({ took: [] });
    expect((await ask({ kind: 'old-setup' })) as object).toMatchObject({ setup: { schedules: [{ state: 'there' }, { state: 'there' }, { state: 'new' }, { state: 'cannot' }, { state: 'cannot' }, { state: 'there' }, { state: 'cannot' }] } });
  });

  it('a five-field expression and what it becomes come due at the same minutes', () => {
    const zone = 'Asia/Shanghai';
    const set = (field: string, low: number, high: number): Set<number> => {
      const found = new Set<number>();
      for (const term of field.split(',')) {
        const [range, step] = term.split('/') as [string, string | undefined];
        const [from, to] = range === '*' ? [low, high] : range.includes('-') ? (range.split('-').map(Number) as [number, number]) : [Number(range), step === undefined ? Number(range) : high];
        for (let n = from; n <= to; n += Number(step ?? 1)) found.add(n);
      }
      return found;
    };
    /** By the letter: every minute looked at, on a clock eight hours ahead that never changes. */
    const plainly = (cron: string, after: Date): number | undefined => {
      const [minute, hour, date, month, day] = cron.split(' ') as [string, string, string, string, string];
      const days = new Set([...set(day, 0, 7)].map((one) => one % 7));
      for (let n = Math.floor(after.getTime() / 60_000) + 1, end = n + 62 * 1440; n < end; n += 1) {
        const wall = new Date(n * 60_000 + 8 * 3_600_000);
        const onDate = set(date, 1, 31).has(wall.getUTCDate());
        const onDay = days.has(wall.getUTCDay());
        const today = date !== '*' && day !== '*' ? onDate || onDay : onDate && onDay;
        if (today && set(minute, 0, 59).has(wall.getUTCMinutes()) && set(hour, 0, 23).has(wall.getUTCHours()) && set(month, 1, 12).has(wall.getUTCMonth() + 1)) return n * 60_000;
      }
      return undefined;
    };
    const field = (...forms: string[]) => constantFrom(...forms);
    const result = check(
      property(field('0', '15', '*/20', '5,35', '0-10/5'), field('*', '9', '*/6', '8-18', '22,23'), field('*', '1', '15,28', '*/1'), field('*', '1-12'), field('*', '1-5', '0', '7', '6,7', '*/2'), field('2026-12-23T04:00:00Z', '2026-12-31T15:59:30Z', '2026-12-26T01:15:00Z'), (minute, hour, date, month, day, from) => {
        const cron = `${minute} ${hour} ${date} ${month} ${day}`;
        const every = everyOf(cron);
        if (typeof every === 'string') return every === 'both-days' && date !== '*' && day !== '*' && date !== '*/1';
        const after = new Date(from);
        return next(every, after, zone, every.kind === 'rule' ? after : new Date(0))?.getTime() === plainly(cron, after);
      }),
      { numRuns: 300 },
    );
    expect(result.failed ? result.counterexample : undefined).toBeUndefined();
  }, 60_000);

  it.each([['0 9 * *', 'unfinished'], ['60 9 * * *', 'unfinished'], ['0 9 * * mon', 'unfinished'], ['0 9 1 * 1', 'both-days'], ['0 0 31 2 *', 'months'], ['*/0 * * * *', 'unfinished'], ['5-1 * * * *', 'unfinished']])('%s cannot be brought: %s', (cron, why) => {
    expect(everyOf(cron)).toBe(why);
  });
});
