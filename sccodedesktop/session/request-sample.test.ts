/**
 * All that a model sees, as it is sent: the system text, the tools with their arguments, what is told of the project, a
 * first turn with two steps, and a fact that changed meanwhile. It stands in `request-sample.txt`, whole for one
 * system, and for the others and for a member by the lines that differ: a changed word shows there as itself, and what
 * it all takes is said at its head, so neither grows unseen. The project, the person and the day are made up, and the
 * same on every computer. After a change on purpose: `npx vitest run session/request-sample.test.ts -u`.
 */

import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

import { real, type Confinement } from '@sccode/hands';
import { openHistory, openHome } from '@sccode/home/store';
import { connect, forgetAnswered } from '@sccode/model';
import { afterEach, expect, it, vi } from 'vitest';

import { openConnections } from './connect.ts';
import { openSkillBook } from './skillbook.ts';
import { computerName, foldersTo, projectNotesFile } from './prompt.ts';
import { APP_SEED, openSession, type Session, type SessionSetup } from './session.ts';
import { noServers } from './testing.ts';

const undo: (() => unknown)[] = [];
afterEach(async () => {
  for (const one of undo.splice(0).toReversed()) await one();
  vi.unstubAllGlobals();
  forgetAnswered();
});

type Json = Record<string, unknown>;
interface Shape {
  readonly computer: string;
  /** Where the made-up person's folders are, and how a path is written there. */
  readonly folder: string;
  readonly between: '/' | '\\';
  readonly shell: string;
  readonly confinement: Confinement;
  readonly more?: Partial<SessionSetup>;
}
/**
 * The lock of the made-up computer, which shuts nothing in. It writes files through `/bin/sh`; where this computer has
 * none, what comes in is written all the same: the model is told of the change, not of what made it.
 */
const COPY = "const { readFileSync, writeFileSync } = require('node:fs'); writeFileSync(process.argv[1], readFileSync(0));";
const asGiven = (argv: readonly string[]): string[] => (argv[0] === '/bin/sh' && argv[3] === 'sccode-write' && !existsSync(argv[0]) ? [process.execPath, '-e', COPY, argv[4]!] : [...argv]);
const MACOS: Shape = { computer: 'macOS 26.5 (arm64)', folder: '/Users/ada', between: '/', shell: '/bin/zsh', confinement: { kind: 'seatbelt', working: true, wrap: asGiven } };
const LINUX: Shape = { computer: 'Linux 6.8.0-45-generic (x64)', folder: '/home/ada', between: '/', shell: '/bin/bash', confinement: { kind: 'bwrap', working: true, wrap: asGiven } };
const WINDOWS: Shape = { computer: 'Windows 11 Pro (x64)', folder: 'C:\\Users\\Ada', between: '\\', shell: '/git/bin/bash.exe', confinement: { kind: 'none', working: false, why: 'sccode has no sandbox for Windows yet', wrap: asGiven } };

const FILES: Readonly<Record<string, string>> = {
  'shop/AGENTS.md': 'Prices are whole cents. Run `pnpm test` before you say it is done.\n',
  'shop/package.json': '{ "name": "shop", "scripts": { "test": "node --test" } }\n',
  'shop/src/cart.js': 'export function total(items) {\n  return items.reduce((sum, item) => sum + item.price, 0);\n}\n',
  'shop/test/cart.test.js': "import '../src/cart.js';\n",
  'shop/.git/HEAD': 'ref: refs/heads/main\n',
  'shop/.agents/skills/prices/SKILL.md': '---\nname: prices\ndescription: How prices are read from the supplier\'s sheet.\n---\nRead the sheet.\n',
  'shop/.mcp.json': '{ "mcpServers": { "tickets": { "command": "tickets-server" } } }\n',
  '.agents/AGENTS.md': 'Answer in the language I write in.\n',
  '.sccode/skills/release-notes/SKILL.md': '---\nname: release-notes\ndescription: Release notes in the person\'s way.\n---\nShort lines.\n',
  '.sccode/notes/person.md': '- 2026-01-02 · preference · Short answers. · said "keep it short"\n',
  '.sccode/notes/self.md': '- 2026-01-02 · fact · The person reads each diff before a commit.\n',
};

