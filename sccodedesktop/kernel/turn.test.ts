/** The kernel against a made-up model and made-up hands (`testing.ts`). */

import { describe, expect, it } from 'vitest';

import { check, readLines, Unsure, writeLine, type Fact } from '@sccode/home/format';

import { announces } from './noend.ts';
import { answer, fake, hand, sendable, type Fake } from './testing.ts';
import { runTurn } from './turn.ts';
import type { Answer, World } from './types.ts';

function sound(facts: readonly Fact[]): void {
  const read = readLines(facts.map(writeLine).join(''));
  expect(check(read.lines)).toEqual({ broken: [], unfinished: false });
}

const kinds = (facts: readonly Fact[]): string[] => facts.slice(1).map((fact) => fact.kind);

describe('a turn', () => {
  it('ends when the model answers without calls', async () => {
    const f = fake([() => answer('Hello.')]);
    expect(await runTurn({ n: 1, after: 0, by: 'person', said: { who: 'person', text: 'Hi' } }, f.world)).toEqual({ reason: 'done' });
    expect(kinds(f.facts)).toEqual(['turn-start', 'said', 'model', 'said', 'turn-end']);
    sound(f.facts);
  });

  it('does what the model asks, records the lock\'s decision, and the next question sees the result', async () => {
    const shell = hand('shell', async (_args, ctx) => {
      ctx.gate({ allow: true, by: 'rule', rule: 'reads' });
      return { ok: true, text: 'tests pass' };
    });
    const f = fake([() => answer('Testing.', [{ tool: 'shell', args: { command: 'pnpm test' } }]), () => answer('All good.')], [shell]);
    await runTurn({ n: 1, after: 0, by: 'person', said: { who: 'person', text: 'Check' } }, f.world);
    expect(kinds(f.facts)).toEqual(['turn-start', 'said', 'model', 'said', 'call', 'gate', 'result', 'model', 'said', 'turn-end']);
    expect(f.facts.find((fact) => fact.kind === 'call')).toMatchObject({ id: 'c1.1', tool: 'shell' });
    const second = f.requests[1]!;
    expect(second.messages.at(-1)).toMatchObject({ role: 'tool', call: 'c1.1', ok: true });
    expect(sendable(second.messages)).toBe(true);
    sound(f.facts);
  });

  it('runs concurrent hands together; results are recorded as they finish and sent in call order', async () => {
    const order: string[] = [];
    const slow = hand('member', async (args) => {
      const { ms, name } = args as { ms: number; name: string };
      await new Promise((done) => setTimeout(done, ms));
      order.push(name);
      return { ok: true, text: name };
    }, true);
    const f = fake([() => answer('', [{ tool: 'member', args: { ms: 30, name: 'a' } }, { tool: 'member', args: { ms: 1, name: 'b' } }]), () => answer('Both done.')], [slow]);
    await runTurn({ n: 1, after: 0, by: 'person' }, f.world);
    expect(order).toEqual(['b', 'a']);
    expect(f.facts.filter((fact) => fact.kind === 'result').map((fact) => (fact.kind === 'result' ? fact.call : ''))).toEqual(['c1.2', 'c1.1']);
    const tools = f.requests[1]!.messages.filter((message) => message.role === 'tool').map((message) => (message.role === 'tool' ? message.call : ''));
    expect(tools).toEqual(['c1.1', 'c1.2']);
    sound(f.facts);
  });

  it('tells the model plainly when a tool does not exist, when arguments are not JSON, and when they were cut off', async () => {
    const f = fake([() => answer('', [{ tool: 'nope', args: {} }, { tool: 'shell', argsText: '{"command":' }], 'cut'), () => answer('Smaller then.')], [hand('shell', async () => ({ ok: true }))]);
    await runTurn({ n: 1, after: 0, by: 'person' }, f.world);
    const results = f.facts.filter((fact) => fact.kind === 'result');
    expect(results.map((fact) => (fact.kind === 'result' ? fact.text : ''))).toEqual([
      'There is no tool named "nope". The tools are: shell.',
      'Not run: the answer reached the output limit while this call was being written, so its arguments are incomplete. Make smaller calls.',
    ]);
    sound(f.facts);
  });

  it('a name that leads somewhere else: said with the tools there are', async () => {
    const f = fake([() => answer('', [{ tool: 'browser.open', args: {} }]), () => answer('From code, then.')], [hand('shell', async () => ({ ok: true }))]);
    const world: World = { ...f.world, hands: { ...f.world.hands, elsewhere: (name) => (name === 'browser.open' ? 'It is in the library.' : undefined) } };
    await runTurn({ n: 1, after: 0, by: 'person' }, world);
    expect(f.facts.find((fact) => fact.kind === 'result')).toMatchObject({ ok: false, text: 'There is no tool named "browser.open". The tools are: shell. It is in the library.' });
  });

  it('finds a hand not shown, by name, in the library', async () => {
    const web = hand('web', async () => ({ ok: true, text: 'page' }));
    const f = fake([() => answer('', [{ tool: 'web', args: {} }]), () => answer('Read it.')], [], [web]);
    await runTurn({ n: 1, after: 0, by: 'person' }, f.world);
    expect(f.facts.find((fact) => fact.kind === 'result')).toMatchObject({ ok: true, text: 'page' });
  });

  it('a hand that throws becomes a failed result, not a broken turn', async () => {
    const f = fake([() => answer('', [{ tool: 'boom', args: {} }]), () => answer('It failed.')], [hand('boom', async () => { throw new Error('disk full'); })]);
    expect(await runTurn({ n: 1, after: 0, by: 'person' }, f.world)).toEqual({ reason: 'done' });
    expect(f.facts.find((fact) => fact.kind === 'result')).toMatchObject({ ok: false, text: 'The tool failed: disk full' });
    sound(f.facts);
  });

  it('an answer cut off without a call goes on: the model is told where it stopped, and the turn ends as it ends', async () => {
    const thought = (): Answer => ({ said: [{ type: 'think', text: 'A page: first its colours' }], calls: [], cost: { in: 10, out: 16_384 }, finish: 'cut' });
    const f = fake([thought, () => answer('Half a sent', [], 'cut'), () => answer('ence.')]);
    expect(await runTurn({ n: 1, after: 0, by: 'person', said: { who: 'person', text: 'Make a page' } }, f.world)).toEqual({ reason: 'done' });
    expect(kinds(f.facts)).toEqual(['turn-start', 'said', 'model', 'said', 'said', 'model', 'said', 'said', 'model', 'said', 'turn-end']);
    const told = f.facts.flatMap((fact) => (fact.kind === 'said' && fact.who === 'app' ? [fact.text] : []));
    expect(told).toEqual([
      'The model service cut that answer off at 16,384 tokens, while you were thinking: nothing was said or done. The turn goes on.',
      'The model service cut that answer off at 1 tokens; what it says so far stands. The turn goes on.',
    ]);
    expect(f.requests[1]!.messages.at(-1)).toMatchObject({ role: 'user', who: 'app' });
    sound(f.facts);
  });

  it('cut off again and again without a call, it ends as cut; a call in between starts the count anew', async () => {
    const cut = (): Answer => answer('More', [], 'cut');
    const f = fake([cut, cut, cut, cut]);
    expect(await runTurn({ n: 1, after: 0, by: 'person' }, f.world)).toEqual({ reason: 'cut' });
    expect(f.requests).toHaveLength(4);
    sound(f.facts);
    const g = fake([cut, cut, cut, () => answer('', [{ tool: 'shell', args: {} }]), cut, () => answer('Done.')], [hand('shell', async () => ({ ok: true, text: 'ok' }))]);
    expect(await runTurn({ n: 1, after: 0, by: 'person' }, g.world)).toEqual({ reason: 'done' });
  });

  it('cut off again and again while writing a call, it ends as cut too, each call with its result; one written whole starts the count anew', async () => {
    const half = (): Answer => answer('', [{ tool: 'write', argsText: '{"path":"a.html","content":"<html' }], 'cut');
    const whole = (): Answer => answer('', [{ tool: 'write', args: { path: 'b' } }, { tool: 'write', argsText: '{"path":' }], 'cut');
    const write = hand('write', async () => ({ ok: true, text: 'ok' }));
    const f = fake([half, half, half, half], [write]);
    expect(await runTurn({ n: 1, after: 0, by: 'person' }, f.world)).toEqual({ reason: 'cut' });
    expect(f.requests).toHaveLength(4);
    expect(f.facts.filter((fact) => fact.kind === 'result')).toHaveLength(4);
    sound(f.facts);
    const g = fake([half, half, half, whole, half, () => answer('Done.')], [write]);
    expect(await runTurn({ n: 1, after: 0, by: 'person' }, g.world)).toEqual({ reason: 'done' });
  });
});

