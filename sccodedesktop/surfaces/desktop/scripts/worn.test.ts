/** The dark theme's styles once more for light words over a wallpaper: the same rules, as strong, in the same place. */

import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

const { alsoWorn } = (await import(new URL('./worn.mjs', import.meta.url).href)) as { alsoWorn: (css: string) => string };

const styles = fileURLToPath(new URL('../src/renderer/styles', import.meta.url));

describe('the dark theme worn over a wallpaper', () => {
  it('each rule stands again after its block, for the attribute, with its selectors as strong as they were', () => {
    const css = ':root { --a: 1; }\n@media (prefers-color-scheme: dark) { :root { --a: 2; } .x:is(.y, .z), :root[data-wall] .w { color: red; } }\n.x { color: blue; }';
    expect(alsoWorn(css)).toBe(
      ':root { --a: 1; }\n@media (prefers-color-scheme: dark) { :root { --a: 2; } .x:is(.y, .z), :root[data-wall] .w { color: red; } }' +
        '\n:root:where([data-worn]) { --a: 2; }\n:where(:root[data-worn]) .x:is(.y, .z), :root:where([data-worn])[data-wall] .w { color: red; }' +
        '\n.x { color: blue; }',
    );
  });

  it('what is said beside the rules is not taken for one', () => {
    expect(alsoWorn('@media (prefers-color-scheme: dark) { /* a { b } */ .x { color: red; } }')).toContain('\n:where(:root[data-worn]) .x { color: red; }');
  });

  it('a rule with conditions of its own inside is refused, not left out', () => {
    expect(() => alsoWorn('@media (prefers-color-scheme: dark) { @media (min-width: 1px) { .x { color: red; } } }')).toThrow('conditions of its own');
  });

  it('the sheets ask for the theme in this one way only, so that nothing dark is left behind', () => {
    for (const name of readdirSync(styles)) {
      const css = readFileSync(join(styles, name), 'utf8');
      const asked = css.match(/prefers-color-scheme/g)?.length ?? 0;
      expect(css.split('@media (prefers-color-scheme: dark) {').length - 1, name).toBe(asked);
      expect(alsoWorn(css).includes('[data-worn]'), name).toBe(asked > 0);
    }
  });
});
