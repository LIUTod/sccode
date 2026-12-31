/**
 * The skills there are: folders with a SKILL.md, in the home and where people keep them for every
 * agent. Those of the project, from its folder up to the repository's root; the home's; the person's shared folders.
 * Of two with one name the nearest is used: the project's says how things are done here; the home's before the shared
 * ones, because it is sccode's own (what this person and their agent made of it), and a changed copy of a shared skill,
 * which the agent cannot write, would otherwise never count. Only the home's are written; the rest are read.
 *
 * One of the home's may be for a single project: its front matter names the folder (`project`). It is used and told
 * there alone, with what is of that project, and before one for all with the same name: what holds in every session
 * stays the same in each project, and a service's cache of it holds.
 *
 * Found afresh each time, so a change counts at once; a SKILL.md is read again only when it changed.
 */

import { existsSync, readdirSync, readFileSync, realpathSync, statSync } from 'node:fs';
import { basename, dirname, isAbsolute, join, relative, sep } from 'node:path';

import { fromHome, real } from '@sccode/hands';
import { growthNow, readSkillSettings, skillKey, type Home, type SkillSource } from '@sccode/home/store';
import { asCompared } from '@sccode/home/within';

import { frontMatter } from './frontmatter.ts';

/** Where agents keep skills, in the person's folder and in a project. */
const SHARED: readonly string[] = [join('.agents', 'skills'), join('.claude', 'skills')];
/** How deep a folder of skills is looked through (a collection keeps them in folders of its own). */
const DEPTH = 4;
/** The most folders looked at under one place: a link into something huge does not hold a question back. */
const FOLDERS = 5_000;

export type SkillPlace = 'project' | 'home' | 'shared';

export interface FoundSkill {
  readonly name: string;
  readonly description: string;
  /** Its SKILL.md. */
  readonly path: string;
  readonly folder: string;
  readonly place: SkillPlace;
  /** The folder of skills it was found in. */
  readonly root: string;
  /** Why it cannot be used, when it cannot. */
  readonly problem?: string;
  /** Written for the person to name, not for the agent to choose (`disable-model-invocation`). */
  readonly named?: true;
  /** One of the home's for a single project: its folder, or that one's name, as the front matter says. */
  readonly project?: string;
  /** Of these, for another project than the one looked from: not used here. */
  readonly elsewhere?: true;
  /** Turned off by the person, and since when. */
  readonly off?: string;
  /** Written from pages by a session still at it: not in use before the person's yes (`learning.ts`). */
  readonly held?: true;
  /** Set aside since then: it did harm (`aside.ts`). */
  readonly aside?: string;
  /** The SKILL.md of the one with the same name that is used instead. */
  readonly coveredBy?: string;
  /** Installed from the window: from where, and when. */
  readonly from?: SkillSource;
  readonly at?: string;
}

export interface SkillsWhere {
  readonly home: Home;
  /** The project's folders, from the repository's root down to the project itself. */
  readonly folders: readonly string[];
  /** The project by every path it goes by: its own, those it had before it was moved, the folder it is a copy of. */
  readonly project?: readonly string[];
  /** The person's own folder; theirs are not looked at without it. */
  readonly user: string | undefined;
}

type Read = Pick<FoundSkill, 'name' | 'description' | 'problem' | 'named' | 'project'>;
const read = new Map<string, { readonly mark: string; readonly skill: Read }>();

/** What a SKILL.md says about itself; read again when its time or size changed. */
export function readSkill(path: string): Read {
  const own = basename(dirname(path));
  let mark: string;
  try {
    const { mtimeMs, size } = statSync(path);
    mark = `${String(mtimeMs)}:${String(size)}`;
    const had = read.get(path);
    if (had?.mark === mark) return had.skill;
    const front = frontMatter(readFileSync(path, 'utf8'));
    const text = (value: string | undefined): string => (value ?? '').replace(/\s+/g, ' ').trim();
    let skill: Read;
    if ('problem' in front) skill = { name: own, description: '', problem: front.problem };
    else {
      const description = text(front.fields['description']);
      skill = {
        name: text(front.fields['name']) || own,
        description,
        ...(description === '' ? { problem: 'it has no description' } : {}),
        ...(text(front.fields['disable-model-invocation']) === 'true' ? { named: true as const } : {}),
        ...(text(front.fields['project']) === '' ? {} : { project: text(front.fields['project']) }),
      };
    }
    read.set(path, { mark, skill });
    return skill;
  } catch (error) {
    return { name: own, description: '', problem: `it cannot be read: ${(error as Error).message}` };
  }
}

