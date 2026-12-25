/**
 * One conversation made up in every format that can be read (`formats.ts`, `stores.ts`), and outside services and a
 * skill (`setup.ts`), written where the catalogue says an agent keeps them, in the folder of a person made up too. For the tests and the window's self-test
 * (`surfaces/desktop/selftest-seed/import.mjs`); nothing in the product uses it.
 */

import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, extname, join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { zstdCompressSync } from 'node:zlib';

import { homeOf, type OtherAgent } from './catalog.ts';
import { serviceFiles } from './setup.ts';

/** What each says, however it is written; `hidden` stands in every file and is never to be shown. */
export const TOLD = { title: '购物车总价取整', asked: '满减和优惠券叠加时总价算错了，查一下原因', path: 'src/cart/total.ts', gave: 'return Math.round(sum) * rate;', said: '原因是先取整再打折。已改为先算完折扣再取整。', hidden: '（不该显示）' };

const { title, asked, path, gave, said, hidden } = TOLD;
const lines = (records: readonly unknown[]): string => records.map((record) => `${JSON.stringify(record)}\n`).join('');
const put = (file: string, text: string | Buffer): void => {
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, text);
};
const text = (type: string, words: string): object[] => [{ type, text: words }];
/** The shortest name the catalogue's pattern takes. */
const database = (home: string, agent: OtherAgent, tables: string): DatabaseSync => {
  mkdirSync(home, { recursive: true });
  const db = new DatabaseSync(join(home, (agent.databases ?? '').replace(/^\^|\$$/g, '').replace(/\(\?:.*\)\?/, '').replaceAll('\\', '')));
  db.exec(tables);
  return db;
};

