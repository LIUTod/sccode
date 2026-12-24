/**
 * The host's part of one area: skills and outside services. The window lists what there is, sees into each, and
 * changes it as the person says; the agent has no way here. What cannot be done comes back as its kind and the
 * particulars (`refused`), for the window to say in its own words; an unknown path or name is an error.
 */

import { rm, rmdir } from 'node:fs/promises';
import { dirname, join, relative, sep } from 'node:path';

import { setSkill, skillKey, type SkillSource, type Version } from '@sccode/home/store';

import { putBackVersion, turnIn } from '../aside.ts';
import { skillsView, turnWords, type AsideView, type SkillTrialView, type Words } from '../grown.ts';
import { filesOf, openInstaller, Refused, startOf, type Looked, type RefusedKind, type SkillFile, type SkillFrom } from '../install.ts';
import { foldersTo } from '../prompt.ts';
import { findSkills, type FoundSkill, type SkillPlace } from '../skills.ts';
import { openConnections, ServiceRefused, type ServiceEdit, type ServiceList, type ServiceRefusedKind, type ServicesRead, type ServiceTested } from '../connect.ts';
import type { Session } from '../session.ts';
import type { HostArea, HostParts } from './kit.ts';

export type { ServiceEdit, ServiceKey, ServiceList, ServiceRefusedKind, ServicesRead, ServiceTested, ServiceTool, ServiceView, ServiceWhy } from '../connect.ts';
export type { Looked, LookedSkill, RefusedKind, SkillFile, SkillFrom } from '../install.ts';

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
  readonly off?: string;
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
}
/** A skill that was removed, and the version to put back. */
export interface SkillGone extends SkillVersionView {
  readonly skill: string;
}

export type Requests =
  /** The skills there are, the project's among them when one is given. */
  | { readonly kind: 'skills'; readonly project?: string }
  /** How one begins, and its files. */
  | { readonly kind: 'skill-open'; readonly path: string; readonly project?: string }
  /** Turned on or off: off, it stays where it is and is not given to the agent. */
  | { readonly kind: 'skill-set'; readonly path: string; readonly on: boolean; readonly project?: string }
  /** One of the home's own, taken away; the history has it. */
  | { readonly kind: 'skill-remove'; readonly path: string }
  /** A version of one of the home's own in place of what it is now, or of one that was removed. */
  | { readonly kind: 'skill-version'; readonly skill: string; readonly version: string }
  /** Brings what is to be installed and shows it; nothing is put in place yet. */
  | { readonly kind: 'skill-look'; readonly from: SkillFrom }
  | { readonly kind: 'skill-install'; readonly ticket: string; readonly folders: readonly string[]; readonly replace?: boolean }
  /** What was brought is let go; without a ticket, what is being brought now is stopped. */
  | { readonly kind: 'skill-drop'; readonly ticket?: string }
  /** The outside services: the person's, and the project's own when one is given. Nothing is started by asking. */
  | { readonly kind: 'services'; readonly project?: string }
  /** What a pasted text holds, and keeping those of it the person chose (`replace`: over one of the same name). */
  | { readonly kind: 'service-read'; readonly text: string }
  | { readonly kind: 'service-paste'; readonly text: string; readonly names: readonly string[]; readonly replace?: boolean }
  /** One as the form has it; `add`: a new one. */
  | { readonly kind: 'service-save'; readonly name: string; readonly service: ServiceEdit; readonly add?: boolean }
  | { readonly kind: 'service-remove'; readonly name: string }
  | { readonly kind: 'service-set'; readonly name: string; readonly on: boolean; readonly project?: string }
  /** Starts it, lists its tools, ends it; with `service`, as the form has it, before it is kept. */
  | { readonly kind: 'service-test'; readonly name: string; readonly project?: string; readonly service?: ServiceEdit }
  /** Stops a test of it, or a sign-in to it. */
  | { readonly kind: 'service-stop'; readonly name: string; readonly project?: string }
  /** The person's yes or no to a project's file, as it was shown (`hash`). */
  | { readonly kind: 'service-approve'; readonly project: string; readonly hash: string; readonly allow: boolean }
  /** Begins a sign-in; `page`: what the browser shows when the person comes back. */
  | { readonly kind: 'service-sign-in'; readonly name: string; readonly project?: string; readonly page: { readonly title: string; readonly done: string; readonly failed: string } }
  | { readonly kind: 'service-sign-out'; readonly name: string; readonly project?: string };