const isFolder = (path: string): boolean => {
  try {
    return statSync(path).isDirectory();
  } catch {
    return false;
  }
};

/** The folders with a SKILL.md under `root`, in order; none inside a skill, in hidden folders or in node_modules. */
export function skillFolders(root: string): string[] {
  const found: string[] = [];
  const seen = new Set<string>();
  let left = FOLDERS;
  const look = (folder: string, depth: number): void => {
    if ((left -= 1) < 0) return;
    let names: string[];
    try {
      const real = realpathSync.native(folder);
      if (seen.has(real)) return;
      seen.add(real);
      names = readdirSync(folder, { withFileTypes: true })
        .filter((entry) => !entry.name.startsWith('.') && entry.name !== 'node_modules' && (entry.isDirectory() || (entry.isSymbolicLink() && isFolder(join(folder, entry.name)))))
        .map((entry) => entry.name)
        .sort();
    } catch {
      return;
    }
    for (const name of names) {
      const inner = join(folder, name);
      if (existsSync(join(inner, 'SKILL.md'))) found.push(inner);
      else if (depth < DEPTH) look(inner, depth + 1);
    }
  };
  look(root, 1);
  return found;
}

const folded = (path: string): string => asCompared(real(path));
/** Whether a skill's `project` is one of these folders: the whole path of one, by any link to it, or its name alone. */
function isOf(project: string, folders: readonly string[]): boolean {
  const path = fromHome(project);
  return isAbsolute(path) ? folders.some((folder) => folded(folder) === folded(path)) : folders.some((folder) => asCompared(basename(folder)) === asCompared(basename(path)));
}

/** Every skill there is, the nearest place first, by name in each; which is used of two with one name is on them. */
export function findSkills(where: SkillsWhere): FoundSkill[] {
  const places: { readonly place: SkillPlace; readonly root: string }[] = [
    ...[...where.folders].reverse().flatMap((folder) => SHARED.map((name) => ({ place: 'project' as const, root: join(folder, name) }))),
    { place: 'home', root: where.home.skills },
    ...(where.user === undefined ? [] : SHARED.map((name) => ({ place: 'shared' as const, root: join(where.user!, name) }))),
  ];
  const settings = readSkillSettings(where.home);
  const { aside, held } = growthNow(where.home);
  /** What grew is kept by its folder under the home's skills, with `/` between parts on every system. */
  const keyOf = (skills: string, folder: string): string => relative(skills, folder).split(sep).join('/');
  const own = real(where.home.skills);
  const projects = [...where.folders, ...(where.project ?? [])];
  const found: FoundSkill[] = [];
  /** The file itself, whatever links lead to it: the same skill in two places is one, where it is nearest. */
  const files = new Set<string>();
  const used = new Map<string, string>();
  for (const { place, root } of places) {
    const here: FoundSkill[] = [];
    for (const folder of skillFolders(root)) {
      const path = join(folder, 'SKILL.md');
      let file = path;
      try {
        file = realpathSync.native(path);
      } catch {
        // Gone since it was listed: read below, and said.
      }
      if (files.has(file)) continue;
      files.add(file);
      const set = settings.get(skillKey(where.home, folder));
      // Known by its folder, since the agent can change the name it gives itself.
      const key = place === 'home' ? keyOf(root, folder) : undefined;
      const its = key === undefined ? undefined : aside.get(key);
      // One back as it was before is in use.
      const since = its?.former === undefined ? its?.at : undefined;
      const { project, ...skill } = readSkill(path);
      const bound = place !== 'home' || project === undefined ? {} : { project, ...(isOf(project, projects) ? {} : { elsewhere: true as const }) };
      // By the file itself too: a link from another place leads to the same skill.
      const waits = (key !== undefined && held.has(key)) || held.has(keyOf(own, dirname(file)));
      here.push({ ...skill, ...bound, path, folder, place, root, ...(waits ? { held: true as const } : {}), ...(since === undefined ? {} : { aside: since }), ...(set?.off === undefined ? {} : { off: set.off }), ...(set?.from === undefined ? {} : { from: set.from }), ...(set?.at === undefined ? {} : { at: set.at }) });
    }
    // One for this project is nearer than one for all; those of others come last.
    const near = ({ project, elsewhere }: FoundSkill): number => (elsewhere === true ? 2 : project === undefined ? 1 : 0);
    here.sort((a, b) => near(a) - near(b) || a.name.localeCompare(b.name));
    for (const skill of here) {
      const by = skill.elsewhere === true ? undefined : used.get(skill.name);
      if (skill.elsewhere === undefined && skill.held === undefined && skill.off === undefined && skill.aside === undefined && skill.problem === undefined && by === undefined) used.set(skill.name, skill.path);
      found.push(by === undefined ? skill : { ...skill, coveredBy: by });
    }
  }
  return found;
}