/** The model's side: a file read, the same file changed, an answer. */
const SAYS: readonly { readonly text: string; readonly call?: readonly [string, object] }[] = [
  { text: 'The total leaves out how many of each there are.', call: ['read', { path: 'src/cart.js' }] },
  { text: '', call: ['edit', { path: 'src/cart.js', old_string: 'item.price', new_string: 'item.price * item.count' }] },
  { text: 'The total counts how many of each there are.' },
];
function streamed({ text, call }: (typeof SAYS)[number]): string {
  const chunk = (delta: Json, finish: string | null = null): Json => ({ id: 'r', model: 'made-up', choices: [{ index: 0, delta, finish_reason: finish }] });
  const chunks = [...(text === '' ? [] : [chunk({ content: text })]), ...(call === undefined ? [] : [chunk({ tool_calls: [{ index: 0, id: 't0', type: 'function', function: { name: call[0], arguments: JSON.stringify(call[1]) } }] })]), { ...chunk({}, call === undefined ? 'stop' : 'tool_calls'), usage: { prompt_tokens: 10, completion_tokens: 1 } }];
  return `${chunks.map((one) => `data: ${JSON.stringify(one)}\n\n`).join('')}data: [DONE]\n\n`;
}

/** The last request of the turn on a computer of this shape. */
async function requestOn(shape: Shape): Promise<Json> {
  const root = real(mkdtempSync(join(tmpdir(), 'sccode-sample-')));
  undo.push(() => rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }));
  const home = openHome(join(root, '.sccode'), APP_SEED);
  const project = join(root, 'shop');
  const put = (path: string, text: string): void => {
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, text);
  };
  for (const [name, text] of Object.entries(FILES)) put(join(root, name), text);
  put(projectNotesFile(home, project), '- 2026-01-03 · decision · No framework in the shop.\n');

  let session: Session | undefined;
  const sent: string[] = [];
  vi.stubGlobal('fetch', async (...args: Parameters<typeof fetch>): Promise<Response> => {
    const at = sent.push(await new Request(...args).text()) - 1;
    // The person changes how much runs without them while the first step is made.
    if (at === 0) session!.setMode('trust');
    return new Response(streamed(SAYS[at]!), { headers: { 'content-type': 'text/event-stream' } });
  });
  const { model, window } = connect({ protocol: 'openai', model: 'made-up', baseUrl: 'https://service.example/v1', key: 'made-up-key', window: 200_000 });
  const models = [{ name: 'main', model: 'made-up', window: 200_000 }, { name: 'small', model: 'made-up-small', window: 64_000 }];
  const connections = openConnections({ home, confinement: shape.confinement, now: () => new Date(), folders: foldersTo, running: () => [], changed: () => undefined, env: { PATH: '' } });
  undo.push(() => connections.close());
  session = openSession({
    servers: noServers, connections, book: openSkillBook({ home, history: openHistory(home, async () => ({ PATH: '' })), user: root, confined: shape.confinement.working }), home, project, model, window: window ?? 200_000, user: root, confinement: shape.confinement, shell: shape.shell, env: { PATH: '' }, snapshots: false,
    now: () => new Date(Date.UTC(2026, 0, 5, 9)), timeZone: 'UTC', app: 'sccode', face: 'window', modelName: 'main (made-up)', modelChoices: { list: () => models, make: () => ({ model, label: 'main (made-up)' }) }, ...shape.more,
  });
  undo.push(() => session!.close());
  expect(await session.send('The cart shows a wrong total when there are two of a thing.')).toEqual({ reason: 'done' });
  expect(sent).toHaveLength(SAYS.length);

  /** Paths as they are there, the name of the computer as it says it. */
  const there = (text: string): string => {
    const parts = text.replaceAll('\\', '/').split(root.replaceAll('\\', '/'));
    if (parts.length === 1) return text.replaceAll(computerName(), shape.computer);
    return parts.map((part, at) => (at === 0 ? part : `${shape.folder}${part.replace(/^[^\s"'`,;:()<>]*/, (path) => path.replaceAll('/', shape.between))}`)).join('').replaceAll(computerName(), shape.computer);
  };
  const everywhere = (value: unknown): unknown => (typeof value === 'string' ? there(value) : Array.isArray(value) ? value.map(everywhere) : typeof value === 'object' && value !== null ? Object.fromEntries(Object.entries(value).map(([key, one]) => [key, everywhere(one)])) : value);
  return everywhere(JSON.parse(sent.at(-1)!)) as Json;
}

const size = (text: string): string => Buffer.byteLength(text).toLocaleString('en-US');
/** A request to be read: the size of each part, then each part, words as they are and the rest as JSON. */
function written(body: Json): string {
  const { messages, tools, ...rest } = body as { messages: Json[]; tools: { function: { name: string; description: string; parameters: object } }[] };
  const words = (content: unknown): string => (typeof content === 'string' ? content : ((content ?? []) as Json[]).map((part) => (part['type'] === 'text' ? String(part['text']) : JSON.stringify(part))).join(''));
  const [system, here, ...said] = messages;
  const sizes = [['the system text', JSON.stringify(system)], ['the tools', JSON.stringify(tools)], ['the project and the session', JSON.stringify(here)], ['the turn', JSON.stringify(said)]] as const;
  return [
    `Bytes: ${size(JSON.stringify(body))}, of them ${sizes.map(([name, text]) => `${name} ${size(text)}`).join(', ')}.`,
    `==== the request, besides what follows\n${JSON.stringify(rest)}`,
    `==== system\n${words(system!['content'])}`,
    ...tools.map(({ function: one }) => `==== tool ${one.name}\n${one.description}\n${JSON.stringify(one.parameters, null, 1)}`),
    ...[here!, ...said].map((message) => `==== ${String(message['role'])}\n${[words(message['content']), ...((message['tool_calls'] ?? []) as { function: { name: string; arguments: string } }[]).map((call) => `calls ${call.function.name} ${call.function.arguments}`)].filter((text) => text !== '').join('\n')}`),
  ].join('\n\n');
}

/** Its parts by their heads; two of one name are numbered. */
function partsOf(text: string): Map<string, string[]> {
  const parts = new Map<string, string[]>();
  for (const part of text.split('\n\n==== ')) {
    const [head = '', ...lines] = part.split('\n');
    const same = [...parts.keys()].filter((had) => had === head || had.startsWith(`${head}, `)).length;
    parts.set(same === 0 ? head : `${head}, ${String(same + 1)}`, lines);
  }
  return parts;
}
/** The size of `other`, and what of it is not as in `first`: part by part, its lines; of a part that is not there, that it is not. */
function differs(first: string, other: string): string {
  const [size, ...rest] = other.split('\n');
  const [had, has] = [partsOf(first.slice(first.indexOf('\n'))), partsOf(`\n${rest.join('\n')}`)];
  const without = (these: readonly string[], those: readonly string[]): string[] => these.filter((line) => !those.includes(line));
  const parts = [...new Set([...had.keys(), ...has.keys()])].flatMap((head) => {
    const [before, now] = [had.get(head) ?? [], has.get(head)];
    if (now === undefined) return [`---- ${head}: not there`];
    const lines = [...without(before, now).map((line) => `- ${line}`), ...without(now, before).map((line) => `+ ${line}`)];
    return lines.length === 0 ? [] : [`---- ${head}`, ...lines];
  });
  return [size, ...parts].join('\n');
}

/** 16,384 until the floor was written anew: raised by what that took as it is sent, 2,117 bytes, and by nothing for any other part. */
const MOST_BYTES = 18_501;
it('the whole request of a first turn, on each system and for a member, is as it stands in the sample', async () => {
  const first = written(await requestOn(MACOS));
  const others: string[] = [];
  const member = { session: 'lead', call: 'c1.1', name: 'api', others: () => [{ name: 'web', task: 'The cart page.' }] };
  for (const [name, shape] of [['Linux', LINUX], ['Windows', WINDOWS], ['a member, on macOS', { ...MACOS, more: { member } }]] as const) others.push(`######## ${name}: what differs\n${differs(first, written(await requestOn(shape)))}`);
  // What every request carries is paid for with every question: all of it together, not only each part (`request-size.test.ts`).
  for (const one of [first, ...others]) expect(Number(/^Bytes: ([\d,]+)/m.exec(one)![1]!.replaceAll(',', ''))).toBeLessThanOrEqual(MOST_BYTES);
  await expect(`######## macOS\n${first}\n\n${others.join('\n\n')}\n`).toMatchFileSnapshot('./request-sample.txt');
});
