import { describe, expect, it } from 'vitest';

import type { ServiceView } from '@sccode/session/protocol';

import type { Doings } from './benchrows.ts';
import { broughtFrom, glyphOf } from './presetwords.ts';
import { callsNow, chainOf, handOver, headLine, isUp, lookOf, shortLine, troubleOf, type Link, type PresetView } from './servicechain.ts';

const service = (more: Partial<ServiceView>): ServiceView => ({ name: 'tracker', line: 'npx -y tracker-mcp', command: { command: 'npx', args: '-y tracker-mcp' }, keys: [], state: 'idle', ...more });
const remote = (more: Partial<ServiceView>): ServiceView => ({ name: 'docs', line: 'https://docs.example/mcp', address: { url: 'https://docs.example/mcp' }, keys: [], state: 'idle', ...more });
const PRESET: PresetView = {
  id: 'blender', title: 'Blender', by: 'Blender Lab', version: '1.0.3', license: 'GPL-3.0-or-later', page: 'https://p.example', writes: [], sets: [], as: 'blender',
  line: 'uvx --from git+https://projects.example.org/lab/one.git@2cea8d5#subdirectory=mcp one',
  needs: [{ name: 'uv', page: 'https://uv.example', at: '/opt/bin/uvx' }, { name: 'Git', page: 'https://git.example', at: '/usr/bin/git' }],
  program: { name: 'Blender', least: '5.1', page: 'https://b.example', at: '/Applications/Blender.app' },
  part: { name: 'MCP', version: '1.0.3' },
};
const blender = (more: Partial<ServiceView>): ServiceView => service({ name: 'blender', preset: 'blender', command: { command: 'uvx', args: '' }, ...more });
const tool = { name: 'look', description: '', may: 'free' } as const;
const said = (links: readonly Link[]): readonly string[] => links.map(({ id, is, words }) => `${id} ${is}${words === '' ? '' : ` ${words}`}`);

describe('how a server stands, at a glance', () => {
  it('each state has its look; one covered by the person’s own is not in use whatever it was', () => {
    expect((['idle', 'starting', 'connected', 'ready', 'failed', 'sign-in', 'signing-in', 'asks', 'refused', 'off'] as const).map((state) => lookOf(service({ state })))).toEqual(['rest', 'live', 'ok', 'ok', 'bad', 'wait', 'live', 'wait', 'off', 'off']);
    expect(lookOf(service({ state: 'ready', covered: true }))).toBe('off');
    expect(lookOf(service({ state: 'connected' }), 'look')).toBe('live');
    // It runs, but what is behind it does not answer: not available.
    expect(lookOf(blender({ state: 'ready', tried: { tool: 'x', ok: false, text: 'no' } }))).toBe('bad');
    expect(isUp(service({ state: 'connected' }))).toBe(true);
    expect(isUp(service({ state: 'idle' }))).toBe(false);
  });

  it('a row says why in a few words, and what else there is to know when it is there', () => {
    expect(shortLine(service({ state: 'failed', why: { kind: 'no-command', detail: 'files-sync' } }))).toBe('找不到命令 files-sync');
    expect(shortLine(service({ state: 'failed', why: { kind: 'ended', detail: 'code 1' } }))).toBe('进程已退出');
    expect(shortLine(service({ state: 'ready', tools: [tool] }))).toBe('可用 · 1 个工具');
    expect(shortLine(service({ state: 'connected', tools: [tool] }), undefined, 'look')).toBe('正在调用 look');
    expect(shortLine(blender({ state: 'ready', tried: { tool: 'x', ok: false, text: 'no' } }), 'Blender')).toBe('Blender 没有响应');
    expect(shortLine(service({}))).toBe('未启动');
    expect(headLine(service({}))).toBe('未启动 · 使用时自动启动');
    expect(headLine(service({ covered: true }))).toBe('未使用：同名的个人服务优先');
  });
});

