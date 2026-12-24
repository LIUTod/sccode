/** Paths in folders, as each system writes them. */

import { posix, win32 } from 'node:path';

import { expect, it } from 'vitest';

import { placeIn, within } from './within.ts';

it('a path in a folder, from there; the folder itself, one beside it, and one on another drive are not in it', () => {
  expect([within('/work/shop', '/work/shop/src/a.ts', posix), within('/work/shop', '/work/shop/..notes', posix)]).toEqual(['src/a.ts', '..notes']);
  expect(['/work/shop', '/work', '/work/shop-2/a.ts'].map((path) => within('/work/shop', path, posix))).toEqual([undefined, undefined, undefined]);
  expect(within('C:\\Users\\ana\\.sccode', 'c:\\users\\ana\\.sccode\\notes\\a.md', win32)).toBe('notes\\a.md');
  expect(['D:\\shop', 'D:\\', 'C:\\Users\\ana'].map((path) => within('C:\\Users\\ana\\.sccode', path, win32))).toEqual([undefined, undefined, undefined]);
});

it('a file of a project, or of a copy of it, is named from the project; the home may be on another drive', () => {
  const copies = 'C:\\Users\\ana\\.sccode\\copies';
  for (const project of ['D:\\work\\shop', 'C:\\work\\shop']) {
    expect(placeIn(copies, project, `${project}\\src\\days.ts`, win32)).toBe('src/days.ts');
    expect(placeIn(copies, project, `${copies}\\1223-7f3a\\shop\\src\\days.ts`, win32)).toBe('src/days.ts');
    // The project is a folder of its repository.
    expect(placeIn(copies, project, `${copies}\\1223-7f3a\\work\\shop\\days.ts`, win32)).toBe('days.ts');
    expect(placeIn(copies, project, `${copies}\\1223-7f3a\\work\\other.ts`, win32)).toBeUndefined();
    expect(placeIn(copies, project, 'E:\\elsewhere.ts', win32)).toBeUndefined();
  }
  expect(placeIn('/home/ana/.sccode/copies', '/work/shop', '/work/shop/src/days.ts', posix)).toBe('src/days.ts');
  expect(placeIn('/home/ana/.sccode/copies', '/work/shop', '/home/ana/.sccode/copies/1223-7f3a/shop/src/days.ts', posix)).toBe('src/days.ts');
  expect(placeIn('/home/ana/.sccode/copies', '/work/shop', '/etc/hosts', posix)).toBeUndefined();
});
