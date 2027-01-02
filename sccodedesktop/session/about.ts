/**
 * What sccode itself is, by topic, for when the person asks (`sccode call about`): what it can do, what it does by
 * itself and when, and where in the window the person finds each. Asked, a model otherwise answers from what programs
 * like it usually do. The prompt carries only the line that says it is here.
 *
 * A name of the window's stands as 「记忆 / Memory」, in its two languages; a command of its input as `/memory`.
 * `about.test.ts` holds this to the tools, the library and the modes, `aboutnames.test.ts` beside the window to the
 * window's own words. A number comes from where it is used.
 */

import { BACK_IN_A_ROW, DEFAULT_RUN_BUDGET, growthNow, readSettings, TRASH_DAYS, type Home } from '@sccode/home/store';
import type { Hand } from '@sccode/kernel';
import { FRONT_MS, type Mode } from '@sccode/hands';
import { LEAST_USES } from '@sccode/ruler/skills';

import { BACK_DAYS } from './friction.ts';
import { MOST_REST_MS, restBeside } from './goal.ts';
import { FRESH_NOTES } from './grow.ts';
import { NOTES_CHARACTERS } from './known.ts';
import { IDLE_MS } from './learner.ts';
import { learningSettings } from './learning.ts';
import { MODE_NAMES } from './prompt.ts';
import { MOST_DRAFTS } from './reflect.ts';
import { QUIET_MS } from './reviews.ts';
import { unrunSaid } from './schedule.ts';
import { TRIAL_TURNS, trialOf, WORSE_BY } from './trial.ts';
import { PRESETS } from './presets.ts';
import { AWAY_MS, CHECKS_A_DAY, FAR_MS, LASTS_MS, NEAR_MS } from './servers.ts';

export interface AboutSetup {
  readonly home: Home;
  readonly mode: () => Mode;
  /** Whether the service goes on with the window closed, as that is now; absent where that is not known. */
  readonly stays?: () => boolean;
}

const count = (n: number): string => n.toLocaleString('en-US');
const minutes = (ms: number): string => String(ms / 60_000);

function settingsOf(home: Home): { readonly keeps: string; readonly looks: string } {
  const said = (on: boolean): string => (on ? 'It is on now' : 'It is off now');
  try {
    const { memory } = readSettings(home);
    return { keeps: said(memory?.keep !== false), looks: said(memory?.look !== false) };
  } catch {
    return { keeps: 'It is off while settings.json cannot be read', looks: 'It is off while settings.json cannot be read' };
  }
}

function draftingOf(home: Home): string {
  const { drafting } = growthNow(home);
  return drafting === 'going' ? 'It is on now' : drafting === 'paused' ? 'The person has turned it off' : 'It has stopped by itself';
}

function learningOf(home: Home): string {
  const { on, web, cap } = learningSettings(home);
  return on ? `It is on now, ${web ? 'with' : 'without'} the web, with up to ${count(cap)} tokens a day.` : 'It is off now.';
}

interface Topic {
  readonly name: string;
  /** In the list of them: enough to answer "what can you do" with. */
  readonly says: string;
  readonly lines: (setup: AboutSetup) => readonly string[];
}

