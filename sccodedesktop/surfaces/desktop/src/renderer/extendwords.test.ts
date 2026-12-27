import { describe, expect, it } from 'vitest';

import type { ServiceView, SkillView } from '@sccode/session/protocol';

import { notKeptWords, refusedWords, restOfTools, serviceLine, skillLine, startsOf, tail, whyWords } from './extendwords.ts';

const service = (more: Partial<ServiceView>): ServiceView => ({ name: 'tracker', line: 'npx -y tracker-mcp', command: { command: 'npx', args: '-y tracker-mcp' }, keys: [], state: 'idle', ...more });
const tool = (name: string, may: 'free' | 'asks' | 'allowed' | 'never' = 'free') => ({ name, description: '', may });

describe('changes to skills that are not kept', () => {
  it('git is missing only where it is; anything else is said as it is', () => {
    expect(notKeptWords({ kept: true })).toBeUndefined();
    expect(notKeptWords({ kept: false, problem: 'git is not installed on this computer' })).toBe('本机未安装 git，变更不会被记录，无法撤销。');
    expect(notKeptWords({ kept: false, problem: 'git could not make the history: error: could not lock config file' })).toBe('变更记录不可用：git could not make the history: error: could not lock config file');
    expect(notKeptWords({ kept: false, problem: "the history could not be kept: EACCES: permission denied, open '/x'" })).toBe('变更记录不可用：没有访问权限');
    // A service from before this version, still running, does not say why.
    expect(notKeptWords({ kept: false })).toBe('本机未安装 git，变更不会被记录，无法撤销。');
  });
});