describe('an answer broken off for the person\'s words', () => {
  const heard = (text: string): Answer => ({ ...answer(text), finish: 'heard' });

  it('stands so far, without its calls; the turn goes on, and the next question ends with the words', async () => {
    const f: Fake = fake([() => (f.say('Rather the tests.'), { ...heard('First I look at'), calls: [{ tool: 'shell', args: {} }] }), () => answer('The tests, then.')]);
    expect(await runTurn({ n: 1, after: 0, by: 'person', said: { who: 'person', text: 'Go' } }, f.world)).toEqual({ reason: 'done' });
    expect(f.facts.slice(3)).toMatchObject([
      { kind: 'model', finish: 'heard' },
      { kind: 'said', who: 'agent', parts: [{ text: 'First I look at' }], heard: true },
      { kind: 'said', who: 'person', text: 'Rather the tests.' },
      { kind: 'model', finish: 'end' },
      { kind: 'said', who: 'agent' },
      { kind: 'turn-end', reason: 'done' },
    ]);
    expect(sendable(f.requests[1]!.messages)).toBe(true);
    expect(f.problems).toEqual([]);
    sound(f.facts);
  });

  it('is none of those that nothing came of: neither counted with them nor told of', async () => {
    const next = (): Answer => answer('Let me check the logs.');
    const off = (): Answer => heard('Let me check');
    const f = fake([next, off, off, off, next, next]);
    expect(await runTurn({ n: 1, after: 0, by: 'person' }, f.world)).toEqual({ reason: 'done', left: 'named' });
    expect(f.requests).toHaveLength(6);
    expect(f.facts.filter((fact) => fact.kind === 'said' && fact.who === 'app')).toHaveLength(2);
  });

  it('stopped in the same moment, it is a stop', async () => {
    const f: Fake = fake([() => (f.stop(), f.say('And this.'), heard('Half'))]);
    expect(await runTurn({ n: 1, after: 0, by: 'person' }, f.world)).toEqual({ reason: 'stopped' });
    expect(f.facts.find((fact) => fact.kind === 'said' && fact.who === 'agent')).toMatchObject({ stopped: true });
    expect(f.facts.find((fact) => fact.kind === 'said' && fact.who === 'agent')).not.toHaveProperty('heard');
    sound(f.facts);
  });

  it('words said while room is made go with the question after it', async () => {
    const f = fake([() => answer('Both.')]);
    const world: World = { ...f.world, makeRoom: async () => f.say('And the logout.') };
    expect(await runTurn({ n: 1, after: 0, by: 'person', said: { who: 'person', text: 'Look at the login' } }, world)).toEqual({ reason: 'done' });
    expect(f.requests).toHaveLength(1);
    expect(JSON.stringify(f.requests[0]!.messages.at(-1))).toContain('And the logout.');
  });
});

