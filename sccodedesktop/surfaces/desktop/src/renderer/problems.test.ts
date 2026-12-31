import { afterEach, describe, expect, it } from 'vitest';

import { setPrefs } from './prefs.ts';
import { causeOf, whyOf } from './problems.ts';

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
  it.each([
    ['what learning may use today is spent', '今天剩余的用量不足一次学习所需', 'what is left of today’s limit is less than one run needs'],
    ['there is no project to learn from', '没有可供学习的项目', 'there is no project to learn from'],
    ['that is not there any more', '该条目已不存在', 'the entry is no longer there'],
    ['it cannot be put back here', '该条目不能在此处恢复', 'the entry cannot be restored here'],
    ['it cannot be taken out here', '该条目不能在此处裁剪', 'the entry cannot be pruned here'],
    ['it is not in use already', '该条目已不在使用', 'the entry is no longer in use'],
    ['sccode is closing', 'sccode 正在退出', 'sccode is closing'],
    ['the tokens a day are a whole number of at least 60,000: with fewer left none is begun', '每日上限至少为 6 万 token，即一次学习所需的用量', 'The daily limit is at least 60K tokens, which is what one run needs'],
    ['there is no request learn-now', 'sccode 后台更新后可用', 'available once sccode’s background process is updated'],
  ])('of learning, in both languages: %s', (raw, chinese, english) => {
    expect(whyOf(raw)).toEqual({ why: chinese });
    setPrefs({ language: 'en' });
    expect(whyOf(raw)).toEqual({ why: english });
  });
  it('another number of the system is not taken for a quota', () => {
    expect(whyOf('Unknown system error -6: Unknown system error -6, write').why).toBeUndefined();
    expect(whyOf('Unknown system error -1220, write').why).toBeUndefined();
  });
  it.each([
    ['/w/docs is not a project folder', '项目文件夹不可用：/w/docs', 'project folder unavailable: /w/docs'],
    ['the project /w/docs is not there', '项目文件夹不存在：/w/docs', 'project folder not found: /w/docs'],
    ['there is no folder /w/docs/build', '文件夹不存在：/w/docs/build', 'Folder not found: /w/docs/build'],
    ['the repository of this copy is not at /w/docs any more', '原仓库已不在 /w/docs', 'the original repository is no longer at /w/docs'],
    ['notes/away.md is not in the project', '该文件在项目之外', 'the file is outside the project'],
    ['it is kept out of reach', '该位置受保护，不允许访问', 'this location is protected and cannot be accessed'],
    ['keys.toml is kept out of reach', '该位置受保护，不允许访问', 'this location is protected and cannot be accessed'],
    ['run/pipe is not a file', '不是普通文件', 'it is not a regular file'],
    ['it is a folder, not a file', '不是普通文件', 'it is not a regular file'],
    ['it would be 2097153 bytes, more than is edited here (2097152)', '内容为 2.1 MB，编辑上限为 2 MB', 'the content is 2.1 MB; files up to 2 MB can be edited here'],
    ['the copy cannot go into the home itself', '不能导出到 sccode 的数据目录中', 'the export cannot go into sccode’s data folder'],
    ['32 terminals are open, the most there can be', '已打开 32 个终端，达到上限', 'the limit of 32 open terminals is reached'],
    ['a terminal cannot be opened here: posix_spawnp failed.', 'Shell 无法启动', 'the shell could not start'],
    ['a terminal cannot be opened here: spawn /bin/zsh EACCES', '没有访问权限', 'access denied'],
    ['these background commands were told to end and still run: j2, j5; no file was changed', '2 条后台命令未能停止，未还原任何文件', '2 background commands could not be stopped; no file was restored'],
    ['the settings of this repository cannot be read by git', 'git 无法读取此仓库的配置', 'git cannot read the settings of this repository'],
    ['git did not list the changes in time', 'git 未在时限内列出改动', 'git did not list the changes in time'],
    ['the files changed since they were listed', '文件在列出后有变化，核对后重试', 'the files changed after they were listed; check them and try again'],
    ['no model is set up', '尚未设置模型', 'No model is set up'],
    ['the model gave no message', '模型的回复为空', 'the model’s reply was empty'],
    ['/h/.sccode/skills/release/SKILL.md is not a skill listed here', '该技能已不存在', 'the skill no longer exists'],
    ['this conversation is no longer there', '原会话已不存在', 'the original conversation no longer exists'],
    ['nothing can be read in this conversation', '会话中没有可读取的内容', 'nothing in the conversation can be read'],
    ['too large', '内容过大', 'the content is too large'],
    ['the browser did not answer within 30 s and was ended', '30 秒内没有响应', 'no response within 30 s'],
    ['the browser ended (SIGABRT): No usable sandbox', '进程已退出（SIGABRT）：No usable sandbox', 'the process ended (SIGABRT): No usable sandbox'],
    [
      'the browser ended (exit code 21). Where the browser cannot run its own sandbox (a container), SCCODE_BROWSER_NO_SANDBOX=1 turns it off',
      '进程已退出（退出码 21）：在容器等无法使用浏览器沙箱的环境中，可设置 SCCODE_BROWSER_NO_SANDBOX=1 关闭沙箱',
      'the process ended (Exit code 21): where the browser cannot use its own sandbox, such as in a container, SCCODE_BROWSER_NO_SANDBOX=1 turns it off',
    ],
    ["/h/.sccode/rules.json is not valid JSON: Expected ',' or '}' after property value in JSON at position 41 (line 3 column 5)", 'rules.json 不是有效的 JSON（第 3 行第 5 列）', 'rules.json is not valid JSON (line 3, column 5)'],
    ['C:\\Users\\x\\.sccode\\mcp.json is not valid JSON: Unexpected end of JSON input', 'mcp.json 不是有效的 JSON', 'mcp.json is not valid JSON'],
  ])('is said in both languages: %s', (raw, chinese, english) => {
    expect(causeOf(raw)).toBe(chinese);
    setPrefs({ language: 'en' });
    expect(causeOf(raw)).toBe(english);
  });
  it.each([
    ['"FREQ" is not NAME=VALUE', '「FREQ」不是 NAME=VALUE 格式'],
    ['BYSETPOS is not understood here; FREQ, INTERVAL, BYDAY, BYMONTHDAY, BYHOUR, BYMINUTE, COUNT and UNTIL are', '不支持 BYSETPOS，可用：FREQ, INTERVAL, BYDAY, BYMONTHDAY, BYHOUR, BYMINUTE, COUNT, UNTIL'],
    ['FREQ is HOURLY, DAILY, WEEKLY or MONTHLY', 'FREQ 的值可以是 HOURLY, DAILY, WEEKLY, MONTHLY'],
    ['say the minute: BYMINUTE', '缺少 BYMINUTE'],
    ['say the days of the week: BYDAY', '缺少 BYDAY'],
    ['BYHOUR is a list of 0 to 23', 'BYHOUR 的值是 0 至 23 的整数'],
    ['BYDAY is a list of MO, TU, WE, TH, FR, SA, SU', 'BYDAY 的值可以是 MO, TU, WE, TH, FR, SA, SU'],
    ['INTERVAL is a whole number from 1', 'INTERVAL 的值是大于 0 的整数'],
    ['UNTIL is a date like 20261231 or 20261231T235959Z', 'UNTIL 的值是日期，例如 20261231 或 20261231T235959Z'],
  ])('of a calendar rule: %s', (raw, said) => {
    expect(causeOf(raw)).toBe(said);
  });
  it('in a sentence, one that is not known stands as it came', () => {
    expect(causeOf("Error invoking remote method 'sccode:call': Error: the lock table is odd")).toBe('the lock table is odd');
    expect(causeOf('一条笔记最多 200 个字符')).toBe('一条笔记最多 200 个字符');
    expect(causeOf('')).toBe('');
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