type Writer = (home: string, agent: OtherAgent, project: string, at: number, id: string) => void;
const writers: Readonly<Record<string, Writer>> = {
  projects: (home, agent, cwd, at, id) =>
    put(join(home, ...agent.sessions, 'shop', `${id}.jsonl`), lines([
      { type: 'user', cwd, timestamp: new Date(at).toISOString(), message: { content: asked } },
      { type: 'user', isMeta: true, message: { content: hidden } },
      { type: 'assistant', message: { content: [{ type: 'thinking', thinking: hidden }, { type: 'tool_use', id: 't', name: 'Read', input: { file_path: path } }] } },
      { type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: 't', content: gave }] } },
      { type: 'assistant', timestamp: new Date(at + 1000).toISOString(), message: { content: text('text', said) } },
      { type: 'summary', summary: title },
    ])),
  rollout(home, agent, cwd, at, id) {
    const timestamp = new Date(at).toISOString();
    const item = (payload: object): object => ({ timestamp, type: 'response_item', payload });
    const [first, rest] = [lines([{ timestamp, type: 'session_meta', payload: { id, cwd } }, item({ type: 'message', role: 'user', content: text('input_text', `${asked}${hidden}`) }), { timestamp, type: 'event_msg', payload: { type: 'user_message', message: asked } }]), lines([item({ type: 'function_call', name: 'Read', arguments: JSON.stringify({ path }), call_id: 'c' }), item({ type: 'function_call_output', call_id: 'c', output: gave }), item({ type: 'message', role: 'assistant', content: text('output_text', said) })])];
    // Compressed, as they are after a while: a frame for each time it was written.
    put(join(home, ...agent.sessions, ...timestamp.slice(0, 10).split('-'), `rollout-${id}.jsonl.zst`), Buffer.concat([zstdCompressSync(first), zstdCompressSync(rest)]));
    put(join(home, ...(agent.names ?? [])), lines([{ id, thread_name: title }]));
  },
  'event-log'(home, agent, cwd, at, id) {
    const event = (type: string, data: object): object => ({ type, time: at, data });
    const folder = join(home, ...agent.sessions, 'shop', id);
    put(join(folder, 'session.jsonl'), lines([{ type: 'session', id, cwd }, event('user/message', { content: hidden, source: { kind: 'user' } })]));
    put(join(folder, 'session.v2.jsonl.zstd'), zstdCompressSync(lines([
      { type: 'session', id, cwd },
      event('user/message', { content: text('text', asked), source: { kind: 'user' } }),
      event('user/message', { content: text('text', hidden), source: { kind: 'inject' } }),
      event('tool/call', { callId: 'c', name: 'Read', arguments: JSON.stringify({ path }) }),
      event('tool/result', { message: { toolCallId: 'c', isError: false, content: text('text', gave) } }),
      event('assistant/message', { message: { content: text('text', said) } }),
      event('session/title', { title }),
    ])));
  },
  tree(home, agent, cwd, at, id) {
    const entry = (own: string, parentId: string | null, message: object): object => ({ type: 'message', id: own, parentId, timestamp: new Date(at).toISOString(), message });
    put(join(home, ...agent.sessions, ...(agent.layout === 'owners' ? ['main', 'sessions'] : ['shop']), `${id}.jsonl`), lines([
      { type: 'session', id, cwd },
      entry('a', null, { role: 'user', content: asked }),
      entry('x', 'a', { role: 'assistant', content: text('text', hidden) }),
      entry('b', 'a', { role: 'assistant', content: [{ type: 'toolCall', id: 'c', name: 'Read', arguments: { path } }] }),
      entry('c', 'b', { role: 'toolResult', toolCallId: 'c', content: text('text', gave) }),
      entry('d', 'c', { role: 'assistant', content: text('text', said) }),
      { type: 'session_info', id: 'e', parentId: 'd', name: title },
    ]));
  },
  chats(home, agent, project, at, id) {
    const turn = { id: 'm', timestamp: new Date(at).toISOString(), type: agent.answers };
    const call = { id: 't', name: 'Read', args: { file_path: path } };
    put(join(home, ...agent.sessions, 'shop', '.project_root'), project);
    put(join(home, ...agent.sessions, 'shop', 'chats', `session-${id}.jsonl`), lines([
      { sessionId: id, projectHash: 'a', kind: 'main' },
      { id: 'u', type: 'user', content: [{ text: asked }] },
      { ...turn, content: hidden, toolCalls: [call] },
      // The same turn written again, once its tool was done.
      { ...turn, content: [{ text: hidden, thought: true }], toolCalls: [{ ...call, status: 'success', result: [{ functionResponse: { response: { output: gave } } }] }] },
      { ...turn, id: 'n', content: [{ text: said }] },
      { $set: { summary: title } },
    ]));
  },
  steps(home, agent, project, at, id) {
    const place = join(home, ...agent.sessions, agent.places?.[0] ?? '');
    const created_at = new Date(at).toISOString();
    put(join(place, 'brain', id, '.system_generated', 'logs', 'transcript_full.jsonl'), lines([
      { source: 'USER_EXPLICIT', type: 'USER_INPUT', created_at, content: `<USER_REQUEST>\n${asked}\n</USER_REQUEST>${hidden}` },
      { source: 'MODEL', type: 'PLANNER_RESPONSE', created_at, thinking: hidden, content: '', tool_calls: [{ name: 'Read', args: { AbsolutePath: JSON.stringify(path) } }] },
      { source: 'MODEL', type: 'PLANNER_RESPONSE', created_at, content: said },
    ]));
    put(join(place, 'history.jsonl'), lines([{ workspace: project, conversationId: id }]));
    put(join(place, 'cache', 'conversation_metadata.json'), JSON.stringify({ conversations: { [id]: { summary: { Title: title } } } }));
  },
  wire(home, agent, cwd, at, id) {
    const session = join(home, ...agent.sessions, 'shop', id);
    const person = (words: string, kind: string): object => ({ type: 'context.append_message', time: at, message: { role: 'user', content: text('text', words), origin: { kind } } });
    const event = (body: object): object => ({ type: 'context.append_loop_event', time: at, event: body });
    put(join(session, 'state.json'), JSON.stringify({ title, cwd }));
    put(join(session, 'agents', 'main', 'wire.jsonl'), lines([
      person(asked, 'user'),
      person(hidden, 'injection'),
      event({ type: 'tool.call', stepUuid: 's', toolCallId: 'c', name: 'Read', args: { path } }),
      event({ type: 'tool.result', toolCallId: 'c', result: { output: gave } }),
      event({ type: 'content.part', stepUuid: 's', part: { type: 'text', text: said } }),
      // Asked and taken back: the journal goes on from the fifth line.
      person(hidden, 'user'),
      { type: 'agent.switched', branch: 'undo', base: { branch: 'main', line: 5 } },
    ]));
  },
  items: (home, agent, cwd, at, id) =>
    put(join(home, ...agent.sessions, 'shop', `${id}.jsonl`), lines([
      { type: 'message', role: 'user', id: 'a', sessionId: id, cwd, timestamp: at, content: text('input_text', asked) },
      { type: 'message', role: 'user', id: 'b', providerData: { isMeta: true }, content: text('input_text', hidden) },
      { type: 'function_call', id: 'c', callId: 'k', name: 'Read', arguments: JSON.stringify({ file_path: path }) },
      { type: 'function_call_result', id: 'd', callId: 'k', output: gave },
      { type: 'message', role: 'assistant', id: 'e', timestamp: at, content: text('output_text', said) },
      { type: 'ai-title', aiTitle: title },
    ])),
  'message-parts'(home, agent, project, at, id) {
    const db = database(home, agent, 'CREATE TABLE session (id TEXT, parent_id TEXT, directory TEXT, title TEXT, time_created INTEGER, time_updated INTEGER); CREATE TABLE message (id TEXT, session_id TEXT, time_created INTEGER, data TEXT); CREATE TABLE part (id TEXT, message_id TEXT, data TEXT);');
    for (const [own, parent] of [[id, null], ['helper', id]] as const) db.prepare('INSERT INTO session VALUES (?, ?, ?, ?, ?, ?)').run(own, parent, project, title, at, at);
    for (const [message, session, role] of [['a', id, 'user'], ['b', id, 'assistant'], ['h', 'helper', 'user']] as const) db.prepare('INSERT INTO message VALUES (?, ?, ?, ?)').run(message, session, at, JSON.stringify({ role }));
    const parts: readonly (readonly [string, object])[] = [['a', { type: 'text', text: asked }], ['a', { type: 'text', synthetic: true, text: hidden }], ['b', { type: 'tool', tool: 'Read', callID: 'c', state: { status: 'completed', input: { filePath: path }, output: gave } }], ['b', { type: 'text', text: said }], ['h', { type: 'text', text: hidden }]];
    parts.forEach(([message, part], n) => db.prepare('INSERT INTO part VALUES (?, ?, ?)').run(`p${String(n)}`, message, JSON.stringify(part)));
    db.close();
  },
  'state-db'(home, agent, project, at, id) {
    const db = database(home, agent, 'CREATE TABLE sessions (id TEXT, source TEXT, model_config TEXT, parent_session_id TEXT, started_at REAL, ended_at REAL, end_reason TEXT, cwd TEXT, title TEXT, last_activity_at REAL); CREATE TABLE messages (id INTEGER PRIMARY KEY, session_id TEXT, role TEXT, content TEXT, tool_call_id TEXT, tool_calls TEXT, timestamp REAL, active INTEGER, compacted INTEGER, message_uid TEXT);');
    const session = db.prepare('INSERT INTO sessions VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)');
    const seconds = at / 1000;
    // Summed up once, it goes on in a second session.
    session.run(id, 'cli', '{}', null, seconds - 60, seconds - 30, 'compression', project, title, seconds - 30);
    session.run('second', 'cli', '{}', id, seconds - 30, null, null, project, title, seconds);
    session.run('helper', 'cli', JSON.stringify({ _delegate_from: id }), id, seconds, null, null, project, hidden, seconds);
    const message = db.prepare('INSERT INTO messages (session_id, role, content, tool_call_id, tool_calls, timestamp, active, compacted, message_uid) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)');
    message.run(id, 'user', asked, null, null, seconds, 1, 0, '1');
    message.run(id, 'assistant', '', null, JSON.stringify([{ id: 'c', function: { name: 'Read', arguments: JSON.stringify({ path }) } }]), seconds, 1, 0, '2');
    message.run(id, 'tool', gave, 'c', null, seconds, 1, 0, '3');
    message.run('second', 'user', `[CONTEXT COMPACTION] ${hidden}`, null, null, seconds, 1, 0, '4');
    message.run('second', 'user', hidden, null, null, seconds, 0, 0, '5');
    message.run('second', 'assistant', said, null, null, seconds, 0, 1, '6');
    message.run('second', 'assistant', said, null, null, seconds, 1, 0, '6');
    message.run('helper', 'user', hidden, null, null, seconds, 1, 0, '7');
    db.close();
  },
};

