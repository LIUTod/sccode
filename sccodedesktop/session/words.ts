/**
 * The words a face uses for what it shows: objective product language, never the agent
 * speaking as a person, no feelings, a fixed word for each state, verbs on buttons; Simplified Chinese and English,
 * one meaning one word. And the pace at which the model's words are let out on screen. Pure, with no Node modules:
 * every face runs it, a browser page included.
 */

import { tellingLine } from '@sccode/hands/telling';

import { plainly } from './plainly.ts';
import { taskName } from './titles.ts';
import { itemsOf } from './todo.ts';
import type { CallView, TurnView } from './transcript.ts';

export { tellingLine } from '@sccode/hands/telling';
export { plainly } from './plainly.ts';

/** A path inside the project, as the part after it; any other path as it is. Pure: faces run this in a browser. */
function withinProject(path: string, project: string): string {
  const slash = /[\\/]$/.test(project) ? project : `${project}${project.includes('\\') && !project.includes('/') ? '\\' : '/'}`;
  return path.startsWith(slash) ? path.slice(slash.length) : path;
}

/** An address without its scheme; a page of this computer by its path, within the project when it is of it. */
export function addressIn(url: string, project?: string): string {
  if (!url.startsWith('file://')) return url.replace(/^https?:\/\//, '');
  try {
    const path = decodeURIComponent(new URL(url).pathname).replace(/^\/([A-Za-z]:)/, '$1');
    return project === undefined ? path : withinProject(project.includes('\\') ? path.replaceAll('/', '\\') : path, project);
  } catch {
    return url;
  }
}

export type Language = 'zh' | 'en';

/** What the model is told when the person passes over its question; a face tells it from an answer by these words. */
export const ASK_SKIPPED = 'The person passed over the question.';
/** What the model is told when no one is there to answer; a face knows it by these words. */
export const ASK_NO_ONE = 'No one can answer now.';

/** What the person chose of the answers a question offers, when it allows several, and what they wrote with them. */
export interface Answers {
  readonly chosen: readonly string[];
  readonly words: string;
}
const CHOSEN = 'Chosen:';
const WRITTEN = '\nWritten: ';
/** Those as the model is told them: what was chosen a line each, then what was written. Only written, it is those words. */
export const answersSaid = ({ chosen, words }: Answers): string => (chosen.length === 0 ? words : `${CHOSEN}${chosen.map((one) => `\n- ${one}`).join('')}${words === '' ? '' : `${WRITTEN}${words}`}`);
/** An answer in the record read back: which of the `options` (as the call gave them) were chosen, and the person's own words. */
export function answersIn(said: string, options: unknown): Answers {
  const offered = Array.isArray(options) ? options.map(String) : [];
  if (offered.includes(said)) return { chosen: [said], words: '' };
  const chosen: string[] = [];
  let rest = said.startsWith(CHOSEN) ? said.slice(CHOSEN.length) : said;
  const longest = offered.sort((a, b) => b.length - a.length);
  for (let one: string | undefined; (one = longest.find((option) => [`\n- ${option}`, `\n- ${option}\n`].some((line, at) => (at === 0 ? rest === line : rest.startsWith(line))))) !== undefined; ) {
    chosen.push(one);
    rest = rest.slice(one.length + 3);
  }
  // Words that only look like such an answer are words.
  if (chosen.length === 0 || (rest !== '' && !rest.startsWith(WRITTEN))) return { chosen: [], words: said };
  return { chosen, words: rest.slice(WRITTEN.length) };
}

export type Verb = 'read' | 'write' | 'edit' | 'run' | 'python' | 'ask' | 'remember' | 'recall' | 'seed' | 'fetch' | 'search' | 'member' | 'compact' | 'browse' | 'schedule' | 'service' | 'todo' | 'terminal' | 'type' | 'watch' | 'other';

const VERBS: Readonly<Record<Language, Readonly<Record<Verb, { readonly doing: string; readonly did: string; readonly unit: string; readonly units?: string }>>>> = {
  zh: {
    read: { doing: '读取', did: '读取', unit: '个文件' },
    write: { doing: '写入', did: '写入', unit: '个文件' },
    edit: { doing: '修改', did: '修改', unit: '个文件' },
    run: { doing: '运行', did: '运行', unit: '条命令' },
    python: { doing: '运行 Python', did: '运行', unit: '段 Python' },
    ask: { doing: '提问', did: '提出', unit: '个问题' },
    remember: { doing: '新增 Agent 笔记', did: '新增', unit: '条 Agent 笔记' },
    recall: { doing: '查找历史', did: '查找历史', unit: '次' },
    seed: { doing: '更新行为准则', did: '更新行为准则', unit: '次' },
    fetch: { doing: '打开网页', did: '打开', unit: '个网页' },
    search: { doing: '搜索网页', did: '搜索网页', unit: '次' },
    member: { doing: '派给成员', did: '派出', unit: '个成员' },
    compact: { doing: '压缩上下文', did: '压缩上下文', unit: '次' },
    browse: { doing: '操作网页', did: '操作网页', unit: '次' },
    schedule: { doing: '设置定时任务', did: '设置', unit: '个定时任务' },
    service: { doing: '调用 MCP 服务', did: '调用 MCP 服务', unit: '次' },
    todo: { doing: '更新待办', did: '更新待办', unit: '次' },
    terminal: { doing: '打开终端', did: '打开', unit: '个终端' },
    type: { doing: '在终端输入', did: '在终端输入', unit: '次' },
    watch: { doing: '读取终端', did: '读取终端', unit: '次' },
    other: { doing: '调用', did: '调用工具', unit: '次' },
  },
  en: {
    read: { doing: 'Reading', did: 'read', unit: 'file' },
    write: { doing: 'Writing', did: 'wrote', unit: 'file' },
    edit: { doing: 'Editing', did: 'edited', unit: 'file' },
    run: { doing: 'Running', did: 'ran', unit: 'command' },
    python: { doing: 'Running Python', did: 'ran', unit: 'Python block' },
    ask: { doing: 'Asking', did: 'asked', unit: 'question' },
    remember: { doing: 'Adding an Agent note', did: 'added', unit: 'Agent note' },
    recall: { doing: 'Searching records', did: 'ran', unit: 'record search', units: 'record searches' },
    seed: { doing: 'Updating the standing instructions', did: 'updated the standing instructions', unit: 'time' },
    fetch: { doing: 'Opening', did: 'opened', unit: 'page' },
    search: { doing: 'Searching the web for', did: 'ran', unit: 'web search', units: 'web searches' },
    member: { doing: 'Assigning a task to', did: 'assigned tasks to', unit: 'member' },
    compact: { doing: 'Compacting context', did: 'compacted context', unit: 'time' },
    browse: { doing: 'Using a page', did: 'took', unit: 'step on pages', units: 'steps on pages' },
    schedule: { doing: 'Scheduling', did: 'scheduled', unit: 'task' },
    service: { doing: 'Calling an MCP server', did: 'made', unit: 'MCP call' },
    todo: { doing: 'Updating the to-do list', did: 'updated the to-do list', unit: 'time' },
    terminal: { doing: 'Opening a terminal', did: 'opened', unit: 'terminal' },
    type: { doing: 'Typing in a terminal', did: 'typed in terminals', unit: 'time' },
    watch: { doing: 'Reading a terminal', did: 'read terminals', unit: 'time' },
    other: { doing: 'Calling', did: 'called', unit: 'tool' },
  },
};

/** The rule by which a member at work is told more: the record says by it that the words joined what it was at. */
export const AT_WORK = 'own-member-at-work';
/** Words for a member that joined the turn it was at. */
export const joined = (call: Pick<CallView, 'gate'>): boolean => call.gate?.rule === AT_WORK;
const isTold = (call: Pick<CallView, 'args'>): boolean => ((call.args as { to?: unknown } | null)?.to ?? '') !== '';
/** How many members these calls were to. */
export function membersOf(calls: readonly CallView[]): number {
  const nameOf = ({ args }: CallView): unknown => ((its) => its?.to ?? its?.name)(args as { to?: unknown; name?: unknown } | null);
  // A call cut off by a crash came back with no session: it is known by the name.
  const known = new Map(calls.flatMap((call) => (call.result?.session === undefined || nameOf(call) === undefined ? [] : [[nameOf(call), call.result.session] as const])));
  return new Set(calls.map((call) => call.result?.session ?? known.get(nameOf(call)) ?? nameOf(call) ?? call.id)).size;
}
/** Words for a member that has worked before. */
const AGAIN = { joins: { zh: '补充', en: 'Adding for', past: 'Added for' }, goesOn: { zh: '继续', en: 'Continuing with', past: 'Continued with' } } as const;

/** English says a step that is over in the past; Chinese says it the same way. */
const PAST: Readonly<Record<Verb, string>> = {
  read: 'Read',
  write: 'Wrote',
  edit: 'Edited',
  run: 'Ran',
  python: 'Ran Python',
  ask: 'Asked',
  remember: 'Added an Agent note',
  recall: 'Searched records',
  seed: 'Updated the standing instructions',
  fetch: 'Opened',
  search: 'Searched the web for',
  member: 'Assigned a task to',
  compact: 'Compacted context',
  browse: 'Used a page',
  schedule: 'Scheduled',
  service: 'Called an MCP server',
  todo: 'Updated the to-do list',
  terminal: 'Opened a terminal',
  type: 'Typed in a terminal',
  watch: 'Read a terminal',
  other: 'Called',
};

const OWN: ReadonlySet<string> = new Set(['read', 'write', 'edit', 'python', 'ask', 'remember', 'recall', 'seed', 'member', 'compact', 'todo']);
export const verbOf = (tool: string): Verb => {
  if (OWN.has(tool)) return tool as Verb;
  if (tool === 'shell') return 'run';
  if (tool === 'web.fetch' || tool === 'browser.open') return 'fetch';
  if (tool === 'web.search') return 'search';
  if (tool === 'schedule.add') return 'schedule';
  if (tool.startsWith('browser.')) return 'browse';
  if (tool.startsWith('terminal.')) return tool === 'terminal.open' ? 'terminal' : tool === 'terminal.type' || tool === 'terminal.press' ? 'type' : 'watch';
  return tool.startsWith('mcp.') ? 'service' : 'other';
};

/** What a step reaches for: files, commands, pages, services others run. The rest (a question, a note, a member) stays with the agent. */
export type Reach = 'files' | 'commands' | 'web' | 'services';
const REACHES: Readonly<Partial<Record<Verb, Reach>>> = { read: 'files', write: 'files', edit: 'files', run: 'commands', python: 'commands', terminal: 'commands', type: 'commands', watch: 'commands', fetch: 'web', search: 'web', browse: 'web', service: 'services' };
export const reachOf = (tool: string): Reach | undefined => REACHES[verbOf(tool)];

/** One kind of step and how often it was done, with what it was done to: "运行 5 条命令", "ran 5 commands". */
const didOf = (verb: Verb, n: number, language: Language): string => {
  const { did, unit, units = `${unit}s` } = VERBS[language][verb];
  return `${did} ${String(n)} ${language === 'zh' || n === 1 ? unit : units}`;
};
const PLAIN: ReadonlySet<Verb> = new Set(['read', 'write', 'edit']);
/** How often each was done, by kind, in the order they first were: "运行 5 条命令 · 打开 1 个终端"; of files alone, which are named beside it, "读取 12 · 修改 1". */
export const didWords = (counts: Readonly<Partial<Record<Verb, number>>>, language: Language): string => {
  const kinds = Object.entries(counts) as [Verb, number][];
  return kinds.map(([verb, n]) => (kinds.every(([one]) => PLAIN.has(one)) ? `${VERBS[language][verb].did} ${String(n)}` : didOf(verb, n, language))).join(' · ');
};

/** What is done on a page: on which, when it says. */
const ON_PAGE: Readonly<Record<string, Readonly<Record<Language | 'past', (page: string | undefined) => string>>>> = {
  'browser.pages': { zh: () => '查看打开的网页', en: () => 'Listing pages', past: () => 'Listed pages' },
  'browser.show': { zh: (page) => `显示${page ?? '网页'}`, en: (page) => `Showing ${page ?? 'the page'}`, past: (page) => `Showed ${page ?? 'the page'}` },
  'browser.close': { zh: (page) => `关闭${page ?? '网页'}`, en: (page) => `Closing ${page ?? 'the page'}`, past: (page) => `Closed ${page ?? 'the page'}` },
  'browser.snapshot': { zh: (page) => `读取${page ?? '网页'}`, en: (page) => `Reading ${page ?? 'the page'}`, past: (page) => `Read ${page ?? 'the page'}` },
  'browser.click': { zh: (page) => `在${page ?? '网页中'}点击`, en: (page) => `Clicking on ${page ?? 'the page'}`, past: (page) => `Clicked on ${page ?? 'the page'}` },
  'browser.type': { zh: (page) => `在${page ?? '网页中'}输入`, en: (page) => `Typing on ${page ?? 'the page'}`, past: (page) => `Typed on ${page ?? 'the page'}` },
  'browser.press': { zh: (page) => `在${page ?? '网页中'}按键`, en: (page) => `Pressing a key on ${page ?? 'the page'}`, past: (page) => `Pressed a key on ${page ?? 'the page'}` },
  'browser.back': { zh: (page) => `${page ?? '网页'}后退`, en: (page) => `Going back on ${page ?? 'the page'}`, past: (page) => `Went back on ${page ?? 'the page'}` },
  'browser.forward': { zh: (page) => `${page ?? '网页'}前进`, en: (page) => `Going forward on ${page ?? 'the page'}`, past: (page) => `Went forward on ${page ?? 'the page'}` },
  'browser.reload': { zh: (page) => `重新加载${page ?? '网页'}`, en: (page) => `Reloading ${page ?? 'the page'}`, past: (page) => `Reloaded ${page ?? 'the page'}` },
  'browser.size': { zh: (page) => `调整${page ?? '网页'}的尺寸`, en: (page) => `Resizing ${page ?? 'the page'}`, past: (page) => `Resized ${page ?? 'the page'}` },
  'browser.wait': { zh: (page) => `等待${page ?? '网页'}`, en: (page) => `Waiting for ${page ?? 'the page'}`, past: (page) => `Waited for ${page ?? 'the page'}` },
  'browser.hover': { zh: (page) => `在${page ?? '网页中'}指向`, en: (page) => `Hovering over ${page ?? 'the page'}`, past: (page) => `Hovered over ${page ?? 'the page'}` },
  'browser.scroll': { zh: (page) => `滚动${page ?? '网页'}`, en: (page) => `Scrolling ${page ?? 'the page'}`, past: (page) => `Scrolled ${page ?? 'the page'}` },
  'browser.drag': { zh: (page) => `在${page ?? '网页中'}拖动`, en: (page) => `Dragging on ${page ?? 'the page'}`, past: (page) => `Dragged on ${page ?? 'the page'}` },
  'browser.choose': { zh: (page) => `在${page ?? '网页中'}选择`, en: (page) => `Choosing on ${page ?? 'the page'}`, past: (page) => `Chose on ${page ?? 'the page'}` },
  'browser.save': { zh: (page) => `从${page ?? '网页'}保存文件`, en: (page) => `Saving a file from ${page ?? 'the page'}`, past: (page) => `Saved a file from ${page ?? 'the page'}` },
  'browser.errors': { zh: (page) => `查看${page ?? '网页'}的错误`, en: (page) => `Reading errors on ${page ?? 'the page'}`, past: (page) => `Read errors on ${page ?? 'the page'}` },
  'browser.dialog': { zh: (page) => `回应${page ?? '网页'}的对话框`, en: (page) => `Responding to a dialog on ${page ?? 'the page'}`, past: (page) => `Responded to a dialog on ${page ?? 'the page'}` },
  'browser.upload': { zh: (page) => `向${page ?? '网页'}上传文件`, en: (page) => `Uploading files to ${page ?? 'the page'}`, past: (page) => `Uploaded files to ${page ?? 'the page'}` },
  'browser.screenshot': { zh: (page) => `截取${page ?? '网页'}`, en: (page) => `Taking a screenshot of ${page ?? 'the page'}`, past: (page) => `Took a screenshot of ${page ?? 'the page'}` },
  'browser.eval': { zh: (page) => `在${page ?? '网页中'}运行脚本`, en: (page) => `Running a script on ${page ?? 'the page'}`, past: (page) => `Ran a script on ${page ?? 'the page'}` },
};

/** Library entries said whole: their name tells what was done. */
const WHOLE: Readonly<Record<string, Readonly<Record<Language, string>> & { readonly past: string }>> = {
  'growth.account': { zh: '查看反复出错的步骤', en: 'Reading what keeps failing', past: 'Read what kept failing' },
  'growth.redo': { zh: '重做以前的任务', en: 'Redoing an earlier task', past: 'Redid an earlier task' },
  about: { zh: '查阅 sccode 的功能说明', en: 'Reading about sccode', past: 'Read about sccode' },
  'picture.make': { zh: '生成图片', en: 'Making a picture', past: 'Made a picture' },
  'project.get': { zh: '从服务器复制文件', en: 'Copying a file from the server', past: 'Copied a file from the server' },
  'project.put': { zh: '复制文件到服务器', en: 'Copying a file to the server', past: 'Copied a file to the server' },
  'note.drop': { zh: '裁剪 Agent 笔记', en: 'Pruning an Agent note', past: 'Pruned an Agent note' },
  'schedule.list': { zh: '查看定时任务', en: 'Listing scheduled tasks', past: 'Listed scheduled tasks' },
  'schedule.change': { zh: '更改定时任务', en: 'Changing a scheduled task', past: 'Changed a scheduled task' },
  'schedule.remove': { zh: '删除定时任务', en: 'Deleting a scheduled task', past: 'Deleted a scheduled task' },
  'jobs.list': { zh: '查看后台命令', en: 'Listing background commands', past: 'Listed background commands' },
  'jobs.wait': { zh: '等待后台命令', en: 'Waiting for a background command', past: 'Waited for a background command' },
  'jobs.stop': { zh: '停止后台命令', en: 'Stopping a background command', past: 'Stopped a background command' },
  'member.list': { zh: '查看成员', en: 'Listing members', past: 'Listed members' },
  'member.stop': { zh: '停止成员', en: 'Stopping a member', past: 'Stopped a member' },
  'goal.set': { zh: '设定目标', en: 'Setting a goal', past: 'Set a goal' },
  'goal.done': { zh: '标记目标完成', en: 'Marking the goal as done', past: 'Marked the goal as done' },
  'goal.blocked': { zh: '标记目标需要处理', en: 'Marking the goal as needing attention', past: 'Marked the goal as needing attention' },
  'terminal.list': { zh: '查看终端', en: 'Listing terminals', past: 'Listed terminals' },
  'skill.list': { zh: '查看技能', en: 'Listing skills', past: 'Listed skills' },
  'skill.restore': { zh: '恢复技能的一个版本', en: 'Restoring a version of a skill', past: 'Restored a version of a skill' },
  'server.list': { zh: '查看服务器', en: 'Listing servers', past: 'Listed servers' },
  'server.add': { zh: '添加服务器', en: 'Adding a server', past: 'Added a server' },
  'service.list': { zh: '查看 MCP 服务', en: 'Listing MCP servers', past: 'Listed MCP servers' },
  'service.add': { zh: '接入 MCP 服务', en: 'Connecting an MCP server', past: 'Connected an MCP server' },
  'service.change': { zh: '更改 MCP 服务', en: 'Changing an MCP server', past: 'Changed an MCP server' },
  'service.test': { zh: '测试 MCP 服务', en: 'Testing an MCP server', past: 'Tested an MCP server' },
  'service.remove': { zh: '移除 MCP 服务', en: 'Removing an MCP server', past: 'Removed an MCP server' },
};

/** What is done in a terminal, with the terminal's number: the person sees which one (`{n}` in the tab row). */
const IN_TERMINAL: Readonly<Record<string, Readonly<Record<Language | 'past', readonly [numbered: string, not: string]>>>> = {
  'terminal.type': { zh: ['在 {n} 号终端输入', '在终端输入'], en: ['Typing in terminal {n}', 'Typing in a terminal'], past: ['Typed in terminal {n}', 'Typed in a terminal'] },
  'terminal.press': { zh: ['在 {n} 号终端按键', '在终端按键'], en: ['Pressing a key in terminal {n}', 'Pressing a key in a terminal'], past: ['Pressed a key in terminal {n}', 'Pressed a key in a terminal'] },
  'terminal.read': { zh: ['读取 {n} 号终端', '读取终端'], en: ['Reading terminal {n}', 'Reading a terminal'], past: ['Read terminal {n}', 'Read a terminal'] },
  'terminal.wait': { zh: ['等待 {n} 号终端', '等待终端'], en: ['Waiting for terminal {n}', 'Waiting for a terminal'], past: ['Waited for terminal {n}', 'Waited for a terminal'] },
  'terminal.show': { zh: ['切换到 {n} 号终端', '切换终端'], en: ['Showing terminal {n}', 'Showing a terminal'], past: ['Showed terminal {n}', 'Showed a terminal'] },
  'terminal.close': { zh: ['关闭 {n} 号终端', '关闭终端'], en: ['Closing terminal {n}', 'Closing a terminal'], past: ['Closed terminal {n}', 'Closed a terminal'] },
};

/**
 * What a call does, when it is a command that only calls the library (`sccode call <name> '<json>'`): that entry's
 * call, from the record, or read from the command until it is there. Any other call is itself.
 */
export function meant(call: CallView): readonly CallView[] {
  const code = call.tool === 'python' ? (call.args as { code?: unknown } | null)?.code : undefined;
  if (typeof code === 'string' && call.nested.length === 1 && /^\s*(?:print\()?sccode\.call\([^\n]*\)\s*$/.test(code)) return call.nested;
  const command = call.tool === 'shell' ? (call.args as { command?: unknown } | null)?.command : undefined;
  const found = typeof command === 'string' ? /^\s*sccode call ([\w.-]+)(?:\s+(?:'([\s\S]*)'|"((?:[^"\\`$]|\\[\s\S]|\$(?!\())*)"))?\s*$/.exec(command) : null;
  if (found === null) return [call];
  if (call.nested.length > 0) return call.nested;
  let args: unknown = {};
  try {
    // In double quotes the shell takes a stroke before a quote, a stroke, a dollar and a backtick away. One with a command
    // of its own inside (`$(…)`) is no call only of the library: it stands as it is, above.
    args = JSON.parse(found[2] ?? found[3]?.replace(/\\(["\\$`])/g, '$1') ?? '{}');
  } catch {
    // Not JSON as it stands: the entry's name says enough.
  }
  return [{ ...call, tool: found[1]!, args, nested: [] }];
}

