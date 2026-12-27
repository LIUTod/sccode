/**
 * The host's part of one area: skills and outside services. The window lists what there is, sees into each, and
 * changes it as the person says; the agent has entries of its own for both (`servicehands.ts`, `skillhands.ts`). What cannot be done comes back as its kind and the
 * particulars (`refused`), for the window to say in its own words; an unknown path or name is an error.
 */

import { rm, rmdir } from 'node:fs/promises';
import { dirname, join, relative, sep } from 'node:path';

import { setSkill } from '@sccode/home/store';

import { putBackVersion } from '../aside.ts';
import { filesOf, Refused, startOf, type Looked, type RefusedKind, type SkillFile, type SkillFrom } from '../install.ts';
import type { SkillsListed, SkillVersionView } from '../skillbook.ts';
import { ServiceRefused, type ServiceEdit, type ServiceList, type ServiceRefusedKind, type ServicesRead, type ServiceTested } from '../connect.ts';
import type { Session } from '../session.ts';
import type { HostArea, HostParts } from './kit.ts';

export type { PresetView, ServiceEdit, ServiceKey, ServiceList, ServiceRefusedKind, ServicesRead, ServiceTested, ServiceTool, ServiceTried, ServiceView, ServiceWhy } from '../connect.ts';
export type { SkillGone, SkillVersionView, SkillView, VersionBy } from '../skillbook.ts';
export type { Looked, LookedSkill, RefusedKind, SkillFile, SkillFrom } from '../install.ts';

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
  /** Keeps one known beforehand, as it is recorded. */
  | { readonly kind: 'service-preset'; readonly preset: string }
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
  /** `kept`: changes are kept in the history; `problem`: why they are not; `confined`: commands, a skill's scripts too, are shut in. */
  | SkillsListed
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

/** Where a session works: its record's first line says so. */
export const projectOf = (session: Session): string => {
  const first = session.lines()[0];
  return first?.kind === 'session' ? first.project : '';
};

export function extend(parts: HostParts): HostArea<Requests, Answers> {
  const { home, history, installer, book } = parts;

  const services = parts.connections;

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
    kinds: ['skills', 'skill-open', 'skill-set', 'skill-remove', 'skill-version', 'skill-look', 'skill-install', 'skill-drop', 'services', 'service-read', 'service-paste', 'service-save', 'service-preset', 'service-remove', 'service-set', 'service-test', 'service-stop', 'service-approve', 'service-sign-in', 'service-sign-out'],
    async handle(request) {
      switch (request.kind) {
        case 'skills':
          return book.list(request.project);
        case 'skill-open': {
          const one = book.known(request.path, request.project);
          // As it is now is one of them, also when it was changed by hand a moment ago.
          if (!parts.sessions().some((session) => session.running)) await history.keep('changes found before the person changed a skill');
          return { skillOpened: { start: await startOf(one.path), files: await filesOf(one.folder), versions: await book.versions(one) } };
        }
        case 'skill-version':
          await putBackVersion(home, history, request.skill, request.version, parts.now);
          parts.tell({ notice: 'growth' });
          return {};
        case 'skill-set': {
          const one = book.known(request.path, request.project);
          await history.own('changes found before the person changed a skill', () => setSkill(home, one.folder, { off: request.on ? undefined : parts.now().toISOString() }), `the person turned ${request.on ? 'on' : 'off'} the skill ${one.name}`);
          return {};
        }
        case 'skill-remove': {
          const one = book.known(request.path, undefined);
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
        case 'service-preset':
          return refusing(async () => (await services.preset(request.preset), {}));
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
    close: () => services.close(),
  };
}