describe('an answer that is no end', () => {
  const told = (f: Fake): (string | undefined)[] => f.facts.flatMap((fact) => (fact.kind === 'said' && fact.who === 'app' ? [fact.text] : []));

  it('a next step named and not taken: the model is told nothing of it was done, and the turn goes on', async () => {
    const f = fake([() => answer('好的，我来看一下日志。'), () => answer('', [{ tool: 'read', args: {} }]), () => answer('日志里没有错误。')], [hand('read', async () => ({ ok: true, text: 'log' }))]);
    expect(await runTurn({ n: 1, after: 0, by: 'person', said: { who: 'person', text: '看看日志' } }, f.world)).toEqual({ reason: 'done' });
    expect(told(f)).toEqual(['That answer ended by naming a next step, with no tool call in it: nothing of that step was done. The turn goes on; it ends with an answer that is done, or that waits for the person.']);
    expect(f.requests).toHaveLength(3);
    sound(f.facts);
  });

  it('nothing at all, or only thinking: asked again, and the person has an answer', async () => {
    const thought = (): Answer => ({ said: [{ type: 'think', text: 'All done' }], calls: [], cost: {}, finish: 'end' });
    const f = fake([() => answer('', [{ tool: 'read', args: {} }]), () => answer(''), thought, () => answer('Both files are fixed.')], [hand('read', async () => ({ ok: true, text: 'ok' }))]);
    expect(await runTurn({ n: 1, after: 0, by: 'person' }, f.world)).toEqual({ reason: 'done' });
    expect(told(f)).toHaveLength(2);
    expect(f.facts.findLast((fact) => fact.kind === 'said')).toMatchObject({ who: 'agent' });
    sound(f.facts);
  });

  it('a call written as words: told that it reached no tool', async () => {
    const f = fake([() => ({ ...answer('Reading it.'), written: true as const }), () => answer('Read.')]);
    expect(await runTurn({ n: 1, after: 0, by: 'person' }, f.world)).toEqual({ reason: 'done' });
    expect(told(f)[0]).toContain('written as words');
  });

  it('again and again, the turn ends all the same; a call in between starts the count anew', async () => {
    const next = (): Answer => answer('Let me check the logs.');
    const f = fake([next, next, next]);
    expect(await runTurn({ n: 1, after: 0, by: 'person' }, f.world)).toEqual({ reason: 'done', left: 'named' });
    expect(f.requests).toHaveLength(3);
    expect(f.facts.at(-1)).toMatchObject({ kind: 'turn-end', reason: 'done', left: 'named' });
    const g = fake([next, next, () => answer('', [{ tool: 'read', args: {} }]), next, () => answer('Nothing in them.')], [hand('read', async () => ({ ok: true }))]);
    expect(await runTurn({ n: 1, after: 0, by: 'person' }, g.world)).toEqual({ reason: 'done' });
    expect(g.requests).toHaveLength(5);
  });

  it('named a step while something at work wakes it: that is when it takes it, and the turn is over; an empty answer is none all the same', async () => {
    const ended = async (first: string): Promise<readonly [unknown, number]> => {
      const f = fake([() => answer(first), () => answer('Done.')]);
      return [await runTurn({ n: 1, after: 0, by: 'person' }, { ...f.world, wakes: () => true }), f.requests.length];
    };
    expect(await ended("The build runs. I'll check what it printed.")).toEqual([{ reason: 'done' }, 1]);
    expect(await ended('')).toEqual([{ reason: 'done' }, 2]);
  });

  it('what its last answer left, in the end of the turn: a call written as words, nothing at all, or the step named before it had nothing more to say', async () => {
    const [next, nothing, written] = [(): Answer => answer('Let me check the logs.'), (): Answer => answer(''), (): Answer => ({ ...answer('Reading it.'), written: true as const })];
    const ended = async (...answers: (() => Answer)[]): Promise<unknown> => (await runTurn({ n: 1, after: 0, by: 'person' }, fake(answers, [hand('read', async () => ({ ok: true }))]).world)).left;
    expect(await ended(written, written, written)).toBe('written');
    expect(await ended(nothing, nothing, nothing)).toBe('empty');
    expect(await ended(next, nothing, nothing)).toBe('named');
    // A step taken since: what was named before it is not what was left.
    expect(await ended(next, () => answer('', [{ tool: 'read', args: {} }]), nothing, nothing, nothing)).toBe('empty');
    expect(await ended(next, () => answer('Nothing in them.'))).toBeUndefined();
  });

  it('cut off, and nothing at all from then on: it ended where it was cut off, for there is an answer', async () => {
    const [cut, half, next, nothing] = [(): Answer => answer('A long report', [], 'cut'), (): Answer => answer('', [{ tool: 'read', argsText: '{"path":' }], 'cut'), (): Answer => answer('Let me check the logs.'), (): Answer => answer('')];
    const ended = async (...answers: (() => Answer)[]): Promise<unknown> => runTurn({ n: 1, after: 0, by: 'person' }, fake(answers, [hand('read', async () => ({ ok: true }))]).world);
    expect(await ended(cut, nothing, nothing)).toEqual({ reason: 'cut' });
    expect(await ended(nothing, cut, nothing)).toEqual({ reason: 'cut' });
    expect(await ended(half, nothing, nothing)).toEqual({ reason: 'cut' });
    // Another answer in between, or a step taken: what came last is what is told.
    expect(await ended(cut, next, nothing)).toEqual({ reason: 'done', left: 'named' });
    expect(await ended(next, cut, nothing)).toEqual({ reason: 'cut' });
    expect(await ended(cut, () => answer('', [{ tool: 'read', args: {} }]), nothing, nothing, nothing)).toEqual({ reason: 'done', left: 'empty' });
  });

  it.each([
    '好的，我来看一下。', '明白了。让我先看看日志', '接下来我先跑一下测试。', '正在处理…', '好，我这就去改', '问题在解析这一步，我现在修改 parse.ts。', '让我看看为什么测试不过。', '我们来看一下日志。', '我马上把配置改掉', '先从入口看起：',
    // Of a request it is not asking the person for, or one it needs no answer to.
    '请求参数不对，我再检查一遍。', '请放心，我马上改。', '请看上面的日志，我接着改配置。', '麻烦在于缓存没有清，我再看一下。', '日志里没有原因。我再看看配置。', '先确认测试都通过，我再修改文档。',
    '请注意，接口的返回值变了，我来更新调用的地方。', '请注意接口变了。我再检查一遍调用。', '请参考上面的日志，我继续改配置。', '请忽略上面的报错，我马上修复。',
    '给我一点时间，我先跑一下测试。', '给我一分钟，我来查一下日志。', '给我几分钟时间，我先看看。', '麻烦了，我来看看是哪里出的问题。', '请允许我先看一下代码，我先读入口文件。', '把消息发给我们的队列有问题，我来修一下。',
    'Give me a moment, let me check the logs.', "First, confirm the root cause, then I'll fix it.", 'Pick the simplest fix, let me implement it.', "Please be patient, I'm going to run the build now.",
    "Please be aware the API changed; I'll update the callers.", "Please ignore the warning, I'll fix it now.", "Please note the API changed. Then I'll update the callers.",
    "Let me check the config, then I'll fix it.", "Please hold on, I'll check the logs.", "Share links are broken; I'll fix them now.",
    // Asked only for a moment: no one is waited for.
    '请给我一点时间，我先看代码。', '请稍等，我先跑测试。', '稍等片刻，我来查一下日志。', '请再给我 5 分钟，我先看完这几个文件。', 'Please wait, let me check the logs.', "Please give me a moment, I'll check the logs.", "Hold on, I'll look at the parser.",
    '先确认一下原因，然后我再修复。', "Confirm the bug first, then I'll write the fix.",
    // What it looks into for itself, how things stand, and a dash between.
    '确认是端口占用，我来改配置。', '确认了，我来改。', '测试失败，我再看看。', '启动失败，我马上查日志。', '编译不过，我来改。', '改动很小，我来做。', '看起来是配置错了，我来改。', '端口被占用，我来换一个。', '先复现问题，我再修复。', '把日志看了一遍，我再检查配置。',
    "The build is broken; I'll fix it now.", "Checking the config, then I'll run the tests.", "Confirm the tests pass, then I'll update the docs.", 'Wait — let me check the config first.', '等等——我再看看配置。', "Found it — I'll fix the parser now.",
    // Whatever the step is called.
    '我来分组。', '我来合并这两个分支。', '我来清理一下缓存。', '我来拆成两个文件。', '接下来我来优化这个查询。', '我来替换掉旧的接口。', '我先准备数据。', '我来配置代理。', '我来下载依赖。', '我来统计一下行数。', '我来迁移这张表。', '我来解决这个冲突。', '我先列出所有的调用。', '我来对齐这两列。', '我来升级依赖。', '我来恢复这个文件。', '我来画一张图。', '我来转换格式。', '我来计算一下。', '我先收集日志。', '我来接上这个接口。', '我来导出数据。',
    "I'll clean up the cache.", "Let me merge the two branches.", "I'll split it into two files.", "Now I'll replace the old call.", "Let me gather the logs.", "I'll extract the helper.", "Let me dig into the parser.", "I'll handle the edge case next.", "Let me reproduce it first.", "I'll convert the table.", "Let me restart the server.", "I'll adjust the padding.", "Let me count the calls.", "I'll revert that change.", "Let me see what the log says.", "I'll go through the callers.", "Let me resolve the conflict.", "I'll address the review comments.",
    '日志告诉我问题在解析这一步，我来改。', '服务随时会挂，我来加上重试。', '上次传过来的参数不对，我来改。', '还有一个问题，我来处理。', "The request fails on retry; I'll fix it.", 'The reply is empty, let me check the parser.', "Nothing is said of the port; I'll look it up.",
    // What stands before the step speaks of the person, of a time or of what may be, and asks for nothing.
    '你说得对，我来改。', '您说得对，我马上改。', '你给的配置有误，我来改。', '你看到的是缓存，我来清掉。', '可以，我来改。', '可以的，我这就去做。', '重启之后配置丢了，我来查一下。', '日志里有等待超时，我来看看。', '后续的调用都会失败，我来修。', '旧接口以后不能再用，我来换掉。', '没有完成后的回调，我来加上。', '建表语句不对，我来改。', '需要改两个文件，我来改。',
    "You're right, let me fix that.", "Your config has a typo; let me fix it.", "It crashes after login; I'll look into it.", "It only fails when the port is taken, let me fix that.", 'Nothing in the logs, let me check the config.', "The check runs once and then hangs; I'll fix it.", "The wait is too short; I'll raise it now, let me update the config.", "I know what it is: I'll fix the parser.", "The future is never awaited; let me fix it.",
    // What the step is about, not when it is taken.
    '让我看看为什么登录之后配置会丢。', '让我确认一下是否还在用。', '让我帮你看看。', '我来改 a.ts、b.ts 等文件。', '我来改，这样重启之后配置也不会丢。', '下一步：我来改 parse.ts。', '让我查一下它什么时候会失败。', '我先看一下你说的那个文件。',
    'Let me check whether the port is free.', "Let me check if it's still used.", "I'll fix that for you.", 'Let me rerun the tests after the change.', 'Let me split it into a separate file.', "Let me see what happens once it's full.", "When the port is taken, it fails; I'll fix that.", "Let me look at the file you mentioned.", "I'll check why nothing is printed.",
    // How things stand, though it begins with a word for something to do.
    '关于第二点，我来查一下。', '关键在于超时设置，我来改。', '登录页报错，我来看一下。', '登录失败，我马上查日志。', '登录接口超时，我来加上重试。', '提供的参数不对，我来改。', '停止按钮没反应，我来修。', '确认按钮的颜色不对，我来改。', '关闭窗口后进程还在，我来处理。', '选项太多，我来分组。', '重启后配置丢了，我再查一遍。', '备份脚本有错误，我来修。', '授权的范围不够，我来调整。', '输入框没有焦点，我来改。',
    "Two tests fail; then I'll fix them.", "Tests pass, and then I'll update the docs.", "Line 40 is wrong; then I'll fix it.", "Build fails on line 3, then I'll fix it.", "Results look right, then I'll write the summary.", "Share links are broken; then I'll fix them.",
    'OK, let me check the logs.', "Found it. I'll fix the parser now.", 'Now let me run the tests', "I'm going to update the config.", 'Running the tests now', 'Here is what I will change:',
    '我看一下日志。',
    '讓我檢查一下設定。',
    '你說得對，我來改。',
    '接下來我先跑測試。',
    '我查一下。',
    '我需要先看一下日志。',
    '我先跑测试，如果有失败的就修掉。',
    '如果文件不存在就会崩，我来加上判断。',
    '按你的建议，我来改成缓存。',
    '既然你同意了，我来提交。',
    '你要的是分页，我来加。',
    '你提的第二点我漏了，我来补上。',
    '下一步：我来跑测试。',
    'I need to check the log first.',
    "Let me run the tests; if they pass, I'll commit.",
    "When the port is taken it fails; I'll fix that.",
    'Let me give that a try.',
    '为什么会这样？我来看一下。',
    '改完后，我再跑一遍测试。',
    '既然这样，我就直接改配置再试。',
    '原因找到了，我就来改。',
  ])('is about to: %s', (text) => expect(announces(text)).toBe(true));

  it.each([
    '已修好，测试都通过了。', '我先跑了一遍测试，全部通过。', '我改好了。', '如果需要，我来补一下文档。', '要我现在去改吗？', '我先到这，有问题再找我。', '测试在后台运行，我等它结束。', '构建在后台运行，我稍后来看结果。', 'It runs; I will look later.', '现在运行 npm start 就能看到效果。', '下一步可以加上缓存。', '好的，以后都用 tab。',
    'Done. Everything works.', "If you want, I'll update the docs.", 'Let me know if anything else breaks.', "I'll wait for the build to finish.", 'Run `npm test` to check it.', 'You can start it with npm start.', '端口是 5173。', 'It listens on http://localhost:5173',
    // Advice, what it will not do, how things stand, a plan to agree on: nothing it is about to do.
    '三处都修好了。接下来建议删掉旧的 `old/` 目录。', '接下来运行 npm install，然后重启。', '接下来需要在 CI 里加上 TOKEN 变量。', '接下来只需重启服务即可生效。', '接下来的改动建议放到下一个版本。', '立即更换这个密钥。',
    '这个目录还有人在用，我先不删除任何文件。', '我现在先不改。', '我先把方案写在这里，先不改代码。', '正在运行的服务有三个：a、b、c。', '正在运行：a、b。', '马上就能运行。', '我们先做登录，再做支付。', '我会在后续版本里继续改。',
    'I will do the rest in a follow-up PR.', "I'd recommend removing it; I'll do that in a separate change.",
    '接下来由运维执行发布。', "I will not change anything else. I'll add nothing more.", "That is all; I'll change nothing here.",
    // Asked for first, by the person: it goes on once they have answered.
    '请先告诉我要用哪个数据库，我再继续。', '请确认一下端口，然后我再改配置。', '麻烦把日志发给我，我继续排查。', '先告诉我选哪个方案，我马上开始改。', '请先在本机登录一次，我再运行部署。', '把报错贴给我，我来看一下。',
    '请问用哪个数据库，我再继续。', '请先告诉我要用哪个数据库。我再继续。', '请选一个：\n1. PostgreSQL\n2. SQLite\n\n我再继续。',
    'Confirm which port to use, then I\'ll continue.', 'Pick one of the two, then I\'ll implement it.', '给我日志，我来看一下。', '给我一份日志，我来看一下。', 'Give me the log, then I\'ll look into it.',
    "Tell me which one first, then I'll continue.", "Please confirm the port, and I'll update the config.", "Choose one of the two; I'll implement it.", "Tell me which one. Then I'll continue.", "First, send me the log, then I'll look into it.",
    // Theirs to say or to do, whatever words it is asked for in.
    "Provide the API key, then I'll run the tests.", "Confirm the port, then I'll start the server.", "Choose the database, then I'll write the migration.", "Pick A or B. Then I'll start.", "Specify the region, then I'll run the deploy.",
    "Please allow the command. Then I'll run it.", '请允许这个命令，我再运行测试。', '请允许安装依赖，我再继续。', '请注意选择一个方案告诉我，我再动手。', '给我最近一分钟的日志，我来查一下。', '确认一下端口，我再启动。', '选一个方案，我再开始写。',
    // What stands before "then I" is the person's, whatever has to be done.
    "Choose which issue to start with, then I'll fix it.", "Specify which behavior is right, then I'll update the code.", "Decide on the simplest or the complete one, then I'll start.", "Specify the expected behavior, then I'll add the test.",
    "Provide the reason for the change, then I'll write the commit message.", "Provide the issue link, then I'll read it.", "Pick a fix, then I'll implement it.", "Confirm the assumptions above, then I'll start.", "Approve the command, then I'll run it.", "Restart the app, then I'll test again.", "Log in once, then I'll continue.", "Run `gh auth login`, then I'll open the pull request.",
    '确认一下接口地址，我再继续。', '提供日志，我再排查。', '选一个测试框架，我再开始写。', '登录好了，我再继续。', '确认无误，我就开始删除。', '选一个方案，我来实现。', '选 A 或 B，我马上改。', '先备份数据库，我再运行迁移。', '把服务停掉，我再改配置。', '回复确认，我再执行删除。', '确认没有问题，我就开始改。', '先把数据库备份一下，然后我再运行迁移。',
    // Said, kept or left with the same words: no step.
    '我就说到这里。', '我来说明一下：端口被占了。', '我来到这个项目时它就这样。', '我先用默认端口。', '我先保留旧接口。', '我马上回来。', '我就按这个方案。', '我来不及细看。', '这让我有点意外。', '让我很意外。', '我就不展开了。', '我再说一句：端口是 5173。', '没问题的话，我就推送。', '改动没有提交，我先停在这里。', '我来推送？', '没问题，我就部署。', "I'll leave it at that.", "I'll stop here.", "I'll keep the old name.", "Let me be clear: it was never run.", "Let me summarize.", "I'll assume the default port.", "Let me leave it there.", "I'll recommend the second one.", "I'll remember that.", "I'll stay on this branch.", "Let me explain: the port was taken.", "I'll leave the rest to the CI.",
    // Put into the person's hands, or left.
    '我来提交，如果你同意。', '我等你确认后再改。', '我会在你确认之后再提交。', '我来写测试，你先看一下方案。', "I'll merge it if you agree.", "I'll merge it once you confirm.", "I'll start, unless you object.", "I'll fix it when you're ready.", "I'll merge it after the build is done.", "I'll update the docs afterwards.",
    '你看一下，没问题的话我来合并。', '你确认一下，我来提交。', '你定一个方案，我来实现。', '等你确认，我来执行。', '等测试跑完，我来合并。', '一旦批准，我马上执行。', '需要的时候，我来补上。', '有需要的话，我来写文档。', '建议先备份，我来写迁移。',
    "Once it is approved, I'll merge it.", "If that works for you, I'll clean up the rest.", "When the build is done, I'll merge it.", "After you confirm, I'll start.", "You decide, I'll implement it.", "You can pick either; I'll implement it.", "Unless you object, I'll remove it.", "I'd suggest the second; I'll implement it if you agree.",
    '有什么问题随时说，我来处理。', '有问题随时告诉我，我来改。', '有不清楚的地方随时问，我来解释。', '哪里不对就说，我马上改。', '想换别的方案的话，我来调整。', '想继续的话，说一声，我来做下一步。', '说一声，我来提交。', '回复「继续」，我来做第二步。', '这样可以吗？可以的话我来提交。', '确定后我来执行。', '定下来之后，我来拆任务。', '其余的留给下一次，我来跟进。', '这部分交给我来维护。', '部署好以后告诉我，我来验证。', '拿到密钥后贴进来，我来配置。', '两种都行，选好了我来做。', '方案定了我来写。', '以上是方案，确认后我来实现。', '你看一下，没问题我来合并。', '要改哪个，说一声，我马上改。', '欢迎随时提，我来补充。', '改动都在这个分支上，合并由我来做。', '目前就这些，我继续待命。',
    "Say the word and I'll merge it.", "Just say so, and I'll clean it up.", "Ping me and I'll fix it.", "Happy to help; I'll handle the rest on request.", "Say yes, then I'll merge the branches.", "On approval, I'm going to merge it.", "Ready when needed; I'll merge it then.", "Let me know, I'll handle it.", "Reply with A or B and I'll start.", "Say which one, I'll build it.", "I'm going to stop here.", "I'm going to leave the rest as it is.", "Let me end with the numbers: 3 of 4 pass.", "That's what I'm going to do next time.", "With that, I'm about to be done.", "Any preference? Otherwise I'll merge the first one.",
    // It asks, though it says what is not so, or how it is to be.
    '手动重启服务，我再测试。', '登录 GitHub，我再推送。', '登录账号后，我再继续。', '关掉不用的程序，我再试一次。', '选一个没被占用的端口，我再启动。', '确认不需要保留旧数据，我再删除。', '把没提交的改动提交一下，我再合并。', '关闭代理，我再下载。', '停止服务，我再改配置。',
    "Restart the app, then I'll test it.", "Run `gh auth login`, then I'll push.", "Make sure the server is running, then I'll test it.", "Check that the port is free, then I'll start it.", "Decide which one is right, then I'll continue.", "Log in to the console, and then I'll read the logs.", "Access the page once, then I'll look at the logs.",
    'Put this in the file:\n\n```yaml\nservices:\n```',
    '需要你的 API 密钥，我再继续。',
    '請先告訴我用哪個，我再繼續。',
    '等測試跑完，我來合併。',
    '我已經檢查過了，沒有問題。',
    '你重启一下服务，我再测试。',
    '你把日志发我，我来看。',
    '您把密钥填进 .env，我再跑一遍。',
    '你来写标题，我来写正文。',
    '看你更喜欢哪个，我来实现。',
    '想要哪种，我来写。',
    '选哪个，让我知道一下。',
    '我来写，还是你来写。',
    '没有异议，我马上合并。',
    '你想选哪个：\nA：我来加一层缓存\nB：我来重写这个查询',
    '他在群里说：我来改。',
    '按钮上的字现在是：让我看看。',
    '我开始以为是缓存，其实是端口。',
    '我开始怀疑是配置，后来排除了。',
    '我来改的话要动三个文件。',
    '方案在上面，看看行不行，我再动手。',
    '我再改就会破坏接口，先停在这里。',
    '部署要运维批准，我再继续。',
    '我来合并，等测试跑完。',
    "I'm going to need your API key.",
    "I need you to restart the server, then I'll test it.",
    "I need the API key, then I'll continue.",
    'Let me have the logs.',
    "The migration needs your sign-off; I'll run it then.",
    "Please restart the server. I'll run the tests then.",
    "I'll implement whichever one you choose.",
    "Pick one:\n- A: I'll add a cache\n- B: I'll rewrite the query",
    'The button now says: Let me check.',
    'Let me show you the numbers: 3 of 4 pass.',
    "I'm about to hit the context limit.",
    "I'm about to run out of context.",
    '要不要就从这三条开始？我先写方案给你看。',
    '要不要我现在开始改？我会先写测试固定这几个状态，再改实现。',
    '这些提交要推送的话，说一声。我接着做下一页。',
    '你说「开始」，我就先做清单和输入框的边。',
    '你点了头的，我就接着做。',
    '你要提交的话告诉我怎么拆，我再动手。',
    '额度恢复后，我先补文档，再按你的指示提交。',
    '三个系统全过后，我就合并到主分支。',
    "I'll check the results when they finish.",
    "I'll build and capture the welcome screen as soon as it finishes.",
    "Do you want me to start now? I'll write the tests first.",
  ])('is an end: %s', (text) => expect(announces(text)).toBe(false));
});