describe('an outside service in a line', () => {
  it('its state, its tools, whether it is shut in or where it is', () => {
    expect(serviceLine(service({ state: 'connected', tools: [tool('a'), tool('b')] }), true)).toBe('已连接 · 2 个工具 · 在沙箱中运行');
    expect(serviceLine(service({ state: 'ready', tools: [tool('a')], command: { command: 'x', args: '', unconfined: true } }), true)).toBe('可用 · 1 个工具 · 不在沙箱中运行');
    // Where nothing is shut in, nothing is said to be.
    expect(serviceLine(service({ state: 'ready', tools: [tool('a')] }), false)).toBe('可用 · 1 个工具');
    expect(serviceLine(service({}), true)).toBe('未启动 · 调用时启动');
    expect(serviceLine({ name: 'docs', line: 'https://docs.example/mcp', address: { url: 'https://docs.example/mcp' }, keys: [], state: 'off' }, true)).toBe('已停用 · https://docs.example/mcp');
    expect(serviceLine(service({ state: 'asks', project: true }), true)).toBe('待批准 · npx -y tracker-mcp');
    expect(serviceLine(service({ state: 'failed', why: { kind: 'no-command', detail: 'npx' } }), true)).toBe('启动失败：找不到命令 npx。安装该命令，或填写完整路径。');
  });

  it('why it is not there says what to do, for each kind of trouble', () => {
    expect(whyWords({ kind: 'variables', detail: 'TOKEN, KEY' }, 'failed')).toBe('缺少环境变量 TOKEN, KEY。在系统中设置后重新打开 sccode，或在编辑中直接填写。');
    expect(whyWords({ kind: 'ended', detail: 'Error: TOKEN is required' }, 'failed')).toBe('进程已退出：Error: TOKEN is required。检查参数和环境变量。');
    expect(whyWords({ kind: 'too-long', detail: '32 MiB' }, 'failed')).toBe('服务发送的一条消息超过 32 MiB，连接已断开。');
    expect(whyWords({ kind: 'status', detail: '404' }, 'failed')).toContain('/mcp');
    expect(whyWords({ kind: 'status', detail: '403' }, 'failed')).toContain('请求头');
    expect(whyWords({ kind: 'status', detail: '503' }, 'failed')).toContain('503');
    // The same kind, of a start and of a sign-in, is not the same thing.
    expect(whyWords({ kind: 'slow' }, 'failed')).not.toBe(whyWords({ kind: 'slow' }, 'sign-in'));
    for (const kind of ['starting', 'no-command', 'no-folder', 'ended', 'slow', 'unreachable', 'status', 'not-mcp', 'sign-in', 'variables', 'session', 'failed', 'settings', 'stopped'] as const) expect(whyWords({ kind, detail: 'x' }, 'failed'), kind).toMatch(/[。]$/);
    for (const kind of ['sign-in', 'no-sign-in', 'no-client', 'denied', 'unreachable', 'slow', 'stopped', 'failed'] as const) expect(whyWords({ kind, detail: 'x' }, 'sign-in'), kind).toMatch(/[。]$/);
  });

  it('an address that cannot be reached is said in the window’s words, not in the network’s', () => {
    expect(whyWords({ kind: 'unreachable', detail: 'Client network socket disconnected before secure TLS connection was established' }, 'failed')).toBe('无法连接：连接在建立前中断。检查地址和网络。');
    expect(whyWords({ kind: 'unreachable', detail: 'getaddrinfo ENOTFOUND docs.invalid' }, 'failed')).toBe('无法连接：网络未连接，或地址不存在。检查地址和网络。');
    expect(whyWords({ kind: 'unreachable', detail: 'self-signed certificate in certificate chain' }, 'sign-in')).toBe('无法连接登录服务：无法验证服务器的证书。检查网络后重试。');
    expect(refusedWords({ kind: 'unreachable', detail: 'connect ECONNREFUSED 127.0.0.1:9' })).toBe('无法连接：连接被拒绝。检查地址和网络。');
    expect(refusedWords({ kind: 'unreachable', detail: 'https://example.com/a.zip answered 404' })).toBe('无法连接：地址返回 404。检查地址和网络。');
    expect(refusedWords({ kind: 'unreachable', detail: 'something else' })).toContain('something else');
  });

  it('the tools not shown, counted by how they are asked about', () => {
    expect(restOfTools([tool('a'), tool('b'), tool('c', 'asks')])).toBe('另有 3 个工具：2 个只读，1 个需要批准');
    expect(restOfTools([tool('a', 'allowed'), tool('b', 'never')])).toBe('另有 2 个工具：1 个已允许，1 个已禁止');
  });

  it('what a project’s file would start, a line each, in the window’s words', () => {
    expect(startsOf('tracker: npx -y tracker-mcp (reads TOKEN, KEY from the environment)\ndocs: https://docs.example/mcp')).toBe('tracker: npx -y tracker-mcp（读取环境变量 TOKEN, KEY）\ndocs: https://docs.example/mcp');
    expect(startsOf('a: x (sets NODE_OPTIONS)\nb: y (sets KEY; reads TOKEN from the environment)')).toBe('a: x（设置环境变量 NODE_OPTIONS）\nb: y（设置环境变量 KEY；读取环境变量 TOKEN）');
    expect(startsOf('a: x (writes in ~/one, C:\\Program Files (x86)\\y; runs without the lock)\nuntil now off, a: https://a.example (sends Authorization)')).toBe('a: x（可写入 ~/one, C:\\Program Files (x86)\\y；不在沙箱中运行）\n更改前（已停用）：a: https://a.example（发送请求头 Authorization）');
    expect(startsOf('a: x (sets OPTIONS="--one; --two \\"three\\"", KEY; starts in /tmp/it)\nthe keys it has go to it: KEY, one in its arguments\nuntil now a: y (sets KEY)')).toBe('a: x（设置环境变量 OPTIONS="--one; --two \\"three\\"", KEY；在 /tmp/it 中启动）\n已保存的密钥将一并交给它：KEY，启动参数中的密钥\n更改前：a: y（设置环境变量 KEY）');
    expect(startsOf('a: x\nuntil now its settings cannot be used (args is no list); what they hold is gone then')).toBe('a: x\n更改前的配置无法使用（args is no list），其中的内容不再保留');
    expect(startsOf('a: its settings cannot be used (args is no list), and may hold keys')).toBe('a：配置无法使用（args is no list），其中可能有密钥');
    // Not of that shape: as it came.
    expect(startsOf('a: x (sets KEY; and more)')).toBe('a: x (sets KEY; and more)');
  });

  it('a long path by its end, an address whole', () => {
    expect(tail('/private/var/folders/x/bring/checklists')).toBe('…/bring/checklists');
    expect(tail('C:\\Users\\me\\下载\\check.zip')).toBe('…\\下载\\check.zip');
    expect(tail('/tmp/a')).toBe('/tmp/a');
    expect(tail('https://example.com/a/b/c.zip')).toBe('https://example.com/a/b/c.zip');
  });

  it('what cannot be kept, or installed, is said with what to do', () => {
    for (const kind of ['name', 'command', 'address', 'there', 'gone', 'empty', 'not-json', 'nothing', 'changed', 'asks', 'no-sign-in', 'no-client', 'denied', 'unreachable', 'slow', 'stopped', 'failed', 'no-git', 'timeout', 'not-archive', 'unsafe', 'too-big', 'no-skill'] as const) expect(refusedWords({ kind, detail: 'x' }), kind).toMatch(/[。]$/);
    expect(refusedWords({ kind: 'there', detail: 'docs' })).toContain('docs');
  });
});

