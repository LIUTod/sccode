/**
 * The skills with all that is known of them: whose each is, whether it is in use and why not, the versions there were
 * of the home's own, and putting one back. The window (`requests/extend.ts`) and the agent (`skillhands.ts`) both read
 * them here.
 */

import { join, relative, sep } from 'node:path';

import { skillKey, type History, type Home, type SkillSource, type Version } from '@sccode/home/store';

import { turnIn } from './aside.ts';
import { skillsView, turnWords, type AsideView, type SkillTrialView, type Words } from './grown.ts';
import { foldersTo, pathsOf } from './prompt.ts';
import { findSkills, type FoundSkill, type SkillPlace } from './skills.ts';

/** A skill as the window shows it. */
export interface SkillView {
  readonly name: string;
  readonly description: string;
  /** Its SKILL.md: what it is asked about by. */
  readonly path: string;
  readonly folder: string;
  readonly place: SkillPlace;
  /** Its folder, shortened: from the home, from the project, or from the person's folder (`~/…`). */
  readonly where: string;
  readonly problem?: string;
  /** Used only when the person names it. */
  readonly named?: true;
  /** One of the home's for a single project: its folder; `elsewhere`: that is another one than this, where it is not used. */
  readonly project?: string;
  readonly elsewhere?: true;
  readonly off?: string;
  /** What a session that learns wrote once a page was asked for: not used before the person's yes (`learner.ts`). */
  readonly held?: true;
  /** Set aside since then, having done harm; put back with `skill-back`. */
  readonly aside?: string;
  /** Why it was set aside, or is back as it was before. */
  readonly harm?: AsideView;
  /** The agent wrote what it is now: what it is judged by so far. */
  readonly trial?: SkillTrialView;
  /** Of the home's: the version in the history it is now. */
  readonly version?: string;
  /** Where the one is that is used instead, having the same name. */
  readonly coveredBy?: string;
  /** Who added one of the home's, when its history says so, and when. */
  readonly by?: VersionBy;
  readonly added?: string;
  readonly from?: SkillSource;
}

/** Whose a change to a skill was; `app`: it did harm, and the program put it back as it was. */
export type VersionBy = 'agent' | 'person' | 'import' | 'installed' | 'app';
/** One of the home's skills as it was, kept in the history. */
export interface SkillVersionView {
  readonly id: string;
  readonly at: string;
  readonly by?: VersionBy;
  /** The person's words that began the turn it was written in. */
  readonly words?: Words;
  /** It is what the skill is now. */
  readonly now?: true;
  /** Counted from the first: it stays the same one when more come. */
  readonly number?: number;
}
/** A skill that was removed, and the version to put back. */
export interface SkillGone extends SkillVersionView {
  readonly skill: string;
}

/** The words what a learning session wrote from pages is put by with, until the person says yes: its folder is as it was before. */
export const waitsForYes = (skill: string): string => `the skill ${skill} waits for the person's yes`;
/** Who made a change to a skill, from the words it was kept with (`home/store/history.ts`). */
function madeBy(message: string): VersionBy | undefined {
  if (message.startsWith('the person installed the skill ')) return 'installed';
  if (message.startsWith('brought in from ')) return 'import';
  if (turnIn(message) !== undefined) return 'agent';
  if (message.startsWith('the skill ')) return 'app';
  return message.startsWith('changes found ') || message.startsWith('the person ') ? 'person' : undefined;
}

/** The most versions of a skill, and removed skills, that are listed. */
const LISTED = 20;
/** A skill's versions since it was last removed; what one turn wrote is one, its last, and what it was before the turn put another back. */
function standing(versions: readonly Version[]): Version[] {
  const gone = versions.findIndex((version) => version.gone);
  return versions.slice(0, gone < 0 ? undefined : gone).filter((version, at, all) => {
    const after = at === 0 ? undefined : all[at - 1]!;
    const [its, next] = [turnIn(version.message), after === undefined ? undefined : turnIn(after.message)];
    return its === undefined || its.session !== next?.session || its.turn !== next.turn || (after?.brings !== undefined && version.brings === undefined);
  });
}

/** The version a skill came with; of one brought back after it was removed, the one it had come with before that. */
function cameWith(versions: readonly Version[]): Version | undefined {
  const first = standing(versions).at(-1);
  // What a removal that was taken back had removed is the version before it.
  const from = first?.brings !== undefined ? versions.findIndex(({ id }) => id === first.brings) : first?.takesBack !== undefined ? versions.findIndex(({ id }) => id === first.takesBack) + 1 : -1;
  return from <= 0 ? first : cameWith(versions.slice(from));
}

/** Every skill there is, those of the home that were removed, and whether changes are kept. */
export interface SkillsListed {
  readonly skillList: readonly SkillView[];
  readonly gone: readonly SkillGone[];
  readonly kept: boolean;
  readonly problem?: string;
  readonly confined: boolean;
}

