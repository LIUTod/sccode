/**
 * Reads TOML 1.0, for the earlier scream-code's `config.toml` (`from-scream-code-setup.ts`). Dates and times stay the
 * text they are written as. What cannot be read is said by its line alone: such a file holds keys, and no piece of it
 * may come along in an error.
 */

export type TomlValue = string | number | boolean | TomlValue[] | { [name: string]: TomlValue };
export type TomlTable = { [name: string]: TomlValue };

export class BadToml extends Error {
  readonly line: number;
  constructor(line: number) {
    super(`it cannot be read at line ${String(line)}`);
    this.line = line;
  }
}

const ESCAPES: Readonly<Record<string, string>> = { b: '\b', t: '\t', n: '\n', f: '\f', r: '\r', '"': '"', '\\': '\\' };
const isTable = (value: TomlValue | undefined): value is TomlTable => typeof value === 'object' && !Array.isArray(value);
const BARE = /[A-Za-z0-9_-]+/y;
const NUMBER = /[+-]?(?:0x[0-9A-Fa-f_]+|0o[0-7_]+|0b[01_]+|(?:inf|nan)\b|\d[\d_]*(?:\.\d[\d_]*)?(?:[eE][+-]?\d[\d_]*)?)/y;
const MOMENT = /\d{4}-\d{2}-\d{2}(?:[Tt ]\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:[Zz]|[+-]\d{2}:\d{2})?)?|\d{2}:\d{2}:\d{2}(?:\.\d+)?/y;

export function parseToml(text: string): TomlTable {
  const source = text.replace(/^\uFEFF/, '').replace(/\r\n/g, '\n');
  let at = 0;
  const fail = (): never => {
    throw new BadToml(source.slice(0, at).split('\n').length);
  };
  const eat = (what: string): boolean => {
    if (!source.startsWith(what, at)) return false;
    at += what.length;
    return true;
  };
  const match = (pattern: RegExp): string | undefined => {
    pattern.lastIndex = at;
    const found = pattern.exec(source)?.[0];
    if (found !== undefined) at += found.length;
    return found;
  };
  /** Spaces, and with `lines` the ends of lines and comments too. */
  const pass = (lines: boolean): void => {
    match(/[ \t]*/y);
    while (lines && (source[at] === '\n' || source[at] === '#')) {
      match(/(?:#[^\n]*)?\n?[ \t]*/y);
    }
  };
  const endOfLine = (): void => {
    match(/[ \t]*(?:#[^\n]*)?/y);
    if (at < source.length && !eat('\n')) fail();
  };

  const quoted = (): string => {
    const quote = source[at]!;
    const long = source.startsWith(quote.repeat(3), at);
    const end = long ? quote.repeat(3) : quote;
    at += end.length;
    if (long) eat('\n');
    let said = '';
    for (;;) {
      if (at >= source.length || (!long && source[at] === '\n')) fail();
      if (source.startsWith(end, at)) {
        // Up to two quotes may stand before the three that end it.
        while (long && source[at + 3] === quote) said += source[at++];
        at += end.length;
        return said;
      }
      const sign = source[at++]!;
      if (sign !== '\\' || quote === "'") {
        said += sign;
        continue;
      }
      // At the end of a line of a long one: on to the next word.
      if (long && /[ \t]*\n/y.test(source.slice(at))) {
        match(/\s*/y);
        continue;
      }
      const escape = source[at++] ?? '';
      const digits = escape === 'u' ? 4 : escape === 'U' ? 8 : 0;
      if (digits > 0) {
        const code = source.slice(at, at + digits);
        if (!/^[0-9A-Fa-f]+$/.test(code) || code.length !== digits || parseInt(code, 16) > 0x10ffff) fail();
        at += digits;
        said += String.fromCodePoint(parseInt(code, 16));
      } else said += ESCAPES[escape] ?? fail();
    }
  };
  const path = (): string[] => {
    const names: string[] = [];
    do {
      pass(false);
      names.push(source[at] === '"' || source[at] === "'" ? quoted() : (match(BARE) ?? fail()));
      pass(false);
    } while (eat('.'));
    return names;
  };

  const own = (table: TomlTable, name: string): TomlValue | undefined => (Object.hasOwn(table, name) ? table[name] : undefined);
  const set = (table: TomlTable, name: string, value: TomlValue): void => void Object.defineProperty(table, name, { value, enumerable: true, configurable: true, writable: true });
  /** The table under these names, made where there is none; under a list of tables, its last one. */
  const under = (table: TomlTable, names: readonly string[]): TomlTable => {
    let here = table;
    for (const name of names) {
      const had = own(here, name);
      const next = Array.isArray(had) ? had.at(-1) : had;
      if (next === undefined) {
        const made: TomlTable = {};
        set(here, name, made);
        here = made;
      } else if (isTable(next)) here = next;
      else return fail();
    }
    return here;
  };
  const pair = (table: TomlTable): void => {
    const names = path();
    if (!eat('=')) fail();
    pass(false);
    const holder = under(table, names.slice(0, -1));
    if (own(holder, names.at(-1)!) !== undefined) fail();
    set(holder, names.at(-1)!, value());
  };
  function value(): TomlValue {
    const sign = source[at];
    if (sign === '"' || sign === "'") return quoted();
    if (eat('[')) {
      const list: TomlValue[] = [];
      for (;;) {
        pass(true);
        if (eat(']')) return list;
        list.push(value());
        pass(true);
        if (!eat(',') && source[at] !== ']') fail();
      }
    }
    if (eat('{')) {
      const table: TomlTable = {};
      pass(false);
      if (eat('}')) return table;
      for (;;) {
        pair(table);
        pass(false);
        if (eat('}')) return table;
        if (!eat(',')) fail();
      }
    }
    if (match(/true\b/y) !== undefined) return true;
    if (match(/false\b/y) !== undefined) return false;
    const moment = match(MOMENT);
    if (moment !== undefined) return moment;
    const number = match(NUMBER)?.replaceAll('_', '') ?? fail();
    const plain = number.replace(/^[+-]/, '');
    const size = plain === 'inf' ? Infinity : plain === 'nan' ? NaN : Number(plain);
    return number.startsWith('-') ? -size : size;
  }

  const root: TomlTable = {};
  let table = root;
  for (;;) {
    pass(true);
    if (at >= source.length) return root;
    if (eat('[[')) {
      const names = path();
      if (!eat(']]')) fail();
      const holder = under(root, names.slice(0, -1));
      const name = names.at(-1)!;
      if (own(holder, name) === undefined) set(holder, name, []);
      const list = own(holder, name);
      if (!Array.isArray(list)) return fail();
      table = {};
      list.push(table);
    } else if (eat('[')) {
      table = under(root, path());
      if (!eat(']')) fail();
    } else pair(table);
    endOfLine();
  }
}
