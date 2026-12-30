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

  it('a call has the id of the program, and beside it the one its service gave, where it gave any', async () => {
    const f = fake([() => answer('', [{ tool: 'shell', args: {}, given: 'fc_1' }, { tool: 'shell', args: {} }, { tool: 'shell', argsText: '{', given: 'fc_2' }]), () => answer('Done.')], [hand('shell', async () => ({ ok: true }))]);
    await runTurn({ n: 1, after: 0, by: 'person' }, f.world);
    expect(f.facts.filter((fact) => fact.kind === 'call')).toMatchObject([{ id: 'c1.1', given: 'fc_1' }, { id: 'c1.2' }, { id: 'c1.3', given: 'fc_2' }]);
    expect(f.facts.filter((fact) => fact.kind === 'call')[1]).not.toHaveProperty('given');
    expect(f.requests[1]!.messages.flatMap((message) => (message.role === 'assistant' ? message.calls.map((call) => call.given) : []))).toEqual(['fc_1', undefined, 'fc_2']);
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

  it('arguments that are not JSON in an answer that was not cut off: said with what was written, and the tool is not run', async () => {
    const ran: unknown[] = [];
    const f = fake([() => answer('', [{ tool: 'shell', argsText: "{command: 'ls'}" }, { tool: 'shell', argsText: '' }]), () => answer('Again, then.')], [hand('shell', async (args) => (ran.push(args), { ok: true }))]);
    await runTurn({ n: 1, after: 0, by: 'person' }, f.world);
    expect(f.facts.flatMap((fact) => (fact.kind === 'result' ? [[fact.ok, fact.text]] : []))).toEqual([
      [false, "Not run: the arguments are not valid JSON: {command: 'ls'}"],
      [false, 'Not run: the arguments are not valid JSON: '],
    ]);
    expect(ran).toEqual([]);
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

  /** As a service that marks its messages gives one. */
  const marked = (phase: string, ...texts: string[]): Answer => ({ ...answer(''), said: texts.map((text) => ({ type: 'text' as const, text, phase })) });
  const ON_THE_WAY = ['我已经看完两个文件，问题在超时设置。', 'I have read both files; the timeout is the cause.', '接口返回 404，地址里少了版本号。', '配置改好了，还没有跑测试。', '我来看一下日志。'];

  it('words its service marks as said on the way are no end, whatever they say: the turn goes on until an answer that is one', async () => {
    for (const words of ON_THE_WAY) {
      const f = fake([() => marked('commentary', words), () => answer('', [{ tool: 'read', args: {} }]), () => marked('final_answer', '改好了，测试通过。')], [hand('read', async () => ({ ok: true, text: 'ok' }))]);
      expect(await runTurn({ n: 1, after: 0, by: 'person' }, f.world)).toEqual({ reason: 'done' });
      expect(f.requests).toHaveLength(3);
      expect(told(f)).toEqual(['That answer was words on the way, as the model service marks them (commentary), with no tool call in it: nothing was done after them. The turn goes on; it ends with an answer that is done, or that waits for the person.']);
      expect(f.facts.find((fact) => fact.kind === 'said' && fact.who === 'agent')).toMatchObject({ parts: [{ text: words, phase: 'commentary' }] });
      sound(f.facts);
    }
  });

  it('without the mark the same words end it as they did, and so does the answer itself after words on the way', async () => {
    const ends = async (one: Answer): Promise<number> => {
      const f = fake([() => one, () => answer('Done.')]);
      expect(await runTurn({ n: 1, after: 0, by: 'person' }, f.world)).toEqual({ reason: 'done' });
      return f.requests.length;
    };
    for (const words of ON_THE_WAY.slice(0, 4)) expect(await ends(answer(words))).toBe(1);
    expect(await ends(marked('final_answer', '配置改好了，测试通过。'))).toBe(1);
    expect(await ends({ ...answer(''), said: [{ type: 'text', text: '看完了。', phase: 'commentary' }, { type: 'think', text: 'So.' }, { type: 'text', text: '问题在超时设置。', phase: 'final_answer' }] })).toBe(1);
  });

  it('again and again only words on the way: as often as for any other, and the end of the turn says so; while something at work wakes it, it is over', async () => {
    const way = (): Answer => marked('commentary', ON_THE_WAY[0]!);
    const f = fake([way, way, way]);
    expect(await runTurn({ n: 1, after: 0, by: 'person' }, f.world)).toEqual({ reason: 'done', left: 'commentary' });
    expect(f.requests).toHaveLength(3);
    const g = fake([way]);
    expect(await runTurn({ n: 1, after: 0, by: 'person' }, { ...g.world, wakes: () => true })).toEqual({ reason: 'done' });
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

  // Of real sessions, and as short: what the rule is for, not all that could be said.
  it.each([
    '先从入口看起：', 'Here is what fails:', '好的，我来看一下。', '明白了。让我先看看日志', '接下来我先跑一下测试。', '正在处理…', '好，我这就去改', '好嘞，我这就去核对切断的地方，同时读取画布节点。', '我看一下日志。',
    '收到。我先查 git 記錄。', '這就修，再畫一次確認。', '兩組都交回來了。我繼續把這兩條接上。', '讓我檢查一下設定。',
    "The port is free. I'll start the server now.", 'OK, let me check the logs.', "Now I'm going to update the parser.",
  ])('is about to: %s', (text) => expect(announces(text)).toBe(true));

  it.each([
    '已修好，测试都通过了。', '我先跑了一遍测试，全部通过。', '下一步可以加上缓存。', '现在运行 npm start 就能看到效果。', '改好的是这两处：\n\n```\na.ts\nb.ts\n```',
    'Done. Everything works.', 'Run `npm test` to check it.', 'It listens on http://localhost:5173', "I'll wait for the build to finish.",
    // The person's: asked, or to do something first.
    '要我现在去改吗？', '要不要现在改？我会先写测试。', '请确认一下端口，我再改配置。', '你定好之后我再动手实现。', '選一個方案，我來實現。', '如果需要，我来补一下文档。',
    "Do you want me to start now? I'll write the tests first.", 'Pick one of the two, then I’ll implement it.', "If you want, I'll update the docs.", 'Let me know if anything else breaks.', "I'll check the results when they finish.",
    // Not read, though a step may be meant: the person sees where it stopped, and says to go on.
    '你说得对，我来改。', '原因找到了，我现在改。',
  ])('is an end: %s', (text) => expect(announces(text)).toBe(false));

  it('is told at once, however long a run of blanks stands in it', () => {
    const since = performance.now();
    expect(announces(`Looked.${' '.repeat(100_000)}Let me check.`)).toBe(true);
    // Read again from each blank on, it takes seconds, and everything waits for it.
    expect(performance.now() - since).toBeLessThan(1000);
  });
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
