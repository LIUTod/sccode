/**
 * What the window of skills and outside services knows, and what the person does there. The lists are kept between
 * openings, so the window opens with what it last showed and is put right when the host answers; the host tells when a
 * service's state changes, and a turn's end may have brought a skill. Nothing is asked while the window is shut.
 */

import type { Looked, ServiceEdit, ServiceList, ServiceTested, ServiceView, SkillFrom, SkillGone, SkillView } from '@sccode/session/protocol';

import { bridge } from './bridge.ts';
import { failure } from './client.ts';
import { refusedWords } from './extendwords.ts';
import { t } from './i18n.ts';
import { live } from './live.ts';
import { actions, BENCH, getState, onNotice } from './store.ts';

export type Part = 'skills' | 'services';

/** An installation on its way: where from, what was brought, which of it. */
export type Installing =
  | { readonly step: 'address'; readonly address: string; readonly why?: string }
  | { readonly step: 'looking'; readonly from: SkillFrom }
  | { readonly step: 'looked'; readonly looked: Looked; readonly chosen: readonly string[]; readonly busy: boolean; readonly why?: string };

export interface SkillList {
  readonly skills: readonly SkillView[];
  /** Removed ones that can be put back. */
  readonly gone: readonly SkillGone[];
  /** Changes are kept in the history. */
  readonly kept: boolean;
  /** Why they are not. */
  readonly problem?: string | undefined;
  /** A skill's scripts are shut in. */
  readonly confined: boolean;
}

interface Extending {
  readonly part: Part;
  readonly project: string | undefined;
  readonly skills: SkillList | undefined;
  readonly services: ServiceList | undefined;
  readonly installing: Installing | undefined;
  /** What was chosen in each list: a skill by its path, a server by `keyOf`. None: the first there is. */
  readonly open: string | undefined;
  readonly server: string | undefined;
  /** What adds one is shown in their place. */
  readonly adding: boolean;
}

export const extending = live<Extending>({ part: 'skills', project: undefined, skills: undefined, services: undefined, installing: undefined, open: undefined, server: undefined, adding: false });
export const showPart = (part: Part): void => extending.set({ part, adding: false });
/** A server in the list: the person's own and the project's may have one name. */
export const keyOf = (service: Pick<ServiceView, 'name' | 'project'>): string => `${service.project === true ? 'project' : 'own'}/${service.name}`;

/** The project the window is about: the session's in front, or the latest one. */
export const projectNow = (): string | undefined => {
  const state = getState();
  return state.active === BENCH ? state.projects[0] : (state.sessions[state.active]?.project ?? state.projects[0]);
};
const about = (): { readonly project?: string } => {
  const { project } = extending.get();
  return project === undefined ? {} : { project };
};

async function askSkills(): Promise<void> {
  const { project } = extending.get();
  const answer = await actions.ask({ kind: 'skills', ...about() });
  if (extending.get().project !== project) return;
  // A service from before this version, still running, says nothing of those removed.
  if ('skillList' in answer) extending.set({ skills: { skills: answer.skillList, gone: (answer.gone as readonly SkillGone[] | undefined) ?? [], kept: answer.kept, problem: answer.problem, confined: answer.confined } });
  else actions.fail(t('未能读取技能'), failure(answer));
}
async function askServices(): Promise<void> {
  const { project } = extending.get();
  const answer = await actions.ask({ kind: 'services', ...about() });
  if (extending.get().project !== project) return;
  if ('serviceList' in answer) extending.set({ services: answer.serviceList });
  else actions.fail(t('未能读取 MCP 服务'), failure(answer));
}

/** Asked again while an answer is on its way: once more after it, however many times it was wanted. */
const once = (work: () => Promise<void>): (() => Promise<void>) => {
  let now: Promise<void> | undefined;
  let again = false;
  return () => {
    if (now !== undefined) {
      again = true;
      return now;
    }
    const run = async (): Promise<void> => {
      do {
        again = false;
        await work();
      } while (again);
    };
    return (now = run().finally(() => (now = undefined)));
  };
};
export const refreshSkills = once(askSkills);
export const refreshServices = once(askServices);

/** The window is shown for a project; returns: it is shut. */
export function watch(project: string | undefined): () => void {
  if (extending.get().project !== project) extending.set({ project, services: undefined, skills: undefined });
  void refreshSkills();
  void refreshServices();
  return onNotice((notice) => {
    if (notice.notice === 'services') void refreshServices();
    else if (notice.notice === 'turn' && !notice.running) void refreshSkills();
  });
}

