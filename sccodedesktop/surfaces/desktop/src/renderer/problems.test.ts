import { afterEach, describe, expect, it } from 'vitest';

import { setPrefs } from './prefs.ts';
import { whyOf } from './problems.ts';

afterEach(() => setPrefs({ language: 'zh' }));

describe('why something could not be done', () => {
  it('is said in the window\'s words, the words as they came kept beside them', () => {
    expect(whyOf("EACCES: permission denied, open '/x/a.md'")).toEqual({ why: '没有访问权限', raw: "EACCES: permission denied, open '/x/a.md'" });
    expect(whyOf('big.mov is 40 MB; at most 20 MB can go with words').why).toBe('big.mov 为 40 MB，附件上限为 20 MB');
    expect(whyOf('another sccode (process 12 on mac.local) is writing this session').why).toBe('另一个 sccode 正在使用此会话');
    // The program's own sentence, said whole: not once more in English.
    expect(whyOf('session 20261223T01 is not among the deleted ones')).toEqual({ why: '该会话已彻底删除' });
    expect(whyOf('session 20261223T01 is not open').why).toBe('该会话不存在或已关闭');
    expect(whyOf('the record could not be written (ENOSPC: no space left on device, write)').why).toBe('磁盘空间不足');
    expect(whyOf('this session was taken over by another sccode: nothing more is written here')).toEqual({ why: '此会话已由另一个 sccode 接管' });
  });
  it.each([
    ['ENOSPC: no space left on device, write', '磁盘空间不足', 'the disk is full'],
    ['EROFS: read-only file system, open', '该位置为只读', 'the location is read-only'],
    ['EMFILE: too many open files, open', '打开的文件过多', 'too many files are open'],
    ['ENFILE: file table overflow, open', '打开的文件过多', 'too many files are open'],
    ['EIO: i/o error, fdatasync', '磁盘读写出错', 'the disk could not be read or written'],
    // A quota has no name in what the system tells a program here, only its number: on macOS, and on Linux.
    ['Unknown system error -69: Unknown system error -69, write', '磁盘配额已用完', 'the disk quota is used up'],
    ['Unknown system error -122: Unknown system error -122, write', '磁盘配额已用完', 'the disk quota is used up'],
    ['EDQUOT: disk quota exceeded, write', '磁盘配额已用完', 'the disk quota is used up'],
  ])('of a disk, in both languages: %s', (raw, chinese, english) => {
    expect(whyOf(`the record could not be written (${raw})`).why).toBe(chinese);
    setPrefs({ language: 'en' });
    expect(whyOf(raw)).toEqual({ why: english, raw });
  });
  it('another number of the system is not taken for a quota', () => {
    expect(whyOf('Unknown system error -6: Unknown system error -6, write').why).toBeUndefined();
    expect(whyOf('Unknown system error -1220, write').why).toBeUndefined();
  });
  it('leaves out what the bridge to the main process puts before it', () => {
    expect(whyOf("Error: Error invoking remote method 'sccode:call': Error: ENOSPC: no space left on device, write").raw).toBe('ENOSPC: no space left on device, write');
  });
  it('unknown, it is not passed off as the reason', () => {
    expect(whyOf('the lock table is odd')).toEqual({ raw: 'the lock table is odd' });
  });
  it('words written for the person already are the reason, once', () => {
    expect(whyOf('一条笔记最多 200 个字符')).toEqual({ why: '一条笔记最多 200 个字符' });
  });
});
