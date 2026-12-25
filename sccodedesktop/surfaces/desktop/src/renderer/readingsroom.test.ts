import { describe, expect, it } from 'vitest';

import { fitReadings } from './readingsroom.ts';

/** A row whose readings take these widths, from all of them with their names to the context alone. */
function rowOf(room: number, widths: readonly number[]): { row: { scrollWidth: number; clientWidth: number }; readings: { dataset: DOMStringMap } } {
  const readings = { dataset: {} as DOMStringMap };
  return { readings, row: { clientWidth: room, get scrollWidth() { return Math.max(room, widths[Number(readings.dataset['room'] ?? 0)]!); } } };
}

describe('the readings go by the room there is', () => {
  const step = (room: number, widths: readonly number[]): string | undefined => {
    const { row, readings } = rowOf(room, widths);
    readings.dataset['room'] = '4';
    fitReadings(row, readings);
    return readings.dataset['room'];
  };

  it('take the first step that fits, whatever step they were at', () => {
    const widths = [900, 800, 740, 690, 600];
    expect(step(900, widths)).toBeUndefined();
    expect(step(899, widths)).toBe('1');
    expect(step(760, widths)).toBe('2');
    expect(step(700, widths)).toBe('3');
    expect(step(650, widths)).toBe('4');
  });

  it('keep the context when nothing fits', () => {
    expect(step(500, [900, 800, 740, 690, 600])).toBe('4');
  });

  it('give way sooner where the letters are wider', () => {
    expect(step(900, [900, 800, 740, 690, 600].map((width) => width * 1.1))).toBe('1');
  });
});
