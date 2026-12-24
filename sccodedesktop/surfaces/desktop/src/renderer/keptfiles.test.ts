import { describe, expect, it } from 'vitest';

import type { CallView, TurnView } from '@sccode/session/transcript';

import { keptIn, shortName } from './keptfiles.ts';

const hash = (n: number): string => `files/${String(n).repeat(64)}`;
const turn = (n: number, ...calls: readonly Partial<CallView>[]): TurnView =>
  ({ n, items: [{ kind: 'work', line: 0, calls: calls.map((call, at) => ({ id: `${String(n)}-${String(at)}`, tool: 'shell', args: {}, nested: [], ...call })) }] }) as unknown as TurnView;
const image = (n: number) => ({ type: 'image' as const, path: `${hash(n)}.png`, mime: 'image/png' });

describe('what the steps of a session kept', () => {
  it('names a picture after what made it, the latest first', () => {
    const kept = keptIn([
      turn(2, { tool: 'read', args: { path: 'a.png' }, result: { ok: true, parts: [image(1)] } }),
      turn(3, { tool: 'browser.screenshot', args: {}, result: { ok: true, parts: [image(2)] } }, { tool: 'browser.screenshot', args: { full: true }, result: { ok: true, parts: [image(3)] } }),
      turn(4, { tool: 'python', result: { ok: true, parts: [image(4)] } }),
    ]);
    expect(kept.map(({ name, turn: n }) => [name, n])).toEqual([['Python 生成', 4], ['整页截图', 3], ['网页截图', 3], ['读取的图片', 2]]);
  });

  it('names a long output after its command', () => {
    expect(keptIn([turn(1, { args: { command: 'pnpm test\necho done' }, result: { ok: true, file: `${hash(5)}.txt` } })])).toEqual([{ path: `${hash(5)}.txt`, picture: false, turn: 1, name: '命令输出', from: 'pnpm test' }]);
  });

  it('knows an entry called through the shell, and shows its picture once', () => {
    const shot = { id: 'in', tool: 'browser.screenshot', args: { full: true }, nested: [], result: { ok: true, parts: [image(6)] } };
    const kept = keptIn([turn(1, { args: { command: `sccode call browser.screenshot '{"full":true}'` }, nested: [shot], result: { ok: true, parts: [image(6)] } })]);
    expect(kept).toEqual([{ path: `${hash(6)}.png`, picture: true, turn: 1, name: '整页截图', from: 'browser.screenshot' }]);
  });

  it('shows the same content once, where it was kept last', () => {
    const kept = keptIn([turn(1, { tool: 'read', result: { ok: true, parts: [image(7)] } }), turn(5, { tool: 'read', result: { ok: true, parts: [image(7)] } })]);
    expect(kept.map((one) => one.turn)).toEqual([5]);
  });

  it('shortens a name made of its content', () => {
    expect(shortName(`${hash(8)}.png`)).toBe('files/8888…8888.png');
  });
});
