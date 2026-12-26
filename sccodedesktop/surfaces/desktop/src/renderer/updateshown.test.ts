/** When the rail has its button for a new version. */

import { describe, expect, it } from 'vitest';

import type { UpdateState } from '../main/platform/updates/updater.ts';
import { showsUpdate } from './updateshown.ts';

const base: UpdateState = { current: '1.0.2', auto: true, channel: 'stable', previews: false, phase: 'idle', byHand: false, remind: true, held: false, quiet: false };
const shown = (more: Partial<UpdateState>, before = false): boolean => showsUpdate({ ...base, version: '1.0.3', ...more }, before);

describe('the button for a new version', () => {
  it('is not there without one, nor where there are no updates', () => {
    expect(showsUpdate(undefined, true)).toBe(false);
    expect((['idle', 'latest', 'failed'] as const).map((phase) => shown({ phase }, true))).toEqual([false, false, false]);
  });
  it('is there once one is fetched, and while it waits for what runs', () => {
    expect([shown({ phase: 'found' }), shown({ phase: 'fetching' }), shown({ phase: 'ready' }), shown({ phase: 'waiting' })]).toEqual([false, false, true, true]);
  });
  it('is there as soon as one is found where nothing is fetched by itself', () => {
    expect([shown({ phase: 'found', auto: false }), shown({ phase: 'fetching', auto: false }), shown({ phase: 'found', byHand: true })]).toEqual([true, true, true]);
  });
  it('is not there while the person wants to hear nothing of it', () => {
    expect([shown({ phase: 'ready', held: true, quiet: true }, true), shown({ phase: 'ready', held: true })]).toEqual([false, true]);
  });
  it('stays as it is while a newer one is looked for', () => {
    expect([shown({ phase: 'checking' }, true), shown({ phase: 'checking' }, false)]).toEqual([true, false]);
  });
});
