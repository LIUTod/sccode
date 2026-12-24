/** Paths as each system writes them, with names that are not in Latin letters. */

import { describe, expect, it } from 'vitest';

import { shortPath, within } from './paths.ts';

describe('a path as it is shown', () => {
  it('the person’s own folder is ~ on macOS and Linux, whatever it is called', () => {
    expect(shortPath('/Users/me/.sccode', 'darwin')).toBe('~/.sccode');
    expect(shortPath('/Users/王小明/文稿/项目', 'darwin')).toBe('~/文稿/项目');
    expect(shortPath('/home/me/.sccode', 'linux')).toBe('~/.sccode');
    expect(shortPath('/root/.sccode', 'linux')).toBe('~/.sccode');
    expect(shortPath('/Users/me', 'darwin')).toBe('~');
  });
  it('Windows has no ~; a path elsewhere stays whole', () => {
    expect(shortPath('C:\\Users\\王小明\\.sccode', 'win32')).toBe('C:\\Users\\王小明\\.sccode');
    expect(shortPath('/srv/data/.sccode', 'linux')).toBe('/srv/data/.sccode');
    expect(shortPath('/rooted/x', 'linux')).toBe('/rooted/x');
  });
  it('joined with the separator the folder has', () => {
    expect(within('C:\\Users\\王小明\\.sccode', 'derived')).toBe('C:\\Users\\王小明\\.sccode\\derived');
    expect(within('/home/me/.sccode/', 'derived')).toBe('/home/me/.sccode/derived');
  });
});
