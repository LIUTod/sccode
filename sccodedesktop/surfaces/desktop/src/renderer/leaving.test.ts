/**
 * What lies over the page is seen to go (`leaving.ts`): a picture of it stands where it stood while it is gone for the page
 * itself, and is away by itself. Nothing of it where the whole page is another one, or where nothing is to move.
 */

import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { GOING, LEAVES_MS, leaves } from './leaving.ts';

interface Way {
  readonly frames: readonly { readonly opacity: number; readonly transform: string }[];
  readonly how: { readonly duration: number };
  over(): void;
}

/** A menu on the page; where its picture is drawn is `drawn`. */
function menu(over = false) {
  const ways: Way[] = [];
  const named = new Map([['id', 'menu'], ['class', 'pop']]);
  const inner = { removeAttribute: vi.fn(), scrollTop: 0 };
  const drawn = { left: 20, top: 100 };
  const picture = {
    style: {} as Record<string, string>,
    inert: false,
    isConnected: false,
    shown: 0,
    setAttribute: (name: string, value: string) => void named.set(name, value),
    removeAttribute: (name: string) => void named.delete(name),
    querySelectorAll: () => [inner],
    getBoundingClientRect: () => ({ ...drawn, width: 200, height: 80 }),
    showPopover: () => void (picture.shown += 1),
    remove: () => void (picture.isConnected = false),
    animate: (frames: Way['frames'], how: Way['how']) => {
      let over = (): void => undefined;
      const finished = new Promise<void>((done) => (over = done));
      ways.push({ frames, how, over });
      return { finished };
    },
  };
  const one = {
    isConnected: true,
    offsetLeft: 20,
    offsetTop: 100,
    offsetWidth: 200,
    offsetHeight: 80,
    matches: () => over,
    cloneNode: () => picture,
    querySelectorAll: () => [{ scrollTop: 48 }],
    getBoundingClientRect: () => ({ left: 20, top: 100, width: 200, height: 80 }),
    after: (its: typeof picture) => void (its.isConnected = true),
  };
  return { one: one as unknown as HTMLElement, picture, inner, named, ways, drawn };
}

let still = false;
let whole = '';
let styled = 'none';

it('nothing else in the page goes by the name of such a picture: it would stand still and could not be pressed', () => {
  const named = readdirSync(import.meta.dirname, { recursive: true, encoding: 'utf8' }).filter((file) => file.endsWith('.tsx') && readFileSync(join(import.meta.dirname, file), 'utf8').includes(`${GOING}=`));
  expect(named).toEqual([]);
});

describe('what goes from the page', () => {
  beforeEach(() => {
    still = false;
    whole = '';
    styled = 'none';
    vi.stubGlobal('matchMedia', () => ({ matches: still }));
    vi.stubGlobal('document', { visibilityState: 'visible', documentElement: { hasAttribute: () => false } });
    vi.stubGlobal('getComputedStyle', () => ({ transform: styled, getPropertyValue: () => whole }));
  });
  afterEach(() => void vi.unstubAllGlobals());

  it('leaves a picture that is out of the way, and that is away by itself', async () => {
    const { one, picture, inner, named, ways } = menu();
    leaves(one);
    expect([picture.isConnected, picture.inert, named.get('aria-hidden'), named.has(GOING), named.has('id')]).toEqual([true, true, 'true', true, false]);
    expect(inner.removeAttribute).toHaveBeenCalledWith('id');
    await Promise.resolve();
    expect(inner.scrollTop).toBe(48);
    expect(ways.map(({ frames, how }) => [frames[0]!.opacity, frames[1]!.opacity, how.duration])).toEqual([[1, 0, LEAVES_MS]]);
    ways[0]!.over();
    await new Promise((done) => setTimeout(done));
    expect(picture.isConnected).toBe(false);
  });

  it('goes from where it stood, whatever closed up around it', async () => {
    const { one, ways, drawn } = menu();
    leaves(one);
    Object.assign(drawn, { left: 24, top: 60 });
    await Promise.resolve();
    expect(ways[0]!.frames.map(({ transform }) => transform)).toEqual(['translate(-4px, 40px)', 'translate(-4px, 40px) scale(0.97)']);
  });

  it('keeps what its own styles move it by', async () => {
    styled = 'matrix(1, 0, 0, 1, -40, 0)';
    const { one, ways } = menu();
    leaves(one);
    await Promise.resolve();
    expect(ways[0]!.frames[0]!.transform).toBe('translate(0px, 0px) matrix(1, 0, 0, 1, -40, 0)');
  });

  it('over a wallpaper it only fades', async () => {
    whole = 'fade-in';
    const { one, ways } = menu();
    leaves(one);
    await Promise.resolve();
    expect(ways[0]!.frames.map(({ transform }) => transform)).toEqual(['translate(0px, 0px)', 'translate(0px, 0px)']);
  });

  it('one the browser has over everything stays over everything', () => {
    const { one, picture, named, ways } = menu(true);
    let frame = (): void => undefined;
    vi.stubGlobal('requestAnimationFrame', (run: () => void) => void (frame = run));
    leaves(one);
    // Shown while the browser closes the menu itself, it would be refused.
    expect([picture.shown, ways.length]).toEqual([0, 0]);
    frame();
    expect([picture.shown, ways.length, named.get('popover'), picture.style['position']]).toEqual([1, 1, 'manual', undefined]);
  });

  it('leaves nothing where nothing is to move, or no one looks', () => {
    still = true;
    const first = menu();
    leaves(first.one);
    still = false;
    vi.stubGlobal('document', { visibilityState: 'hidden', documentElement: { hasAttribute: () => false } });
    const second = menu();
    leaves(second.one);
    expect([first.picture.isConnected, second.picture.isConnected]).toEqual([false, false]);
  });
});
