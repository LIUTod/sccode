import { describe, expect, it } from 'vitest';

import { fitInput, partsOf } from './inputroom.ts';

/** A row whose choices take these widths, from all their words to the model's name alone, which gives way itself; the last of them ends where they end. */
function rowOf(room: number, widths: readonly number[]) {
  const dataset = {} as DOMStringMap;
  const wide = (): number => Math.max(room, widths[Number(dataset['room'] ?? 0)] ?? 0);
  const box = (right: number): DOMRect => ({ right }) as DOMRect;
  // The stop key's arc reaches past the key as it turns, whatever is said beside it.
  return { dataset, clientWidth: room, get scrollWidth() { return wide() + 2; }, getBoundingClientRect: () => box(room), lastElementChild: { getBoundingClientRect: () => box(wide()) } };
}

describe('the choices under the input go by the room there is', () => {
  const step = (room: number, widths: readonly number[]): string | undefined => {
    const row = rowOf(room, widths);
    row.dataset['room'] = '5';
    fitInput(row);
    return row.dataset['room'];
  };

  it('the words give way before the name does, whatever stood there before', () => {
    const widths = [700, 640, 580, 550, 490];
    expect(step(700, widths)).toBeUndefined();
    expect(step(699, widths)).toBe('1');
    expect(step(600, widths)).toBe('2');
    expect(step(560, widths)).toBe('3');
    expect(step(500, widths)).toBe('4');
    expect(step(480, widths)).toBe('5');
  });
});

describe('a model\'s name, in the parts that give way apart', () => {
  const shown = (name: string, names: readonly string[] = [name]): string => {
    const { head, tail, whose, spare } = partsOf(name, names);
    expect(head + tail + whose).toBe(name);
    return `${head}|${tail}|${whose}${spare ? ' (spare)' : ''}`;
  };

  it('ends with what tells it apart: a date, how it thinks', () => {
    expect(shown('reasoner-large-0528')).toBe('reasoner-large|-0528|');
    expect(shown('reasoner-large-instruct-thinking')).toBe('reasoner-large-instruct|-thinking|');
    // Too short an end to tell anything: with the part before it.
    expect(shown('open-mixture-instruct-v2')).toBe('open-mixture|-instruct-v2|');
    expect(shown('team/open-weights:120b')).toBe('team/open-weights|:120b|');
  });

  it('goes further back where another model ends the same', () => {
    const names = ['chat-v4-flash-preview', 'chat-v4-pro-preview'];
    expect(shown('chat-v4-flash-preview', names)).toBe('chat-v4|-flash-preview|');
    expect(shown('chat-v4-pro-preview', names)).toBe('chat-v4|-pro-preview|');
    // Alike for longer than an end may be: the beginning tells them apart.
    const long = ['first-instruct-preview-2026', 'second-instruct-preview-2026'];
    expect(shown('first-instruct-preview-2026', long)).toBe('first-instruct-preview|-2026|');
  });

  it('a short name stays in one; a long one without parts is taken apart by its length', () => {
    expect(shown('main')).toBe('|main|');
    expect(shown('large-2026')).toBe('|large-2026|');
    expect(shown('我们自己的长上下文代码模型第二版')).toBe('我们自己的长上下|文代码模型第二版|');
  });

  it('its service is spare while no other model goes by the same name', () => {
    expect(shown('large-context-2026 · Example', ['main', 'large-context-2026 · Example'])).toBe('large-context|-2026| · Example (spare)');
    expect(shown('large-context-2026 · Example', ['large-context-2026', 'large-context-2026 · Example'])).toBe('large-context|-2026| · Example');
    expect(shown('large-context-2026 · Example', ['large-context-2026 · Other', 'large-context-2026 · Example'])).toBe('large-context|-2026| · Example');
  });
});