/** What a call is about, in a few characters: a path within the project, the line of a command that does something, an address. */
function objectOf(call: CallView, project: string): string {
  const args = (call.args ?? {}) as Record<string, unknown>;
  const text = (value: unknown): string => (typeof value === 'string' ? value : '');
  const firstLine = (value: string): string => value.split('\n')[0]!.trim();
  switch (verbOf(call.tool)) {
    case 'read':
    case 'write':
    case 'edit': {
      return withinProject(text(args['path']), project);
    }
    case 'run':
      return tellingLine(text(args['command']));
    case 'python':
      return '';
    case 'ask':
      return firstLine(text(args['question']));
    case 'remember':
      return firstLine(text(args['note']));
    case 'recall':
    case 'search':
      return firstLine(text(args['query']));
    case 'fetch':
      return addressIn(text(args['url']), project);
    case 'seed':
    case 'compact':
      return '';
    case 'member':
      return [text(args['name']) || text(args['to']), firstLine(text(args['task']))].filter((part) => part !== '').join(' · ');
    case 'browse':
      // What was typed or pressed, the files given; for a click, what the page calls the thing (its number says nothing to a person).
      if (Array.isArray(args['choices'])) return args['choices'].map(text).join(', ');
      if (Array.isArray(args['files'])) return args['files'].map((file) => text(file).split(/[\\/]/).at(-1)).join(', ');
      return firstLine(text(args['text']) || text(args['key']) || (call.gate?.about ?? '') || text(args['selector']) || addressIn(text(args['url']), project));
    case 'schedule':
      return taskName({ name: text(args['name']).trim() || undefined, task: text(args['task']) });
    case 'todo': {
      const items = itemsOf(args) ?? [];
      return items.length === 0 ? '' : `${String(items.filter((item) => item.state === 'done').length)}/${String(items.length)}`;
    }
    case 'terminal':
      return firstLine(text(args['command'])) || text(args['name']);
    case 'type':
      return call.tool === 'terminal.press' ? `${text(args['key'])}${typeof args['times'] === 'number' && args['times'] > 1 ? ` ×${String(args['times'])}` : ''}` : firstLine(text(args['text']));
    case 'watch':
      return firstLine(text(args['text']) || (['quiet', 'ended', 'text'].includes(text(args['until'])) ? '' : text(args['until'])));
    case 'service':
      return call.tool.split('.').slice(1).join(' · ');
    case 'other':
      return call.tool;
  }
}