describe('link by link', () => {
  it('a command: found, not found, or found and the server broken', () => {
    expect(said(chainOf(service({}), undefined, true))).toEqual(['command rest 在沙箱中运行', 'server rest 未启动']);
    expect(said(chainOf(service({ state: 'ready', tools: [tool] }), undefined, true))).toEqual(['command ok 在沙箱中运行', 'server ok 1 个工具']);
    expect(said(chainOf(service({ state: 'ready', tools: [], command: { command: 'C:\\tools\\board.exe', args: '', unconfined: true } }), undefined, true))).toEqual(['command ok 不在沙箱中运行', 'server ok 0 个工具']);
    expect(chainOf(service({ command: { command: 'C:\\tools\\board.exe', args: '' } }), undefined, false)[0]).toMatchObject({ name: 'board', words: '' });
    expect(said(chainOf(service({ state: 'failed', why: { kind: 'no-command', detail: 'npx' } }), undefined, false))).toEqual(['command bad 未找到', 'server rest']);
    expect(said(chainOf(service({ state: 'failed', why: { kind: 'ended', detail: 'code 1' } }), undefined, false))).toEqual(['command ok', 'server bad 进程已退出']);
    expect(said(chainOf(service({ state: 'starting' }), undefined, false))).toEqual(['command rest', 'server now 正在启动…']);
  });

  it('a project’s waits for the person at its first link; one that is off or covered says nothing of the rest', () => {
    expect(said(chainOf(service({ state: 'asks', project: true }), undefined, true))).toEqual(['command wait 待批准', 'server rest']);
    expect(said(chainOf(service({ state: 'refused', project: true }), undefined, true))).toEqual(['command rest 已拒绝', 'server rest']);
    expect(said(chainOf(service({ state: 'off' }), undefined, true))).toEqual(['command rest', 'server rest']);
    expect(said(chainOf(service({ state: 'ready', covered: true, project: true }), undefined, true))).toEqual(['command rest', 'server rest']);
  });

  it('an address: reached or not, and the sign-in only where there is one', () => {
    expect(said(chainOf(remote({}), undefined, true))).toEqual(['address rest 未检测', 'server rest 未启动']);
    expect(said(chainOf(remote({ state: 'failed', why: { kind: 'unreachable', detail: 'ENOTFOUND' } }), undefined, true))).toEqual(['address bad 无法连接', 'server rest']);
    expect(said(chainOf(remote({ state: 'failed', why: { kind: 'status', detail: '404' } }), undefined, true))).toEqual(['address ok 已连接', 'server bad 地址返回 404']);
    expect(said(chainOf(remote({ state: 'sign-in' }), undefined, true))).toEqual(['address ok 已连接', 'sign-in wait 未登录', 'server rest']);
    expect(said(chainOf(remote({ state: 'ready', tools: [tool], signedIn: '2026-12-27' }), undefined, true))).toEqual(['address ok 已连接', 'sign-in ok 已登录', 'server ok 1 个工具']);
    // Too slow: whether the address was reached is not known.
    expect(said(chainOf(remote({ state: 'failed', why: { kind: 'slow' } }), undefined, true))[0]).toBe('address rest 未检测');
  });

  it('one known beforehand, to the program behind it: only what was found, and what the last call came to', () => {
    expect(said(chainOf(blender({}), PRESET, true))).toEqual(['need ok 已找到', 'server rest 未启动', 'part rest 未检测', 'program rest 已找到']);
    expect(said(chainOf(blender({ state: 'ready', tools: [tool], tried: { tool: 'look', ok: true, text: '' } }), PRESET, true))).toEqual(['need ok 已找到', 'server ok 1.0.3', 'part ok 正常', 'program ok 正常']);
    expect(said(chainOf(blender({ state: 'ready', tools: [tool], tried: { tool: 'look', ok: false, text: 'Cannot connect' } }), PRESET, true))).toEqual(['need ok 已找到', 'server ok 1.0.3', 'part bad 没有响应', 'program rest 已找到']);
    // Running in a session, and never asked: that it answers is not said.
    expect(said(chainOf(blender({ state: 'connected', tools: [tool] }), PRESET, true)).slice(2)).toEqual(['part rest 未检测', 'program rest 已找到']);
    const bare: PresetView = { ...PRESET, needs: [{ name: 'uv', page: 'https://uv.example' }], program: { name: 'Blender', least: '5.1', page: 'https://b.example' } };
    expect(said(chainOf(blender({ state: 'failed', why: { kind: 'no-command', detail: 'uvx' } }), bare, true))).toEqual(['need bad 未找到', 'server rest', 'part rest 未检测', 'program rest 未检测']);
    expect(said(chainOf(blender({ state: 'off' }), PRESET, true))).toEqual(['need rest', 'server rest', 'part rest', 'program rest']);
  });
});

