import { describe, expect, it } from 'vitest';

import { whyOf } from './problems.ts';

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