/** One conversation of each agent given, had in `project`, in the folder of `person`; the latest of the first. */
export function madeUpElsewhere(agents: readonly OtherAgent[], person: string, project: string, now: number = Date.now()): void {
  agents.forEach((agent, n) => writers[agent.format]!(homeOf(agent, person), agent, project, now - (n + 1) * 3_600_000, `6f1c2a40-0000-4000-8000-${String(n).padStart(12, '0')}`));
}

/** What each was set up with: its own names in `services`, by what comes with them, and one skill, its name ending with the agent's id. The key is in every file and is never to be shown. */
export const SET_UP = { key: 'not-to-be-shown', services: { tracker: ['npx', 'TRACKER_TOKEN'], docs: ['docs.example'] }, skill: { name: 'release-notes', about: '按提交记录写发布说明' } };

/** Two outside services and a skill of each agent given that can have them, in the folder of `person`. */
export function madeUpSetup(agents: readonly OtherAgent[], person: string): void {
  for (const agent of agents) {
    const [file] = serviceFiles(agent, person);
    if (file !== undefined) {
      const [way] = agent.services!.under;
      const tracker = { command: 'npx', args: ['-y', `${agent.id}-tracker`], env: { TRACKER_TOKEN: SET_UP.key } };
      const docs = { url: 'https://docs.example/mcp' };
      const table = (name: string, values: object): string => `[${[...way!, name].join('.')}]\n${Object.entries(values).map(([key, value]) => `${key} = ${JSON.stringify(value)}\n`).join('')}\n`;
      put(file, extname(file) === '.toml' ? table('tracker', { command: tracker.command, args: tracker.args }) + table('tracker.env', tracker.env) + table('docs', docs) : `${JSON.stringify([...way!].reverse().reduce<object>((inner, name) => ({ [name]: inner }), { tracker, docs }), null, 2)}\n`);
    }
    const { about } = SET_UP.skill;
    const name = `${SET_UP.skill.name}-${agent.id}`;
    for (const folder of agent.skills?.folders.slice(0, 1) ?? []) put(join(homeOf(agent.setup ?? agent, person), ...folder, name, 'SKILL.md'), `---\nname: ${name}\ndescription: ${about}\n---\n\n${about}（${agent.id}）。\n`);
  }
}
