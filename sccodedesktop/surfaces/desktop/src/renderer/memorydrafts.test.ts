/** The memory window, drawn: a note half written on is there again whatever is looked at meanwhile, and is saved though its note went. */

import { createElement, Fragment } from 'react';
import { afterAll, beforeAll, beforeEach, expect, it, vi } from 'vitest';

import { openPage, PageElement as Kit, type Page, type PageElement } from './pagekit.ts';
import { answers, attach, heard, type Asked, type Port } from './storekit.ts';

type Note = { readonly line: string; readonly text: string; readonly kind: string; readonly date: string };
const note = (text: string, day = '20'): Note => ({ line: `- 2026-12-${day} · decision · ${text}`, text, kind: 'decision', date: `2026-12-${day}` });

let page: Page;
let port: Port;
let act: (does: () => Promise<void>) => Promise<void>;
let place: PageElement;
let root: { render: (what: unknown) => void };
let asked: Asked[] = [];
/** The files, as the host reads and changes them. */
let files: Record<'project' | 'self' | 'person' | 'retired', Note[]>;
const says = (request: Asked): object => {
  asked.push(request);
  const { kind, about, line, text, noteKind } = request as Asked & { readonly about: 'project'; readonly line: string; readonly text: string; readonly noteKind: string };
  if (kind === 'notes') {
    const of = (name: keyof typeof files) => ({ path: `/h/notes/${name}.md`, entries: [...files[name]] });
    return { notes: { person: of('person'), self: of('self'), project: { ...of('project'), name: 'shop' }, retired: of('retired'), corrections: { total: 0, repeated: 0 }, week: { sessions: 0, kept: 0, tokens: 0 }, keep: true } };
  }
  if (kind === 'note-edit') {
    const at = files[about].findIndex((one) => one.line === line);
    // As the host refuses it (`session/notebook.ts`).
    if (at < 0) return { ok: false, error: 'that note is not there any more' };
    files[about][at] = { ...note(text), kind: files[about][at]!.kind };
    return { line: files[about][at]!.line };
  }
  if (kind === 'note-add') {
    files[about].push({ ...note(text, '28'), kind: noteKind });
    return { line: files[about].at(-1)!.line };
  }
  if (kind === 'notes-kept') return { noted: [] };
  if (kind === 'projects') return { projects: [{ path: '/w/shop', there: true, sessions: 1, last: '2026-12-28T00:00:00Z' }] };
  if (kind === 'sessions') return { sessions: [] };
  return {};
};
const settle = (): Promise<void> => act(() => answers(port, { says }));
const all = (selector: string): PageElement[] => place.querySelectorAll(selector);
const press = async (one: PageElement | undefined): Promise<void> => (await act(async () => one!.click()), settle());
const row = (words: string): PageElement | undefined => all('.mem-note').find((one) => one.textContent.includes(words));
const begin = (words: string): Promise<void> => press(row(words)!.querySelector('.mem-say')!);
const go = (section: string): Promise<void> => press(place.querySelector(`[data-section="${section}"]`)!);
const button = (name: string): PageElement | undefined => all('button').find((one) => one.textContent === name);
const values = (): string[] => all('textarea').map((one) => String(one['value']));
/** What is said of words that are not open here. */
const kept = (): string[] => all('.task-draft').map((one) => one.querySelector('.ell')!.textContent);

/** Heard by the page as React hears it. */
const hears = (type: string, target: PageElement, more: object = {}): Promise<void> =>
  act(async () => {
    const event = { type, target, bubbles: true, isComposing: false, defaultPrevented: false, timeStamp: performance.now(), preventDefault: () => {}, stopPropagation: () => {}, stopImmediatePropagation: () => {}, ...more };
    for (const listener of [...(place.listeners.get(type) ?? [])]) listener(event);
  });
