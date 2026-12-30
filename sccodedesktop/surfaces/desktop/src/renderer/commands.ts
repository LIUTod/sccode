/**
 * What the input's commands do (`slash.ts` says what there is and what is typed). A command does what a button of the
 * window does, or puts the person's own sentence to the agent; what only the input can do (a mark in it, the goal's
 * form) it is asked for through `Input`.
 */

import { transcript } from '@sccode/session/transcript';

import { projectOf } from './belongs.ts';
import { asides, goesRight } from './asides.ts';
import { bridge } from './bridge.ts';
import { showPart } from './extending.ts';
import { openFind } from './findbar.tsx';
import { addFolder } from './folders.tsx';
import { t } from './i18n.ts';
import { copyAndSay } from './copied.ts';
import { LEVEL_NAMES, levelsFor } from './levels.ts';
import { toggleSmallWindow } from './panels.tsx';
import { getPrefs, setTheme, type Theme } from './prefs.ts';
import { exportOne } from './sessionacts.ts';
import { openSettings } from './settings/nav.ts';
import { chipWords, type Chip, type Fn, type Lists } from './slash.ts';
import { aboutModel, titleIn } from './settings/whose.ts';
import { actions, getState, modelIn, projectIn, type Mode, type SessionState, type Tool } from './store.ts';

export interface Input {
  /** The session it writes to. */
  readonly session: string;
  /** A mark at the head of the input; the words typed after it are the command's. */
  mark(chip: Chip): void;
  /** A goal begun in the input, or the one there is changed, with these words. */
  goal(words: string): void;
  /** Sends words as the person's. */
  send(text: string): void;
  /** A command of the person's own: run, or (without one yet) begun in the input. */
  run(command: string): void;
  /** Every command, listed. */
  list(): void;
}

/** Commands that only open one of the small windows. */
const WINDOWS: Readonly<Record<string, Tool>> = { undo: 'turns', context: 'budget', changes: 'changes', files: 'files', members: 'members', usage: 'usage', memory: 'memory', skills: 'skills', mcp: 'skills', tasks: 'tasks', servers: 'servers' };

/** Opens one, or leaves it open: a command never closes what it names. */
function openWindow(tool: Tool): void {
  const { active, panels, docks } = getState();
  if (panels[active]?.tool === tool || docks[active]?.open === tool) return;
  toggleSmallWindow(tool);
}

/** The last answer with words in it, as its Markdown. */
export function lastAnswer(session: SessionState | undefined): string | undefined {
  const words = transcript(session?.lines ?? []).turns.flatMap((turn) => turn.items.flatMap((item) => (item.kind === 'words' && item.who === 'agent' ? [item.parts.flatMap((part) => (part.type === 'text' ? [part.text] : [])).join('\n')] : [])));
  return words.findLast((text) => text.trim() !== '');
}

async function startOver(id: string): Promise<void> {
  const running = getState().sessions[id]?.running === true;
  if ((await actions.startOver(id)) === undefined) return;
  actions.done(running ? t('已开始新会话。原会话仍在运行，可在「会话」中打开') : t('已开始新会话。原会话可在「会话」中打开'));
}

/** Whether a row is about the session in front, or writes in its input: from the workbench it is done in a new session. */
export const forSession = ({ id, group, of }: Fn): boolean => group !== 'look' && !['new', 'resume', 'theme'].includes(of?.id ?? id);