/** What kind of step it is: for its icon, and how its result is shown. */
export const kindOfStep = (called: CallView): Verb => verbOf(meant(called).at(-1)!.tool);

/** The same in English, a command as it was run, not named by what it does: for the model, and where the command alone is kept. */
export function stepAsRun(called: CallView, project: string, over: boolean): { readonly verb: string; readonly object: string } {
  const call = meant(called).at(-1)!;
  return verbOf(call.tool) === 'run' ? { verb: over ? PAST.run : VERBS.en.run.doing, object: objectOf(call, project) } : step(called, project, 'en', over);
}

/** One step, as a verb and its object (shown in monospace): "读取" "src/cart.ts"; `over`: it has ended. */
export function step(called: CallView, project: string, language: Language, over = false): { readonly verb: string; readonly object: string } {
  const call = meant(called).at(-1)!;
  const past = over && language === 'en';
  const whole = WHOLE[call.tool];
  if (whole !== undefined) {
    // A goal and the words on how it stands, and a note, are what the call is about; the others say all in their name.
    const { note, goal, summary, need, at } = (call.args ?? {}) as Readonly<Record<string, unknown>>;
    const said = call.tool === 'note.drop' ? note : call.tool === 'server.add' ? at : call.tool.startsWith('goal.') ? (goal ?? summary ?? need) : undefined;
    return { verb: past ? whole.past : whole[language], object: typeof said === 'string' ? said.split('\n')[0]!.trim() : '' };
  }
  const inOne = IN_TERMINAL[call.tool];
  if (inOne !== undefined) {
    const n = (call.args as { terminal?: unknown } | null)?.terminal;
    const [numbered, not] = inOne[past ? 'past' : language];
    return { verb: typeof n === 'number' ? numbered.replace('{n}', String(n)) : not, object: objectOf(call, project) };
  }
  const onPage = ON_PAGE[call.tool];
  if (onPage !== undefined) {
    const page = (call.args as { page?: unknown } | null)?.page;
    return { verb: onPage[past ? 'past' : language](typeof page === 'number' ? (language === 'zh' ? ` ${String(page)} 号页` : `page ${String(page)}`) : undefined), object: objectOf(call, project) };
  }
  const verb = verbOf(call.tool);
  if (verb === 'member' && isTold(call)) return { verb: AGAIN[joined(call) ? 'joins' : 'goesOn'][past ? 'past' : language], object: objectOf(call, project) };
  if (verb === 'run') {
    const { saying, object } = plainly(String((call.args as { command?: unknown } | null)?.command ?? ''));
    return { verb: saying === undefined ? (past ? PAST.run : VERBS[language].run.doing) : saying[past ? 'past' : language], object };
  }
  return { verb: past ? PAST[verb] : VERBS[language][verb].doing, object: objectOf(call, project) };
}

