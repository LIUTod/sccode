/** The program's own fixed answers, in the window's words (`resultwords.ts`): checked against the source that writes them. */

import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

import { refusalWords, resultWords } from './resultwords.ts';

const root = join(dirname(fileURLToPath(import.meta.url)), '../../../..');
const sources = (folder: string): string[] =>
  readdirSync(join(root, folder), { recursive: true })
    .map(String)
    .filter((name) => /\.ts$/.test(name) && !/\.test\.ts$|node_modules/.test(name))
    .map((name) => readFileSync(join(root, folder, name), 'utf8'));
const code = [...sources('hands'), ...sources('session')].join('\n');
const han = /\p{Script=Han}/u;

describe('what a tool answers in fixed sentences', () => {
  it('every one written whole in the hands and the session has its words', () => {
    const fixed = [...code.matchAll(/\{ ok: (?:true|false), text: '((?:[^'\\\n]|\\.)+)' \}/g)].map((found) => found[1]!.replace(/\\'/g, "'"));
    expect(fixed.length).toBeGreaterThan(40);
    expect(fixed.filter((text) => !han.test(resultWords(text)))).toEqual([]);
  });

  it('every reason the lock gives has its words', () => {
    const notes = [...code.matchAll(/allow: false, by: '\w+'(?:, rule: '[\w-]+')?, note: (?:'((?:[^'\\\n]|\\.)+)'|`([^`]+)`)/g)].map((found) => (found[1] ?? found[2]!).replace(/\\'/g, "'"));
    expect(notes.length).toBeGreaterThan(8);
    expect(notes.filter((note) => !han.test(refusalWords(note)))).toEqual([]);
  });

  it('a background command that was stopped or waited for', () => {
    expect(resultWords('Job c1.2 is stopped.')).toBe('后台命令已停止');
    expect(resultWords('Job c1.2 is being stopped, and has not ended yet; you are told when it has.')).toBe('正在停止后台命令 c1.2');
    expect(resultWords('Job c1.2 had already ended.')).toBe('后台命令 c1.2 已结束');
    expect(resultWords('Job c1.2 had already ended: ended with exit code 0 after 5 s.')).toBe('后台命令 c1.2 已结束');
    expect(resultWords('Job c1.2 has ended, as told next.')).toBe('后台命令已结束');
    expect(resultWords('Job c1.2 ended with exit code 1 after 12 s, as told next.')).toBe('后台命令已结束');
    expect(resultWords('Job c1.2 is still running after 12 s: something was said to you, as told next.')).toBe('收到新消息，已停止等待；后台命令仍在运行');
    expect(resultWords('Job c1.2 is still running after 12 s. It has printed nothing so far.')).toBe('后台命令仍在运行，已 12 秒');
    expect(resultWords('Job c1.2 is still running after 12 s. The last it printed:\nup\nready')).toBe('后台命令仍在运行，已 12 秒\nup\nready');
    expect(resultWords('Not waited: timeout is in seconds, 600 at most.')).toBe('调用不完整');
  });

  it('says what was not done, and why', () => {
    expect(resultWords('Page 1 is in front. The browser window is closed on their side and does not open by itself: a row for the page under your answer, and mark 1 at the right edge of their window, open it with one press.')).toBe('1 号页已移到浏览器最前');
    expect(resultWords('Page 2 comes to the front in about 3 s: page 1 was just used.')).toBe('2 号页约 3 秒后移到浏览器最前');
    expect(resultWords('The person keeps page 3 in front; they see that you ask for page 1.')).toBe('浏览器固定在 3 号页，未切换');
    expect(resultWords('Not pressed: the person has taken the keyboard of terminal 2. It can still be read; it takes your input again once they give it back.')).toBe('未按键：2 号终端已由用户接手；交还后可继续输入');
    expect(resultWords("Not run. The person said no: run a command: git push\nThey said: 先跑测试")).toBe('未运行：未获批准，说明：先跑测试');
    expect(resultWords('Not changed: old_string appears 3 times in /p/a.ts (lines 4, 9, 12).')).toBe('未修改：要替换的文字在 /p/a.ts 中有 3 处（第 4, 9, 12 行），未指明是哪一处');
    expect(resultWords('Not changed: /p/a.c is written in GBK, which has no 🙂.')).toBe('未修改：/p/a.c 的编码 GBK 不含字符 🙂');
    expect(resultWords('Not changed: /p/a.c is written in GBK, and writing it again would change other bytes of it too.')).toBe('未修改：/p/a.c 的编码 GBK 无法原样写回');
    expect(resultWords('Not changed: /p/a.dat is not text in an encoding known here.')).toBe('未修改：/p/a.dat 不是文本，或编码未知');
    expect(resultWords('Not written: /p/a.ts exists (12 lines, 340 bytes), and you have not read it.')).toBe('未写入：/p/a.ts 已存在，写入前需要先读取');
    expect(resultWords('Noted in person.md:\n- 重试放在请求级')).toBe('已记入 Agent 笔记\n- 重试放在请求级');
    expect(resultWords('Let go: no later session is told it.\n- 测试用 jest')).toBe('Agent 笔记已裁剪\n- 测试用 jest');
    expect(resultWords('Not dropped: no note told in this project says this word for word; recall shows them as they stand.')).toBe('未裁剪：未找到这条笔记');
    expect(resultWords('There is no model "fast" set up; there are: main.')).toBe('任务未派出：没有设置模型 fast');
    expect(resultWords('Not given: there is no folder /p/ui.')).toBe('任务未派出：未找到文件夹 /p/ui');
    expect(resultWords('Not run: writable names folders, and /p/a.sock is a file.')).toBe('未运行：/p/a.sock 是文件，不是文件夹');
    expect(resultWords('Not given: there is no file /p/a.png.')).toBe('未提供：未找到文件 /p/a.png');
    expect(resultWords('No goal set. The lock said no.')).toBe('未设定目标');
    expect(resultWords('Not run: web-1 cannot be reached: it does not answer; ssh: connect to host 192.0.2.9 port 22: Operation timed out.')).toBe('未运行：无法连接 web-1：连接超时');
    expect(resultWords('Not run: web-1 cannot be reached: ssh: something new.')).toBe('未运行：无法连接 web-1：ssh: something new');
    expect(resultWords('Not added: root@192.0.2.10: it refused the connection.\nText from ssh …')).toBe('未添加：root@192.0.2.10：连接被拒绝');
    expect(resultWords('Not added: root@192.0.2.10: the person did not give what it asks for to sign in.')).toBe('未添加：root@192.0.2.10：未提供登录信息');
    expect(resultWords('Not added: web is no address ssh takes. One looks like root@192.0.2.10, or root@192.0.2.10:2222 with a port.')).toBe('未添加：地址格式不正确');
    expect(resultWords("Added: shop (root@192.0.2.10, Debian 12). It is one of the person's now and watched, and this session is joined to it.")).toBe('已添加 shop，并接入本会话');
    expect(resultWords("This session is joined to web-1 (deploy@web-1.example, Debian 12), one of the person's already. From the next command on, …")).toBe('本会话已接入 web-1');
    // What the check printed stands under its own step.
    expect(resultWords('Noted: the goal is done, as this turn ends.')).toBe('目标已完成，本轮结束时停止');
    expect(resultWords('Noted: the goal is done, as this turn ends. Its check passed.\nnpm test\n12 passed')).toBe('目标已完成，检查已通过；本轮结束时停止');
    expect(resultWords('Noted: the goal is done. Its check passed.\nnpm test\n(no output)')).toBe('目标已完成，检查已通过');
    expect(resultWords('Noted: the goal is done.')).toBe('目标已完成');
    expect(resultWords('Noted: the goal waits for the person, as this turn ends.')).toBe('目标无法继续，需要处理；本轮结束时停止');
    expect(resultWords('Noted: the goal waits for the person.')).toBe('目标无法继续，需要处理');
    expect(resultWords('Not done yet: its check did not pass.\nnpm test\n1 failed\n(exit code 1)')).toBe('目标未完成：检查未通过');
    expect(resultWords('Not done yet: its check could not be run.\nnpm test\nNot run. The person said no: run: npm test')).toBe('目标未完成：检查未能运行');
    expect(resultWords('Not done yet: its check is running already, in c1.1.')).toBe('目标未完成：检查正在运行');
    expect(resultWords('Its check passed, but there is no such goal being worked on now.\nnpm test\n12 passed')).toBe('检查已通过；该目标已不在进行中');
    expect(refusalWords('Stopped before it began.')).toBe('已停止');
    expect(resultWords('Not kept: stopped before it began.')).toBe('未记录：已停止');
  });

  it('a reason from the system stands as it came; what is not the program\'s is not touched', () => {
    expect(resultWords('Not opened: EMFILE, too many open files')).toBe('未打开：EMFILE, too many open files');
    expect(resultWords('Connected as tracker.\ntracker answered in 1.2 s with 3 tools; `sccode list mcp.tracker` has them.')).toBe('已接入 tracker\ntracker 连接正常：3 个工具，用时 1.2 秒');
    expect(resultWords('Changed tracker.\ntracker does not work: tracker ended: exit code 1.\nWhat its program printed last: bye')).toBe('已更改 tracker\ntracker 不可用：tracker ended: exit code 1\nWhat its program printed last: bye');
    expect(resultWords('Not connected. The lock said no.')).toBe('未接入');
    expect(resultWords('tidy is as it was at 2026-12-27 01:17 UTC.')).toBe('技能 tidy 已恢复到之前的版本');
    expect(resultWords('Not changed: tidy has no version 9. skill.list with its name has them.')).toBe('未修改：技能 tidy 没有版本 9');
    for (const text of ['Not found: the page you asked for', 'Nothing to commit, working tree clean', 'Error: expected 5000, got 30000', '']) expect(resultWords(text)).toBe(text);
  });
});