export const TOPICS: readonly Topic[] = [
  {
    name: 'work',
    says: 'files, commands, Python, web search and pages, the steps of a task, questions to the person',
    lines: () => [
      'You read, write and change files (read, write, edit), run commands (shell) and Python that keeps its variables (python), look things up on the web (web.search), fetch pages and files from it (web.fetch), put a question to the person as a card (ask) and show the steps of a longer task (todo).',
      'Pictures from words (picture.make) are drawn by another agent on this computer, on the person\'s ChatGPT plan: it has to be installed and signed in, and the free plan has none. Where it is not in your library, you cannot make one; drawing with code or SVG is another thing, and said as that.',
      `What a turn has waited ${minutes(FRONT_MS)} minutes for, a command, Python or a member, goes on in the background by itself; with 「转到后台 / Move to background」 the person sends a command or a member there at once. jobs.list has the commands and Python, jobs.wait waits for one (10 minutes at most), jobs.stop ends one; 「后台命令 / Background commands」. The line under a turn that is over says which of them the session goes on after, by itself. They run while the window is closed too, as long as sccode runs.`,
      'On macOS, and on Linux with bubblewrap, the system shuts commands in: they write only in the project, temporary folders and tool caches. On Windows it does not. What this computer does is under "Where you are".',
      'The person runs a command of their own with ! or /sh in the input: nothing is asked, it is not shut in, and you are told what came of it.',
      '「项目 / Projects」, from the title bar: the folders worked in; a session begins in one of them.',
      'AGENTS.md (or CLAUDE.md) in the project is read as each session begins; /init has you write one. So is the person\'s own, for every project: ~/.agents/AGENTS.md, 「给 Agent 的说明 / Instructions for the agent」 under 「记忆 / Memory」 in 「设置 / Settings」.',
      '/add-dir adds another folder to a session; only the person can.',
      '「文件 / Files」 (/files) shows the project\'s files, which can be changed there, and those a session made.',
    ],
  },
  {
    name: 'conversation',
    says: 'sessions: words sent meanwhile, side questions, a full context, names, history, forks',
    lines: () => [
      'What the person sends while you work joins the turn before its next step (what only waits by then, for commands and members, is let go of and goes on in the background), or waits until it ends, as they choose; one that waits has 「立即发送 / Send now」 and 「撤回 / Take back」. Files and pictures can go with it, and @ names a file, a folder, a session or a note.',
      '/stop, or Esc twice, stops the turn. /find looks for words in the conversation, /copy copies your last answer; from the fourth turn on the turns are listed at its left, to go to one. While the network is away a turn waits, about ten minutes, and goes on by itself.',
      '/btw, 「单独问 / Ask separately」: answered beside the conversation, also while you work, by reading only; it does not enter the conversation.',
      'When the context is nearly full you write a handoff that takes the place of what was before; /compact does it at once, and what is typed after it is kept in mind. The record stays whole, and recall finds what was in it.',
      'A session is named by itself, after the first thing asked in it that says what it is about; a name the person gives stays.',
      `「会话 / Sessions」 (/resume): every session, to open, rename, pin, archive or delete; a deleted one can be brought back for ${String(TRASH_DAYS)} days. Its field finds what was said in any of them, and notes, projects, functions and settings by name.`,
      '/fork begins another session with the conversation so far, /new an empty one, /clear one in the place of this; /export writes the conversation as Markdown: first the version, the system, the model and what did not get done. Keys, passwords, links that sign someone in, public IP addresses and account names are taken out by their form, so some may be missed; e-mail addresses stay.',
      'Sessions work side by side, each in its tab. 「工作台 / Workbench」 shows every session at work with its steps and members as they go, what waits for the person, answered there, and what ended meanwhile. At its top are instruments: with one session at work its context, output speed, time to first token and cache hits; with several the fullest contexts, the speed of all together and the time to first token of each model; always the computer\'s processor, memory and disk and its IP address, and the same of the person\'s servers.',
    ],
  },
  {
    name: 'memory',
    says: 'the notes: what is kept by itself, tidied by itself, told at the start, and found with recall',
    lines: ({ home }) => {
      const { keeps, looks } = settingsOf(home);
      return [
        'Notes are about the person, about how the two of you work in any project, or about one project; each has its day, its kind, and the person\'s words or the files it rests on. You keep one with remember, at once; the person has you do it with /remember. One that no longer holds you take out with note.drop, as soon as you see it; what the person wrote and their corrections only with their yes. It goes to 「已裁剪 / Pruned」 there, and can be put back.',
        `By itself, once a session has been quiet for ${String(QUIET_MS / 60_000)} minutes, sccode has a model look back over it and keeps up to ${String(MOST_DRAFTS)} notes (「自动记录 Agent 笔记 / Keep Agent notes automatically」 in 「设置 / Settings」). ${keeps}.`,
        'By itself, once a night after 3:00 when the notes changed, sccode has them tidied: a note is moved to the file it belongs in, those that say the same are merged, one that no longer holds is pruned. No word is changed; what the person wrote is never merged away or pruned, a correction only pruned when a later note in their own words takes its place. It can also be begun by hand.',
        `The notes about the person, the two of you and this project are told as a session begins, up to ${count(NOTES_CHARACTERS)} characters, the person's own first. recall finds all the others, those of other projects and the pruned, and what was said in earlier sessions.`,
        `As a session begins, sccode looks for earlier ones it is about and tells you of them (「自动查找历史会话 / Search past sessions automatically」). ${looks}; without it they are found by their words alone.`,
        '「记忆 / Memory」 (/memory), 「Agent 笔记 / Agent notes」: the person reads, changes, adds and deletes notes there. 「进化清单 / Evolution list」 beside it has what grew here as a tree: notes, standing instructions, skills and schedules, each with where it came from, how it did and how often it was used; the person takes one out of use there, and puts it back. 「变化记录 / Change history」 in it has every change, who made it, and takes one back.',
      ];
    },
  },
  {
    name: 'trials',
    says: 'the standing instructions (your seed): how they change, what a trial is and how it ends; skills set aside; tasks offered as schedules',
    lines: ({ home }) => {
      const trial = trialOf(home);
      return [
        'Your seed is 「行为准则 / Standing instructions」 in 「记忆 / Memory」: what you are told of how to work with this person, in every session. What the person changes in it holds at once.',
        `What you change (seed), or sccode drafts, goes on trial, one at a time; a line the person wrote is changed only with their yes. After ${String(TRIAL_TURNS)} turns of the person's the turns that were undone, stopped or corrected are compared with the ${String(TRIAL_TURNS)} before: more than ${String(WORSE_BY * 100)} in a hundred more, and the one before comes back by itself; otherwise the new one stays. It ends early only when so much went badly that it could not stay, when the person presses 「立即改回 / Revert now」, or when they change the text themselves. "Stays" means no clear harm was seen.`,
        trial === undefined ? 'Nothing is on trial now.' : `On trial now, since ${trial.started.slice(0, 10)}.`,
        `By itself sccode drafts a change when the person had to correct the same thing twice, or after ${String(FRESH_NOTES)} new corrections and decisions about working together; at most once a day, and once there are ${String(TRIAL_TURNS)} turns to compare with (「自动更新行为准则 / Update standing instructions automatically」). ${draftingOf(home)}. After ${String(BACK_IN_A_ROW)} trials taken back in a row it stops until the person turns it on again.`,
        `A skill you wrote or changed is on trial as long as it is used: when its scripts did not work in three turns in a row (on two days, for one that worked before), or at least ${String(LEAST_USES)} turns used it and they went clearly worse than others, it is taken out of use by itself: one you changed goes back to the version before, a new one is set aside. You are told once, with the reason. The person has every version in 「技能 / Skills」 and can put any of them back. Skills the person brought or changed are not judged.`,
        'A task the person asked for on several days at about the same time is offered as a schedule on 「工作台 / Workbench」; it is set up only when they accept.',
      ];
    },
  },
  {
    name: 'learning',
    says: 'what fails, is corrected or asked for again and again, and learning from it',
    lines: ({ home }) => [
      `sccode can learn from what keeps going wrong by itself (「自行学习 / Automatic learning」 in 「记忆 / Memory」); only the person turns that on or off, says whether it may look at pages of the web, and how much it may spend in a day. ${learningOf(home)}`,
      `It begins ${String(IDLE_MS / 60_000)} minutes after the person's last turn, or after sccode started or the computer woke, while nothing runs, no question waits for them and the computer is plugged in (where that cannot be told, only when they ask for it), once something came into the account since the last time; after one that broke off, the day after. It is a session of its own, called 「自行学习 / Automatic learning」 in the list, and ends as soon as the person begins something or quits; they can begin one at any time, and stop one. Turning it off ends either.`,
      'It reads the project, and writes only your skills and notes on the project. With the web on it has a browser without the person\'s sign-ins; a search or an address that holds a path of the project or of a person\'s folder, an email address, a key or a sign-in link is not sent. A skill it wrote once it had asked for a page is shown to them with the pages, and is in use when they say yes; notes it keeps only before that.',
      `growth.account has it from the records and the notes of the last ${String(BACK_DAYS)} days, each with its sessions and turns: a step that failed the same way in several turns, what the person corrected, undid or stopped, and what they asked for on several days. It counts, and judges nothing.`,
      'growth.redo does an earlier turn\'s task again, without a skill and with it, in copies of the project as it stood then, and compares steps, tokens and tests. It takes minutes, and spends from this session. What came of it stands beside the skill in the evolution list; a skill earlier tasks went worse with is taken out of use.',
    ],
  },
  {
    name: 'modes',
    says: 'what asks the person first, the four modes, rules, what no mode opens',
    lines: ({ mode }) => [
      `The mode now is 「${MODE_NAMES[mode()]}」. Only the person changes it: 「权限 / Permission」 beside the input or /permissions, at once. One begun in the window has what they last chose in a session of its project, 「${MODE_NAMES.ask}」 where that was 「${MODE_NAMES.trust}」; else the one for new sessions in 「设置 / Settings」, which is 「${MODE_NAMES.careful}」 until they choose, and chosen there is for every project.`,
      `「${MODE_NAMES.careful}」: every change, command, act on a page, line typed into a program and address reached asks first, unless a rule of theirs answers. Reading files does not, nor, where the system shuts commands in, do commands that only look.`,
      `「${MODE_NAMES.ask}」: work in the project does not ask, nor does looking at what is beyond this computer. What writes outside the project, runs outside the system's lock, changes something beyond this computer (a push, another machine, an MCP server) or is set up to run later does.`,
      `「${MODE_NAMES.trust}」: nothing asks but a project's own MCP servers and a server of the person's, the first time.`,
      `「${MODE_NAMES['read-only']}」: the project and caches are not written, and nothing is changed beyond this computer; pages can still be searched for and read. It is not among the ones offered in the window; a scheduled task can be set to it.`,
      `In every mode but 「${MODE_NAMES.trust}」 a file that holds keys is opened only with their yes, and what cannot be taken back (deleting what an undo does not bring back, a force push, a dropped database, publishing) asks each time, whatever the rules.`,
      'In every mode sccode\'s home stays closed to tools, but for your skills, and a rule of the person\'s that forbids something holds.',
      'On the card the person answers 「批准 / Approve」, for this once, 「本会话 / This session」 or 「始终 / Always」, which keeps a rule, or 「拒绝 / Deny」. 「规则 / Rules」 in 「设置 / Settings」 has them all.',
    ],
  },
  {
    name: 'undo',
    says: 'going back to a turn with its files; changes, commits, pushes; a copy of the project to work in',
    lines: () => [
      '「回退 / Rewind」 (/undo): the person takes the conversation and the files back to where they stood before any turn, and can take the undo back. What commands changed comes back too, where git is on this computer; the project need not be a repository.',
      'Not brought back: what was sent or published, and of what commands changed, files git ignores and very big ones. A file someone changed since is left as it is and named.',
      '「改动 / Changes」 (/diff): what each turn did to each file, and what is not committed. The person writes comments on lines there, which come to you, and commits, pushes, pulls and opens a request to merge; the message is drafted by a model.',
      '「独立副本 / Separate copy」, on a new session\'s page: it works in a worktree of its own, with a branch of its own, until the person brings the work over. Only the person begins one.',
    ],
  },
  {
    name: 'tasks',
    says: 'goals worked on turn after turn, and tasks run at set times',
    lines: ({ stays }) => [
      'A goal is a task, worked on turn after turn in this session until it is done (goal.done), needs the person (goal.blocked), they stop it, or a limit it was given is reached (tokens, turns or minutes; 0 is none). One set with a check, a command, is done only once that passes: goal.done runs it. Three turns in a row without a step pause it. The person sets a goal with /goal, you with goal.set, which asks them.',
      `Its next turn begins at once, unless the one before left something in the background. A member, a command started there with wake, or one that went there by itself and has a time limit: it begins when that ends, after ${minutes(MOST_REST_MS)} minutes at most. Another command that went there, where no file was changed: when that ends, or after ${minutes(restBeside(1))} to ${minutes(restBeside(3))} minutes.`,
      'Paused, at a limit, or waiting for the person, it stands still until they have it go on, in the window 「目标 / Goal」 (at a limit, by changing that) or with /goal. An answer in the conversation alone does not move it.',
      `A schedule runs a task at set times in this project (schedule.add, which asks the person; schedule.change, schedule.list, schedule.remove; the person: /schedule), each time in a new session in 「${MODE_NAMES.ask}」, with ${count(DEFAULT_RUN_BUDGET)} tokens unless told otherwise. No one is there: what would need a yes is not done, and is noted.`,
      unrunSaid(stays?.()),
      '「任务 / Tasks」 (/tasks) has both, and how each run went: to run now, turn off, change or delete, to pause all, and to limit what they spend in a day.',
    ],
  },
  {
    name: 'members',
    says: 'agents you give part of a task to',
    lines: () => [
      'member gives a task to an agent with a session of its own: your tools without todo, seed and member, the same mode, budget and stop. Several work at once; one can have another model, this conversation, or a folder of its own. Its last answer comes to you, or a question for you; by its name (to) you answer it, have its work changed or give it more, and one at work hears that before its next step.',
      'member.list says how each stands, where recall reads what it did, for how long it worked and what it used (new tokens, and apart from them those read again from the cache); member.stop stops one.',
      '「成员 / Members」 (/agents) shows the person each one\'s work as it goes, where they can add words for it. Closing or stopping the session stops them.',
    ],
  },
  {
    name: 'browser',
    says: 'a real browser: opening, reading, clicking, filling, pictures, the person taking over',
    lines: () => [
      'It is the Chrome, Edge, Chromium or Brave on this computer, with a profile of sccode\'s own: sign-ins stay there, apart from the person\'s own browser. Without one of them there is none.',
      'Pages: browser.open, browser.pages, browser.show, browser.close, browser.back, browser.forward, browser.reload. Reading: browser.snapshot, browser.screenshot, browser.size (as on a phone), browser.errors, browser.eval. Acting: browser.click, browser.type, browser.press, browser.hover, browser.scroll, browser.drag, browser.choose, browser.upload, browser.dialog, browser.wait, browser.save.',
      '「浏览器 / Browser」 above the session shows the pages as you work in them. The person takes over by clicking in one, or with 「接手 / Take over」, to sign in for instance, and gives them back; what you ask meanwhile waits. They can lay a page out at phone size (「手机尺寸 / Phone size」, beside the address), point at an element, which goes into their message, and clear what a site keeps.',
    ],
  },
  {
    name: 'terminal',
    says: 'terminals, yours and the person\'s',
    lines: () => [
      'terminal.open, terminal.type, terminal.press, terminal.read, terminal.wait, terminal.show, terminal.close, terminal.list: for a program that asks, a full-screen one, a server to watch. Yours end with the session.',
      '「终端 / Terminal」 above the session has yours and the person\'s in one row. Theirs you can read, not type into. Yours they take over by typing in them, until they give them back.',
    ],
  },
  {
    name: 'servers',
    says: 'the person\'s servers over ssh: how each does, being told, checks, commands there from a session',
    lines: () => [
      'SSH in the left column (/servers) opens 「服务器 / Servers」: the person adds one there with 「添加服务器 / Add a server」, from the hosts in this computer\'s ssh settings or as user@address. You add one too, in the session: server.add, which takes their yes, joins the session to it, and has what ssh asks for asked of them at the input; server.list says how each stands. It connects with the system\'s own ssh and the keys it uses. Nothing is installed on the server and no root is needed: how it does is read with ordinary commands. A password is kept in memory only. Servers of Linux, macOS and Windows are watched; one of another system, or whose account may not read these, takes commands all the same.',
      `While sccode runs it reads each every ${String(FAR_MS / 1000)} seconds, every ${String(NEAR_MS / 1000)} while the person looks: processor, memory, disk, network, services and containers, with the last 24 hours of the first three. All of them stand at the top of 「工作台 / Workbench」 beside this computer, each with the IP address it is reached at; a press opens the server\'s page.`,
      `The person is told when processor or memory stays over its threshold for ${String(LASTS_MS.cpu / 60_000)} minutes, a disk goes over its own, a service fails or the server cannot be reached for ${String(AWAY_MS / 60_000)} minutes; the same again within an hour only once it has lasted 5 minutes. Processor and memory are back to normal once they have been under their threshold for ${String(LASTS_MS.cpu / 60_000)} minutes, a disk at once. The thresholds are set on its page. With 「通知并检查 / Notify and check」 there sccode also begins a session by itself that looks for the cause, by reading only, at most ${String(CHECKS_A_DAY)} times a day; 「每天巡检 / Daily check」 does so once a day. Both are off until turned on. While sccode does not run, nothing is watched.`,
      'A session uses a server of theirs only once it is joined to it: the person names it with @, begins the session on its page, says yes to server.add, or to the first command that goes there, which is asked in every mode. The input then shows its name, and 「断开 / Disconnect」 there ends it. The project remembers it: its later sessions are not joined by that, but have 「接入 / Connect」 at the input and are told which servers the project works with. The server\'s page lists its projects; the person adds and removes them there.',
      'Joined, you run commands there with ssh and its name in the shell, as in `ssh web-1 uptime`; the connection that is there is used, so nothing has to be signed in to again. What only looks is not asked about; what changes something there is, by the mode. /undo does not bring back what was changed on a server.',
      'A project may lie on a server of Linux or macOS: 「服务器上的文件夹 / Folder on a server」 stands beside every 「打开文件夹 / Open folder」. Files, commands, terminals, changes and git are there, the session, its record and Python here (project.get and project.put, from code, carry a file between the two); localhost in the session\'s browser is that server. 「转发端口 / Forward a port」 on a server\'s page opens a port of it on this computer, one typed or one of those its programs listen at.',
    ],
  },
  {
    name: 'skills',
    says: 'skills, and outside services (MCP)',
    lines: () => [
      'A skill is a folder with a SKILL.md that says how something is done. They come from sccode\'s home (where you can write some), the project, and .agents/skills and .claude/skills in the person\'s folder. / and its name in the input asks for one. One in sccode\'s home whose front matter has project: and a folder is told and used in that project alone, also after the folder was moved.',
      '「技能和 MCP 服务 / Skills and MCP servers」 (/skills): the person installs one from a folder or a link, turns each on or off, and removes it; one turned off is no longer told to you.',
      'skill.list has every skill, those turned off or set aside too, with why; with a name, each version of one in sccode\'s home. skill.restore puts a version back, or one that was removed.',
      'Outside services (/mcp) are the person\'s, in every project, and those the project\'s .mcp.json names, once they said yes to them. Their tools are mcp.<service>.<tool> in the library, and one starts when it is first called.',
      'service.list, service.add, service.change, service.test and service.remove do what the person can do in that window: how each service stands and why, what its program printed last, connecting, changing, testing and removing one. What is changed is in force at once, in open sessions too. The person signs in to one, and puts in keys, in the window; you see the names of keys, not the keys.',
      `What does not work has 「让 sccode 处理 / Let sccode fix it」 on its page there, a service as well as a skill: you look into it in a session of its own, in 「${MODE_NAMES.ask}」, and the steps and your last words are shown on that page.`,
      `Presets, connected with one press or by service.add: ${PRESETS.map((one) => `${one.title} (${one.part.name} by ${one.by})`).join(', ')}. service.list with a preset's name says what it needs and what is on this computer.`,
    ],
  },
  {
    name: 'models',
    says: 'models, thinking, what stands in when one fails, tokens and limits',
    lines: () => [
      'The person connects models in 「设置 / Settings」 (/providers). You cannot read or use the keys. /model and /think choose for a session, from the next request on.',
      '「默认模型 / Default model」 is for new sessions; 「辅助模型 / Helper model」 for names, notes, drafts and other work of sccode\'s own; 「备用模型 / Fallback model」 goes on with a turn when the session\'s own keeps failing.',
      'Each model has a cache of its own: after a change of model the conversation so far is read again once. How much was not read from the cache, and why, is under 「未命中 / Not cached」 in /context.',
      '「上下文和用量上限 / Context and usage limit」 (/context): how full the context is and of what, and a limit of tokens for the session, members included, at which it stops. 「用量 / Usage」 (/usage): tokens by day, model, project and session. sccode knows no prices; of some services the window for usage shows what is left in the account (「余额 / Balance」).',
    ],
  },
  {
    name: 'settings',
    says: 'the settings, updates, import and export, where everything is kept',
    lines: ({ home }) => [
      '「设置 / Settings」 (/settings) is the person\'s alone. 「通用 / General」: the window\'s language, the key that sends and all others (/shortcuts), notifications when something waits or a turn ends, an icon by the clock with a small window, running on with the window closed, at login, keeping awake.',
      '「外观 / Appearance」: 「主题 / Theme」 (/theme: light, dark, as the system, or 「壁纸 / Wallpaper」, which alone opens what follows about the wallpaper), 「强调色 / Accent color」, wallpaper (how it lies, the shade over it, a shadow for the words on it; the words are light or dark as the picture asks), sizes of the window, the conversation and code, spacing, 「减少动态效果 / Reduce motion」, 「Agent 操作画面 / Agent at work, in view」 (a small window over the conversation that shows the page or the terminal you work in, can be dragged; on or off), the system\'s title bar (Linux).',
      '「模型 / Models」 connects models and has those for each use, and thinking for new sessions. 「权限 / Permissions」: the mode of new sessions, 「规则 / Rules」. 「记忆 / Memory」: what sccode keeps, looks up and changes by itself.',
      '「数据 / Data」: 「从其他应用导入 / Import from other apps」 (sessions, model connections, MCP servers, skills and schedules of other agents on this computer), 「导出全部数据 / Export all data」, the room it takes.',
      '「关于 / About」: the version and updates, 「本机环境 / This computer」 (/doctor), whether the sandbox, Git, Python and a browser are there, and facts to send with a report. A new version is fetched by itself unless that is off, previews only for who asks for them; then 「更新 / Update」 stands over the settings at the left: now, not for a day, or no more such reminders (「更新提醒 / Update reminders」 turns them on again).',
      `Sessions, notes, skills and settings are files on this computer, in ${home.root}. What leaves it goes to the model services the person connected and to the pages and services used in a task; sccode also asks for its updates and the public list of models.`,
      '/help lists the commands of the input.',
    ],
  },
];

