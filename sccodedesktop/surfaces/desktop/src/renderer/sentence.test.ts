/** A sentence whose words are changed where they stand: which words, in which order, and what is taken back. */

import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it } from 'vitest';

import { t } from './i18n.ts';
import { setPrefs } from './prefs.ts';
import { after, piecesOf, Sentence, type Changed, type Word } from './sentence.tsx';

afterEach(() => setPrefs({ language: 'zh' }));

const nothing = (): void => undefined;
const words: Readonly<Record<string, Word | string>> = {
  what: { label: '运行时间', shown: '每天 03:00', opens: () => 'its own' },
  keys: { label: '权限', value: 'ask', options: [{ value: 'ask', name: '自动' }, { value: 'read-only', name: '只读' }], onChange: nothing },
};
/** `运行（{keys}）` and `查找：{what}` are phrases the window has in both its languages. */
const drawn = (text: string, its = words): string => renderToStaticMarkup(createElement(Sentence, { label: 'its name', text, words: its }));
const said = (html: string): string => html.replace(/<[^>]*>/g, '');

describe('a sentence whose words can be pressed', () => {
  it('is cut at its words, and nowhere else', () => {
    expect(piecesOf('{when}在{project}中运行。')).toEqual([{ word: 'when' }, { text: '在' }, { word: 'project' }, { text: '中运行。' }]);
    expect(piecesOf('Runs in {project}, {when}.')).toEqual([{ text: 'Runs in ' }, { word: 'project' }, { text: ', ' }, { word: 'when' }, { text: '.' }]);
    expect(piecesOf('')).toEqual([]);
  });

  it('is one phrase in each language, and each word in it a button that says what it is and what it stands at', () => {
    const zh = drawn(t('查找：{what}'));
    expect(said(zh)).toBe('查找：每天 03:00');
    expect(zh).toMatch(/<button type="button"[^>]*data-word="what"[^>]*aria-haspopup="dialog"[^>]*aria-expanded="false"[^>]*aria-label="运行时间: 每天 03:00"/);
    expect(drawn(t('运行（{keys}）'))).toMatch(/<button type="button"[^>]*data-word="keys"[^>]*aria-haspopup="listbox"[^>]*aria-expanded="false"[^>]*aria-label="权限: 自动"/);
    setPrefs({ language: 'en' });
    expect(said(drawn(t('查找：{what}')))).toBe('Find: 每天 03:00');
  });

  it('what closes a clause does not begin a line without the word before it: they are held together, and nothing else is', () => {
    const html = drawn('（{what}），每次{keys}。中');
    expect(said(html)).toBe('（每天 03:00），每次自动。中');
    const held = [...html.matchAll(/<span class="sentence-kept">(.*?<\/button>)(.*?)<\/span>/g)];
    expect(held.map(([, word, marks]) => [said(word!), marks])).toEqual([['每天 03:00', '），'], ['自动', '。']]);
    expect(drawn('{what}在{keys}中')).toMatch(/<\/button><\/span><span>在<\/span>/);
    // A word that is only read is a word like others.
    expect(drawn('{who}，{what}', { who: 'x', what: 'y' })).not.toContain('sentence-kept');
  });

  it('a word that cannot be changed is said as it is; what a name is like cuts nothing; one that is wrong says so', () => {
    expect(drawn('{who}：{what}', { who: '{what} & co', what: 'x' })).not.toContain('<button');
    expect(said(drawn('{who}：{what}', { who: '{what} & co', what: 'x' }))).toBe('{what} &amp; co：x');
    expect(drawn('{what}', { what: { label: '项目', shown: 'old', wrong: '文件夹不存在', opens: () => null } })).toMatch(/class="sentence-word wrong"[^>]*aria-label="项目: old, 文件夹不存在"[^>]*title="文件夹不存在"/);
  });
});

describe('what was changed in it', () => {
  const back = (): Promise<undefined> => Promise.resolve(undefined);
  const step = (word: string, was: string): Changed => ({ word, label: word, was, back });

  it('is taken back one word at a time, the last first', () => {
    const steps = after(after([], step('when', 'daily'), 'weekly'), step('mode', 'auto'), 'read only');
    expect(steps.map(({ word, was }) => [word, was])).toEqual([['when', 'daily'], ['mode', 'auto']]);
  });

  it('a word changed again and again is one change: back to what it was at first', () => {
    const steps = after(after(after([], step('mode', 'auto'), 'read only'), step('when', '03:00'), '04:00'), step('when', '04:00'), '05:00');
    expect(steps.map(({ word, was }) => [word, was])).toEqual([['mode', 'auto'], ['when', '03:00']]);
  });

  it('one of several lines cut to its first is a change, told by its first line', () => {
    const steps = after([], step('what', 'run it\nsay what failed'), 'run it');
    expect(steps).toHaveLength(1);
    const changes = { steps, problem: undefined, change: () => Promise.resolve(), back: () => Promise.resolve() };
    const html = renderToStaticMarkup(createElement(Sentence, { label: 'its name', text: '{what}', words, changes }));
    expect(said(html)).toContain('what原为「run it…」');
    expect(said(html)).not.toContain('say what failed');
  });

  it('made another that is said with the same words, it is changed all the same, and what it was is told apart', () => {
    const york = { ...step('what', '每天 03:00'), whole: '每天 03:00，America/New York' };
    const steps = after([], york, '每天 03:00，America/Detroit');
    expect(steps).toHaveLength(1);
    const line = (shown: string): string => said(renderToStaticMarkup(createElement(Sentence, { label: 'its name', text: '{what}', words: { what: { label: 'its hour', shown, opens: () => null } }, changes: { steps, problem: undefined, change: () => Promise.resolve(), back: () => Promise.resolve() } })));
    expect(line('每天 03:00')).toContain('what原为「每天 03:00，America/New York」');
    expect(line('每天 04:00')).toContain('what原为「每天 03:00」');
    expect(after(steps, { ...step('what', '每天 03:00'), whole: '每天 03:00，America/Detroit' }, '每天 03:00，America/New York')).toEqual([]);
  });

  it('changed to what it was, there is nothing to take back', () => {
    expect(after(after([], step('when', '03:00'), '04:00'), step('when', '04:00'), '03:00')).toEqual([]);
    expect(after([], step('when', '03:00'), '03:00')).toEqual([]);
  });
});