/** Those in use: for this project, not turned off, not set aside, not covered by a nearer one, and readable. */
export const usable = (skills: readonly FoundSkill[]): FoundSkill[] => skills.filter((one) => one.elsewhere === undefined && one.held === undefined && one.off === undefined && one.aside === undefined && one.coveredBy === undefined && one.problem === undefined);

/**
 * How much of the skills the model is told. A description may be 1,024 characters by the format; many people have a
 * hundred skills, and all of them whole would be a tenth of a working memory in every question. So: about 3,000 tokens
 * in all, for those nearest to this person first (the home's, the project's, then the shared). Where those of one place
 * do not all fit, they share what is left: the short ones stand whole, the long ones are cut alike, for a beginning says
 * what one is for and a name alone often does not. After that names, which the model can follow to the files itself.
 */
export const DESCRIPTION_CHARACTERS = 1_024;
export const TOLD_CHARACTERS = 12_000;
/** The least of a description that still says what one is for; where not even that fits, the last go by name. */
const LEAST_CHARACTERS = 100;
export const NAMES_CHARACTERS = 4_000;

const CUT = '…';
/** Beside its label and its description, what a line has: `- `, `: `, and the mark of a cut. */
const BESIDE_CHARACTERS = `- : ${CUT}`.length;
const WHOSE: Readonly<Record<SkillPlace, string>> = { home: 'yours: you can add and change them', project: "the project's", shared: "the person's" };

/** A text's beginning, up to a word's end where there are words. */
function beginning(text: string, most: number): string {
  const cut = text.slice(0, (text.charCodeAt(most - 1) & 0xfc00) === 0xd800 ? most - 1 : most);
  const space = text[most] === ' ' ? most : cut.lastIndexOf(' ');
  return space > most - 30 ? cut.slice(0, space) : cut;
}

/** The most characters each may have for all to fit in the room: the shorter ones leave the longer ones what they do not need. */
function shareOf(lengths: readonly number[], room: number): number {
  let left = room;
  for (const [at, length] of [...lengths].sort((a, b) => a - b).entries()) {
    const each = Math.floor(left / (lengths.length - at));
    if (length > each) return Math.max(LEAST_CHARACTERS, each);
    left -= length;
  }
  return DESCRIPTION_CHARACTERS;
}

/** Told with a project: its own skills, and the home's that are for it alone. */
export const ofProject = (skill: FoundSkill): boolean => skill.place === 'project' || (skill.project !== undefined && skill.elsewhere === undefined);

