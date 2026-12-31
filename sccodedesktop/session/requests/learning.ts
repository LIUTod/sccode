/**
 * What grew here, as one tree, and how it is learnt: the notes, the standing instructions, the skills and the schedules
 * that came of working together, each with where it came from, how it was proved and how often it was used; and the
 * learning sccode does by itself, which the person switches on and off, sees and stops.
 */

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

/** One way a task went, as the ruler counted it. */
export interface RunCount {
  readonly steps: number;
  readonly failed: number;
  readonly tokens: number;
  readonly ms: number;
  readonly tests: 'passed' | 'failed' | 'none';
}
/** An earlier task done again in a copy of its project, without the branch and with it. */
export interface RedoneTask {
  readonly words: string;
  readonly session: string;
  readonly turn: number;
  /** A task the branch is not about: it is to be no worse. */
  readonly other?: true;
  readonly without: readonly RunCount[];
  readonly with: readonly RunCount[];
  readonly came: 'better' | 'same' | 'worse';
}
export type LimbProof =
  | { readonly how: 'redone'; readonly at: string; readonly tasks: readonly RedoneTask[]; readonly came: 'better' | 'same' | 'worse' }
  /** What cannot be done again (it sends, it deploys) shows in the work itself: the turns that used it, and those that went badly. */
  | { readonly how: 'work'; readonly turns: number; readonly bad: number };

export interface LimbDetail {
  readonly id: string;
  readonly from: readonly LimbSource[];
  readonly proof?: LimbProof;
  /** For one that is cut: by whom, when, and why, in the program's words. */
  readonly cut?: { readonly by: 'person' | 'ruler' | 'agent'; readonly at: string; readonly why?: string };
  /** The file it stands in, to be opened. */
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
  readonly ended: 'finished' | 'stopped' | 'budget' | 'failed';
}

export interface LearningView {
  /** Learns by itself; on without a choice. */
  readonly on: boolean;
  /** May look for ways on the web; off without a choice. */
  readonly web: boolean;
  /** Tokens it may spend in a day of the person's, and what it spent today. */
  readonly cap: number;
  readonly spent: number;
  readonly watch: readonly WatchView[];
  /** The latest first. */
  readonly runs: readonly LearntView[];
  /** The session it learns in now. */
  readonly running?: string;
  /** Why it does not begin now, when it does not. */
  readonly waits?: 'battery' | 'busy' | 'nothing' | 'spent' | 'model';
}

export type Requests =
  | { readonly kind: 'tree' }
  | { readonly kind: 'limb'; readonly limb: string }
  /** The person cuts a branch, or puts one back. */
  | { readonly kind: 'limb-cut' | 'limb-back'; readonly limb: string }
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
  /** `began`: the day the first of it was kept. */
  | { readonly tree: { readonly limbs: readonly LimbView[]; readonly found: readonly FoundView[]; readonly began?: string } }
  | { readonly limb: LimbDetail }
  | { readonly learning: LearningView }
  | { readonly limbs: { readonly turn: number; readonly used: readonly LimbView[]; readonly made: readonly LimbView[] } };

export type Notices =
  /** A branch came, changed or went; learning began, ended or was switched. Ask again. */
  { readonly notice: 'learning' };
