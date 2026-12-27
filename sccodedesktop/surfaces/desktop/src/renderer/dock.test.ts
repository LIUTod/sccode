import { describe, expect, it } from 'vitest';

import { atRight, DOCK_LEAST, DOCK_WIDTH, docks, dockWidth, fillsPage, folded, marksOf, namesFit, openAt, putAt, putDown, roomToDock, speaks, standsAt, takenFrom, waits, type Held } from './dock.ts';
import type { Tool } from './store.ts';

describe('a small window docked at the right (prototype 1.10)', () => {
  it('is at least 360 wide and at most 60% of the page, and leaves the conversation 480', () => {
    expect(dockWidth(undefined, 1200)).toBe(DOCK_WIDTH);
    expect(dockWidth(100, 1200)).toBe(DOCK_LEAST);
    expect(dockWidth(900, 1200)).toBe(720);
    expect(dockWidth(700, 1000)).toBe(520);
  });

  it('has room only where the conversation keeps 480 beside its least width', () => {
    expect(roomToDock(840)).toBe(true);
    expect(roomToDock(839)).toBe(false);
  });

  it('let go at the right edge, or past it, a small window docks', () => {
    expect([900, 971, 972, 1010].map((x) => atRight(x, 1000))).toEqual([false, false, true, true]);
  });

  it('only what is open in the session and looked at while talking may stand there', () => {
    const tools: Tool[] = ['changes', 'turns', 'members', 'browser', 'terminal', 'files', 'budget', 'jobs', 'memory', 'grown', 'skills', 'tasks', 'usage', 'sessions', 'settings', 'projects', 'aside'];
    expect(tools.filter(docks)).toEqual(['changes', 'members', 'browser', 'terminal', 'files', 'jobs', 'aside']);
  });
});

describe('a window that has the page to itself', () => {
  it('is one that is a screen of its own, and only enlarged', () => {
    expect([undefined, { tool: 'terminal', full: false } as const, { tool: 'terminal', full: true } as const, { tool: 'browser', full: true } as const, { tool: 'changes', full: true } as const].map(fillsPage)).toEqual([false, false, true, true, false]);
  });
});

