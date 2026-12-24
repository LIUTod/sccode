/** The kernel against a made-up model and made-up hands (`testing.ts`). */

import { describe, expect, it } from 'vitest';

import { check, readLines, writeLine, type Fact } from '@sccode/home/format';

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
    // A disk full for a moment: twice, as the first result is written.
    let full = 2;
    const world: World = {
      ...f.world,
      record: (fact) => {
        if (fact.kind === 'result' && fact.call === 'c1.1' && full > 0) {
          full -= 1;
          throw new Error('no space left on device');
        }
        f.world.record(fact);
      },
    };
    expect(await runTurn({ n: 1, after: 0, by: 'person' }, world)).toMatchObject({ reason: 'failed', error: 'no space left on device' });
    expect(ended).toEqual(['a', 'b']);
    await new Promise((done) => setTimeout(done, 40));
    expect(f.facts.at(-1)).toMatchObject({ kind: 'turn-end' });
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