/**
 * A stretch of work in one line. Running: its latest step ("读取 src/app.ts"). Done: what it did, by kind, at most
 * three kinds ("已读取 3 个文件并运行 2 条命令"; "Read 3 files and ran 2 commands").
 */
export function stretch(made: readonly CallView[], project: string, language: Language, running: boolean): string {
  const calls = made.flatMap(meant);
  if (calls.length === 0) return '';
  if (running) {
    const latest = step(calls.at(-1)!, project, language);
    return latest.object === '' ? latest.verb : `${latest.verb} ${latest.object}`;
  }
  // What was refused or stopped was not done: said apart, never among what was. A member had its task before it was stopped.
  const refused = calls.filter((call) => call.gate?.allow === false).length;
  const isStopped = (call: CallView): boolean => call.gate?.allow !== false && call.result?.stopped === true && verbOf(call.tool) !== 'member';
  const stopped = calls.filter(isStopped).length;
  const did = calls.filter((call) => call.gate?.allow !== false && !isStopped(call));
  const notDone = (n: number, zh: string, en: string): readonly string[] => (n === 0 ? [] : [language === 'zh' ? `${String(n)} 步${zh}` : `${String(n)} ${n === 1 ? 'step' : 'steps'} ${en}`]);
  const not = [...notDone(refused, '未执行', 'not run'), ...notDone(stopped, '已停止', 'stopped')].join(language === 'zh' ? '，' : ', ');
  if (did.length === 0) return not;
  const counts = new Map<Verb, number>();
  for (const call of did) counts.set(verbOf(call.tool), (counts.get(verbOf(call.tool)) ?? 0) + 1);
  // A member told more, or sent back, is the same one.
  const given = did.filter((call) => verbOf(call.tool) === 'member');
  const members = membersOf(given);
  if (members > 0) counts.set('member', members);
  const onlyTold = given.every(isTold);
  const kinds = [...counts.entries()].slice(0, 3);
  const more = counts.size - kinds.length;
  if (language === 'zh') {
    const parts = kinds.map(([verb, n]) => (verb === 'member' && onlyTold ? `向 ${String(n)} 个成员发送消息` : didOf(verb, n, 'zh')));
    return `已${parts.join('、').replace(/、([^、]*)$/, '并$1')}${more > 0 ? ` 等 ${String(did.length)} 步` : ''}${not === '' ? '' : `，${not}`}`;
  }
  const parts = kinds.map(([verb, n]) => (verb === 'member' && onlyTold ? `sent words to ${String(n)} member${n === 1 ? '' : 's'}` : didOf(verb, n, 'en')));
  const joined = parts.length > 1 ? `${parts.slice(0, -1).join(', ')} and ${parts.at(-1)!}` : parts[0]!;
  return `${joined.charAt(0).toUpperCase()}${joined.slice(1)}${more > 0 ? ` (${String(did.length)} steps)` : ''}${not === '' ? '' : `, ${not}`}`;
}

