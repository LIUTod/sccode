/** What every request carries of the library: each kind of thing in one line, none of it lost (`doors.ts`). */

import { describe, expect, it } from 'vitest';

import { doorsOf, within } from './doors.ts';

const entry = (name: string, description = `Does ${name}. More of it.`) => ({ name, description, parameters: { type: 'object', properties: {} } });
const PAGES = ['browser.open', 'browser.click', 'browser.screenshot'].map((name) => entry(name));

describe('the library in lines', () => {
  it('a kind of thing is one line, however many entries it has, and says how it begins', () => {
    const lines = doorsOf([entry('web.fetch'), ...PAGES, entry('jobs.list'), entry('jobs.wait'), entry('jobs.stop')]);
    expect(lines).toHaveLength(3);
    expect(lines[0]).toBe('web.fetch: Does web.fetch.');
    expect(lines[1]).toContain('sccode call browser.open');
    expect(lines[2]).toMatch(/^jobs\.list, \.wait \{id\}, \.stop \{id\}: /);
  });

  it('where an entry its line speaks of is not there (a member reads terminals, and opens none), each has its own line', () => {
    expect(doorsOf([entry('terminal.list'), entry('terminal.read')])).toEqual(['terminal.list: Does terminal.list.', 'terminal.read: Does terminal.read.']);
  });

  it('a kind no line was written for is not left out', () => {
    expect(doorsOf([entry('sound.play'), entry('toString.x'), entry('read')])).toEqual(['sound.play: Does sound.play.', 'toString.x: Does toString.x.', 'read: Does read.']);
  });

  it('the rest is told for a page and a terminal, a line for each entry; not where the line says it all', () => {
    const rest = within('browser.pages', [...PAGES, entry('jobs.list')]);
    expect(rest?.split('\n').slice(1)).toEqual(['- browser.open: Does browser.open.', '- browser.click: Does browser.click.', '- browser.screenshot: Does browser.screenshot.']);
    expect(within('jobs.list', [entry('jobs.list')])).toBeUndefined();
    expect(within('web.fetch', [entry('web.fetch')])).toBeUndefined();
  });
});
