/** The measures of the interface: the few there are (`styles/app.css`), and none beside them, sheet by sheet. */

import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

const FOLDER = join(import.meta.dirname, 'styles');
const SHEETS = readdirSync(FOLDER).filter((name) => name.endsWith('.css') && name !== 'index.css');

/** Each declaration of a sheet with its rule's selector; not the variables, which are where the measures are set. */
function declarations(css: string): { readonly on: string; readonly name: string; readonly value: string }[] {
  const rules = css.replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/([^{}]+)\{([^{}]*)\}/g);
  return [...rules].flatMap(([, on, body]) =>
    body!.split(/;(?![^(]*\))/).flatMap((one) => {
      const [, name, value] = /^\s*([a-z-]+)\s*:\s*([\s\S]+)$/.exec(one) ?? [];
      return name === undefined || name.startsWith('--') ? [] : [{ on: on!.trim().replace(/\s+/g, ' '), name, value: value!.trim() }];
    }),
  );
}

const SPACES = new Set([0, 1, 2, 6, 10]);
const LETTERS = /^(?:1[1-4]px|17px|inherit|0|1em|0\.\d+em|calc\(.*\)|var\(--(?:say|code|term-size|figure)\b.*\))$/;
const CORNERS = /^(?:var\(--r-[a-z]+\)|inherit|0|50%|calc\(.*\)|\s)+(?:\/.*)?$/;
const MOVED = /(?:^|,)\s*(?:all|width|height|min-height|max-height|margin[a-z-]*|padding[a-z-]*|top|left|right|bottom|inset)\s/;

/** What a declaration breaks, in a word; nothing where it keeps to the measures. */
export function broken(name: string, value: string): string | undefined {
  if (/backdrop-filter$/.test(name) && value !== 'none') return 'blur';
  if (/^(?:padding|margin|gap|row-gap|column-gap)(?:-[a-z-]+)?$/.test(name) && !/\b(?:calc|max|min|clamp)\(/.test(value))
    return [...value.matchAll(/(?<![\w.])-?(\d+(?:\.\d+)?)px/g)].every(([, size]) => Number(size) % 4 === 0 || SPACES.has(Number(size))) ? undefined : 'space';
  if (name === 'font-size') return LETTERS.test(value) ? undefined : 'letters';
  if (/^border(?:-[a-z]+)*-radius$/.test(name)) return CORNERS.test(value) ? undefined : 'corner';
  if (/^(?:transition|animation)(?:-duration)?$/.test(name)) {
    if (name.startsWith('transition') && MOVED.test(value)) return 'moves the page';
    if (/\binfinite\b/.test(value)) return undefined;
    // The first time of each part is how long it takes; one of 400ms or more says that something fades, not that it answers.
    return value.split(/,(?![^(]*\))/).every((part) => { const [, size, unit] = /(?<![\w.-])(\d*\.?\d+)(ms|s)\b/.exec(part) ?? []; const ms = Number(size ?? 0) * (unit === 's' ? 1000 : 1); return part.includes('var(--t-') || ms <= 20 || ms >= 400; }) ? undefined : 'time';
  }
  // One thing after another goes by the three times too; before its time (below 0) and well after it are not a pace.
  if (/^(?:transition|animation)-delay$/.test(name))
    return [...value.matchAll(/(?<![\w.])(-?\d*\.?\d+)(ms|s)\b/g)].every(([, size, unit]) => { const ms = Number(size) * (unit === 's' ? 1000 : 1); return ms <= 0 || ms >= 400; }) ? undefined : 'time';
  return undefined;
}

describe('the measures', () => {
  it.each(SHEETS)('%s keeps to them', (sheet) => {
    const found = declarations(readFileSync(join(FOLDER, sheet), 'utf8')).flatMap(({ on, name, value }) => {
      const what = broken(name, value);
      return what === undefined ? [] : [`${what}: ${on} { ${name}: ${value} }`];
    });
    expect(found).toEqual([]);
  });

  it('tells what is off them', () => {
    expect([broken('padding', '4px 10px'), broken('margin', '-8px 0 2px'), broken('font-size', '13px'), broken('border-radius', 'var(--r-row) 0'), broken('transition', 'opacity var(--t-press) linear 500ms'), broken('animation', 'turn 0.8s infinite')]).toEqual([undefined, undefined, undefined, undefined, undefined, undefined]);
    expect([broken('padding', '4px 7px'), broken('font-size', '12.5px'), broken('border-radius', '9px'), broken('transition', 'opacity 300ms'), broken('transition', 'height var(--t-open)'), broken('backdrop-filter', 'blur(30px)')]).toEqual(['space', 'letters', 'corner', 'time', 'moves the page', 'blur']);
  });
});
