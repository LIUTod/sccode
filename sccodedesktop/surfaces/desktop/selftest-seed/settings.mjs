// The settings' walk (src/renderer/selftest/settings.ts): a catalogue of invented services, so nothing is fetched, and
// a few pictures of a person's own to choose as wallpaper (noise, white, black, and one in HEIC where the system can write it),
// and sessions of the earlier app to bring in, one of them from a project that is not on this computer.
import { spawnSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { deflateSync } from 'node:zlib';

const NAMES = ['Alder Compute', 'Aster Models', 'Basalt AI', 'Birchline', 'Cairn Inference', 'Cinder', 'Delta Harbor', 'Dovetail AI', 'Ember Router', 'Fathom', 'Fjord Cloud', 'Glasswing', 'Hollow Pine', 'Inlet', 'Juniper Gateway', 'Kestrel', 'Larkspur AI', 'Meridian Compute', 'Nimbus Nine', 'Orchard Models', 'Pebble', 'Quarry', 'Ridge Inference', 'Saltmarsh', 'Tern Cloud', 'Umber', 'Vesper Models', 'Willow Run', 'Yarrow', 'Zephyr Route', '北辰模型', '青禾推理'];
const model = (id, name, released, more = {}) => ({ id, name, release_date: released, reasoning: true, tool_call: true, attachment: true, modalities: { input: ['text', 'image'], output: ['text'] }, limit: { context: 200000, output: 64000 }, ...more });

function catalog() {
  const all = {
    'example-cloud': { id: 'example-cloud', name: '示例云', env: ['EXAMPLE_API_KEY'], npm: '@ai-sdk/openai-compatible', api: 'https://api.example.com/v1', doc: 'https://docs.example.com/models', models: Object.fromEntries([
      model('large-2026', 'Large 2026', '2026-10-01', { limit: { context: 1000000, output: 128000 }, reasoning_options: [{ type: 'effort', values: ['none', 'low', 'medium', 'high', 'xhigh', 'max'] }] }),
      model('medium-2026', 'Medium 2026', '2026-08-12', { reasoning_options: [{ type: 'effort', values: ['low', 'high', 'max'] }] }),
      model('small-2026', 'Small 2026', '2026-08-12', { reasoning: false }),
      model('large-2025', 'Large 2025', '2025-11-20', { reasoning_options: [] }),
      model('medium-2025', 'Medium 2025', '2025-09-02', { attachment: false, modalities: { input: ['text'], output: ['text'] } }),
      model('chat-2024', 'Chat 2024', '2024-05-02', { tool_call: false, reasoning: false }),
      model('large-2024', 'Large 2024', '2024-05-02', { status: 'deprecated' }),
      ...Array.from({ length: 17 }, (_, n) => model(`preview-${String(n + 1)}`, `Preview ${String(n + 1)}`, '2025-01-01')),
    ].map((one) => [one.id, one])) },
    'account-cloud': { id: 'account-cloud', name: 'Harbor Workers', env: ['HARBOR_API_TOKEN'], npm: '@ai-sdk/openai-compatible', api: 'https://api.example.net/accounts/${HARBOR_ACCOUNT_ID}/v1', models: { 'worker-1': model('worker-1', 'Worker 1', '2026-03-03') } },
    first: { id: 'first', name: 'Northlight', env: ['NORTHLIGHT_API_KEY'], npm: '@ai-sdk/anthropic', models: { 'north-5': model('north-5', 'North 5', '2026-09-09') } },
    second: { id: 'second', name: 'Southgate', env: ['SOUTHGATE_API_KEY'], npm: '@ai-sdk/openai', models: { 'gate-7': model('gate-7', 'Gate 7', '2026-07-07') } },
  };
  NAMES.forEach((name, n) => {
    const id = `service-${String(n)}`;
    all[id] = { id, name, env: ['API_KEY'], npm: '@ai-sdk/openai-compatible', api: `https://${id}.example.org/v1`, models: Object.fromEntries(Array.from({ length: 2 + ((n * 7) % 23) }, (_, m) => model(`m${String(m)}`, `${name} ${String(m + 1)}`, '2026-01-01')).map((one) => [one.id, one])) };
  });
  return all;
}

function png(width, height, paint) {
  const rows = Buffer.alloc((width * 3 + 1) * height);
  for (let y = 0; y < height; y += 1) for (let x = 0; x < width; x += 1) paint(x, y).forEach((v, i) => (rows[y * (width * 3 + 1) + 1 + x * 3 + i] = v));
  const table = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
  const crc = (bytes) => { let c = 0xffffffff; for (const b of bytes) c = table[(c ^ b) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
  const chunk = (type, body) => { const head = Buffer.alloc(4); head.writeUInt32BE(body.length); const kind = Buffer.from(type); const tail = Buffer.alloc(4); tail.writeUInt32BE(crc(Buffer.concat([kind, body]))); return Buffer.concat([head, kind, body, tail]); };
  const header = Buffer.alloc(13); header.writeUInt32BE(width, 0); header.writeUInt32BE(height, 4); header.set([8, 2, 0, 0, 0], 8);
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', header), chunk('IDAT', deflateSync(rows)), chunk('IEND', Buffer.alloc(0))]);
}

export default function seed({ home, project, old }) {
  mkdirSync(join(home, 'derived'), { recursive: true });
  writeFileSync(join(home, 'derived', 'model-catalog.json'), JSON.stringify({ at: new Date().toISOString(), catalog: catalog() }));
  // Outside the project's git state: the walk of the title bar counts its files.
  const pictures = join(home, '..', 'pictures');
  mkdirSync(pictures, { recursive: true });
  let seedOf = 7;
  const random = () => (seedOf = (seedOf * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff;
  // Hard for words: every point any colour, with great light and dark shapes among them.
  writeFileSync(join(pictures, 'noise.png'), png(1200, 900, (x, y) => ((Math.floor(x / 150) + Math.floor(y / 150)) % 2 === 0 ? [random() * 255, random() * 255, random() * 255] : (x + y) % 300 < 150 ? [255, 255, 255] : [0, 0, 0])));
  writeFileSync(join(pictures, 'white.png'), png(800, 600, () => [255, 255, 255]));
  writeFileSync(join(pictures, 'black.png'), png(800, 600, () => [0, 0, 0]));
  // A landscape of a kind: a low sun over hills, tall, so there is something to move about.
  const hills = (x, y) => {
    const ridge = (base, a, b) => base + Math.sin(x / a) * 46 + Math.sin(x / b + 2) * 28;
    if (y > ridge(1130, 170, 61)) return [38, 32, 62];
    if (y > ridge(1010, 230, 97)) return [74, 58, 104];
    if (y > ridge(900, 310, 131)) return [122, 92, 138];
    const far = Math.hypot(x - 860, y - 720);
    const glow = Math.max(0, 1 - far / 620);
    const down = y / 1400;
    return far < 74 ? [255, 236, 200] : [62 + down * 150 + glow * 70, 62 + down * 78 + glow * 96, 122 + down * 40 + glow * 10].map((value) => Math.min(255, value));
  };
  writeFileSync(join(pictures, 'hills.png'), png(1400, 1400, hills));
  writeFileSync(join(pictures, 'notes.txt'), 'not a picture\n');
  spawnSync('sips', ['-s', 'format', 'heic', join(pictures, 'hills.png'), '--out', join(pictures, 'photo.heic')], { stdio: 'ignore' });
  const sessions = [
    ['old-1', '给接口加限流', '2026-12-14T10:42:00.000Z', project],
    ['old-2', '排查内存上涨', '2026-12-12T02:20:00.000Z', project],
    ['old-3', '补齐接口文档', '2026-12-09T07:07:00.000Z', project],
    ['old-4', '迁移到新的构建脚本', '2026-12-03T03:36:00.000Z', join(home, '..', 'moved-away', 'mobile-app')],
  ];
  for (const [id, title, at] of sessions) {
    const folder = join(old, 'sessions', id);
    mkdirSync(folder, { recursive: true });
    writeFileSync(join(folder, 'state.json'), JSON.stringify({ title, createdAt: at, updatedAt: at }));
    writeFileSync(join(folder, 'wire.jsonl'), `${JSON.stringify({ type: 'turn.prompt', input: [{ type: 'text', text: title }], origin: { kind: 'user' } })}\n`);
  }
  writeFileSync(join(old, 'session_index.jsonl'), sessions.map(([id, , , workDir]) => `${JSON.stringify({ sessionId: id, sessionDir: join(old, 'sessions', id), workDir })}\n`).join(''));
  // What the earlier app was set up with: keys made up, addresses on nobody's computer.
  writeFileSync(join(old, 'config.toml'), `default_model = "relay/large"

[providers.relay]
type = "openai"
base_url = "https://relay.example/v1"
api_key = "sk-selftest-not-a-real-one"

[providers.own]
type = "anthropic"
api_key = ["sk-selftest-one", "sk-selftest-two"]

[providers.gateway]
type = "scream"
api_key = "sk-selftest-three"

[models."relay/large"]
provider = "relay"
model = "vendor-large-2026"
max_context_size = 200000
capabilities = ["image_in", "thinking"]

[models.main]
provider = "own"
model = "claude-opus-5-6"
max_context_size = 200000

[models.house]
provider = "gateway"
model = "house"
max_context_size = 128000
`);
  writeFileSync(join(old, 'mcp.json'), JSON.stringify({ mcpServers: { tracker: { command: 'npx', args: ['-y', 'tracker-mcp'], env: { TRACKER_TOKEN: 'tok-selftest' }, enabled: false }, docs: { url: 'https://docs.example/mcp', bearerTokenEnvVar: 'DOCS_TOKEN', enabled: false } } }));
  mkdirSync(join(old, 'host'), { recursive: true });
  const job = (id, title, cron, more = {}) => ({ id, title, prompt: title, starts: { kind: 'cron', cron }, does: 'act', until: { kind: 'stopped' }, workDir: project, createdBy: 'person', createdAt: 1, enabled: true, consecutiveFailures: 0, notes: '', runs: [], ...more });
  writeFileSync(join(old, 'host', 'jobs.json'), JSON.stringify({ version: 1, jobs: [job('job-1', '工作日早上跑测试', '0 9 * * 1-5'), job('job-2', '每周汇总改动', '30 17 * * 5', { does: 'report' }), job('job-3', '季度清理依赖', '0 9 1 1,4,7,10 *')] }));
}
