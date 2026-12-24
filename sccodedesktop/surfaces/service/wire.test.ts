import { EventEmitter } from 'node:events';
import type { Socket } from 'node:net';

import { describe, expect, it } from 'vitest';

import { readLines } from './wire.ts';

/** A socket that hands over what it is given, in the pieces it is given. */
const socket = (): { readonly as: Socket; push(text: string, size?: number): void } => {
  const events = Object.assign(new EventEmitter(), { setEncoding: () => undefined });
  return {
    as: events as unknown as Socket,
    push(text, size = text.length) {
      for (let at = 0; at < text.length; at += size) events.emit('data', text.slice(at, at + size));
    },
  };
};

describe('messages over the socket', () => {
  it('whole again however they are cut, several in one piece or one in many; what is not JSON is dropped', () => {
    const text = '{"id":1}\n\n{"id":2,"text":"two\\nlines"}\nnot json\n{"id":3}\n{"id":4}';
    for (const size of [1, 2, 5, 17, text.length]) {
      const { as, push } = socket();
      const heard: unknown[] = [];
      readLines(as, (message) => heard.push(message));
      push(text, size);
      expect(heard).toEqual([{ id: 1 }, { id: 2, text: 'two\nlines' }, { id: 3 }]);
      push('\n');
      expect(heard.at(-1)).toEqual({ id: 4 });
    }
  });

  it('a long record is read once, not again with every piece that arrives', () => {
    // 8 KiB is what a local socket hands over at a time on some systems.
    const { as, push } = socket();
    let scanned = 0;
    readLines(as, () => undefined);
    const text = `${JSON.stringify({ lines: Array.from({ length: 5000 }, (_, n) => ({ n, text: 'x'.repeat(380) })) })}\n`;
    const { indexOf } = String.prototype;
    String.prototype.indexOf = function (this: string, ...args: [string, number?]) {
      scanned += this.length - (args[1] ?? 0);
      return indexOf.apply(this, args);
    };
    try {
      push(text, 8192);
    } finally {
      String.prototype.indexOf = indexOf;
    }
    expect(scanned).toBeLessThan(text.length * 3);
  });
});
