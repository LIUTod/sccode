import { describe, expect, it } from 'vitest';

import { cut, filesFor, knownOf, named, namingAt, ofFolder, partsOf, put, standing, takenBack, type Mention } from './mention.ts';

const at = (text: string): ReturnType<typeof namingAt> => {
  const caret = text.indexOf('|');
  return namingAt(text.replace('|', ''), caret);
};
const file = (path: string): Mention => ({ text: named(path), kind: 'file' });

describe('naming something with @', () => {
  it('begins a word: at the start, after a space, after a Chinese word or its punctuation; not inside an address or a path', () => {
    expect(at('@|')).toEqual({ from: 0, query: '' });
    expect(at('look at @src/li| then')).toEqual({ from: 8, query: 'src/li' });
    expect(at('对照@li|')).toEqual({ from: 2, query: 'li' });
    expect(at('（@列表|）')).toEqual({ from: 1, query: '列表' });
    expect(at('me@example|')).toBeUndefined();
    expect(at('node_modules/@types|')).toBeUndefined();
    expect(at('@li st|')).toBeUndefined();
    expect(at(`@${'x'.repeat(200)}|`)).toBeUndefined();
  });

  it('puts what was chosen in its place, with one space after it', () => {
    const naming = at('对照 @li| 改')!;
    expect(put('对照 @li 改', naming, 6, file('src/list.ts'))).toEqual({ text: '对照 @src/list.ts 改', caret: 16 });
    expect(put('@li', { from: 0, query: 'li' }, 3, file('src/list.ts'))).toEqual({ text: '@src/list.ts ', caret: 13 });
  });

  it('quotes a name with a space in it; cuts a long one', () => {
    expect(named('docs/release notes.md')).toBe('@"docs/release notes.md"');
    expect(cut('给列表加分页')).toBe('给列表加分页');
    expect([...cut('一'.repeat(40))]).toHaveLength(25);
  });

  it('knows its names in the words, the longer one where one begins another; an edited one is plain text', () => {
    const [short, long] = [file('src/list.ts'), file('src/list.tsx')];
    const text = '对照 @src/list.tsx 和 @src/list.ts。';
    expect(partsOf(text, [short, long]).map((part) => [part.text, part.mention?.text])).toEqual([['对照 ', undefined], ['@src/list.tsx', '@src/list.tsx'], [' 和 ', undefined], ['@src/list.ts', '@src/list.ts'], ['。', undefined]]);
    expect(standing('对照 @src/lis.ts', [short])).toEqual([]);
    expect(standing('@src/list.ts @src/list.ts', [short, long])).toEqual([short]);
  });

  it('is taken back whole by Backspace right after it, and only there', () => {
    const list = file('src/list.ts');
    expect(takenBack('看 @src/list.ts 吧', 14, [list])).toEqual({ text: '看  吧', caret: 2 });
    expect(takenBack('看 @src/list.ts 吧', 15, [list])).toBeUndefined();
    expect(takenBack('看 @src/list.ts 吧', 9, [list])).toBeUndefined();
  });
});