const STATES: Readonly<Record<Language, Readonly<Record<TurnView['state'], string>>>> = {
  zh: { running: '运行中', done: '已完成', cut: '回复过长，未写完', stopped: '已停止', failed: '失败', budget: '已达到上限', lost: '已中断' },
  en: { running: 'Running', done: 'Done', cut: 'Reply too long, not finished', stopped: 'Stopped', failed: 'Failed', budget: 'Limit reached', lost: 'Interrupted' },
};

/** In place of the state of a turn that is done: what its last answer left undone. */
const LEFT: Readonly<Record<Language, Readonly<Record<NonNullable<TurnView['left']>, string>>>> = {
  zh: { named: '最后一步没有执行', written: '最后一步没有执行', empty: '没有最终回复', commentary: '没有最终回复' },
  en: { named: 'Next step named, not carried out', written: 'Tool call written as text, not run', empty: 'No final reply', commentary: 'Only a note on the way, no final reply' },
};
export const leftLine = (left: NonNullable<TurnView['left']>, language: Language): string => LEFT[language][left];

/** So long, in words: "1 分 24 秒". Never `1:24`: that reads as a time of day. */
export function longWords(ms: number, language: Language): string {
  const total = Math.max(1, Math.round(ms / 1000));
  const parts = [Math.floor(total / 3600), Math.floor((total % 3600) / 60), total % 60] as const;
  // Hours go with minutes, minutes with seconds; what is nought is left out.
  const units = language === 'zh' ? ([' 小时', ' 分', ' 秒'] as const) : (['h', 'm', 's'] as const);
  return parts.flatMap((n, at) => (n === 0 || (at === 2 && parts[0] > 0) ? [] : [`${String(n)}${units[at]!}`])).join(' ');
}