/** The words of a field, as the page has them; written past React, which then hears of it. */
const words = new WeakMap<object, string>();
const VALUE = { configurable: true, get(this: PageElement): string { return words.get(this) ?? String(this['defaultValue'] ?? ''); }, set(this: PageElement, to: string): void { words.set(this, to); } };
const write = async (text: string, at = 0): Promise<void> => {
  const field = all('textarea')[at]!;
  VALUE.set.call(field, text);
  await hears('input', field);
  await settle();
};
const enter = async (at = 0): Promise<void> => (await hears('keydown', all('textarea')[at]!, { key: 'Enter', keyCode: 13 }), settle());

/** The window, opened at a place of the notes. */
const open = async (section = 'project'): Promise<void> => {
  const { Memory, MemoryHead } = await import('./windows/memory.tsx');
  const { place: at } = await import('./notes.ts');
  await act(async () => root.render(null));
  at.set({ part: 'notes', section: section as 'project', query: '', kind: 'all', wanted: undefined, project: undefined });
  await act(async () => root.render(createElement(Fragment, {}, createElement(MemoryHead), createElement(Memory))));
  await settle();
};
const told = async (): Promise<string | undefined> => (await import('./store.ts')).getState().message?.text;

beforeAll(async () => {
  page = openPage();
  heard.clear();
  // React asks whether the page tells of input and of writing with an input method by itself; else it reads the keys as that.
  Object.assign(document, { oninput: null });
  Object.assign(window, { CompositionEvent: class {}, addEventListener: (type: string, listener: (event: unknown) => void) => heard.set(type, (heard.get(type) ?? new Set()).add(listener)), removeEventListener: () => {} });
  vi.stubGlobal('getSelection', () => null);
  Object.defineProperty(Kit.prototype, 'value', VALUE);
  Object.assign(Kit.prototype, { setSelectionRange: () => {}, checkVisibility: () => true });
  ({ act } = (await import('react')) as never);
  await import('./store.ts');
  port = attach();
  await answers(port, { says });
  const { createRoot } = await import('react-dom/client');
  place = document.createElement('div') as unknown as PageElement;
  page.root.appendChild(place);
  root = createRoot(place as never) as never;
});
afterAll(() => vi.unstubAllGlobals());
beforeEach(async () => {
  files = { project: Array.from({ length: 12 }, (_, n) => note(`接口约定第 ${String(n + 1)} 条`)), self: [note('先说结论')], person: [note('用中文交流')], retired: [] };
  const { noteDrafts } = await import('./notedrafts.ts');
  await act(async () => noteDrafts.set({ of: {}, front: undefined }));
  await open();
  asked = [];
});

it('is there after a look at another place, where a line says so; and after the window was closed', async () => {
  await begin('第 9 条');
  await write('接口约定第 9 条，改到一半');
  await go('self');
  expect([values(), kept()]).toEqual([[], ['未保存的修改：接口约定第 9 条，改到一半']]);
  await go('project');
  expect([values(), kept()]).toEqual([['接口约定第 9 条，改到一半'], []]);
  await open('person');
  expect(kept()).toHaveLength(1);
  await press(button('继续填写'));
  expect([values(), kept(), place.querySelector('.mem-page')!.getAttribute('data-place')]).toEqual([['接口约定第 9 条，改到一半'], [], 'project']);
});

it('is there while something is looked for, and after it', async () => {
  const { place: at } = await import('./notes.ts');
  await begin('第 9 条');
  await write('接口约定第 9 条，改到一半');
  const look = async (to: Partial<ReturnType<typeof at.get>>): Promise<readonly [string[], string[]]> => {
    await act(async () => at.set(to));
    await settle();
    return [values(), kept()];
  };
  const [open9, closed] = [[['接口约定第 9 条，改到一半'], []], [[], ['未保存的修改：接口约定第 9 条，改到一半']]];
  expect([await look({ query: '接口' }), await look({ query: '中文' }), await look({ query: '' }), await look({ kind: 'fact' }), await look({ kind: 'all' })]).toEqual([open9, closed, open9, closed, open9]);
});