describe('the files that answer to a name', () => {
  const known = knownOf({ paths: ['README.md', 'src/list.ts', 'src/routes/list.ts', 'src/routes/items.ts', 'test/list.test.ts', 'src/lib/util.ts', 'docs/my-list.md'].join('\0'), recent: [['src/routes/list.ts', 200], ['README.md', 100]] });
  const paths = (query: string, most = 10): string[] => filesFor(known, query, most).map((one) => (one.folder ? `${one.path}/` : one.path));

  it('with nothing typed: those touched last, then the others', () => {
    expect(paths('', 3)).toEqual(['src/routes/list.ts', 'README.md', 'src/list.ts']);
  });
  it('by its own name before where it is; of equals the one touched last', () => {
    expect(paths('list').slice(0, 4)).toEqual(['src/routes/list.ts', 'src/list.ts', 'test/list.test.ts', 'docs/my-list.md']);
    expect(paths('LIST.TS')[0]).toBe('src/routes/list.ts');
    expect(paths('routes/li')).toEqual(['src/routes/list.ts']);
  });
  it('folders too, with how many files; a slash at the end asks for one', () => {
    expect(paths('routes')[0]).toBe('src/routes/');
    expect(filesFor(known, 'src/', 1)[0]).toEqual({ path: 'src', folder: true, files: 4 });
  });
  it('letters in their order when no name holds them together', () => {
    expect(paths('srutil')).toEqual(['src/lib/util.ts']);
    expect(paths('zzz')).toEqual([]);
  });
  it('a project of 200 000 files is looked through between two keys', () => {
    const many = knownOf({ paths: Array.from({ length: 200_000 }, (_, i) => `packages/p${String(i % 300)}/src/module${String(i)}.ts`).join('\0'), recent: [] });
    const began = performance.now();
    expect(filesFor(many, 'module1999', 20)).toHaveLength(20);
    expect(performance.now() - began).toBeLessThan(400);
  });

  it('typed letter by letter, taken back and typed otherwise, the answers are those of the words alone', () => {
    const names = ['list', 'item', 'auth', 'session', 'token-refresh', 'Übersicht', '列表'];
    const folders = ['', 'src/', 'src/routes/', 'packages/list/src/', 'docs/item-list/'];
    const all = Array.from({ length: 3000 }, (_, i) => `${folders[i % 5]!}${names[i % 7]!}${i % 3 === 0 ? '' : String(i % 211)}/${names[(i * 5) % 7]!}${i % 4 === 0 ? '' : `-${String(i)}`}.${i % 2 === 0 ? 'ts' : 'md'}`);
    const index = { paths: [...new Set(all)].join('\0'), recent: all.filter((_, i) => i % 97 === 0).map((path, i) => [path, 1000 - i] as const) };
    const one = knownOf(index);
    // As they are typed one after another: longer, shorter, another beginning, a folder, a slash, letters far apart.
    const typed = ['l', 'li', 'lis', 'list', 'list-', 'list', 'lis', 'l', 'i', 'it', 'itm', 'itms', 'src/', 'src', 'src/l', 'src/list1', 'S', 'SE', 'se', 'srctok', 'srctokr', 'srcto', '列', '列表', './s', './sr', 'zzz', 'zz', 'ü', 'l'];
    for (const words of typed) for (const most of [12, 200]) expect([words, filesFor(one, words, most)]).toEqual([words, filesFor(knownOf(index), words, most)]);
  });

  it('with a letter more, only what answered before is looked through', () => {
    const paths = Array.from({ length: 50_000 }, (_, i) => `packages/p${String(i % 300)}/src/${i % 500 === 0 ? 'session' : 'module'}${String(i)}.ts`);
    const read = knownOf({ paths: paths.join('\0'), recent: [] });
    let looked = 0;
    const known = { ...read, low: new Proxy(read.low, { get: (of, key, its) => ((looked += typeof key === 'string' && /^\d+$/.test(key) ? 1 : 0), Reflect.get(of, key, its) as unknown) }) };
    filesFor(known, 'sess', 12);
    expect(looked).toBe(50_000);
    looked = 0;
    expect(filesFor(known, 'session1', 12)).toHaveLength(12);
    expect(looked).toBeLessThan(1000);
  });
});

describe('a folder let go over an input', () => {
  it('is named by its place in the project, one elsewhere by the whole of it; not one whose name only begins alike', () => {
    expect(ofFolder('/w/shop/src/app', '/w/shop')).toEqual({ text: '@src/app/', kind: 'folder' });
    expect(ofFolder('C:\\w\\shop\\my files', 'C:\\w\\shop').text).toBe('@"my files/"');
    expect(ofFolder('/w/shop-old/src', '/w/shop').text).toBe('@/w/shop-old/src/');
    expect(ofFolder('/w/shop', '').text).toBe('@/w/shop/');
  });
});
