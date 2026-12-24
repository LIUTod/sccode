import { describe, expect, it } from 'vitest';

import { badArguments, fitted, listed, matching, usageOf } from './usage.ts';

const add = {
  name: 'schedule.add',
  description: 'Set up a task to run on a schedule. Needs the person\'s yes.',
  parameters: {
    type: 'object',
    properties: { task: { type: 'string', description: 'What each run is to do.' }, every: { type: 'object', description: '{"kind":"day","at":"09:00"} | …' }, budget: { type: 'number' } },
    required: ['task', 'every'],
    additionalProperties: false,
  },
};
const close = { name: 'browser.close', description: 'Close a page.', parameters: { type: 'object', properties: { page: { type: 'number' }, how: { enum: ['now', 'later'] } } } };
const pages = { name: 'browser.pages', description: 'The pages open.', parameters: { type: 'object', properties: {} } };

describe('how an entry of the library is called', () => {
  it('its whole usage: a call, what it does, each argument with its kind and meaning', () => {
    expect(usageOf(add)).toBe(
      [
        "sccode call schedule.add '{\"task\": …, \"every\": …}'",
        '    Set up a task to run on a schedule. Needs the person\'s yes.',
        '    task: string. What each run is to do.',
        '    every: object. {"kind":"day","at":"09:00"} | …',
        '    budget (optional): number',
      ].join('\n'),
    );
    expect(usageOf(pages)).toBe('sccode call browser.pages\n    The pages open.');
    expect(usageOf(close)).toContain('how (optional): "now" | "later"');
    // As the outside services write theirs.
    expect(usageOf({ name: 'mcp.tracker.find', description: 'Finds.', parameters: { type: 'object', properties: { at: { anyOf: [{ type: 'string' }, { type: 'null' }] }, kind: { const: 'issue' }, tags: { type: 'array', items: { type: 'string' } } } } })).toContain('at (optional): string | null\n    kind (optional): "issue"\n    tags (optional): list of string');
  });

  it('the list: a line each with its arguments and first sentence, some of it too; the whole of one by its name', () => {
    const all = [add, close, pages];
    expect(listed(all)).toBe(
      ['schedule.add {task, every, budget?}: Set up a task to run on a schedule.', 'browser.close {page?, how?}: Close a page.', 'browser.pages: The pages open.', '', "sccode list <one of these names> says how to call it; sccode call <name> '<json arguments>' calls it."].join('\n'),
    );
    expect(listed(all, 'schedule.add')).toBe(usageOf(add));
    expect(listed(all, 'browser')).toBe('browser.close {page?, how?}: Close a page.\nbrowser.pages: The pages open.\n\nsccode list <one of these names> says how to call it.');
    expect(listed(all, 'browser.close')).toBe(usageOf(close));
    expect(listed(all, 'shedule')).toBe('There is nothing called shedule; there is: schedule.add, browser.close, browser.pages.');
  });

  it('a line is short: a sentence that goes on ends with its first part, or is cut', () => {
    const errors = { name: 'browser.errors', description: 'What went wrong on a page since it was loaded: uncaught exceptions, errors and warnings in its console, requests that failed. Shows why.', parameters: { type: 'object', properties: { page: { type: 'number' } } } };
    const long = { name: 'mcp.big.one', description: `Finds ${'this and '.repeat(60)}that.`, parameters: { type: 'object' } };
    const type = { name: 'browser.type', description: 'Fill a field on a page by its number with text (what was in it is replaced; for a select, the choice with these words), and read it.', parameters: { type: 'object' } };
    const [first, second, third] = listed([errors, long, type]).split('\n');
    // What stands in brackets is not cut in two.
    expect(third).toBe('browser.type: Fill a field on a page by its number with text (what was in it is replaced; for a select, the choice with these words), and read it.');
    expect(first).toBe('browser.errors {page?}: What went wrong on a page since it was loaded.');
    expect(second).toMatch(/^mcp\.big\.one: Finds this and .{100,150}…$/);
  });

  it('many with long words are a line each; a word about some, that is no entry, is shown as it is', () => {
    const many = Array.from({ length: 60 }, (_, at) => ({ name: `mcp.big.tool_${String(at)}`, description: `Does ${String(at)}. ${'More of it. '.repeat(40)}`, parameters: { type: 'object', properties: { id: { type: 'string' } } } }));
    const shown = listed(many, 'mcp.big');
    expect(shown.split('\n')).toHaveLength(62);
    expect(shown).toContain('mcp.big.tool_7 {id?}: Does 7.\n');
    expect(shown.endsWith('sccode list <one of these names> says how to call it.')).toBe(true);
    expect(listed(many, 'mcp.big.tool_7')).toBe(usageOf(many[7]!));

    const gone = { name: 'mcp.tracker.*', description: 'not there: tracker could not be reached: there is no command tracker-mcp. It is tried again.', parameters: { type: 'object' } };
    expect(listed([gone, pages], 'mcp.tracker')).toBe(`mcp.tracker.*: ${gone.description}`);
    expect(listed([gone, pages], 'mcp.tracker.*')).toBe(`mcp.tracker.*: ${gone.description}`);
    expect(matching([gone, pages], 'browser')).toEqual([pages]);
  });

  it('arguments that do not fit are said, before anything runs', () => {
    expect(badArguments(add, { task: 'x', every: { kind: 'day' } })).toBeUndefined();
    expect(badArguments(add, {})).toBe('task is missing, every is missing');
    expect(badArguments(add, { task: 'x', every: 'day' })).toBe('every is an object, not a string');
    expect(badArguments(add, { task: 'x', every: {}, when: 'daily' })).toBe('there is no argument when');
    expect(badArguments(close, { page: '1' })).toBe('page is a number, not a string');
    expect(badArguments(close, { how: 'soon' })).toBe('how is one of "now", "later"');
    // Not closed to others by its schema: left to the entry itself.
    expect(badArguments(close, { other: 1 })).toBeUndefined();
    expect(badArguments(pages, [])).toBe('the arguments are a JSON object');
  });
});

describe('arguments written another way', () => {
  const read = {
    name: 'read',
    description: 'Reads.',
    parameters: { type: 'object', properties: { path: { type: 'string' }, offset: { type: 'number' }, whole: { type: 'boolean' }, lines: { type: 'array', items: { type: 'number' } }, note: { type: ['string', 'null'] } }, required: ['path'], additionalProperties: false },
  };

  it('what can only mean one thing is taken as that', () => {
    expect(fitted(read, { path: 'a.ts', offset: ' 120 ', whole: 'true', lines: '[1, 2]' })).toEqual({ path: 'a.ts', offset: 120, whole: true, lines: [1, 2] });
    expect(fitted(read, { path: 7, offset: null, note: null })).toEqual({ path: '7', note: null });
  });

  it('anything else stays as given, and is said to be wrong', () => {
    const given = { path: 'a.ts', offset: 'the end', whole: 'yes', lines: '[1, 2', line: 3 };
    expect(fitted(read, given)).toEqual(given);
    expect(badArguments(read, given)).toBe('offset is a number, not a string, whole is true or false, not a string, lines is a list, not a string, there is no argument line');
    // One it cannot do without: null is not left out in silence.
    expect(badArguments(read, fitted(read, { path: null }))).toBe('path is a string, not null');
    // A tool that says itself what it is missing is asked only about what was given.
    expect([badArguments(read, {}), badArguments(read, {}, true)]).toEqual(['path is missing', undefined]);
    // Words that look like a number stay words where words are wanted.
    expect(fitted(read, { path: '007' })).toEqual({ path: '007' });
  });
});