describe('what is wrong', () => {
  it('nothing while it works, is off, or waits for the person', () => {
    for (const state of ['idle', 'starting', 'ready', 'connected', 'off', 'asks', 'refused', 'sign-in', 'signing-in'] as const) expect(troubleOf(service({ state })), state).toBeUndefined();
    expect(troubleOf(service({ state: 'failed', why: { kind: 'ended' }, covered: true }))).toBeUndefined();
  });

  it('what is missing on this computer and where it comes from; what was printed, as it came', () => {
    const bare: PresetView = { ...PRESET, needs: [{ name: 'uv', page: 'https://uv.example' }, { name: 'Git', page: 'https://git.example', at: '/usr/bin/git' }] };
    expect(troubleOf(blender({ state: 'failed', why: { kind: 'no-command', detail: 'uvx' } }), bare)).toEqual({ title: '启动失败', words: '本机未找到 uv，MCP 服务无法启动。', lacks: [{ name: 'uv', page: 'https://uv.example' }] });
    expect(troubleOf(blender({ state: 'failed', why: { kind: 'ended', detail: 'code 2', said: 'error: no such version' } }), PRESET)).toMatchObject({ words: 'MCP 服务的进程已退出。', said: 'error: no such version', lacks: [] });
    const mute = blender({ state: 'ready', tried: { tool: 'look', ok: false, text: 'Cannot connect to Blender at localhost:9876.' } });
    expect(troubleOf(mute, PRESET)).toEqual({ title: 'Blender 没有响应', words: 'MCP 服务已启动。使用时 Blender 需处于打开状态，并已启用插件 MCP。', said: 'Cannot connect to Blender at localhost:9876.', lacks: [] });
    expect(handOver(mute, troubleOf(mute, PRESET)!)).toBe('MCP 服务 blender 不可用。Blender 没有响应。查明原因并修复，然后重新测试连接。');
    const theirs = service({ state: 'failed', project: true, why: { kind: 'no-folder', detail: '/x' } });
    expect(handOver(theirs, troubleOf(theirs)!)).toBe('项目的 MCP 服务 tracker 不可用。工作目录 /x 不存在。修改或清空工作目录。查明原因并修复，然后重新测试连接。');
  });
});

describe('what is being called now', () => {
  const doing = (steps: readonly object[], more: object = { turn: { n: 1, by: 'person', since: '2026-12-27T08:00:00Z' } }) => ({ ...more, did: { services: { counts: {}, lately: steps } } });
  const list = [service({ name: 'tracker' }), service({ name: 'my-board', called: 'my_board' }), service({ name: 'team', project: true }), service({ name: 'tracker', project: true, covered: true })];
  const key = (one: ServiceView): string => `${one.project === true ? 'project' : 'own'}/${one.name}`;
  const calls = (all: object, mine: (id: string) => boolean = () => true) => callsNow(all as Doings, list, key, mine);

  it('a call that has not ended, by the name code calls it by; one that ended is none, nor one of a turn that is over', () => {
    expect(calls({ a: doing([{ id: '1', tool: 'mcp.tracker.list_issues', args: {}, ok: true }, { id: '2', tool: 'mcp.my_board.move', args: {} }]) })).toEqual({ 'own/my-board': 'move' });
    expect(calls({ a: doing([{ id: '1', tool: 'mcp.tracker.get_issue', args: {} }], {}) })).toEqual({});
    expect(calls({ a: {} })).toEqual({});
  });

  it('a project’s only from its own sessions', () => {
    const all = { a: doing([{ id: '1', tool: 'mcp.team.look', args: {} }]) };
    expect(calls(all, (id) => id === 'a')).toEqual({ 'project/team': 'look' });
    expect(calls(all, () => false)).toEqual({});
  });
});

describe('those known beforehand', () => {
  it('where the server is brought from, by its line; one without words of its own has a glyph all the same', () => {
    expect(broughtFrom(PRESET.line)).toBe('projects.example.org');
    expect(broughtFrom('uvx --from godot-ai==4.6.6 godot-ai attach')).toBe('PyPI');
    expect(broughtFrom('node server.mjs')).toBeUndefined();
    expect(glyphOf('another')).toBe('box');
  });
});
