/** Reading TOML: what the specification has, and what is wrong with a file said without a word of it. */

import { describe, expect, it } from 'vitest';

import { BadToml, parseToml } from './toml.ts';

describe('TOML', () => {
  it('tables, dotted names, lists over lines, tables in a line, lists of tables', () => {
    expect(
      parseToml(`# comment
default_model = "main" # after a value
[providers.relay]
type = 'anthropic'
api_key = [
  "k-1", # first
  "k-2",
]
custom_headers = { "X-One" = "1", two.deep = true }
[providers."with space"]
base_url="https://a.example/v1"
[models."maker/large"]
max_context_size = 200_000
[[hooks]]
event = "Stop"
[[hooks]]
event = "Start"
[hooks.more]
timeout = 5
`),
    ).toEqual({
      default_model: 'main',
      providers: {
        relay: { type: 'anthropic', api_key: ['k-1', 'k-2'], custom_headers: { 'X-One': '1', two: { deep: true } } },
        'with space': { base_url: 'https://a.example/v1' },
      },
      models: { 'maker/large': { max_context_size: 200000 } },
      hooks: [{ event: 'Stop' }, { event: 'Start', more: { timeout: 5 } }],
    });
  });

  it('text of every kind, numbers, moments', () => {
    expect(parseToml('a = "tab\\t \\u4e2d \\U0001F600 \\"q\\""\nb = \'C:\\Users\\x\'\nc = """\none \\\n   two\n"quoted" """\nd = \'\'\'\nraw \\n\'\'\'\ne = """five quotes"""""\n')).toEqual({
      a: 'tab\t 中 😀 "q"', b: 'C:\\Users\\x', c: 'one two\n"quoted" ', d: 'raw \\n', e: 'five quotes""',
    });
    expect(parseToml('a = -1.5e3\nb = 0xff\nc = +7\nd = inf\ne = 2026-12-23T09:00:00Z\nf = 2026-12-23\ng = []\nh = {}')).toEqual({ a: -1500, b: 255, c: 7, d: Infinity, e: '2026-12-23T09:00:00Z', f: '2026-12-23', g: [], h: {} });
    expect(parseToml('')).toEqual({});
    expect(parseToml('\uFEFFa = 1\r\nb = 2\r\n')).toEqual({ a: 1, b: 2 });
  });

  it('a name like those every object has is a name like any other', () => {
    const read = parseToml('[models.__proto__]\nmodel = "x"\n[models.constructor]\nmodel = "y"');
    expect(Object.keys(read['models'] as object)).toEqual(['__proto__', 'constructor']);
    expect(({} as Record<string, unknown>)['model']).toBeUndefined();
  });

  it.each([
    ['a = "sk-secret', 1],
    ['a = 1\nb = sk-secret', 2],
    ['a = 1\n\n[x\napi_key = "sk-secret"', 3],
    ['a = 1\na = 2', 2],
    ['a = "sk-secret" extra', 1],
    ['a = "\\q sk-secret"', 1],
    ['a = 1\n[a.b]\n', 2],
  ])('what is wrong is said by its line alone: %j', (text, line) => {
    let said: unknown;
    try {
      parseToml(text);
    } catch (error) {
      said = error;
    }
    expect(said).toBeInstanceOf(BadToml);
    expect((said as Error).message).toBe(`it cannot be read at line ${String(line)}`);
  });
});
