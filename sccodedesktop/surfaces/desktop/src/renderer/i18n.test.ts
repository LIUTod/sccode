/**
 * The window's two languages, checked from its source: every phrase given to `t()` or `phrase()` has its English,
 * every English is still used, both say the same `{names}`, and no Chinese is left where `t()` cannot reach it.
 *
 * The source is read with the TypeScript parser, so strings, template pieces, JSX text and names are told apart from
 * comments exactly. What it cannot see: words made at run time (a model's reply, what the host says), and a key passed
 * through a variable that was never a `t()`/`phrase()` literal — such a word falls back to the Chinese in English, so
 * keep keys as literals in one of the two calls.
 */

import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import ts from 'typescript';
import { afterEach, describe, expect, it } from 'vitest';

import { EN, t } from './i18n.ts';
import { setPrefs } from './prefs.ts';

const here = dirname(fileURLToPath(import.meta.url));
/** Chinese characters and the full-width punctuation that goes with them (，：（）「」、；。). */
const CJK = /[⺀-⿿　-〿㐀-䶿一-鿿豈-﫿＀-￯]/;
/** The calls whose first argument is a key. */
const TRANSLATORS = new Set(['t', 'phrase']);

interface Place {
  readonly text: string;
  readonly where: string;
}

/** Every key given to `t()`/`phrase()` as a literal, and every piece of Chinese anywhere else, in this folder's code. */
function scan(): { keys: Place[]; loose: Place[] } {
  const keys: Place[] = [];
  const loose: Place[] = [];
  // i18n.ts holds the table itself; tests and type declarations show nothing.
  // The tables of English, and the self-test's own words, are not the window's; the services' names are not words of ours to translate.
  const names = readdirSync(here, { recursive: true })
    .map((name) => String(name).replaceAll('\\', '/'))
    .filter((name) => /\.tsx?$/.test(name) && !/\.(test|d)\.tsx?$/.test(name) && name !== 'i18n.ts' && name !== 'settings/known.ts' && !/^(words|selftest|engines)\//.test(name));
  for (const name of names) {
    const source = ts.createSourceFile(name, readFileSync(join(here, name), 'utf8'), ts.ScriptTarget.Latest, true, name.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
    const where = (node: ts.Node): string => `${name}:${String(source.getLineAndCharacterOfPosition(node.getStart(source)).line + 1)}`;
    const isKey = (node: ts.Node): boolean => {
      const call = node.parent;
      return call !== undefined && ts.isCallExpression(call) && call.arguments[0] === node && ts.isIdentifier(call.expression) && TRANSLATORS.has(call.expression.text);
    };
    const visit = (node: ts.Node): void => {
      if ((ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) && isKey(node)) keys.push({ text: node.text, where: where(node) });
      else if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node) || ts.isTemplateHead(node) || ts.isTemplateMiddle(node) || ts.isTemplateTail(node) || ts.isJsxText(node) || ts.isRegularExpressionLiteral(node) || ts.isIdentifier(node)) {
        if (CJK.test(node.text)) loose.push({ text: node.text.trim(), where: where(node) });
      }
      ts.forEachChild(node, visit);
    };
    visit(source);
  }
  return { keys, loose };
}

/** Every table of English, as written, before one is laid over another. */
function tables(): [string, Record<string, string>][] {
  return ['i18n.ts', ...readdirSync(join(here, 'words')).map((name) => `words/${name}`)].map((name) => {
    const words: Record<string, string> = {};
    const visit = (node: ts.Node): void => {
      if (ts.isPropertyAssignment(node) && (ts.isIdentifier(node.name) || ts.isStringLiteralLike(node.name)) && ts.isStringLiteralLike(node.initializer)) words[node.name.text] = node.initializer.text;
      ts.forEachChild(node, visit);
    };
    visit(ts.createSourceFile(name, readFileSync(join(here, name), 'utf8'), ts.ScriptTarget.Latest, true));
    return [name, words];
  });
}