export interface SkillBook {
  list(project: string | undefined): Promise<SkillsListed>;
  /** A skill by its SKILL.md: only one that is listed, never a way to any other file. */
  known(path: string, project: string | undefined): FoundSkill;
  /** The versions of one of the home's, the last first; none of any other. */
  versions(skill: Pick<FoundSkill, 'folder' | 'place'>): Promise<SkillVersionView[]>;
  /** What the home calls it: its folder there. */
  keyOf(skill: Pick<FoundSkill, 'folder'>): string;
  fileOf(key: string): string;
  /** Puts a version in place of what it is now, kept as `message` says. */
  back(key: string, version: string, message: string): Promise<void>;
}

export interface SkillBookSetup {
  readonly home: Home;
  readonly history: History;
  /** The person's own folder, for the skills they share between agents. */
  readonly user?: string;
  /** Commands, a skill's scripts too, are shut in. */
  readonly confined: boolean;
}

export function openSkillBook({ home, history, user, confined }: SkillBookSetup): SkillBook {
  const found = (project: string | undefined): FoundSkill[] => findSkills({ home, folders: project === undefined ? [] : foldersTo(project), ...(project === undefined ? {} : { project: pathsOf(home, project) }), user });
  /** A skill by its SKILL.md: only one that is listed, never a way to any other file. */
  const known = (path: string, project: string | undefined): FoundSkill => {
    const one = found(project).find((skill) => skill.path === path);
    if (one === undefined) throw new Error(`${path} is not a skill listed here`);
    return one;
  };
  const shortened = (one: { readonly folder: string; readonly place: SkillPlace }, project: string | undefined): string => {
    const from = one.place === 'home' ? home.root : one.place === 'shared' ? user! : (foldersTo(project!)[0] ?? project!);
    return `${one.place === 'shared' ? '~/' : ''}${relative(from, one.folder).split(sep).join('/')}/`;
  };

  const versionView = ({ id, at, message }: Version): SkillVersionView => {
    const [by, turn] = [madeBy(message), turnIn(message)];
    const words = turn === undefined ? undefined : turnWords(home, turn.session, turn.turn)[0];
    return { id, at, ...(by === undefined ? {} : { by }), ...(words === undefined ? {} : { words }) };
  };

  const list = async (project: string | undefined): Promise<SkillsListed> => {
    const skills = found(project);
    const versions = await history.versions();
    const { aside, skills: trials } = await skillsView(home, history);
    const byPath = new Map(skills.map((one) => [one.path, one]));
    const problem = history.why();
    return {
      kept: problem === undefined,
      ...(problem === undefined ? {} : { problem }),
      confined,
      gone: [...versions].flatMap(([folder, all]) => (all[0]?.gone === true && madeBy(all[0].message) !== 'app' && all[1] !== undefined && all[1].gone !== true ? [{ ...versionView(all[0]), skill: folder.slice('skills/'.length), id: all[1].id }] : [])).sort((a, b) => b.at.localeCompare(a.at)).slice(0, LISTED),
      skillList: skills.map((one): SkillView => {
        const own = one.place === 'home' ? skillKey(home, one.folder) : undefined;
        const all = versions.get(own ?? '') ?? [];
        const now = standing(all)[0];
        const first = cameWith(all);
        const by = one.from !== undefined ? 'installed' : first === undefined ? undefined : madeBy(first.message);
        const harm = aside.find(({ skill }) => `skills/${skill}` === own);
        const trial = trials.find(({ skill }) => `skills/${skill}` === own);
        const added = one.at ?? first?.at;
        const over = one.coveredBy === undefined ? undefined : byPath.get(one.coveredBy);
        return {
          name: one.name,
          description: one.description,
          path: one.path,
          folder: one.folder,
          place: one.place,
          where: shortened(one, project),
          ...(one.problem === undefined ? {} : { problem: one.problem }),
          ...(one.named === undefined ? {} : { named: one.named }),
          ...(one.project === undefined ? {} : { project: one.project }),
          ...(one.elsewhere === undefined ? {} : { elsewhere: one.elsewhere }),
          ...(one.off === undefined ? {} : { off: one.off }),
          ...(one.held === undefined ? {} : { held: one.held }),
          ...(one.aside === undefined ? {} : { aside: one.aside }),
          ...(harm === undefined ? {} : { harm }),
          ...(trial === undefined ? {} : { trial }),
          ...(now === undefined ? {} : { version: now.id }),
          ...(over === undefined ? {} : { coveredBy: shortened(over, project) }),
          ...(by === undefined ? {} : { by }),
          ...(added === undefined ? {} : { added }),
          ...(one.from === undefined ? {} : { from: one.from }),
        };
      }),
    };
  };

  return {
    list,
    known,
    async versions(skill) {
      const versions = skill.place === 'home' ? standing((await history.versions()).get(skillKey(home, skill.folder)) ?? []) : [];
      const now = versions[0];
      return versions.slice(0, LISTED).map((version, at) => ({ ...versionView(version), number: versions.length - at, ...(version === now || version.id === now?.brings ? { now: true as const } : {}) }));
    },
    keyOf: (skill) => skillKey(home, skill.folder).slice('skills/'.length),
    fileOf: (key) => join(home.skills, key, 'SKILL.md'),
    async back(key, version, message) {
      const brought = await history.bring(`skills/${key}`, version, message);
      if ('error' in brought) throw new Error(brought.error);
    },
  };
}
