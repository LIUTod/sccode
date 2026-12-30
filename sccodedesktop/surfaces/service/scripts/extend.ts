/** The fake model's part of one area: skills and outside services. */

import { join } from 'node:path';

import type { Outcome, Script, ScriptKit } from './kit.ts';

const run = (kit: ScriptKit, command: string, words: string): Outcome => kit.call([{ tool: 'shell', args: { command } }], words);
const sccode = (kit: ScriptKit, name: string, args: object, words: string): Outcome => run(kit, `sccode call ${name} '${JSON.stringify(args)}'`, words);

interface Mending {
  readonly steps: readonly ((kit: ScriptKit) => Outcome)[];
  readonly said: string;
  /** Said in the turn that the end of what it left in the background begins. */
  readonly then?: string;
}
/** Servers the person gave over (`servicechain.ts`), by name: what is done for each, one step after the other, and what is said then. Their programs are the seed's (`selftest-seed/extend.mjs`). */
const MENDINGS: Readonly<Record<string, Mending>> = {
  // Its program has another name.
  board: { steps: [(kit) => run(kit, 'command -v board-mcp || command -v board-server', '查找 board 的程序。'), (kit) => sccode(kit, 'service.change', { name: 'board', command: 'board-server', args: ['--stdio'] }, '本机安装的程序名为 board-server。')], said: '命令已改为 board-server。' },
  // Which key it is to have, only the person knows.
  mail: { steps: [(kit) => kit.call([{ tool: 'ask', args: { question: '环境中没有 MAIL_TOKEN。从哪个环境变量读取？', options: ['MAIL_API_KEY', 'MAIL_KEY'] } }]), (kit) => sccode(kit, 'service.change', { name: 'mail', env: { MAIL_TOKEN: '${MAIL_API_KEY}' } }, '改为读取 MAIL_API_KEY。')], said: '密钥改为从 MAIL_API_KEY 读取。' },
  // Nothing answers at its address.
  search: { steps: [(kit) => sccode(kit, 'service.list', { name: 'search' }, '查看 search 的设置。'), (kit) => sccode(kit, 'service.change', { name: 'search', command: 'search-server', args: [] }, '该地址没有应答，本机装有 search-server。')], said: '已改用本机的 search-server。' },
  // Its program is to be installed, which takes a while.
  archive: { steps: [(kit) => kit.call([{ tool: 'shell', args: { command: 'sleep 5; echo installed', background: true, wake: true } }], '安装 archive 的程序。')], said: '程序正在后台安装。', then: '程序已安装，缺少归档目录的路径。提供路径后可以继续。' },
  // Nothing can be done for it.
  'files-sync': { steps: [(kit) => run(kit, 'command -v files-sync || echo 未找到', '查找 files-sync 的程序。')], said: '本机未安装 files-sync，MCP 设置中也没有它的安装来源。提供下载地址后可以继续。' },
};
/** How often each skill was given over: the first time nothing comes of it. */
const given = new Map<string, number>();
/** The folder that stands for the person's in a walk (`selftest.mjs`). Without one, this model is somebody's own: no skill of theirs is written. */
const PERSON = process.env['SCCODE_PERSON'];