/** Does what a row stands for, with the words typed after it. */
export function runCommand(item: Fn, words: string, input: Input): void {
  const { sessions } = getState();
  const { session: active } = input;
  const id = item.of?.id ?? item.id;
  const value = item.of?.value;
  const tool = WINDOWS[id];
  // One window for both, at the part that was named.
  if (tool === 'skills') showPart(id === 'mcp' ? 'services' : 'skills');
  if (tool !== undefined) return openWindow(tool);
  if (item.group === 'skills') {
    const chip: Chip = { kind: 'skill', name: item.name };
    return words === '' ? input.mark(chip) : input.send(chipWords(chip, words));
  }
  switch (id) {
    case 'goal':
      return value === undefined ? input.goal(words) : void actions.goalState(value === 'pause' ? 'paused' : value === 'resume' ? 'active' : 'ended', active);
    case 'aside':
      // At the right it has a field of its own, and the input stays the conversation's.
      if (goesRight(active)) return void (words === '' ? asides.show(active, true) : asides.ask(active, words));
      // The mark stays: what is written next follows the question, until it is taken away or the card closed.
      input.mark({ kind: 'aside', name: '' });
      if (words !== '') return void asides.ask(active, words);
      return void asides.show(active);
    case 'remember':
    case 'schedule':
      return words === '' ? input.mark({ kind: id, name: '' }) : input.send(chipWords({ kind: id, name: '' }, words));
    case 'settings':
      return openSettings();
    case 'models':
    case 'computer':
      return openSettings(id);
    case 'keys':
      return openSettings('keys');
    case 'run':
      return input.run(words);
    case 'find':
      return openFind(active, words);
    case 'compact':
      return void actions.compact(words, active);
    case 'fork':
      return void actions.fork();
    case 'new':
      return void actions.newSession(projectIn(getState(), active));
    case 'folder':
      return void addFolder(active);
    case 'clear':
      return void startOver(active);
    case 'resume':
      return value === undefined ? openWindow('sessions') : void actions.open(value);
    case 'copy': {
      const answer = lastAnswer(sessions[active]);
      return answer === undefined ? actions.say(t('暂无回复')) : void copyAndSay(answer, t('已复制上一条回复'));
    }
    case 'export':
      return void exportOne(active, getState().summaries.find((one) => one.id === active)?.title ?? '');
    case 'stop':
      return void actions.stop(active);
    case 'init':
      return input.send(t('在项目中编写 AGENTS.md，内容包括项目用途、目录结构、构建和测试方法、代码约定。先阅读代码；已有该文件时，核对并更新。'));
    case 'model':
    case 'thinking':
      return value === undefined ? actions.setPop('model') : void actions.choose(id, value);
    case 'mode':
      return value === undefined ? actions.setPop('mode') : void actions.choose('mode', value as Mode);
    case 'theme':
      return value === undefined ? openSettings('look', 'theme') : setTheme(value as Theme);
    case 'help':
      return input.list();
  }
}

/** What the commands' words are chosen from now, for a session. */
export function listsNow(active: string, names: { readonly modes: readonly { readonly value: Mode; readonly name: string }[]; readonly goal: boolean }): Lists {
  const { settings, summaries, tabs, sessions } = getState();
  const { name: model } = modelIn(getState(), active);
  // This project's first, then the others', each the latest first.
  const project = projectIn(getState(), active);
  const others = summaries.filter((one) => one.id !== active).sort((a, b) => Number(projectOf(b) === project) - Number(projectOf(a) === project) || (a.updated < b.updated ? 1 : -1));
  return {
    ...(names.goal ? { goal: [{ value: 'pause', name: t('暂停') }, { value: 'resume', name: t('继续') }, { value: 'end', name: t('结束'), also: ['stop', 'clear'] }] } : {}),
    models: Object.entries(settings?.models ?? {}).map(([name, entry]) => ({ value: name, name: titleIn(name, entry, settings?.models), hint: aboutModel(name, entry, settings?.default).join(' · '), also: [name, entry.model] })),
    thinking: levelsFor(settings?.models[model], undefined).offered.map((value) => ({ value, name: t(LEVEL_NAMES[value]), also: [value] })),
    modes: names.modes.map(({ value, name }) => ({ value, name: t(name), also: value === 'careful' ? ['default'] : value === 'ask' ? ['auto'] : ['full', 'yolo'] })),
    themes: [
      { value: 'light', name: t('浅色') },
      { value: 'dark', name: t('深色') },
      { value: 'system', name: t('跟随系统'), also: ['auto'] },
      { value: 'wall', name: t('壁纸'), also: ['wallpaper'] },
    ].map((one) => (one.value === getPrefs().theme ? { ...one, hint: t('当前') } : one)),
    sessions: others.map((one) => ({ value: one.id, name: one.title === '' ? t('会话') : one.title, hint: tabs.includes(one.id) ? t('已打开') : '' })),
  };
}

/** ⌘F here, Ctrl+F elsewhere. */
export const isFind = (event: KeyboardEvent): boolean => (bridge.platform === 'darwin' ? event.metaKey && !event.ctrlKey : event.ctrlKey) && !event.shiftKey && !event.altKey && event.key.toLowerCase() === 'f';
