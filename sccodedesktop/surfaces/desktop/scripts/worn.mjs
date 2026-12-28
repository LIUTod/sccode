// The styles say once what the dark theme looks like, in `@media (prefers-color-scheme: dark)`. In the light theme a
// dark wallpaper asks for the same (`src/renderer/dress.ts`, `data-worn`): each of those blocks is followed by its rules
// once more, for that attribute, as strong as they were and in the same place, so that nothing else has to know.

import { readFileSync } from 'node:fs';

const DARK = '@media (prefers-color-scheme: dark)';

/** Where the brace opened at `from` is closed. */
function closed(css, from) {
  let depth = 0;
  for (let at = from; at < css.length; at += 1) {
    if (css[at] === '{') depth += 1;
    else if (css[at] === '}' && (depth -= 1) === 0) return at;
  }
  throw new Error(`a brace is not closed: ${css.slice(from - 80, from + 40)}`);
}

/** A list of selectors in its parts, not cut inside brackets. */
function parts(selectors) {
  const found = [''];
  let depth = 0;
  for (const letter of selectors) {
    if (letter === '(') depth += 1;
    if (letter === ')') depth -= 1;
    if (letter === ',' && depth === 0) found.push('');
    else found[found.length - 1] += letter;
  }
  return found.map((one) => one.trim());
}
const worn = (selector) => (selector.startsWith(':root') ? `:root:where([data-worn])${selector.slice(5)}` : `:where(:root[data-worn]) ${selector}`);

export function alsoWorn(css) {
  let made = '';
  let rest = 0;
  for (let at = css.indexOf(DARK); at !== -1; at = css.indexOf(DARK, rest)) {
    const open = css.indexOf('{', at);
    const end = closed(css, open);
    const body = css.slice(open + 1, end).replace(/\/\*[\s\S]*?\*\//g, '');
    if (body.includes('@')) throw new Error(`a rule inside ${DARK} has conditions of its own: ${body.trim().slice(0, 80)}`);
    made += css.slice(rest, end + 1);
    for (let from = 0; body.indexOf('{', from) !== -1; ) {
      const [begins, ends] = [body.indexOf('{', from), closed(body, body.indexOf('{', from))];
      made += `\n${parts(body.slice(from, begins)).map(worn).join(', ')} ${body.slice(begins, ends + 1)}`;
      from = ends + 1;
    }
    rest = end + 1;
  }
  return made + css.slice(rest);
}

/** For the build. */
export const wornStyles = {
  name: 'worn',
  setup(build) {
    build.onLoad({ filter: /[\\/]styles[\\/][a-z]+\.css$/ }, ({ path }) => ({ contents: alsoWorn(readFileSync(path, 'utf8')), loader: 'css' }));
  },
};