describe('a skill in a line', () => {
  const skill = (more: Partial<SkillView>): SkillView => ({ name: 'release-notes', description: '根据提交记录整理版本说明', path: '/h/skills/release-notes/SKILL.md', folder: '/h/skills/release-notes', place: 'home', where: 'skills/release-notes/', ...more });
  it('what it is for; turned off, covered, or why it cannot be used, first; where it is, of a shared one', () => {
    expect(skillLine(skill({ place: 'shared', where: '~/.agents/skills/release-notes/' }))).toBe('根据提交记录整理版本说明 · ~/.agents/skills/release-notes/');
    expect(skillLine(skill({}))).toBe('根据提交记录整理版本说明');
    expect(skillLine(skill({ off: '2026-12-22' }))).toBe('已停用 · 根据提交记录整理版本说明');
    const harm = { id: 'a', at: '2026-12-22', skill: 'release-notes', used: { turns: 9, undone: 4, stopped: 0, corrected: 0, bad: 4 }, others: { turns: 40, undone: 2, stopped: 0, corrected: 0, bad: 2 }, against: [] };
    expect(skillLine(skill({ aside: '2026-12-22', harm }))).toBe('已自动停用：使用该技能的 9 轮中，撤销、停止或更正 4 次 · 根据提交记录整理版本说明');
    const broke = { ...harm, why: 'broke' as const, former: 'f00', against: [1, 2, 3].map((turn) => ({ session: 's', turn, why: ['broke' as const] })) };
    expect(skillLine(skill({ harm: broke }))).toBe('已恢复到之前的版本：脚本连续 3 轮出错 · 根据提交记录整理版本说明');
    const trial = { skill: 'release-notes', of: 8, used: { ...harm.used, turns: 2 }, others: harm.others, broke: 0, against: [] };
    expect(skillLine(skill({ trial }))).toBe('试用中 · 已使用 2 / 8 轮 · 根据提交记录整理版本说明');
    expect(skillLine(skill({ trial: { ...trial, broke: 2 } }))).toBe('试用中 · 脚本最近 2 轮出错 · 根据提交记录整理版本说明');
    expect(skillLine(skill({ trial: { ...trial, used: { ...harm.used, turns: 8 } } }))).toBe('根据提交记录整理版本说明');
    expect(skillLine(skill({ named: true }))).toBe('仅在指定名称时使用 · 根据提交记录整理版本说明');
    expect(skillLine(skill({ coveredBy: '.agents/skills/release-notes/' }))).toBe('未使用：同名技能 .agents/skills/release-notes/ 优先');
    expect(skillLine(skill({ problem: 'it has no description' }))).toBe('无法使用：SKILL.md 中没有 description。');
    expect(skillLine(skill({ problem: 'it cannot be read: EACCES' }))).toBe('无法使用：SKILL.md 无法读取（没有访问权限）。');
  });
});
