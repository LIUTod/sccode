/** The styles of the areas live in one page: a class styled by itself in two of their files is two things under one name. */

import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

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

  it('an area names what it styles: no rule of its sheet is for an element or an attribute alone', () => {
    const loose: string[] = [];
    for (const file of readdirSync(FOLDER).filter((name) => name.endsWith('.css') && !['app.css', 'index.css', 'platform.css'].includes(name)))
      for (const one of selectorsOf(readFileSync(join(FOLDER, file), 'utf8'))) if (!/[.#]|^:(root|lang)|^::highlight|^html|^\d+%$|^(from|to)$/.test(one)) loose.push(`${file}: ${one}`);
    expect(loose).toEqual([]);
  });

  it('reads the selectors of rules, and leaves out what stands in a query', () => {
    expect(selectorsOf('/* .a */ .b, .c > d { x: y }\n:is(.g, .h) { x: y }\n@media (x) { .e { x: y } }\n.f { x: y }')).toEqual(['.b', '.c > d', ':is(.g, .h)', '.f']);
  });
});
