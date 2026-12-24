/** Code colouring: the known languages coloured, the rest left plain, and what is in the code never taken as markup. */

import { describe, expect, it } from 'vitest';

import { highlighted } from './highlight.ts';

describe('colouring code', () => {
  it('a known language by its name or a usual alias; an unknown one plain', () => {
    expect(highlighted('const a = 1;', 'ts')).toContain('<span class="hljs-keyword">const</span>');
    expect(highlighted('echo hi', 'sh')).toBeDefined();
    expect(highlighted('x', 'brainfuck')).toBeUndefined();
    expect(highlighted('x', undefined)).toBeUndefined();
  });

  it('markup inside the code is escaped, never run', () => {
    const html = highlighted('const s = "<img src=x onerror=alert(1)>";', 'javascript')!;
    expect(html).not.toContain('<img');
    expect(html).toContain('&lt;img');
  });
});