describe('the person\'s hand', () => {
  it('words typed while it worked are heard before the next question, with when they were typed', async () => {
    let f: Fake | undefined;
    const shell = hand('shell', async () => {
      f?.say('Also the button.');
      return { ok: true, text: 'ok' };
    });
    f = fake([() => answer('', [{ tool: 'shell', args: {} }]), () => answer('Both.')], [shell]);
    await runTurn({ n: 1, after: 0, by: 'person', said: { who: 'person', text: 'Fix login' } }, f.world);
    const said = f.facts.filter((fact) => fact.kind === 'said' && fact.who === 'person');
    expect(said[1]).toMatchObject({ text: 'Also the button.' });
    expect(said[1]?.kind === 'said' && typeof said[1].typedAt === 'string').toBe(true);
    expect(f.requests[1]!.messages.at(-1)).toMatchObject({ role: 'user', who: 'person' });
    sound(f.facts);
  });

  it('news from the program while it worked (a job that ended) reaches the model before its next question, as the program\'s words', async () => {
    let f: Fake | undefined;
    const shell = hand('shell', async () => {
      f?.tell('Job j1 ended: exit code 0 after 40 s.');
      return { ok: true, text: 'ok' };
    });
    f = fake([() => answer('', [{ tool: 'shell', args: {} }]), () => answer('The build passed.')], [shell]);
    await runTurn({ n: 1, after: 0, by: 'person', said: { who: 'person', text: 'Build it' } }, f.world);
    const news = f.facts.find((fact) => fact.kind === 'said' && fact.who === 'app');
    expect(news).toMatchObject({ kind: 'said', who: 'app', text: 'Job j1 ended: exit code 0 after 40 s.' });
    expect(news !== undefined && 'typedAt' in news).toBe(false);
    expect(f.requests[1]!.messages.at(-1)).toMatchObject({ role: 'user', who: 'app' });
    sound(f.facts);
  });

  it('words typed as the model finished keep the turn going', async () => {
    let f: Fake | undefined;
    f = fake([
      () => {
        f?.say('One more thing.');
        return answer('Done.');
      },
      () => answer('That too.'),
    ]);
    expect(await runTurn({ n: 1, after: 0, by: 'person' }, f.world)).toEqual({ reason: 'done' });
    expect(f.requests).toHaveLength(2);
    sound(f.facts);
  });

  it('stopped while a hand runs: that call says it was stopped, the rest never ran, the turn ends stopped', async () => {
    let f: Fake | undefined;
    const build = hand('build', async (_args, ctx) => {
      ctx.gate({ allow: true, by: 'rule' });
      f?.stop();
      return { ok: true, text: 'half the output' };
    });
    f = fake([() => answer('', [{ tool: 'build', args: {} }, { tool: 'build', args: {} }])], [build]);
    expect(await runTurn({ n: 1, after: 0, by: 'person' }, f.world)).toEqual({ reason: 'stopped' });
    const results = f.facts.filter((fact) => fact.kind === 'result');
    expect(results[0]).toMatchObject({ ok: false, stopped: 'person', text: 'half the output' });
    expect(results[1]).toMatchObject({ ok: false, stopped: 'person', text: 'Not run: stopped.' });
    expect(f.facts.filter((fact) => fact.kind === 'gate')).toHaveLength(1);
    expect(f.facts.at(-1)).toMatchObject({ kind: 'turn-end', reason: 'stopped', by: 'person' });
    sound(f.facts);
  });

  it('stopped while the model wrote: what it wrote stays, calls not finished are dropped', async () => {
    const f = fake([() => ({ said: [{ type: 'text', text: 'First the log' }], calls: [{ tool: 'shell', args: {} }], cost: {}, finish: 'stopped' })]);
    expect(await runTurn({ n: 1, after: 0, by: 'person' }, f.world)).toEqual({ reason: 'stopped' });
    expect(f.facts.some((fact) => fact.kind === 'call')).toBe(false);
    expect(f.facts.find((fact) => fact.kind === 'said' && fact.who === 'agent')).toMatchObject({ stopped: true });
    sound(f.facts);
  });

  it('words typed and then stopped: kept in the record, before the turn ends, not lost', async () => {
    let f: Fake | undefined;
    const build = hand('build', async (_args, ctx) => {
      ctx.gate({ allow: true, by: 'rule' });
      f?.say('Wrong folder, use api/.');
      f?.stop();
      return { ok: true, text: 'half' };
    });
    f = fake([() => answer('', [{ tool: 'build', args: {} }])], [build]);
    expect(await runTurn({ n: 1, after: 0, by: 'person', said: { who: 'person', text: 'Build it' } }, f.world)).toEqual({ reason: 'stopped' });
    expect(kinds(f.facts).slice(-2)).toEqual(['said', 'turn-end']);
    expect(f.facts.at(-2)).toMatchObject({ kind: 'said', who: 'person', text: 'Wrong folder, use api/.' });
    sound(f.facts);
  });

  it('an empty purse ends the turn before the next question', async () => {
    let f: Fake | undefined;
    f = fake([() => answer('', [{ tool: 'shell', args: {} }])], [hand('shell', async () => {
      f?.spent();
      return { ok: true };
    })]);
    expect(await runTurn({ n: 1, after: 0, by: 'person' }, f.world)).toEqual({ reason: 'budget' });
    expect(f.requests).toHaveLength(1);
    sound(f.facts);
  });
});