/** Asks for something to be done; why it was not, in the person's words, or undefined when it was. */
async function done(request: Parameters<typeof actions.ask>[0]): Promise<string | undefined> {
  const answer = await actions.ask(request);
  return 'refused' in answer ? refusedWords(answer.refused) : failure(answer);
}
/** The same, said at the top of the window when it was not done. */
const did = async (request: Parameters<typeof actions.ask>[0]): Promise<boolean> => {
  const why = await done(request);
  actions.fail(t('更改未生效'), why);
  return why === undefined;
};

// ---------- skills

/** Its switch moves at once and comes back when it could not be done. */
export async function turnSkill(skill: SkillView, on: boolean): Promise<void> {
  extending.set(({ skills }) => (skills === undefined ? {} : { skills: { ...skills, skills: skills.skills.map((one) => (one.path === skill.path ? turned(one, on) : one)) } }));
  // One the program set aside is put back; one the person turned off is turned on.
  if (on && skill.aside !== undefined) await did({ kind: 'skill-back', skill: folderOf(skill) });
  if (!on || skill.off !== undefined) await did({ kind: 'skill-set', path: skill.path, on, ...about() });
  await refreshSkills();
}
/** What the program did to it is taken back: in use again, or again what it was changed to. */
export async function backSkill(skill: SkillView): Promise<void> {
  await did({ kind: 'skill-back', skill: folderOf(skill) });
  await refreshSkills();
}
/** One of the home's by its folder in `skills/`. */
const folderOf = (skill: SkillView): string => skill.where.replace(/^skills\/|\/$/g, '');
const turned = (skill: SkillView, on: boolean): SkillView => {
  const { off: _off, aside: _aside, harm: _harm, ...rest } = skill;
  return on ? rest : { ...rest, off: new Date().toISOString() };
};
export async function removeSkill(skill: { readonly path: string }): Promise<void> {
  await did({ kind: 'skill-remove', path: skill.path });
  await refreshSkills();
}
/** A version of one in place of what it is now, or of one that was removed. */
export async function bringVersion(skill: SkillView | SkillGone, version: string): Promise<void> {
  await did({ kind: 'skill-version', skill: 'skill' in skill ? skill.skill : folderOf(skill), version });
  await refreshSkills();
}

/** Brings one and shows it before anything is put in place. */
export async function lookAt(from: SkillFrom): Promise<void> {
  const looking: Installing = { step: 'looking', from };
  extending.set({ installing: looking });
  const answer = await actions.ask({ kind: 'skill-look', from });
  if (extending.get().installing !== looking) {
    // Stopped, or another begun, while it was on its way.
    if ('skillLooked' in answer) void actions.ask({ kind: 'skill-drop', ticket: answer.skillLooked.ticket });
    return;
  }
  if ('skillLooked' in answer) {
    const looked = answer.skillLooked;
    // Those that work and are new; one that would replace another is for the person to choose, unless it is the only one.
    const chosen = looked.skills.filter((one) => one.problem === undefined && (one.there === undefined || looked.skills.length === 1)).map((one) => one.folder);
    return extending.set({ installing: { step: 'looked', looked, chosen, busy: false } });
  }
  const why = 'refused' in answer ? refusedWords(answer.refused) : failure(answer);
  if ('address' in from) return extending.set({ installing: { step: 'address', address: from.address, ...(why === undefined ? {} : { why }) } });
  extending.set({ installing: undefined });
  actions.fail(t('未能安装技能'), why);
}
export async function pickAndLook(what: 'folder' | 'archive'): Promise<void> {
  const path = (await bridge.call('extend.pick', what)) as string | undefined;
  if (path === undefined) return;
  await lookAt(/\.(?:zip|skill)$/i.test(path) ? { file: path } : { folder: path });
}
/** Lets go of what was brought, or stops bringing it. */
export function dropInstalling(): void {
  const { installing } = extending.get();
  extending.set({ installing: undefined });
  if (installing?.step === 'looked') void actions.ask({ kind: 'skill-drop', ticket: installing.looked.ticket });
  else if (installing?.step === 'looking') void actions.ask({ kind: 'skill-drop' });
}
export async function install(): Promise<void> {
  const { installing } = extending.get();
  if (installing?.step !== 'looked' || installing.busy || installing.chosen.length === 0) return;
  const { looked, chosen } = installing;
  const replace = looked.skills.some((one) => one.there === true && chosen.includes(one.folder));
  extending.set({ installing: { step: 'looked', looked, chosen, busy: true } });
  const answer = await actions.ask({ kind: 'skill-install', ticket: looked.ticket, folders: chosen, ...(replace ? { replace } : {}) });
  const why = 'refused' in answer ? refusedWords(answer.refused) : failure(answer);
  extending.set({ installing: why === undefined ? undefined : { step: 'looked', looked, chosen, busy: false, why } });
  await refreshSkills();
  if (!('installed' in answer)) return;
  // What was brought is shown, unless the person went on to something else meanwhile.
  const one = extending.get().skills?.skills.find((skill) => answer.installed.includes(skill.folder));
  if (one !== undefined) extending.set(({ part, adding }) => (part === 'skills' && adding ? { adding: false, open: one.path } : {}));
}
/** One written by the agent: a new session, with the beginning of the words for it. */
export async function newSkill(): Promise<void> {
  if ((await actions.newSession(projectNow())) !== undefined) actions.putDraft(t('新建一个技能，用途是：'));
}