/** What the model is told of the skills; `own` is the home's folder of them, where it may add. `here`: of those of one project, what a skill is having been told with the others. */
export function skillsText(own: string, all: readonly FoundSkill[], here = false): string {
  const skills = usable(all);
  const listed = skills.filter((one) => one.named !== true);
  const broken = all.filter((one) => one.problem !== undefined && one.off === undefined);
  const lines: string[] = [];
  if (here) {
    // Told with the others.
  } else if (skills.length === 0) lines.push(`You have none yet. A skill is a folder with a SKILL.md (front matter: name, description, and project, its folder, for one of a single project; then how something is done) and any scripts it uses; you can add your own in ${own}.`);
  else lines.push(`A skill is a folder with a SKILL.md that says how something is done, and any scripts it uses. \`project: <folder>\` in its front matter keeps it to that project.${listed.some((one) => one.place === 'home') ? '' : ` You can add your own in ${own}.`}`);
  let room = TOLD_CHARACTERS;
  let names = NAMES_CHARACTERS;
  const order: readonly SkillPlace[] = ['home', 'project', 'shared'];
  /** Its name, and its folder where the name does not give it away. */
  const labelOf = (one: FoundSkill): string => {
    const folder = relative(one.root, one.folder).split(sep).join('/');
    return folder === one.name ? one.name : `${one.name} (${folder})`;
  };
  const roots = order.flatMap((place) => {
    const its = listed.filter((one) => one.place === place);
    return [...new Set(its.map((one) => one.root))].map((root) => ({ root, place, its }));
  });
  let share = { of: '', most: 0 };
  for (const { root, place, its } of roots) {
    const here = its.filter((one) => one.root === root);
    // Worked out once for a place: its folders share.
    if (share.of !== place) share = { of: place, most: shareOf(its.map((one) => Math.min(one.description.length, DESCRIPTION_CHARACTERS)), room - its.reduce((sum, one) => sum + labelOf(one).length + BESIDE_CHARACTERS, 0)) };
    const { most } = share;
    lines.push(`In ${root} (${WHOSE[place]}${here.some((one) => one.description.length > most) ? `; where one ends in ${CUT}, the rest is in its SKILL.md` : ''}):`);
    const rest: string[] = [];
    for (const one of here) {
      const line = `- ${labelOf(one)}: ${one.description.length > most ? `${beginning(one.description, most)}${CUT}` : one.description}`;
      if (rest.length > 0 || line.length > room) rest.push(labelOf(one));
      else {
        room -= line.length;
        lines.push(line);
      }
    }
    if (rest.length === 0) continue;
    const said: string[] = [];
    for (const name of rest) {
      if (name.length + 2 > names) break;
      names -= name.length + 2;
      said.push(name);
    }
    lines.push(`More there, by name only (the first lines of each SKILL.md say what it is for): ${said.join(', ')}${said.length === rest.length ? '' : ` and ${String(rest.length - said.length)} others`}`);
  }
  const named = skills.filter((one) => one.named === true);
  if (named.length > 0) lines.push(`Only for when the person names them: ${named.map((one) => `${one.name} (${one.folder})`).join(', ')}`);
  if (broken.length > 0) lines.push(`Not usable: ${broken.slice(0, 10).map((one) => `${one.path} (${one.problem!})`).join('; ')}${broken.length > 10 ? `; and ${String(broken.length - 10)} others` : ''}`);
  return lines.join('\n');
}

/** What is different between two tellings of the skills, for a conversation that has the first: undefined when nothing. */
export function skillsChanged(before: string, after: string): string | undefined {
  if (before === after) return undefined;
  const was = new Set(before.split('\n'));
  const label = (line: string): string | undefined => /^- (.+?): /.exec(line)?.[1];
  const had = new Map(before.split('\n').flatMap((line) => (label(line) === undefined ? [] : [[label(line)!, line] as const])));
  /** The same description, cut elsewhere because there are more of them now, or fewer: nothing new of this one. */
  const alike = (line: string, other: string): boolean => {
    const [short, long] = [line, other].sort((a, b) => a.length - b.length) as [string, string];
    return short.endsWith(CUT) && long.startsWith(short.slice(0, -CUT.length));
  };
  const said: string[] = [];
  let where = '';
  const now = new Set<string>();
  for (const line of after.split('\n')) {
    const name = label(line);
    if (name !== undefined) now.add(name);
    if (/^In .+ \(.+\):$/.test(line)) where = line;
    else if (!was.has(line) && !(name !== undefined && had.has(name) && alike(line, had.get(name)!))) {
      if (name !== undefined && where !== '') said.push(where);
      if (name !== undefined) where = '';
      said.push(line);
    }
  }
  const gone = before.split('\n').flatMap((line) => label(line) ?? []).filter((name) => !now.has(name) && !after.split('\n').some((line) => line.startsWith('More there') && line.includes(name)));
  if (gone.length > 0) said.push(`No longer there: ${gone.join(', ')}`);
  return said.length === 0 ? undefined : said.join('\n');
}
