import { describe, expect, it } from 'vitest';

import type { ServiceView } from '@sccode/session/protocol';

import { isUp, lookOf, shortLine } from './servicechain.ts';

const service = (more: Partial<ServiceView>): ServiceView => ({ name: 'tracker', line: 'npx -y tracker-mcp', command: { command: 'npx', args: '-y tracker-mcp' }, keys: [], state: 'idle', ...more });

describe('how a server stands, at a glance', () => {
  it('each state has its look; one covered by the person’s own is not in use whatever it was', () => {
    expect((['idle', 'starting', 'connected', 'ready', 'failed', 'sign-in', 'signing-in', 'asks', 'refused', 'off'] as const).map((state) => lookOf(service({ state })))).toEqual(['rest', 'live', 'ok', 'ok', 'bad', 'wait', 'live', 'wait', 'off', 'off']);
    expect(lookOf(service({ state: 'ready', covered: true }))).toBe('off');
    expect(isUp(service({ state: 'connected' }))).toBe(true);
    expect(isUp(service({ state: 'idle' }))).toBe(false);
  });

  it('a row says why in a few words, and what else there is to know when it is there', () => {
    expect(shortLine(service({ state: 'failed', why: { kind: 'no-command', detail: 'files-sync' } }))).toBe('找不到命令 files-sync');
    expect(shortLine(service({ state: 'failed', why: { kind: 'ended', detail: 'code 1' } }))).toBe('进程已退出');
    expect(shortLine(service({ state: 'ready', tools: [{ name: 'a', description: '', may: 'free' }] }))).toBe('可用 · 1 个工具');
    expect(shortLine(service({}))).toBe('未启动');
    expect(shortLine(service({ state: 'ready', covered: true }))).toBe('未使用：同名的个人服务优先');
  });
});