const { keys, loose } = scan();
const all = (pattern: RegExp, text: string): string[] => [...new Set([...text.matchAll(pattern)].map((found) => found[1]!))].sort();
/** `{name}` */
const plain = (text: string): string[] => all(/\{(\w+)\}/g, text);
/** `{name|one|other}` */
const counted = (text: string): string[] => all(/\{(\w+)\|[^{}|]*\|[^{}|]*\}/g, text);

describe('the window in two languages', () => {
  afterEach(() => setPrefs({ language: 'zh' }));

  it('finds the words it checks', () => {
    expect(keys.length).toBeGreaterThan(300);
  });

  it('every phrase has its English', () => {
    expect(keys.filter((key) => !(key.text in EN)).map((key) => `${key.where} ${key.text}`)).toEqual([]);
  });

  it('no table gives a phrase another English than the one shown', () => {
    // One area's word would show in another's window: a word with two meanings is two keys (`word|context`).
    expect(tables().flatMap(([file, words]) => Object.entries(words).filter(([key, english]) => EN[key] !== english).map(([key]) => `${file} ${key}`))).toEqual([]);
  });

  it('every English is used by a phrase', () => {
    const used = new Set(keys.map((key) => key.text));
    expect(Object.keys(EN).filter((key) => !used.has(key))).toEqual([]);
  });

  it('the English fills the same names as the Chinese', () => {
    for (const [key, english] of Object.entries(EN)) {
      expect(counted(key), key).toEqual([]);
      expect(plain(english), key).toEqual(plain(key));
      // A count names a number the phrase fills, or (in a phrase with none) the number shown beside it.
      if (plain(key).length > 0) for (const name of counted(english)) expect(plain(key), key).toContain(name);
    }
  });

  it('one thing has one name, in English as in Chinese', () => {
    const called = (shape: RegExp): string[] => Object.entries(EN).filter(([, english]) => shape.test(english)).map(([key]) => key).sort();
    expect(Object.keys(EN).filter((key) => /试行|“|”/.test(key))).toEqual([]);
    // Signing in; the login of the computer goes by the system's own name for it.
    expect(called(/\blog(?:ged|ging|s)?[ -]?in\b/i)).toEqual(['未能写入系统的登录项：{why}', '登录后自动启动', '登录系统后在后台启动，不打开窗口']);
    expect([EN['验证中|limb'], EN['验证中'], EN['新会话继续|acts'], EN['新增准则{names}']]).toEqual(['On trial', 'On trial', EN['新会话继续'], 'Added the standing instruction {names}']);
    expect([EN['准则|limb'], EN['准则|short'], EN['验证']]).toEqual(['Instruction', 'Instructions', 'Verification']);
  });

  it('no Chinese outside t() and phrase()', () => {
    expect(loose.map((place) => `${place.where} ${place.text}`)).toEqual([]);
  });

  it('the English is plain product language', () => {
    for (const [key, english] of Object.entries(EN)) {
      expect(english, key).not.toMatch(/!/);
      // Chinese stays only in a name given in its own language (简体中文).
      if (english !== key) expect(english, key).not.toMatch(CJK);
    }
  });

  it('t() follows the setting, fills names and counts, and drops a context', () => {
    expect(t('本轮修改了 {n} 个文件', { n: 1 })).toBe('本轮修改了 1 个文件');
    expect(t('模型|tool')).toBe('模型');
    setPrefs({ language: 'en' });
    expect(t('本轮修改了 {n} 个文件', { n: 1 })).toBe('This turn changed 1 file');
    expect(t('本轮修改了 {n} 个文件', { n: 3 })).toBe('This turn changed 3 files');
    expect(t('{n} 个模型', { n: 1 })).toBe('1 model');
    expect(t('{n} 处未提交', { n: 2 })).toBe('2 uncommitted');
    expect(t('模型|tool')).toBe('Models');
    expect(t('模型')).toBe('Model');
    // A name without a value stays, for an element to go there.
    expect(t('服务中没有 {model}').split('{model}')).toEqual(['服务中没有 ', '']);
    // A phrase with no English yet shows its Chinese rather than nothing.
    expect(t('还没有英文的一句')).toBe('还没有英文的一句');
  });
});
