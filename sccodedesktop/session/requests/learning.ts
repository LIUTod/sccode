/**
 * What grew here, as one tree, and how it is learnt: the notes, the standing instructions, the skills and the schedules
 * that came of working together, each with where it came from, how it was proved and how often it was used; and the
 * learning sccode does by itself, which the person switches on and off, sees and stops.
 */

import { readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';

import { changeSettings, growthFile, keepGrowth, localZone } from '@sccode/home/store';
import type { RedoneTask, RunCount } from '@sccode/ruler/redo';

import { putBackVersion } from '../aside.ts';
import { LEAST_TOKENS, openLearner } from '../learner.ts';
import { skillFolders } from '../skills.ts';
import { branchesOf, limbsIn, openFound, treeView, type Branch, type TreeSetup } from '../tree.ts';
import type { HostArea, HostParts } from './kit.ts';

export type { RedoneTask, RunCount };

/** `on`: in use. `trying`: in use, and not proved yet. `cut`: not in use; it can be put back. */
export type LimbState = 'on' | 'trying' | 'cut';
export type LimbKind = 'note' | 'rule' | 'skill' | 'schedule';

export interface LimbView {
  /** The same as long as it is there, whatever its words become. */
  readonly id: string;
  readonly kind: LimbKind;
  readonly name: string;
  readonly state: LimbState;
  /** When it began, and when it last changed. */
  readonly at: string;
  readonly changed: string;
  readonly by: 'agent' | 'person' | 'app';
  /** The project it is for, its folder; without one it is for all of them. */
  readonly project?: string;
  /** The person's turns it was used in, and the last; undefined for what is not counted (a note, a rule). */
  readonly uses?: { readonly count: number; readonly last?: string };
  /**
   * How it did, in short (`LimbProof` has the rest). `redone`: the steps of the tasks it is about, done again without it
   * and with it, the middle run of each, together. `work`: the turns that used it, and those that went badly.
   */
  readonly went?: { readonly how: 'redone'; readonly came: 'better' | 'same' | 'worse'; readonly before: number; readonly after: number } | { readonly how: 'work'; readonly turns: number; readonly bad: number };
}

/** Where a branch came from: words said in a session, or a page. */
export interface LimbSource {
  readonly words: string;
  readonly at?: string;
  readonly session?: string;
  readonly title?: string;
  readonly turn?: number;
  readonly url?: string;
}

export type LimbProof =
  | { readonly how: 'redone'; readonly at: string; readonly tasks: readonly RedoneTask[]; readonly came: 'better' | 'same' | 'worse' }
  /** What cannot be done again (it sends, it deploys) shows in the work itself: the turns that used it, and those that went badly. */
  | { readonly how: 'work'; readonly turns: number; readonly bad: number };

/**
 * Why a branch is not in use. `redone`: earlier tasks done again with it went worse. `worse`: of `turns` turns that used
 * it, `bad` were undone, stopped or corrected. `broke`: its scripts did not work in `turns` turns in a row. `trial`: the
 * change of the standing instructions that put it in was taken back, of `turns` turns `bad` having gone badly.
 * `unreadable`: its SKILL.md cannot be used. `replaced`: another line stands for it. `removed`: it was deleted. `said`:
 * the agent took it out, for a reason of its own. Without one, someone turned it off.
 */
export type CutWhy = 'redone' | 'worse' | 'broke' | 'trial' | 'unreadable' | 'replaced' | 'removed' | 'said';
export interface LimbCut {
  readonly by: 'person' | 'ruler' | 'agent';
  readonly at: string;
  readonly code?: CutWhy;
  readonly turns?: number;
  readonly bad?: number;
  /** What there is to it beside that, as it was written or printed: the agent's reason, the line that stands for it, the script's last error, what is wrong with the file. */
  readonly why?: string;
}

export interface LimbDetail {
  readonly id: string;
  readonly from: readonly LimbSource[];
  readonly proof?: LimbProof;
  /** For one that is cut: by whom, when, and why. */
  readonly cut?: LimbCut;
  /** The file it stands in, to be opened; a skill's is its SKILL.md. */
  readonly path?: string;
}

/** A way found outside and tried in a copy: used once the person says yes. */
export interface FoundView {
  readonly id: string;
  readonly name: string;
  readonly why: string;
  readonly at: string;
  readonly project?: string;
  /** The pages it is from. */
  readonly from: readonly { readonly title: string; readonly url: string }[];
  readonly proof?: LimbProof;
  /** The session it was found in. */
  readonly session: string;
}

/** Something that keeps going wrong, or is asked for again and again: what the next learning looks at. */
export interface WatchView {
  readonly id: string;
  readonly words: string;
  readonly why: 'failed' | 'corrected' | 'undone' | 'stopped' | 'repeated';
  readonly times: number;
  readonly sessions: readonly string[];
  readonly project?: string;
}

export interface LearntView {
  readonly at: string;
  readonly session: string;
  readonly tokens: number;
  /** What came of it: the branches it made or changed, by their names; and how many it tried and let go. */
  readonly made: readonly { readonly id?: string; readonly name: string }[];
  readonly dropped: number;
  /** When it could look on the web: the pages it read. */
  readonly pages?: number;
  readonly ended: 'finished' | 'stopped' | 'budget' | 'failed';
}

export interface LearningView {
  /** Learns by itself; on without a choice. */
  readonly on: boolean;
  /** May look for ways on the web; off without a choice. */
  readonly web: boolean;
  /** Tokens it may spend in a day of the person's, and what it spent today; `least`: with fewer than so many left, none is begun. */
  readonly cap: number;
  readonly spent: number;
  readonly least: number;
  readonly watch: readonly WatchView[];
  /** The latest first. */
  readonly runs: readonly LearntView[];
  /** The session it learns in now. */
  readonly running?: string;
  /**
   * Why it does not begin by itself now. `busy`: a session is at work, or has a question open; `recent`: sccode was in
   * use a moment ago; `failed`: the one of today did not come to its end; `power`: whether the computer is plugged in
   * cannot be told here.
   */
  readonly waits?: 'battery' | 'power' | 'busy' | 'recent' | 'nothing' | 'spent' | 'failed' | 'model';
}

export type Requests =
  | { readonly kind: 'tree' }
  | { readonly kind: 'limb'; readonly limb: string }
  /** The person cuts a branch, or puts one back. */
  | { readonly kind: 'limb-cut'; readonly limb: string }
  | { readonly kind: 'limb-back'; readonly limb: string }
  | { readonly kind: 'learning' }
  | { readonly kind: 'learning-set'; readonly on?: boolean; readonly web?: boolean; readonly cap?: number }
  /** Learns now, the person asking for it; its session is in the answer's `running`. */
  | { readonly kind: 'learn-now' }
  | { readonly kind: 'learn-stop' }
  /** This is not to be looked at any more. */
  | { readonly kind: 'watch-drop'; readonly watch: string }
  | { readonly kind: 'found-answer'; readonly found: string; readonly yes: boolean }
  /** What the last turn of a session used of the skills that grew here, and what it made. */
  | { readonly kind: 'limbs-of'; readonly session: string };

export type Answers =
  /** `began`: the day the first of it was kept. `became`: after a yes to a way found, the branch it is now. */
  | { readonly tree: { readonly limbs: readonly LimbView[]; readonly found: readonly FoundView[]; readonly began?: string }; readonly became?: string }
  | { readonly limb: LimbDetail }
  | { readonly learning: LearningView }
  | { readonly limbs: { readonly turn: number; readonly used: readonly LimbView[]; readonly made: readonly LimbView[] } };

export type Notices =
  /** A branch came, changed or went; learning began, ended or was switched. Ask again. */
  { readonly notice: 'learning' };

/** What of the host it goes by. */
export type LearningParts = Pick<HostParts, 'home' | 'history' | 'confinement' | 'book' | 'now' | 'tell' | 'summary' | 'sessions' | 'model' | 'learn'> & { readonly setup: Pick<HostParts['setup'], 'timeZone' | 'onMains'> };

export function learning(parts: LearningParts): HostArea<Requests, Answers> {
  const { home, history, now } = parts;
  const titles = new Map<string, string | undefined>();
  const titleOf = (session: string): string | undefined => {
    if (!titles.has(session)) {
      try {
        titles.set(session, parts.summary(session).title);
      } catch {
        titles.set(session, undefined);
      }
    }
    return titles.get(session);
  };
  const tree: TreeSetup = { home, history, book: parts.book, now, zone: parts.setup.timeZone ?? localZone(), titleOf };
  const branches = (): Promise<Branch[]> => {
    titles.clear();
    return branchesOf(tree);
  };
  const learner = openLearner({
    home,
    history,
    now,
    zone: tree.zone,
    sessions: () => parts.sessions(),
    model: () => parts.model() !== undefined,
    branches,
    onMains: parts.setup.onMains ?? (async () => undefined),
    commands: parts.confinement.working && parts.confinement.offline === true,
    open: (its) => parts.learn(its),
    changed: () => parts.tell({ notice: 'learning' }),
  });
  const branch = async (limb: string): Promise<Branch> => {
    const found = (await branches()).find((one) => one.view.id === limb);
    if (found === undefined) throw new Error('that is not there any more');
    return found;
  };

  /** What the tree is read from, by when each file was last written: another mark, and it may be another tree. */
  const markOf = (): string => {
    const notes = (folder: string): string[] => {
      try {
        return readdirSync(folder).filter((name) => name.endsWith('.md')).map((name) => join(folder, name));
      } catch {
        return [];
      }
    };
    const files = [growthFile(home), join(home.root, 'redone.jsonl'), home.seed, ...notes(home.notes), ...notes(join(home.notes, 'projects')), join(home.root, 'schedules.json'), join(home.root, 'skill-settings'), home.skills, ...skillFolders(home.skills).map((folder) => join(folder, 'SKILL.md'))];
    return files.map((file) => ((stat) => (stat === undefined ? '-' : `${String(stat.size)} ${String(stat.mtimeMs)}`))(statSync(file, { throwIfNoEntry: false }))).join(',');
  };
  /** The tree as the last face that asked saw it: only then is it told that it changed. */
  let shown: string | undefined;
  const tellIfChanged = (): void => {
    if (shown === undefined) return;
    const mark = markOf();
    if (mark === shown) return;
    shown = mark;
    parts.tell({ notice: 'learning' });
  };

  return {
    kinds: ['tree', 'limb', 'limb-cut', 'limb-back', 'limbs-of', 'learning', 'learning-set', 'learn-now', 'learn-stop', 'watch-drop', 'found-answer'],

    async handle(request) {
      switch (request.kind) {
        case 'tree': {
          const all = await branches();
          shown = markOf();
          return { tree: treeView(home, all) };
        }
        case 'limb': {
          const one = await branch(request.limb);
          return { limb: { id: request.limb, ...one.more() } };
        }
        case 'limb-cut':
        case 'limb-back': {
          const { view, cut, back } = await branch(request.limb);
          const act = request.kind === 'limb-cut' ? cut : back;
          if (act === undefined) throw new Error(request.kind === 'limb-back' ? 'it cannot be put back here' : view.state === 'cut' ? 'it is not in use already' : 'it cannot be taken out here');
          await act();
          // What shows the notes, the seed, the skills or the schedules shows this too.
          parts.tell(view.kind === 'note' ? { notice: 'notes' } : view.kind === 'schedule' ? { notice: 'schedules-changed' } : { notice: 'growth' });
          const all = await branches();
          shown = markOf();
          parts.tell({ notice: 'learning' });
          return { tree: treeView(home, all) };
        }
        case 'limbs-of':
          return { limbs: limbsIn(home, await branches(), request.session) };
        case 'learning':
          return { learning: await learner.view() };
        case 'learning-set': {
          const { on, web, cap } = request;
          if (cap !== undefined && (!Number.isInteger(cap) || cap < LEAST_TOKENS)) throw new Error(`the tokens a day are a whole number of at least ${LEAST_TOKENS.toLocaleString('en-US')}: with fewer left none is begun`);
          changeSettings(home, { learning: { ...(on === undefined ? {} : { on }), ...(web === undefined ? {} : { web }), ...(cap === undefined ? {} : { cap }) } });
          learner.set();
          parts.tell({ notice: 'learning' });
          return { learning: await learner.view() };
        }
        case 'learn-now':
          await learner.begin();
          return { learning: await learner.view() };
        case 'learn-stop':
          learner.stop();
          return { learning: await learner.view() };
        case 'watch-drop':
          keepGrowth(home, { kind: 'watch-dropped', at: now().toISOString(), watch: request.watch });
          parts.tell({ notice: 'learning' });
          return { learning: await learner.view() };
        case 'found-answer': {
          const found = openFound(home).find((line) => line.id === request.found);
          if (found === undefined) throw new Error('that is not there any more');
          // With what else was put back with it; what its scripts wrote in other files since stays.
          if (request.yes) await putBackVersion(home, { ...history, bring: (folder, id, words) => history.bring(folder, id, words, found.data ?? []) }, found.skill, found.version, now);
          keepGrowth(home, { kind: 'found-answer', at: now().toISOString(), found: found.id, yes: request.yes });
          const all = await branches();
          shown = markOf();
          // What shows the skills shows this too.
          if (request.yes) parts.tell({ notice: 'growth' });
          parts.tell({ notice: 'learning' });
          const became = request.yes ? all.find((one) => one.view.id === `skill:${found.skill}`) : undefined;
          return { tree: treeView(home, all), ...(became === undefined ? {} : { became: became.view.id }) };
        }
      }
    },

    async beat(at) {
      tellIfChanged();
      await learner.beat(at);
    },

    heard(session, event) {
      learner.heard(session, event);
      if (event.kind === 'turn' && !event.running) tellIfChanged();
    },

    woke: () => learner.woke(),

    rests: (rests) => (rests ? learner.rest() : undefined),

    close: () => learner.close(),
  };
}