it('a new one: its form stays while another place is looked at, and is offered again in a window opened anew', async () => {
  await press(button('添加笔记'));
  await write('新笔记，写到一半');
  await go('person');
  expect(values()).toEqual(['新笔记，写到一半']);
  await go('grown');
  await go('person');
  expect([values(), kept()]).toEqual([[], ['未保存的新笔记：新笔记，写到一半']]);
  await open();
  await press(button('继续填写'));
  expect([values(), kept()]).toEqual([['新笔记，写到一半'], []]);
  await enter();
  expect([files.project.at(-1)!.text, values(), kept()]).toEqual(['新笔记，写到一半', [], []]);
});

it('let go of: nothing is left of it, and its note is as it was', async () => {
  await begin('第 9 条');
  await write('接口约定第 9 条，改到一半');
  await go('self');
  await press(button('放弃'));
  expect(kept()).toEqual([]);
  await go('project');
  expect([values(), row('第 9 条')!.textContent.includes('改到一半')]).toEqual([[], false]);
});

it('the note is let go of meanwhile: the words stay, and are saved as a note of their own', async () => {
  await begin('第 9 条');
  await write('接口约定第 9 条，改到一半');
  files.project = files.project.filter((one) => !one.text.includes('第 9 条'));
  const { notes } = await import('./notes.ts');
  await open();
  expect([notes.get().view?.project?.entries.length, values(), place.textContent.includes('原笔记已修改或停用，保存后为新笔记')]).toEqual([11, ['接口约定第 9 条，改到一半'], true]);
  await enter();
  expect([files.project.at(-1), values(), kept(), await told()]).toEqual([{ ...note('接口约定第 9 条，改到一半', '28') }, [], [], '原笔记已修改或停用，本次修改另存为新笔记']);
});

it('the same, and this window has not heard of it yet', async () => {
  await begin('第 8 条');
  await write('接口约定第 8 条，改到一半');
  files.project = files.project.filter((one) => !one.text.includes('第 8 条'));
  await enter();
  expect([files.project.length, files.project.at(-1)!.text, values()]).toEqual([12, '接口约定第 8 条，改到一半', []]);
});

it('the note is on another line by now, or was moved to another place: it is changed where it stands, and there is no second one', async () => {
  await begin('第 7 条');
  await write('接口约定第 7 条，改到一半');
  files.project[6] = note('接口约定第 7 条', '27');
  await open();
  expect(values()).toEqual(['接口约定第 7 条，改到一半']);
  await enter();
  expect([files.project.length, files.project[6]!.text, values(), kept()]).toEqual([12, '接口约定第 7 条，改到一半', [], []]);
  await begin('第 6 条');
  await write('接口约定第 6 条，改到一半');
  files.self.push(...files.project.splice(5, 1));
  await open();
  expect([values(), kept()]).toEqual([[], ['未保存的修改：接口约定第 6 条，改到一半']]);
  await press(button('继续填写'));
  expect([place.querySelector('.mem-page')!.getAttribute('data-place'), values()]).toEqual(['self', ['接口约定第 6 条，改到一半']]);
  await enter();
  expect([files.self.map((one) => one.text), files.project.length]).toEqual([['先说结论', '接口约定第 6 条，改到一半'], 11]);
});

it('the note’s own words again: nothing is kept, and the field stays open', async () => {
  await begin('第 9 条');
  await write('接口约定第 9 条，');
  await go('self');
  await go('project');
  await write('接口约定第 9 条');
  expect(values()).toEqual(['接口约定第 9 条']);
  await go('self');
  expect(kept()).toEqual([]);
});

it('one gone to from a search is there, however many are newer', async () => {
  const { place: at } = await import('./notes.ts');
  const { showMemory } = await import('./panels.tsx');
  files.project = Array.from({ length: 60 }, (_, n) => note(`第 ${String(n + 1)} 件`, String(10 + Math.floor(n / 4))));
  await open('person');
  await open();
  const [few, older] = [all('.mem-note').length, files.project.find(({ text }) => row(text) === undefined)!.text];
  expect(few).toBeLessThan(60);
  await act(async () => showMemory('notes', older));
  await settle();
  expect(row(older)).toBeDefined();
  expect(at.get().wanted).toBeUndefined();
});