const HEAD = 'A name in 「」 is the window\'s, in Chinese / English: the person sees one of the two.';

const everything = (): string =>
  [
    'sccode is an app for this computer: an agent, you, that works in the person\'s projects with models they connect. By topic (`sccode call about \'{"topic":"memory"}\'` has all of one):',
    ...TOPICS.map((topic) => `- ${topic.name}: ${topic.says}`),
    `${HEAD} At its side: 「工作台 / Workbench」, 「会话 / Sessions」, 「任务 / Tasks」, 「记忆 / Memory」, 「技能 / Skills」, 「模型 / Models」 (that part of the settings), 「设置 / Settings」. Above a session: 「改动 / Changes」, 「回退 / Rewind」, 「成员 / Members」, 「浏览器 / Browser」, 「终端 / Terminal」, 「文件 / Files」. In the input: / lists the commands.`,
  ].join('\n');

export function aboutHand(setup: AboutSetup): Hand {
  return {
    name: 'about',
    description: 'What sccode can do and does by itself, and where in the window, for when the person asks. Without a topic: all there is, a line each.',
    parameters: {
      type: 'object',
      properties: { topic: { type: 'string', enum: TOPICS.map((topic) => topic.name), description: 'One of them, whole.' } },
      additionalProperties: false,
    },
    concurrent: true,
    async run(raw) {
      const { topic } = raw as { topic?: unknown };
      if (topic === undefined) return { ok: true, text: everything() };
      const found = TOPICS.find((one) => one.name === topic);
      if (found === undefined) return { ok: false, text: `There is no topic ${JSON.stringify(topic)}. There are: ${TOPICS.map((one) => one.name).join(', ')}.` };
      return { ok: true, text: [`${found.name}: ${found.says}. ${HEAD}`, ...found.lines(setup).map((line) => `- ${line}`)].join('\n') };
    },
  };
}