describe('several docked at the right (the person, 12-23)', () => {
  const both = putAt(putAt(undefined, { tool: 'browser' }), { tool: 'terminal' });

  it('one put there takes the place of none: the last is open, those before it stay', () => {
    expect(both).toEqual({ tools: [{ tool: 'browser' }, { tool: 'terminal' }], open: 'terminal' });
    expect(openAt(both)).toEqual({ tool: 'terminal' });
    expect(standsAt(both, 'browser')).toBe(true);
  });

  it('one that is there already is opened where it stands, at the turn asked for or at the one it had', () => {
    const at = putAt(both, { tool: 'changes', turn: 3 });
    expect(at.tools.map((one) => one.tool)).toEqual(['browser', 'terminal', 'changes']);
    expect(openAt(putAt(at, { tool: 'changes' }))?.turn).toBe(3);
    expect(openAt(putAt(at, { tool: 'changes', turn: 5 }))?.turn).toBe(5);
  });

  it('only a page, a terminal, a file and the side question wait in the background: the changes and the members give way to the next one', () => {
    expect((['changes', 'members', 'jobs', 'browser', 'terminal', 'files', 'turns', 'memory', 'aside'] as Tool[]).filter(waits)).toEqual(['browser', 'terminal', 'files', 'aside']);
    const changes = putAt(both, { tool: 'changes' });
    expect(putAt(changes, { tool: 'files' })).toEqual({ tools: [{ tool: 'browser' }, { tool: 'terminal' }, { tool: 'files' }], open: 'files' });
    expect(folded(changes)).toEqual({ ...both, open: undefined });
    expect(folded(both)).toEqual({ ...both, open: undefined });
    expect(folded(putAt(undefined, { tool: 'members' }))).toBeUndefined();
  });

  it('one taken away leaves the others, and opens none of them by itself', () => {
    expect(takenFrom(both, 'terminal')).toEqual({ tools: [{ tool: 'browser' }], open: undefined });
    expect(takenFrom(both, 'browser')).toEqual({ tools: [{ tool: 'terminal' }], open: 'terminal' });
    expect(takenFrom(takenFrom(both, 'browser'), 'terminal')).toBeUndefined();
  });

  const page = (n: number, front = false) => ({ n, page: n, name: `page ${String(n)}`, front });
  const shell = (n: number, front = false) => ({ n, terminal: `t${String(n)}`, name: 'zsh', front });
  const keys = (marks: ReturnType<typeof marksOf>): string[] => marks.map((one) => one.key);
  const held: Held = { live: ['browser', 'terminal', 'members'], browser: [page(1), page(4, true)], terminal: [shell(1, true), shell(2)], others: { files: {}, changes: { count: 4 }, members: { count: 2, dot: 'running' } } };

  it('what goes on with its window closed is there by itself: every page, every terminal, members at work', () => {
    const marks = marksOf([], held);
    expect(keys(marks)).toEqual(['browser 1', 'browser 4', 'terminal 1', 'terminal 2', 'members']);
    expect(keys(marks.filter((one) => one.front))).toEqual(['browser 4', 'terminal 1', 'members']);
    expect(marks.at(-1)).toMatchObject({ count: 2, dot: 'running' });
  });

  it('what does not go on by itself is there when the person put it there, in the same order whatever came first', () => {
    expect(keys(marksOf([{ tool: 'members' }, { tool: 'changes' }, { tool: 'files' }], held))).toEqual(['browser 1', 'browser 4', 'terminal 1', 'terminal 2', 'files', 'changes', 'members']);
  });

  it('what is shown in the small window has none meanwhile', () => {
    expect(keys(marksOf([], held, 'browser'))).toEqual(['terminal 1', 'terminal 2', 'members']);
    expect(keys(marksOf([{ tool: 'files' }], held, 'files'))).toEqual(keys(marksOf([], held)));
  });

  it('what the person put there has a mark with nothing in it too: a browser without pages', () => {
    const none: Held = { live: [], browser: [], terminal: [], others: {} };
    expect(marksOf([], none)).toEqual([]);
    expect(marksOf([{ tool: 'browser' }], none)).toEqual([{ key: 'browser', tool: 'browser', front: true, count: undefined }]);
    expect(marksOf([{ tool: 'files' }], { ...none, others: { files: { name: 'README.md' } } })).toMatchObject([{ key: 'files', name: 'README.md', front: true }]);
  });

  it('put into the background, it leaves what is open beside the conversation open, unless that is what it was', () => {
    expect(putDown(putAt(undefined, { tool: 'terminal' }), { tool: 'browser' })).toEqual({ tools: [{ tool: 'terminal' }, { tool: 'browser' }], open: 'terminal' });
    expect(putDown(both, { tool: 'terminal' })).toEqual({ ...both, open: undefined });
  });

  it('closed by the person, only what has something to say is still told of', () => {
    expect((['running', 'waiting', 'new', 'unread', 'unsaved', 'ok', 'bad', undefined] as const).filter((dot) => speaks({ dot }))).toEqual(['running', 'waiting', 'new', 'unread', 'unsaved']);
  });

  it('members that are done: gone by themselves, and kept without a number where the person put them', () => {
    const done: Held = { live: [], browser: [], terminal: [], others: { members: { count: 0 } } };
    expect(marksOf([], done)).toEqual([]);
    expect(marksOf([{ tool: 'members' }], done)).toMatchObject([{ key: 'members', count: undefined }]);
  });

  it('names are written while there is height for all of them', () => {
    const six = ['1 · zsh', '2 · zsh', '1 · 订单', '2 · 未找到', '改动', '记忆'];
    expect(namesFit(six, 780)).toBe(true);
    expect(namesFit(six, 480)).toBe(false);
    // However long a name is, no more of it is written than there is place for.
    expect(namesFit(['1 · a page with a very long title of its own'], 160)).toBe(true);
  });
});