describe('when the model fails', () => {
  it('a purse emptied while room was made ends the turn before its question, and what was said meanwhile waits', async () => {
    const f = fake([() => answer('Never asked.')]);
    const makeRoom = f.world.makeRoom;
    const world = { ...f.world, makeRoom: async (why: 'soon' | 'full') => (await makeRoom(why), f.spent()) };
    expect(await runTurn({ n: 1, after: 0, by: 'person' }, world)).toEqual({ reason: 'budget' });
    expect(f.requests).toHaveLength(0);
    sound(f.facts);
  });

  it('full: the session gets one chance to make room, then the question is asked again', async () => {
    const f = fake([() => ({ failure: 'full', message: 'too long' }), () => answer('Fits now.')]);
    expect(await runTurn({ n: 1, after: 0, by: 'person' }, f.world)).toEqual({ reason: 'done' });
    expect(f.rooms).toEqual(['soon', 'full', 'soon']);
    sound(f.facts);
  });

  it('full again later in the same turn, after an answer: another chance to make room', async () => {
    const f = fake(
      [() => ({ failure: 'full', message: 'too long' }), () => answer('', [{ tool: 'shell', args: {} }]), () => ({ failure: 'full', message: 'too long again' }), () => answer('Done.')],
      [hand('shell', async () => ({ ok: true, text: 'a long output' }))],
    );
    expect(await runTurn({ n: 1, after: 0, by: 'person' }, f.world)).toEqual({ reason: 'done' });
    expect(f.rooms.filter((why) => why === 'full')).toHaveLength(2);
    sound(f.facts);
  });

  it('full twice, or any other failure: the turn fails with the reason, the record stays sound', async () => {
    const f = fake([() => ({ failure: 'full', message: 'too long' }), () => ({ failure: 'full', message: 'still too long' })]);
    expect(await runTurn({ n: 1, after: 0, by: 'person' }, f.world)).toEqual({ reason: 'failed', error: 'still too long' });
    sound(f.facts);
  });

  it('an answer that broke off for good keeps what it had written, before the reason', async () => {
    const f = fake([() => ({ failure: 'other', message: 'the connection broke', said: [{ type: 'text', text: 'The first half' }] })]);
    expect(await runTurn({ n: 1, after: 0, by: 'person' }, f.world)).toEqual({ reason: 'failed', error: 'the connection broke' });
    expect(f.facts.find((fact) => fact.kind === 'said' && fact.who === 'agent')).toMatchObject({ parts: [{ type: 'text', text: 'The first half' }], stopped: true });
    sound(f.facts);
  });

  it('the world breaks as one of several hands ends: the turn ends when the others have ended, and nothing comes after it', async () => {
    const ended: string[] = [];
    const member = hand('member', async (args) => {
      const { ms, name } = args as { ms: number; name: string };
      await new Promise((done) => setTimeout(done, ms));
      ended.push(name);
      return { ok: true, text: name };
    }, true);
    const f = fake([() => answer('', [{ tool: 'member', args: { ms: 1, name: 'a' } }, { tool: 'member', args: { ms: 30, name: 'b' } }])], [member]);
    // A disk full for a moment, as the first result is written: the world keeps it, and puts it before what follows.
    let kept: Fact | undefined;
    let full = true;
    const world: World = {
      ...f.world,
      record: (fact) => {
        if (fact.kind === 'result' && fact.call === 'c1.1' && full) {
          [full, kept] = [false, fact];
          throw new Error('no space left on device');
        }
        if (kept !== undefined) f.world.record(kept);
        kept = undefined;
        f.world.record(fact);
      },
    };
    expect(await runTurn({ n: 1, after: 0, by: 'person' }, world)).toMatchObject({ reason: 'failed', error: 'no space left on device' });
    expect(ended).toEqual(['a', 'b']);
    await new Promise((done) => setTimeout(done, 40));
    expect(f.facts.at(-1)).toMatchObject({ kind: 'turn-end' });
    // What each came to, not that it was not run or that it failed: it did run.
    expect(f.facts.filter((fact) => fact.kind === 'result')).toMatchObject([{ call: 'c1.1', ok: true, text: 'a' }, { call: 'c1.2', ok: true, text: 'b' }]);
    sound(f.facts);
  });

  it('a call the world has, though not surely, gets its result as the turn ends; one it does not have gets none', async () => {
    for (const has of [true, false]) {
      const ran: string[] = [];
      const f = fake([() => answer('', [{ tool: 'shell', args: { command: 'one' } }, { tool: 'shell', args: { command: 'two' } }])], [hand('shell', async (args) => (ran.push((args as { command: string }).command), { ok: true }))]);
      const world: World = {
        ...f.world,
        record: (fact) => {
          const second = fact.kind === 'call' && fact.id === 'c1.2';
          if (!second || has) f.world.record(fact);
          if (second) throw has ? new Unsure('i/o error', { ...fact, line: f.facts.length - 1 }) : new Error('i/o error');
        },
      };
      expect(await runTurn({ n: 1, after: 0, by: 'person' }, world)).toEqual({ reason: 'failed', error: 'i/o error' });
      expect(ran).toEqual([]);
      expect(f.facts.flatMap((fact) => (fact.kind === 'result' ? [`${fact.call}: ${fact.text ?? ''}`] : []))).toEqual((has ? ['c1.1', 'c1.2'] : ['c1.1']).map((call) => `${call}: Not run: the turn ended first.`));
      sound(f.facts);
    }
  });

  it('a decision of the lock that could not be written: the call is not run, nothing of its step is, and the turn ends with the reason', async () => {
    const ran: string[] = [];
    const shell = hand('shell', async (args, ctx) => {
      ctx.gate({ allow: true, by: 'rule', rule: 'reads' });
      ran.push((args as { command: string }).command);
      return { ok: true };
    });
    const f = fake([() => answer('', [{ tool: 'shell', args: { command: 'push' } }, { tool: 'shell', args: { command: 'publish' } }])], [shell]);
    let full = true;
    const world: World = {
      ...f.world,
      record: (fact) => {
        if (fact.kind === 'gate' && full) {
          full = false;
          throw new Error('no space left on device');
        }
        f.world.record(fact);
      },
    };
    expect(await runTurn({ n: 1, after: 0, by: 'person' }, world)).toEqual({ reason: 'failed', error: 'no space left on device' });
    expect(ran).toEqual([]);
    expect(f.facts.filter((fact) => fact.kind === 'result')).toMatchObject([{ call: 'c1.1', ok: false, text: 'Not run: no space left on device' }, { call: 'c1.2', ok: false, text: 'Not run: the turn ended first.' }]);
    sound(f.facts);
  });

  it('a broken world still leaves a sound record: calls written get results', async () => {
    const f = fake([() => answer('', [{ tool: 'shell', args: {} }])], [hand('shell', async () => ({ ok: true }))]);
    let asks = 0;
    const context = f.world.context.bind(f.world);
    const world: World = { ...f.world, context: () => (asks++ > 0 ? (() => { throw new Error('the record could not be read'); })() : context()) };
    expect(await runTurn({ n: 1, after: 0, by: 'person' }, world)).toEqual({ reason: 'failed', error: 'the record could not be read' });
    sound(f.facts);
  });
});
