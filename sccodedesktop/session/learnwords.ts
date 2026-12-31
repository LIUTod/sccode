/**
 * What a session that learns is told as it begins: how things stand, and nothing of what to do about it. What is worth
 * learning, how, and whether anything is, the model decides.
 */

import { basename } from 'node:path';

import type { FoundLine, LearntLine } from '@sccode/home/store';

import { dayIn } from './clock.ts';
import { accountText, BACK_DAYS, type Friction } from './friction.ts';
import { squash } from './notes.ts';
import type { LimbCut, LimbView } from './requests/learning.ts';
import type { PersonTurn } from './turns.ts';

export interface LearnFacts {
  readonly by: 'app' | 'person';
  readonly now: Date;
  readonly zone: string;
  /** How it went the last time. */
  readonly last?: LearntLine;
  /** The person's turns since then; without a last time, those the account goes back over. */
  readonly turns: readonly PersonTurn[];
  readonly account: readonly Friction[];
  /** From when on what the account holds is new. */
  readonly since: string;
  /** The skills that grew here and the schedules, in use. */
  readonly grown: readonly LimbView[];
  /** What was made here and is not in use any more. */
  readonly cut: readonly { readonly view: LimbView; readonly cut: LimbCut }[];
  /** Ways found outside that the person said no to, or has not answered. */
  readonly found: readonly { readonly line: FoundLine; readonly refused: boolean }[];
  readonly project: string;
  /** The home's folder of skills. */
  readonly skills: string;
  readonly web: boolean;
  /** Whether its commands run: where nothing takes the network from them, none does but a call of the library. */
  readonly commands: boolean;
  /** Tokens it may spend now. */
  readonly left: number;
}

/** The most of one list told: the latest. */
const TOLD = 40;

const many = (n: number, one: string): string => `${n.toLocaleString('en-US')} ${one}${n === 1 ? '' : 's'}`;
const minute = (at: string, zone: string): string => `${dayIn(at, zone)} ${new Date(at).toLocaleTimeString('en-GB', { timeZone: zone, hour: '2-digit', minute: '2-digit' })}`;
const ENDED: Readonly<Record<LearntLine['ended'], string>> = { finished: 'it finished', stopped: 'it was stopped', budget: 'its tokens were spent before it had finished', failed: 'it broke off' };

/** Whether the person writes in Chinese: their words of late hold its characters, and none of the kana. */
export const writesChinese = (turns: readonly PersonTurn[]): boolean => {
  const said = turns.slice(-20).filter((turn) => turn.words.trim() !== '');
  return said.length > 0 && said.filter(({ words }) => /\p{Script=Han}/u.test(words) && !/[\p{Script=Hiragana}\p{Script=Katakana}]/u.test(words)).length * 2 >= said.length;
};

/** A list with the latest first, and how many more there are. */
const listed = (rows: readonly string[]): string => [...rows.slice(0, TOLD), ...(rows.length > TOLD ? [`- and ${String(rows.length - TOLD)} more`] : [])].join('\n');
const latest = <T>(all: readonly T[], at: (one: T) => string): T[] => all.toSorted((a, b) => at(b).localeCompare(at(a)));

function wentWords({ went, uses, kind }: LimbView): string {
  const often = kind === 'schedule' ? `ran ${many(uses?.count ?? 0, 'time')}` : (uses?.count ?? 0) === 0 ? 'not used yet' : `used in ${many(uses!.count, 'turn')}`;
  if (went === undefined) return often;
  if (went.how === 'work') return `${often}; of ${many(went.turns, 'turn')} with this version ${String(went.bad)} went badly`;
  return `${often}; earlier tasks done again with it went ${went.came === 'same' ? 'the same' : went.came} (${many(went.before, 'step')} without it, ${String(went.after)} with it)`;
}
export function cutWords({ by, code, turns = 0, bad = 0, why }: LimbCut): string {
  const more = why === undefined || why === '' ? '' : `: ${why}`;
  switch (code) {
    case 'redone':
      return 'earlier tasks done again with it went worse';
    case 'worse':
    case 'trial':
      return `of ${many(turns, 'turn')} with it, ${String(bad)} were undone, stopped or corrected`;
    case 'broke':
      return `its scripts did not work in ${many(turns, 'turn')} in a row${more}`;
    case 'unreadable':
      return `its SKILL.md cannot be used${more}`;
    case 'replaced':
      return `another stands for it${more}`;
    case 'removed':
      return `removed by ${by === 'person' ? 'the person' : 'you'}`;
    case 'said':
      return `taken out by ${by === 'person' ? 'the person' : 'you'}${more}`;
    default:
      return 'turned off by the person';
  }
}