/** How long something has gone on by now: each second another, and as wide as before while its minutes are the same ("5 分 04 秒"). */
export function goingWords(ms: number, language: Language): string {
  const total = Math.max(0, Math.floor(ms / 1000));
  const seconds = String(total % 60);
  if (total < 60 || total >= 3600) return total === 0 ? (language === 'zh' ? '0 秒' : '0s') : longWords(total * 1000, language);
  return language === 'zh' ? `${String(Math.floor(total / 60))} 分 ${seconds.padStart(2, '0')} 秒` : `${String(Math.floor(total / 60))}m ${seconds.padStart(2, '0')}s`;
}

/** How long it took: "用时 1 分 24 秒". */
export const tookWords = (ms: number, language: Language): string => `${language === 'zh' ? '用时' : 'Took'} ${longWords(ms, language)}`;

/** The line a turn ends with: "已完成 · 用时 1 分 24 秒 · 9 步". */
export function turnLine(turn: TurnView, language: Language, now: Date = new Date()): string {
  const ended = turn.ended === undefined ? now.getTime() : Date.parse(turn.ended);
  const steps = language === 'zh' ? `${String(turn.steps)} 步` : `${String(turn.steps)} step${turn.steps === 1 ? '' : 's'}`;
  // Stopped as sccode closed, not by the person: cut off.
  const state = turn.state === 'stopped' && turn.endedBy === 'app' ? 'lost' : turn.state;
  return [turn.left === undefined ? STATES[language][state] : leftLine(turn.left, language), tookWords(ended - Date.parse(turn.started), language), ...(turn.steps > 0 ? [steps] : [])].join(' · ');
}
