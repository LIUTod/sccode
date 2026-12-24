/** What the conversation says of pictures its model was not sent (`unseen.ts`). */

import { describe, expect, it } from 'vitest';

import type { Line } from './store.ts';
import { unseenIn, unseenWords } from './unseen.ts';

const lines = (...facts: readonly Record<string, unknown>[]): Line[] => facts.map((fact, at) => ({ at: '2026-12-23T00:00:00.000Z', line: at + 1, ...fact }) as unknown as Line);

describe('pictures the model was not sent', () => {
  it('are said in the turn that went without them, once a reason, by name where there is one', () => {
    const its = unseenIn(
      lines(
        { kind: 'turn-start', n: 1, after: 0, by: 'person' },
        { kind: 'said', who: 'person', parts: [{ type: 'image', path: 'files/a.png', name: '截图.png' }, { type: 'image', path: 'files/b.png', name: '草图.png' }] },
        { kind: 'model', unseen: [{ path: 'files/a.png', why: 'large' }, { path: 'files/b.png', why: 'model' }, { path: 'files/c.png', why: 'model' }] },
        { kind: 'turn-end', n: 1, reason: 'done' },
        { kind: 'turn-start', n: 2, after: 1, by: 'person' },
        { kind: 'model' },
      ),
    );
    expect([...its.keys()]).toEqual([1]);
    expect(its.get(1)!.map((one) => [one.line, unseenWords(one)])).toEqual([
      [3, '图片 截图.png 超过模型服务的大小上限，未发送'],
      [3, '当前模型不支持读取图片，2 张图片未发送'],
    ]);
  });
});