export type Answers =
  /** `kept`: changes are kept in the history (git is there); `confined`: commands, a skill's scripts too, are shut in. */
  | { readonly skillList: readonly SkillView[]; readonly gone: readonly SkillGone[]; readonly kept: boolean; readonly confined: boolean }
  | { readonly skillOpened: { readonly start: string; readonly files: readonly SkillFile[]; readonly versions: readonly SkillVersionView[] } }
  | { readonly skillLooked: Looked }
  | { readonly installed: readonly string[] }
  /** Not done, and why. */
  | { readonly refused: { readonly kind: RefusedKind | ServiceRefusedKind; readonly detail: string } }
  | { readonly serviceList: ServiceList }
  | { readonly servicesRead: ServicesRead }
  | { readonly serviceTested: ServiceTested }
  /** Where the person signs in: for their browser to open. */
  | { readonly signIn: { readonly address: string } }
  | object;

export type Notices =
  /** The outside services are no longer as they were listed: one started, answered, failed, or was changed. */
  { readonly notice: 'services' };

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
/** A skill's versions since it was last removed; what one turn wrote is one, its last. */
function standing(versions: readonly Version[]): Version[] {
  const gone = versions.findIndex((version) => version.gone);
  return versions.slice(0, gone < 0 ? undefined : gone).filter((version, at, all) => {
    const [its, next] = [turnIn(version.message), at === 0 ? undefined : turnIn(all[at - 1]!.message)];
    return its === undefined || its.session !== next?.session || its.turn !== next.turn;
  });
}

/** The version a skill came with; of one brought back after it was removed, the one it had come with before that. */
function cameWith(versions: readonly Version[]): Version | undefined {
  const first = standing(versions).at(-1);
  // What a removal that was taken back had removed is the version before it.
  const from = first?.brings !== undefined ? versions.findIndex(({ id }) => id === first.brings) : first?.takesBack !== undefined ? versions.findIndex(({ id }) => id === first.takesBack) + 1 : -1;
  return from <= 0 ? first : cameWith(versions.slice(from));
}

/** Where a session works: its record's first line says so. */
const projectOf = (session: Session): string => {
  const first = session.lines()[0];
  return first?.kind === 'session' ? first.project : '';
};

