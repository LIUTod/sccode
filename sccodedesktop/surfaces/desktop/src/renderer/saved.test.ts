/** What goes out of the window to the person's computer: a page, a place, a text saved. What does not work is said. */

import { describe, expect, it } from 'vitest';

import { attach, answers, eachAlone, settle } from './storekit.ts';

eachAlone();

/** The window, with what the main process answers to these. */
const over = async (bridge: Readonly<Record<string, (...given: never[]) => Promise<unknown>>>) => {
  Object.assign(window, { sccode: { platform: 'linux', prefs: {}, about: { person: '/home/me' }, call: async () => undefined, on: () => () => {}, ...bridge } });
  return { ...(await import('./saved.ts')), ...(await import('./store.ts')) };
};
/** As it comes over the bridge. */
const refused = (name: string, why: string) => async (): Promise<never> => {
  throw new Error(`Error invoking remote method 'sccode:${name}': Error: ${why}`);
};

describe('a page for the browser', () => {
  it('no browser opens: said, with the address to copy', async () => {
    const { openPage, getState } = await over({ openExternal: refused('open-external', 'Failed to open') });
    await openPage('https://example.org/a');
    expect(getState().problem).toMatchObject({ what: '未能打开链接', raw: ['Failed to open'], note: 'https://example.org/a' });
  });
  it('an address of another kind is not opened, and that is said', async () => {
    const { openPage, getState } = await over({ openExternal: refused('open-external', 'not the address of a page') });
    await openPage('mailto:me@example.org');
    expect(getState().problem).toMatchObject({ what: '未能打开链接', why: '不是网页地址', raw: [], note: 'mailto:me@example.org' });
  });
  it('opened: nothing is said', async () => {
    const { openPage, getState } = await over({ openExternal: async () => undefined });
    await openPage('https://example.org/a');
    expect(getState().problem).toBeUndefined();
  });
});

it('a place that is not there any more is said', async () => {
  const { showPlace, getState } = await over({ showFile: refused('show-file', "ENOENT: no such file or directory, stat '/home/me/work'") });
  await showPlace('/home/me/work');
  expect(getState().problem).toMatchObject({ what: '未能打开所在文件夹', why: '文件或文件夹不存在', note: '~/work' });
});

describe('a text saved where the person chooses', () => {
  it('not written: said, with why', async () => {
    const { saveText, getState } = await over({ saveText: refused('save-text', 'ENOSPC: no space left on device, write') });
    await saveText('Table.csv', 'a,b');
    expect(getState().problem).toMatchObject({ what: '未能导出', why: '磁盘空间不足' });
    expect(getState().message).toBeUndefined();
  });
  it('written: where it is; no place chosen: nothing', async () => {
    let chosen: string | undefined = '/home/me/Table.csv';
    const { saveText, getState } = await over({ saveText: async () => chosen });
    await saveText('Table.csv', 'a,b');
    const before = getState().message;
    expect(before).toMatchObject({ text: '已导出到', path: '~/Table.csv' });
    expect(getState().problem).toBeUndefined();
    chosen = undefined;
    await saveText('Table.csv', 'a,b');
    expect(getState().message).toBe(before);
  });
});

it('settings that could not be written are said; the next that are take it back', async () => {
  let full = true;
  const { getState } = await over({ setPrefs: async () => (full ? refused('set-prefs', 'ENOSPC: no space left on device, write')() : undefined) });
  const { setPrefs, getPrefs } = await import('./prefs.ts');
  const kept = async (): Promise<void> => {
    await new Promise((done) => setTimeout(done, 220));
    await settle();
  };
  setPrefs({ textSize: 15 });
  await kept();
  expect(getPrefs().textSize).toBe(15);
  expect(getState().problem).toMatchObject({ what: '设置未保存', why: '磁盘空间不足', note: '重新打开 sccode 后恢复为之前的设置。' });
  full = false;
  setPrefs({ textSize: 16 });
  await kept();
  expect(getState().problem).toBeUndefined();
});

it('scheduled tasks that cannot be read are not told as none', async () => {
  await over({});
  Object.assign(globalThis, { document: { hasFocus: () => true } });
  try {
    const { bench } = await import('./bench.ts');
    const port = attach();
    await answers(port, { wrong: ({ kind }) => (kind === 'schedules' ? 'schedules.json is not valid JSON' : undefined) });
    expect(bench.get()).toMatchObject({ schedules: [], unread: 'schedules.json is not valid JSON' });
    port.give({ notice: 'schedules-changed' });
    await answers(port, { said: { schedules: { schedules: [{ id: 's-1' }] } } });
    expect(bench.get()).toMatchObject({ schedules: [{ id: 's-1' }] });
    expect(bench.get().unread).toBeUndefined();
  } finally {
    Reflect.deleteProperty(globalThis, 'document');
  }
});

it('a draft that could not be written down is said; the next that is takes it back', async () => {
  const { getState, actions } = await over({});
  const { setDraft } = await import('./inputs.ts');
  const kept = localStorage.setItem.bind(localStorage);
  const pause = (): Promise<void> => new Promise((done) => setTimeout(done, 420));
  localStorage.setItem = () => {
    throw new DOMException("Failed to execute 'setItem' on 'Storage': Setting the value of 'sccode.drafts' exceeded the quota.", 'QuotaExceededError');
  };
  setDraft('s1', { text: 'half' });
  await pause();
  expect(getState().problem).toMatchObject({ what: '草稿未能保存', why: '存储空间已满', raw: [], note: '输入的内容仍在，重新打开 sccode 后不再保留。' });
  // Closed by the person, it does not come up again with each key.
  actions.closeProblem();
  setDraft('s1', { text: 'half a' });
  await pause();
  expect(getState().problem).toBeUndefined();
  localStorage.setItem = kept;
  setDraft('s1', { text: 'half a sentence' });
  await pause();
  expect(JSON.parse(localStorage.getItem('sccode.drafts') ?? '{}')).toEqual({ s1: { text: 'half a sentence' } });
});