// ---------- outside services

const at = (service: ServiceView): { readonly name: string; readonly project?: string } => ({ name: service.name, ...(service.project === true ? about() : {}) });

export async function turnService(service: ServiceView, on: boolean): Promise<void> {
  extending.set(({ services }) => (services === undefined ? {} : { services: { ...services, services: services.services.map((one) => (one === service ? { ...one, state: on ? 'idle' : 'off' } : one)) } }));
  await did({ kind: 'service-set', ...at(service), on });
  await refreshServices();
}
/** What came of it is in the list, by the host's notice. */
export const testService = (service: ServiceView): Promise<boolean> => did({ kind: 'service-test', ...at(service) });
export const stopService = (service: ServiceView): Promise<boolean> => did({ kind: 'service-stop', ...at(service) });
export const removeService = (service: ServiceView): Promise<boolean> => did({ kind: 'service-remove', name: service.name }).finally(() => void refreshServices());
export const signOut = (service: ServiceView): Promise<boolean> => did({ kind: 'service-sign-out', ...at(service) });
export async function signIn(service: ServiceView): Promise<void> {
  const page = { title: t('登录 {name}', { name: service.name }), done: t('登录完成，可以关闭此页。'), failed: t('登录未完成，返回 sccode 重试。') };
  const answer = await actions.ask({ kind: 'service-sign-in', ...at(service), page });
  if ('signIn' in answer) {
    const { address } = answer.signIn;
    await bridge.call('extend.sign-in', address).catch((error: unknown) => actions.fail(t('未能打开链接'), error instanceof Error ? error.message : String(error), address));
  }
  // Why it did not begin is in its row; this is for what the host itself could not do.
  else if (!('refused' in answer)) actions.fail(t('登录未完成'), failure(answer));
}
export async function approveProject(allow: boolean): Promise<void> {
  const { project, services } = extending.get();
  if (project === undefined || services?.project === undefined) return;
  await did({ kind: 'service-approve', project, hash: services.project.hash, allow });
  await refreshServices();
}

/** The one just added is shown, unless the person went on to something else meanwhile. */
const showNew = (name: string): void => extending.set(({ part, adding }) => (part === 'services' && adding ? { adding: false, server: keyOf({ name }) } : {}));

/** Keeps one as the form has it, then tries it, so its row says whether it works. */
export async function saveService(name: string, service: ServiceEdit, add: boolean): Promise<string | undefined> {
  const why = await done({ kind: 'service-save', name, service, ...(add ? { add } : {}) });
  await refreshServices();
  if (why !== undefined) return why;
  if (add) showNew(name);
  void actions.ask({ kind: 'service-test', name });
  return undefined;
}
export async function pasteServices(text: string, names: readonly string[], replace: boolean): Promise<string | undefined> {
  const why = await done({ kind: 'service-paste', text, names, ...(replace ? { replace } : {}) });
  await refreshServices();
  if (why !== undefined) return why;
  if (names[0] !== undefined) showNew(names[0]);
  for (const name of names) void actions.ask({ kind: 'service-test', name });
  return undefined;
}
/** Tries one as the form has it; nothing of it is kept. */
export async function tryService(name: string, service: ServiceEdit): Promise<ServiceTested | string> {
  const answer = await actions.ask({ kind: 'service-test', name, service });
  if ('serviceTested' in answer) return answer.serviceTested;
  return 'refused' in answer ? refusedWords(answer.refused) : (failure(answer) ?? '');
}
