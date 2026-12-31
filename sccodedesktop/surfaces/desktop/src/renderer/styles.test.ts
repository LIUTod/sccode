/** The styles of the areas live in one page: a class styled by itself in two of their files is two things under one name. */

import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { EN } from './i18n.ts';
import { MAKES_ROOM } from './inputheight.ts';

const FOLDER = join(import.meta.dirname, 'styles');

/** The selectors of the rules that always hold: not those inside a query. */
export function selectorsOf(css: string): string[] {
  const found: string[] = [];
  let depth = 0;
  let from = 0;
  const text = css.replace(/\/\*[\s\S]*?\*\//g, '');
  for (let at = 0; at < text.length; at += 1) {
    if (text[at] === '{') {
      if (depth === 0) found.push(...text.slice(from, at).split(/,(?![^(]*\))/).map((one) => one.trim()));
      depth += 1;
    } else if (text[at] === '}') {
      depth -= 1;
      if (depth === 0) from = at + 1;
    }
  }
  return found.filter((one) => !one.startsWith('@'));
}

/** `text` cut at the signs `cut` finds, but not at those in brackets. */
function outside(text: string, cut: RegExp): string[] {
  let deep = 0;
  const flat = [...text].map((sign) => {
    if (sign === ')' || sign === ']') deep -= 1;
    const kept = deep > 0 && cut.test(sign) ? '\0' : sign;
    if (sign === '(' || sign === '[') deep += 1;
    return kept;
  });
  const found: string[] = [];
  let from = 0;
  for (const part of flat.join('').split(cut)) {
    found.push(text.slice(from, from + part.length));
    from += part.length + 1;
  }
  return found.map((one) => one.trim()).filter((one) => one !== '');
}

/** Whether the last part of a selector says by a class, an attribute or a name of its own which elements it is for. */
function named(last: string): boolean {
  const choice = /^:(?:is|where)\((.*)\)$/s.exec(last)?.[1];
  if (choice !== undefined) return outside(choice, /,/).every(named);
  return /[.#[]/.test(last.replace(/\(.*\)/gs, '')) || last === 'webview';
}
/** What a rule with `:has()` is for, where that is another element than the one it looks into. */
const besideHas = (selector: string): string | undefined => {
  const parts = outside(selector, /[\s>+~]/);
  return parts.slice(0, -1).some((part) => part.includes(':has(')) && !parts.at(-1)!.includes(':has(') ? parts.at(-1) : undefined;
};

/** Whether a selector has a `:has()` within another. */
function hasInHas(selector: string): boolean {
  const open: boolean[] = [];
  for (const [found] of selector.matchAll(/:has\(|\(|\)/g)) {
    if (found === ')') open.pop();
    else if (found === ':has(' && open.includes(true)) return true;
    else open.push(found === ':has(');
  }
  return false;
}

/** Changed on purpose where it is said: the size of the conversation's words by the settings, the function menu by its area. */
const MEANT = new Set(['msg', 'fn', 'fn-list']);

/** One piece used in several areas under its one name: a list's state slot, what pushes apart, an empty list, the tabs, the bar between two and the veil the terminal and the browser have alike, a member's latest steps in the conversation and in its window. */
const SHARED = new Set([...MEANT, 'slot', 'spacer', 'find-none', 'bench', 'ttab', 'split-bar', 'tveil', 'tconfirm', 'lately']);

describe('the styles', () => {
  it('no two areas style the same class by itself', () => {
    const where = new Map<string, Set<string>>();
    for (const file of readdirSync(FOLDER).filter((name) => name.endsWith('.css'))) {
      for (const selector of selectorsOf(readFileSync(join(FOLDER, file), 'utf8'))) {
        const name = /^\.([a-zA-Z][\w-]*)$/.exec(selector)?.[1];
        if (name !== undefined) where.set(name, (where.get(name) ?? new Set()).add(file));
      }
    }
    expect([...where].filter(([name, files]) => files.size > 1 && !MEANT.has(name)).map(([name, files]) => `${name}: ${[...files].join(', ')}`)).toEqual([]);
  });

  it('a class one area styles by itself is not used in the sheet of another', () => {
    const selectors = new Map(readdirSync(FOLDER).filter((name) => name.endsWith('.css')).map((file) => [file, selectorsOf(readFileSync(join(FOLDER, file), 'utf8'))]));
    const alone = new Map([...selectors].filter(([file]) => file !== 'app.css' && file !== 'index.css').flatMap(([file, all]) => all.flatMap((one) => { const name = /^\.([a-zA-Z][\w-]*)$/.exec(one)?.[1]; return name === undefined ? [] : [[name, file] as const]; })));
    const met: string[] = [];
    for (const [file, all] of selectors)
      for (const one of all)
        // `.its .name`, `a.name`, `.own.name`: whatever carries the name gets the other area's rule under this one's.
        for (const [, name] of one.matchAll(/\.([a-zA-Z][\w-]*)/g)) if (!SHARED.has(name!) && ![undefined, file].includes(alone.get(name!))) met.push(`${file}: ${one} (${name!} is styled in ${alone.get(name!)!})`);
    expect(met).toEqual([]);
  });

  it('what is drawn see-through under words has no shadow either: a wallpaper gives the words one', () => {
    const met: string[] = [];
    for (const file of readdirSync(FOLDER).filter((name) => name.endsWith('.css')))
      for (const [, selectors, body] of readFileSync(join(FOLDER, file), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/([^{}]+)\{([^{}]*)\}/g))
        if (/(?:^|[;\s])color: transparent/.test(body!) && !selectors!.includes('::selection') && !body!.includes('text-shadow: none')) met.push(`${file}: ${selectors!.trim()}`);
    expect(met).toEqual([]);
  });

  it('where a state takes the colour of another, what is drawn of it and lies under words does too', () => {
    const half: string[] = [];
    for (const file of readdirSync(FOLDER).filter((name) => name.endsWith('.css')))
      for (const [, selectors, body] of readFileSync(join(FOLDER, file), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/([^{}]+)\{([^{}]*)\}/g))
        for (const [, state, other] of body!.matchAll(/--(ok|bad|wait|accent): var\(--(\w+)\)/g))
          if (!body!.includes(`--${state!}-mark: var(--${other!}-mark)`) || !body!.includes(`--${state!}-wash: var(--${other!}-wash)`)) half.push(`${file}: ${selectors!.trim()}`);
    expect(half).toEqual([]);
  });

  it('the height of the input is read only by what is told it', () => {
    const read = new Set<string>();
    for (const file of readdirSync(FOLDER).filter((name) => name.endsWith('.css')))
      for (const [, selectors, body] of readFileSync(join(FOLDER, file), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/([^{}]+)\{([^{}]*)\}/g))
        if (body!.includes('var(--composer-h)')) for (const one of selectors!.split(/,(?![^(]*\))/)) read.add(`${file}: ${one.trim()}`);
    // The element a rule is for is what its last part names.
    const untold = [...read].filter((one) => !MAKES_ROOM.some((name) => new RegExp(`\\.${name}(?![\\w-])`).test(one.split(/[\s>+~]+(?![^(]*\))/).at(-1)!)));
    expect(read.size).toBeGreaterThan(8);
    expect(untold).toEqual([]);
  });

  it('in English the left column of the memory window has room for its longest name and what is said at its end', () => {
    const sheet = readFileSync(join(FOLDER, 'sections.css'), 'utf8');
    const wide = Number((/:root:lang\(en\) \.is-memory \.sectioned \{ grid-template-columns: (\d+)px /.exec(sheet) ?? /\.sectioned \{[^}]*grid-template-columns: (\d+)px /.exec(sheet))?.[1]);
    const names = ['本项目', '协作约定', '用户信息', '已停用|notes', '进化清单', '行为准则', '自行学习'].map((key) => EN[key]!.length);
    // Its letters at 13px are 6.4px wide on average, those of the tag at 12px 5; 32px are the sides, and 8px stand between.
    expect(wide).toBeGreaterThanOrEqual(Math.max(...names) * 6.4 + EN['验证中|nav']!.length * 5 + 40);
  });

  it('an area names what it styles: no rule of its sheet is for an element or an attribute alone', () => {
    const loose: string[] = [];
    for (const file of readdirSync(FOLDER).filter((name) => name.endsWith('.css') && !['app.css', 'index.css', 'platform.css'].includes(name)))
      for (const one of selectorsOf(readFileSync(join(FOLDER, file), 'utf8'))) if (!/[.#]|^:(root|lang)|^::highlight|^html|^\d+%$|^(from|to)$/.test(one)) loose.push(`${file}: ${one}`);
    expect(loose).toEqual([]);
  });

  // The browser keeps one list of what all such rules are for. With any element in it, or every button, whatever comes or
  // goes anywhere has the styles of all those worked out again: 50 ms each time in a page of twelve thousand elements.
  it('a rule that looks into an element with :has() names by a class what else it is for', () => {
    const loose = readdirSync(FOLDER)
      .filter((name) => name.endsWith('.css'))
      .flatMap((file) =>
        [...readFileSync(join(FOLDER, file), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/[^{};]+(?=\{)/g)]
          .flatMap(([rule]) => outside(rule, /,/))
          .filter((one) => !one.startsWith('@') && !named(besideHas(one) ?? '.'))
          .map((one) => `${file}: ${one}`),
      );
    expect(loose).toEqual([]);
    expect(['.a:has(> .b) > *', '.a:has(> .b) > :not(.b, :is(i, b))', '.a:has(> .b) > :is(time, button)', '.a:has(> .b) > .c svg', '.a:has(> .b) > .c', '.a:has(> .b) > :is(.c, .d:hover)', '.a:has(> .b)', '.a > button'].map((one) => named(besideHas(one) ?? '.'))).toEqual([false, false, false, false, true, true, true, true]);
  });

  // The browser drops such a part without a word: the rule is there, and does nothing.
  it('no :has() stands within another', () => {
    const nested = readdirSync(FOLDER)
      .filter((name) => name.endsWith('.css'))
      .flatMap((file) =>
        [...readFileSync(join(FOLDER, file), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/[^{};]+(?=\{)/g)]
          .map(([rule]) => rule.trim())
          .filter(hasInHas)
          .map((rule) => `${file}: ${rule}`),
      );
    expect(nested).toEqual([]);
    expect(['.a:has(+ .b:is([c], :has(> .d)))', '.a:has(:not(:has(.b)))', '.a:has(> .b):not(:has(> .c)) > .d', '.a:has(> .b), .c:has(> .d)', '.a:has(> :is(.b, .c)):has(.d)'].map(hasInHas)).toEqual([true, true, false, false, false]);
  });

  it('reads the selectors of rules, and leaves out what stands in a query', () => {
    expect(selectorsOf('/* .a */ .b, .c > d { x: y }\n:is(.g, .h) { x: y }\n@media (x) { .e { x: y } }\n.f { x: y }')).toEqual(['.b', '.c > d', ':is(.g, .h)', '.f']);
  });
});