export const script: Script = (request, kit) => {
  // The person's words: what the program says in between (a project's services being there now) is not a new task.
  const at = request.messages.findLastIndex((message) => message.role === 'user' && message.who === 'person');
  const asked = request.messages[at];
  const words = asked?.role === 'user' ? asked.parts.flatMap((part) => (part.type === 'text' ? [part.text] : [])).join('\n') : '';
  const since = request.messages.slice(at + 1).filter((message) => message.role === 'assistant').length;
  const refused = request.messages.slice(at + 1).findLast((message) => message.role === 'tool')?.ok === false;
  // One the person gave over: looked into for a moment, then changed or tried again.
  const broken = /MCP 服务 ([\w-]+) 不可用。/.exec(words)?.[1];
  const mending = MENDINGS[broken ?? ''];
  if (mending !== undefined) {
    const step = mending.steps[since];
    return step === undefined ? kit.say(refused ? '修改未获批准，设置保持原样。' : since > mending.steps.length ? (mending.then ?? mending.said) : mending.said) : kit.wait(1500).then(() => step(kit));
  }
  if (broken !== undefined) {
    if (since === 0) return kit.wait(2500).then(() => sccode(kit, 'service.test', { name: broken }, '重新测试连接。'));
    return kit.say(`${broken} 已应答，可以使用。`);
  }
  const useless = /^技能 (\S+) 无法使用：/.exec(words)?.[1];
  if (useless !== undefined) {
    // Asked without tools it is not at work on it, but says what to look for in earlier sessions (`session/meant.ts`).
    const works = PERSON !== undefined && request.tools.length > 0;
    if (works && since === 0) given.set(useless, (given.get(useless) ?? 0) + 1);
    if (!works || given.get(useless) === 1) return kit.wait(1500).then(() => kit.say(`${useless} 缺少说明，已记录。`));
    // One of those the person shares with other agents: what it is for, they know.
    const path = join(PERSON, '.claude', 'skills', useless, 'SKILL.md');
    if (since === 0) return kit.wait(1500).then(() => kit.call([{ tool: 'ask', args: { question: `${useless} 缺少说明。它的用途是哪一项？`, options: ['对比两次页面截图，列出不同之处', '检查页面改动前后是否一致'] } }]));
    if (since === 1) return Promise.resolve(kit.call([{ tool: 'read', args: { path } }]));
    const said = request.messages.slice(at + 1).find((message) => message.role === 'tool')?.parts.flatMap((part) => (part.type === 'text' ? [part.text] : [])).join('') ?? '';
    if (since === 2) return Promise.resolve(kit.call([{ tool: 'write', args: { path, content: `---\nname: ${useless}\ndescription: ${said}\n---\n对比两次页面截图。\n` } }], '补上缺少的说明。'));
    return kit.say(refused ? `修改未获批准，${useless} 保持原样。` : `已为 ${useless} 补上说明。`);
  }
  // What the person wants, in their words.
  if (PERSON !== undefined && words.startsWith('新建一个技能，用途是：')) {
    if (since > 0) return kit.say('技能 meeting-minutes 已保存：提取结论和待办，按负责人分组。');
    const home = /sccode's home is (.+?); nothing there/.exec(`${request.system}\n${request.here ?? ''}`)?.[1] ?? '';
    return kit.wait(1500).then(() => kit.call([{ tool: 'write', args: { path: join(home, 'skills', 'meeting-minutes', 'SKILL.md'), content: '---\nname: meeting-minutes\ndescription: 将会议记录整理为纪要，列出结论和待办\n---\n\n1. 提取结论。\n2. 列出待办，按负责人分组。\n' } }], '编写技能 meeting-minutes。'));
  }
  if (words.startsWith('接入一个 MCP 服务，完成后测试连接：')) {
    if (since > 0) return kit.say(refused ? '接入未获批准，没有添加服务。' : '已接入 notes。');
    return kit.wait(1500).then(() => sccode(kit, 'service.add', { name: 'notes', command: 'notes-server' }, '本机装有 notes-server。'));
  }
  // A call that takes as long as it is let.
  const held = /^extend: hold (\w+)/.exec(words)?.[1];
  if (held !== undefined) return since === 0 ? Promise.resolve(run(kit, `sccode call mcp.${held}.wait '{}'`, '等待结果。')) : kit.say('已停止等待。');
  // A tool of an outside service, called from code as a model would.
  const service = /^extend: use (\w+)/.exec(words)?.[1];
  if (service === undefined) return undefined;
  if (since === 0) return Promise.resolve(run(kit, `sccode call mcp.${service}.list_issues '{"state":"open"}'`, '查看未完成的议题。'));
  return kit.say('有两个未完成的议题：\n\n- #12 登录超时\n- #15 Export fails');
};