export function extend(parts: HostParts): HostArea<Requests, Answers> {
  const { home, setup, history } = parts;
  const installer = openInstaller({ home, history, now: parts.now, ...(setup.env === undefined ? {} : { env: setup.env }) });

  const found = (project: string | undefined): FoundSkill[] => findSkills({ home, folders: project === undefined ? [] : foldersTo(project), user: setup.user });
  /** A skill by its SKILL.md: only one that is listed, never a way to any other file. */
  const known = (path: string, project: string | undefined): FoundSkill => {
    const one = found(project).find((skill) => skill.path === path);
    if (one === undefined) throw new Error(`${path} is not a skill listed here`);
    return one;
  };
  const shortened = (one: { readonly folder: string; readonly place: SkillPlace }, project: string | undefined): string => {
    const from = one.place === 'home' ? home.root : one.place === 'shared' ? setup.user! : (foldersTo(project!)[0] ?? project!);
    return `${one.place === 'shared' ? '~/' : ''}${relative(from, one.folder).split(sep).join('/')}/`;
  };

  const versionView = ({ id, at, message }: Version): SkillVersionView => {
    const [by, turn] = [madeBy(message), turnIn(message)];
    const words = turn === undefined ? undefined : turnWords(home, turn.session, turn.turn)[0];
    return { id, at, ...(by === undefined ? {} : { by }), ...(words === undefined ? {} : { words }) };
  };

  const list = async (project: string | undefined): Promise<Answers> => {
    const skills = found(project);
    const versions = await history.versions();
    const { aside, skills: trials } = await skillsView(home, history);
    const byPath = new Map(skills.map((one) => [one.path, one]));
    return {
      kept: history.why() === undefined,
      confined: parts.confinement.working,
      gone: [...versions].flatMap(([folder, all]) => (all[0]?.gone === true && all[1] !== undefined && all[1].gone !== true ? [{ ...versionView(all[0]), skill: folder.slice('skills/'.length), id: all[1].id }] : [])).sort((a, b) => b.at.localeCompare(a.at)).slice(0, LISTED),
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
          ...(one.off === undefined ? {} : { off: one.off }),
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

  const services = openConnections({
    home,
    confinement: parts.confinement,
    now: parts.now,
    folders: foldersTo,
    running: () => parts.sessions().map((session) => ({ project: projectOf(session), services: session.services() })),
    changed: () => parts.tell({ notice: 'services' }),
    ...(setup.env === undefined ? {} : { env: setup.env }),
  });

  /** Runs what may be refused for a reason the person can act on. */
  const refusing = async (work: () => Promise<Answers>): Promise<Answers> => {
    try {
      return await work();
    } catch (error) {
      if (error instanceof Refused || error instanceof ServiceRefused) return { refused: { kind: error.kind, detail: error.message } };
      throw error;
    }
  };

  return {
    kinds: ['skills', 'skill-open', 'skill-set', 'skill-remove', 'skill-version', 'skill-look', 'skill-install', 'skill-drop', 'services', 'service-read', 'service-paste', 'service-save', 'service-remove', 'service-set', 'service-test', 'service-stop', 'service-approve', 'service-sign-in', 'service-sign-out'],
    async handle(request) {
      switch (request.kind) {
        case 'skills':
          return list(request.project);
        case 'skill-open': {
          const one = known(request.path, request.project);
          // As it is now is one of them, also when it was changed by hand a moment ago.
          if (!parts.sessions().some((session) => session.running)) await history.keep('changes found before the person changed a skill');
          const versions = one.place === 'home' ? standing((await history.versions()).get(skillKey(home, one.folder)) ?? []) : [];
          const now = versions[0];
          return { skillOpened: { start: await startOf(one.path), files: await filesOf(one.folder), versions: versions.slice(0, LISTED).map((version) => ({ ...versionView(version), ...(version === now || version.id === now?.brings ? { now: true as const } : {}) })) } };
        }
        case 'skill-version':
          await putBackVersion(home, history, request.skill, request.version, parts.now);
          parts.tell({ notice: 'growth' });
          return {};
        case 'skill-set': {
          const one = known(request.path, request.project);
          await history.own('changes found before the person changed a skill', () => setSkill(home, one.folder, { off: request.on ? undefined : parts.now().toISOString() }), `the person turned ${request.on ? 'on' : 'off'} the skill ${one.name}`);
          return {};
        }
        case 'skill-remove': {
          const one = known(request.path, undefined);
          if (one.place !== 'home') throw new Error(`${one.folder} is outside sccode's home: it is only read`);
          const remove = async (): Promise<void> => {
            await rm(one.folder, { recursive: true, force: true });
            // A folder of skills left empty goes with the last one in it.
            for (let at = dirname(one.folder); at !== home.skills && at.startsWith(join(home.skills, sep)); at = dirname(at)) await rmdir(at).catch(() => undefined);
            setSkill(home, one.folder, undefined);
          };
          await history.own('changes found before the person changed a skill', remove, `the person removed the skill ${one.name}`);
          parts.tell({ notice: 'growth' });
          return {};
        }
        case 'skill-look':
          return refusing(async () => ({ skillLooked: await installer.look(request.from) }));
        case 'skill-install':
          return refusing(async () => ({ installed: await installer.install(request.ticket, request.folders, request.replace) }));
        case 'skill-drop':
          await installer.drop(request.ticket);
          return {};
        case 'services':
          return { serviceList: await services.list(request.project) };
        case 'service-read':
          return refusing(async () => ({ servicesRead: services.read(request.text) }));
        case 'service-paste':
          return refusing(async () => (services.paste(request.text, request.names, request.replace === true), {}));
        case 'service-save':
          return refusing(async () => (services.save(request.name, request.service, request.add === true), {}));
        case 'service-remove':
          await services.remove(request.name);
          return {};
        case 'service-set':
          services.set(request.name, request.on, request.project);
          return {};
        case 'service-test':
          return refusing(async () => ({ serviceTested: await services.test(request.name, request.project, request.service) }));
        case 'service-stop':
          services.stop(request.name, request.project);
          return {};
        case 'service-approve':
          return refusing(async () => (services.approve(request.project, request.hash, request.allow), {}));
        case 'service-sign-in':
          return refusing(async () => {
            const address = await services.signIn(request.name, request.project, request.page);
            return address === undefined ? {} : { signIn: { address } };
          });
        case 'service-sign-out':
          return refusing(async () => (await services.signOut(request.name, request.project), {}));
      }
    },
    heard(session, event) {
      // A member's services are begun for it, and are the person's all the same.
      let inner = event;
      while (inner.kind === 'member') inner = inner.event;
      if (inner.kind === 'service') services.heard(projectOf(session), inner.service);
    },
    async close() {
      services.close();
      await installer.close();
    },
  };
}
