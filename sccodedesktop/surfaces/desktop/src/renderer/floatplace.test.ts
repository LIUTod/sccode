/** Where a menu or a question opens: beside what it is about, and inside the room it is given. */

import { describe, expect, it } from 'vitest';

import { moved, placed, type Room } from './floatplace.ts';

const page: Room = { left: 0, top: 0, right: 1000, bottom: 860 };
/** A small window at the right, as wide as they are. */
const panel: Room = { left: 510, top: 90, right: 990, bottom: 700 };
const button = (left: number, top: number): Room => ({ left, top, right: left + 50, bottom: top + 26 });
const size = { width: 360, height: 104 };
const inside = (at: { readonly x: number; readonly y: number }, room: Room, its = size): boolean => at.x >= room.left && at.y >= room.top && at.x + its.width <= room.right && at.y + its.height <= room.bottom;

describe('what opens over something', () => {
  it('stands under it, their right edges in line', () => {
    expect(placed({ from: button(900, 200), size, room: page })).toEqual({ x: 590, y: 230 });
  });
  it('or their left ones, as a word in a sentence has it; moved left where the page ends', () => {
    expect(placed({ from: button(300, 200), size, room: page, begin: true })).toEqual({ x: 300, y: 230 });
    expect(placed({ from: button(900, 200), size, room: page, begin: true })).toEqual({ x: 632, y: 230 });
  });
  it('under a button at the left of a small window: moved right until it is all inside', () => {
    const at = placed({ from: button(530, 540), size, room: panel });
    expect(inside(at, panel)).toBe(true);
    expect(at.x).toBe(518);
    expect(at.y).toBe(570);
  });
  it('about the last row in sight: over it, not past the window’s end', () => {
    const at = placed({ from: button(900, 650), size, room: panel });
    expect(inside(at, panel)).toBe(true);
    expect(at.y).toBe(650 - 4 - 104);
  });
  it('no room under it nor over it: as low as the window lets it', () => {
    const low: Room = { ...panel, bottom: 90 + 130 };
    expect(inside(placed({ from: button(900, 130), size, room: low }), low)).toBe(true);
  });
  it('beside a button of the rail: their middles in line, as low as the page lets it', () => {
    const rail = (top: number): Room => ({ left: 0, top, right: 64, bottom: top + 48 });
    expect(placed({ from: rail(400), size, room: page, beside: true })).toEqual({ x: 72, y: 372 });
    expect(placed({ from: rail(750), size: { width: 336, height: 190 }, room: page, beside: true })).toEqual({ x: 72, y: 860 - 190 - 8 });
  });
  it('a window smaller than itself: its beginning is what can be read', () => {
    const at = placed({ from: button(900, 100), size, room: { left: 700, top: 90, right: 990, bottom: 150 } });
    expect(at).toEqual({ x: 708, y: 98 });
  });
  it('at the pointer: from there down and right, over it when there is no room under it', () => {
    expect(placed({ from: { left: 300, top: 300, right: 300, bottom: 300 }, size: { width: 208, height: 260 }, room: page, pointer: true })).toEqual({ x: 300, y: 300 });
    expect(placed({ from: { left: 960, top: 800, right: 960, bottom: 800 }, size: { width: 208, height: 260 }, room: page, pointer: true })).toEqual({ x: 784, y: 540 });
  });
  it('goes as far as what it is about has gone, and stays on the page', () => {
    const menu = { x: 300, y: 300, size: { width: 208, height: 260 }, room: page };
    expect(moved({ ...menu, by: { x: 0, y: -80 } })).toEqual({ x: 300, y: 220 });
    expect(moved({ ...menu, by: { x: 0, y: -400 } })).toEqual({ x: 300, y: 8 });
    expect(moved({ ...menu, by: { x: 600, y: 400 } })).toEqual({ x: 784, y: 592 });
  });
});