export function learnWords(facts: LearnFacts): string {
  const { by, now, zone, last, turns, account, since, grown, cut, found, project, skills, web, commands, left } = facts;
  const none = 'No command runs here but `sccode` calls: nothing on this computer keeps a command from the network. read reads files and folders.';
  const projects = new Map<string, number>();
  for (const turn of turns) projects.set(turn.project, (projects.get(turn.project) ?? 0) + 1);
  const where = [...projects].sort((a, b) => b[1] - a[1]).map(([one, n]) => `${one} (${String(n)})`);
  const made = last === undefined || last.made.length === 0 ? '' : `, and there came of it: ${last.made.map((one) => one.name).join(', ')}`;
  const kindOf = ({ kind, project: its }: LimbView): string => `${kind}${its === undefined ? '' : ` for ${basename(its)}`}`;
  const lines = [
    by === 'person' ? 'The person asked for this now: to learn from how the work went. No one is watching this run.' : 'This is idle time: the person is not at work, and no one is watching this run. sccode begins it by itself, to learn from how the work went.',
    [
      last === undefined ? 'It is the first time.' : `The last time was ${minute(last.began, zone)}: ${ENDED[last.ended]}${made}.`,
      `${last === undefined ? `In the last ${String(BACK_DAYS)} days` : 'Since then'} the person took ${many(turns.length, 'turn')}${where.length === 0 ? '' : ` in ${many(where.length, 'project')}: ${where.slice(0, 10).join(', ')}${where.length > 10 ? ` and ${String(where.length - 10)} more` : ''}`}.${writesChinese(turns) ? ' They write in Chinese.' : ''}`,
    ].join(' '),
    `# The account\n${account.length === 0 ? `Nothing failed again and again in the last ${String(BACK_DAYS)} days, was corrected, undone or stopped, or was asked for on several days.` : `From the records of the last ${String(BACK_DAYS)} days${last === undefined ? '' : '; what came since the last time is marked new'}. With a session and a turn, recall reads the turn.\n${accountText(account, { project, ...(last === undefined ? {} : { since }) })}`}`,
    ...(grown.length === 0 ? [] : [`# What grew here, and is in use\n${listed(latest(grown, (one) => one.uses?.last ?? one.changed).map((one) => `- ${one.name} (${kindOf(one)}): ${wentWords(one)}`))}`]),
    ...(cut.length + found.length === 0
      ? []
      : [
          `# Tried before, and not in use\n${listed([
            ...latest(found, ({ line }) => line.at).map(({ line, refused }) => `- ${line.name} (skill from ${line.pages.map((page) => page.url).slice(0, 3).join(', ') || 'the web'}): ${refused ? 'the person said no to it' : 'it waits for the person\'s yes'}. It said of itself: ${JSON.stringify(squash(line.why).slice(0, 200))}`),
            ...latest(cut, ({ view }) => view.changed).map(({ view, cut: how }) => `- ${view.name} (${kindOf(view)}): ${cutWords(how)}`),
          ])}`,
        ]),
    [
      '# What there is for it',
      `- The project here is ${project}. It is only read, and so is every other folder. What can be written: your skills in ${skills}, notes on the project (remember, environment; note.drop), and the temporary folder, for drafts.`,
      '- A skill written there is told to the sessions that begin after this one; with `project:` in its front matter, to those of that project alone.',
      web
        ? `- The web can be searched and read, in a browser without the person's sign-ins${commands ? '; commands reach no network.' : `. ${none}`} They were told: official documentation, GitHub, developer communities, blogs and papers come first, and what is searched for holds no project names, code or personal details. Once a page was asked for, no note is kept or dropped, and a skill written then is shown to the person with its pages, and is in use when they say yes.`
        : `- The person has not opened the web for this: no page can be searched for or read. ${commands ? 'Commands reach no network.' : none}`,
      `- ${many(left, 'token')} are left for it today; it ends when they are spent${by === 'app' ? ', and as soon as the person begins something' : ''}.`,
      '- That there is nothing to learn is an answer too.',
    ].join('\n'),
  ];
  return lines.join('\n\n');
}
