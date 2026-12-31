/**
 * The skills from code: library entries a script or the model reaches through the `sccode` command. Those in use are
 * told with the prompt (`skills.ts`); here are all of them, those turned off or set aside too, with why, and of the
 * home's own each version there was, whose it was and what was asked for then. One can be put back as it was: a change
 * of this turn like any other, tried like any other.
 */

import type { Lock } from '@sccode/hands';
import type { History, Home } from '@sccode/home/store';
import type { Hand, HandContext, HandResult } from '@sccode/kernel';

import { noticeSkills, whyOf, writtenIn } from './aside.ts';
import type { SkillBook, SkillVersionView, SkillView, VersionBy } from './skillbook.ts';

export interface SkillHandsSetup {
  readonly home: Home;
  readonly book: SkillBook;
  readonly project: string;
  readonly session: string;
  readonly lock: Lock;
  readonly history: History;
  readonly now: () => Date;
  /** Whether the call this one runs in writes in the home's skills itself: what is new there is this turn's then. */
  readonly writes?: (call: string) => boolean;
}

const WHOSE: Readonly<Record<VersionBy, string>> = { agent: 'by you', person: 'by the person', import: 'brought in from another app', installed: 'installed by the person', app: 'by sccode: taken back after it did harm' };
const minute = (at: string): string => `${at.slice(0, 16).replace('T', ' ')} UTC`;
const one = (text: string): string => text.replace(/\s+/g, ' ').trim();
const cut = (text: string, most: number): string => (text.length > most ? `${text.slice(0, most - 1)}…` : text);

function standing(skill: SkillView): string {
  if (skill.problem !== undefined) return `cannot be used: ${skill.problem}`;
  if (skill.off !== undefined) return `turned off by the person (${minute(skill.off)})`;
  if (skill.held === true) return "written once a page was asked for: not in use before the person's yes";
  if (skill.aside !== undefined) return `set aside since ${minute(skill.aside)}, having done harm; changed, it is in use again`;
  if (skill.elsewhere === true) return `not used here: it is for the project ${skill.project!} alone`;
  if (skill.coveredBy !== undefined) return `not used: ${skill.coveredBy} has the same name`;
  if (skill.named === true) return 'in use when the person names it';
  return skill.project === undefined ? 'in use' : 'in use, in this project alone';
}
const lineFor = (skill: SkillView): string => `- ${skill.name}: ${standing(skill)}. ${skill.path}`;
const versionLine = (version: SkillVersionView): string =>
  `- ${String(version.number)} (${version.id.slice(0, 12)}): ${minute(version.at)}${version.by === undefined ? '' : `, ${WHOSE[version.by]}`}${version.words === undefined ? '' : `, asked with "${cut(one(version.words.text), 160)}"`}${version.now === true ? '; as it is now' : ''}`;

export function skillHands({ home, book, project, session, lock, history, now, writes = () => false }: SkillHandsSetup): Hand[] {
  const turnOf = (ctx: HandContext): string => /^c(\d+)\./.exec(ctx.call)?.[1] ?? '0';
  /** What was changed a moment ago is a version before the versions are read: the last of them is what is there. */
  const kept = async (ctx: HandContext): Promise<void> => void (await (writes(ctx.call) ? history.keep(writtenIn(turnOf(ctx), session), true) : history.keep(`changes found during turn ${turnOf(ctx)} of session ${session}`)));
  const named = async (name: string): Promise<SkillView | undefined> => {
    const { skillList } = await book.list(project);
    const its = skillList.filter((skill) => skill.name === name || skill.path === name || skill.folder === name);
    // Two of one name: the one that can be put back is the home's.
    return its.find((skill) => skill.place === 'home') ?? its[0];
  };
  const list: Hand = {
    name: 'skill.list',
    description: 'Every skill there is, those turned off, set aside or not readable too, and why. With a name, of one in sccode\'s home, each version there was: when, whose, and what was asked for then.',
    parameters: { type: 'object', properties: { name: { type: 'string' } }, additionalProperties: false },
    concurrent: true,
    async run(raw, ctx): Promise<HandResult> {
      const { name } = raw as { name?: string };
      await kept(ctx);
      if (name === undefined) {
        const { skillList, gone, problem } = await book.list(project);
        const lines = [
          skillList.length === 0 ? 'No skills.' : skillList.map(lineFor).join('\n'),
          ...(gone.length === 0 ? [] : [`Removed, and can be put back with skill.restore:\n${gone.map((was) => `- ${was.skill}: ${minute(was.at)}, version ${was.id.slice(0, 12)}`).join('\n')}`]),
          ...(problem === undefined ? [] : [`Their versions are not kept now: ${problem}`]),
        ];
        return { ok: true, text: lines.join('\n\n') };
      }
      const skill = await named(name);
      if (skill === undefined) return { ok: false, text: `There is no skill called ${name}. skill.list has all of them.` };
      const versions = await book.versions(skill);
      const harm = skill.harm;
      return {
        ok: true,
        text: [
          lineFor(skill).slice(2),
          ...(harm === undefined ? [] : [`What it did: ${whyOf(harm)}.`]),
          versions.length === 0 ? 'No versions are kept of it.' : `Versions, the last first:\n${versions.map(versionLine).join('\n')}`,
        ].join('\n'),
      };
    },
  };
  const restore: Hand = {
    name: 'skill.restore',
    description: 'Put a skill in sccode\'s home back as it was in one of its versions (skill.list with its name has them), or one that was removed. What it is now stays among its versions.',
    parameters: { type: 'object', properties: { name: { type: 'string' }, version: { type: 'string', description: 'Its number or its id.' } }, required: ['name', 'version'], additionalProperties: false },
    concurrent: false,
    async run(raw, ctx): Promise<HandResult> {
      const { name, version } = raw as { name: string; version: string };
      await kept(ctx);
      const { gone } = await book.list(project);
      const skill = await named(name);
      const removed = skill === undefined ? gone.find((was) => was.skill === name) : undefined;
      if (skill === undefined && removed === undefined) return { ok: false, text: `Not changed: there is no skill called ${name}. skill.list has all of them.` };
      if (skill !== undefined && skill.place !== 'home') return { ok: false, text: `Not changed: ${skill.folder} is outside sccode's home, and no versions are kept of it.` };
      const versions = skill === undefined ? [removed!] : await book.versions(skill);
      const found = versions.find((was) => (/^\d{1,4}$/.test(version) ? was.number === Number(version) : version.length >= 7 && was.id.startsWith(version)));
      if (found === undefined) return { ok: false, text: `Not changed: ${name} has no version ${version}. skill.list with its name has them.` };
      if (found.now === true) return { ok: true, text: `${name} is that version already.` };
      const key = skill === undefined ? removed!.skill : book.keyOf(skill);
      const decision = await lock.check({ kind: 'write', path: book.fileOf(key) }, ctx.signal);
      if (ctx.signal.aborted) return { ok: false, text: 'Not changed: stopped.' };
      await ctx.gate({ allow: decision.allow, by: decision.by, ...(decision.rule === undefined ? {} : { rule: decision.rule }), ...(decision.note === undefined ? {} : { note: decision.note }) });
      if (!decision.allow) return { ok: false, text: `Not changed. ${decision.note ?? 'The lock said no.'}` };
      await book.back(key, found.id, writtenIn(turnOf(ctx), session));
      // One that was set aside is in use again from here on, not from the end of the turn.
      await noticeSkills(home, history, now);
      return { ok: true, text: `${name} is as it was at ${minute(found.at)}.` };
    },
  };
  return [list, restore];
}
