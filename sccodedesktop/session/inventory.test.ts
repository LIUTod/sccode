/**
 * The inventory: what the model is given and what faces can ask. Nothing here goes missing
 * unnoticed: taking one away, or adding one, means changing these lists in the same commit and saying why.
 */

import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { afterAll, describe, expect, it } from 'vitest';

import { openHistory, openHome } from '@sccode/home/store';
import type { Confinement } from '@sccode/hands';
import type { Answer, Model, Request } from '@sccode/kernel';

import { openConnections } from './connect.ts';
import { foldersTo } from './prompt.ts';
import { whoDraws } from './drawing.ts';
import { APP_SEED, openSession, type Session } from './session.ts';
import { openSkillBook } from './skillbook.ts';
import { noServers, posixShell } from './testing.ts';
import { TOGETHER } from './track.ts';

/** The hands a lead is shown. Adding one needs the person's yes. */
const LEAD = ['shell', 'python', 'read', 'write', 'edit', 'ask', 'todo', 'remember', 'recall', 'seed', 'member'];
/** The hands a member is shown: a lead's, without giving tasks on and without changing the seed. */
const MEMBER = ['shell', 'python', 'read', 'write', 'edit', 'ask', 'remember', 'recall'];
/** What code reaches through `sccode` in a lead's session (outside services come on top, as `mcp.<service>.<tool>`). */
const LIBRARY = [
  // What sccode itself is, by topic: asked about itself, it had told the person what is not so (12-24).
  'about',
  'ask',
  // Pages; wait, hover, scroll, drag, choose, forward, reload and save since 12-23; size since 01-01: how a page is on a phone could not be seen.
  'browser.back',
  'browser.choose',
  'browser.click',
  'browser.close',
  'browser.dialog',
  'browser.drag',
  'browser.errors',
  'browser.eval',
  'browser.forward',
  'browser.hover',
  'browser.open',
  'browser.pages',
  'browser.press',
  'browser.reload',
  'browser.save',
  'browser.screenshot',
  'browser.scroll',
  'browser.show',
  'browser.size',
  'browser.snapshot',
  'browser.type',
  'browser.upload',
  'browser.wait',
  'edit',
  'goal.blocked',
  'goal.done',
  'goal.set',
  // What fails, is corrected or asked for again and again: it was in the records, and no one was shown it (12-31).
  'growth.account',
  // Whether a skill is any good had been told from how turns went after it, which takes weeks; an earlier task done again with it and without tells the same day (12-31).
  'growth.redo',
  'jobs.list',
  'jobs.stop',
  'jobs.wait',
  'member',
  'member.list',
  'member.stop',
  // A note that no longer holds: only the person and the nightly tidying could take one out, not the one who sees it is so (12-26).
  'note.drop',
  // Asked for a picture, it had said it could and drew one out of letters (12-29); there only where something draws.
  'picture.make',
  'read',
  'recall',
  'remember',
  'schedule.add',
  // Taken away and set up again to be changed, a schedule lost its runs and asked the person as if it were new.
  'schedule.change',
  'schedule.list',
  'schedule.remove',
  // The person's servers: signed in to one by ssh of its own it knew nothing of them, and what it worked on for the person was never among them (2027-01-01).
  'server.add',
  'server.list',
  // The outside services: what the person can do with one in the window, the agent can too, so that one that fails is seen and mended (12-27).
  'service.add',
  'service.change',
  'service.list',
  'service.remove',
  'service.test',
  // Its own skills as they were, and those not told with the prompt: one that was spoilt could only be put back by the person (12-27).
  'skill.list',
  'skill.restore',
  // A session's own terminals, and the person's to read (`hands/terminal/`).
  'terminal.close',
  'terminal.list',
  'terminal.open',
  'terminal.press',
  'terminal.read',
  'terminal.show',
  'terminal.type',
  'terminal.wait',
  'web.fetch',
  // The person asked for a basic one (12-25).
  'web.search',
  'write',
];
/** What a face may ask the host (`protocol.ts`, `Request`). */
const REQUESTS = [
  'add-rule',
  // Every schedule paused or going on, and the tokens their runs may spend in a day.
  'all-schedules',
  'answer',
  'aside',
  'aside-keep',
  // Those asked beside a session before, and what was said in one: in the window they are a list, there again after a restart.
  'aside-read',
  'aside-stop',
  'asides',
  // The computer kept awake while there is work (`surfaces/service/awake.ts`).
  'background-settings',
  'background-step',
  // What is left to spend with the services that say so, for the readings (`balance.ts`).
  'balance',
  'browser',
  'browser-do',
  'browser-drawn',
  'browser-input',
  // An element of a page the person points at, to hand it to the conversation.
  'browser-point',
  // What sites keep in the browser, to clear one of them alone.
  'browser-sites',
  'browser-watch',
  'budget',
  'catalog',
  'changed',
  'close',
  'compact',
  'composition',
  'computer',
  'connections',
  // A turn cut off goes on, now or at the time the model service gave (`cutoff.ts`).
  'continue-turn',
  // Copies of a project for sessions to work in, made and brought back by the person (`copies.ts`).
  'copies',
  'copy',
  'copy-do',
  'copy-home',
  'copy-make',
  'delete-session',
  'deleted-sessions',
  'doing',
  'draft-message',
  'export',
  'far-copy',
  'far-files',
  'far-folder',
  'far-project',
  // Folders the person has a session work in beside its project (`folders.ts`).
  'folders',
  'forget',
  'fork',
  // What a session that learnt read about outside is used once the person says yes (`requests/learning.ts`).
  'found-answer',
  'goal',
  'growth',
  'growth-going',
  'growth-steps',
  // What the person said to the turn at work is read now, not before the next question (`Session.hearNow`).
  'hear-now',
  'history',
  'import',
  'import-grown',
  'import-list',
  // The outside services and skills another agent has, and bringing in those the person chooses.
  'import-offers',
  // A conversation brought in is read where it is carried on, a part at a time.
  'import-read',
  // What the earlier app was set up with: connections, outside services, schedules.
  'import-setup',
  'import-sources',
  'import-take',
  'jobs',
  'keep-project',
  'keep-session',
  'kept',
  'later',
  // Learning by itself: now, stopped, how it stands, and its switches.
  'learn-now',
  'learn-stop',
  'learning',
  'learning-set',
  // What grew here, one by one: where from, how proved; cut and put back.
  'limb',
  'limb-back',
  'limb-cut',
  'limbs-of',
  'members',
  'memory',
  'memory-settings',
  'merge-request',
  // A request once it is made: how its checks and comments stand, and words of them for the conversation.
  'merge-request-now',
  'merge-request-open',
  'merge-request-words',
  'mode',
  'model',
  'models-at',
  'note-add',
  'note-back',
  'note-edit',
  'notes',
  'notes-kept',
  'offer',
  'old-setup',
  'open',
  'output',
  // The person's own instructions for every agent, read and changed in the settings (`personal.ts`): the window showed nothing of a file every session is told.
  'own-instructions',
  // The person's ChatGPT plan: signing in and out, stopping that, what models it has, and what is left of it.
  'plan', 'plan-models', 'plan-quota', 'plan-sign-in', 'plan-sign-out', 'plan-stop',
  'presence',
  // What the program that runs the sessions uses of the computer, for the workbench.
  'program',
  'projects',
  'questions',
  // A long session's record a part at a time, while its last turns are shown already (`opening.ts`).
  'record',
  'remove-schedule',
  'report',
  'repository',
  'repository-branches',
  'repository-do',
  'restore-session',
  'retry-now',
  'retry-turn',
  'revert',
  'room',
  'rules',
  // The person's own command from the input, and stopping it (`session/ownrun.ts`).
  'run-command',
  'run-schedule',
  // A file of the project changed by the person in the window.
  'save-file',
  'save-schedule',
  'save-settings',
  'schedule-runs',
  'schedules',
  'search',
  'seed-line',
  'send',
  // The person's servers over ssh: watched by the program, worked on by a session that is joined to one (1.0.6).
  'server-add',
  'server-address',
  'server-answer',
  'server-change',
  'server-checked',
  'server-do',
  'server-known',
  'server-port',
  'server-project',
  'server-terminal',
  'servers',
  'service-approve',
  'service-paste',
  'service-preset',
  'service-read',
  'service-remove',
  'service-save',
  'service-set',
  'service-sign-in',
  'service-sign-out',
  'service-stop',
  'service-test',
  'services',
  // What was allowed for a session, seen and taken back.
  'session-rules',
  'session-servers',
  'sessions',
  'settings',
  'sides',
  'skill-back',
  'skill-drop',
  'skill-install',
  'skill-look',
  'skill-open',
  'skill-remove',
  'skill-set',
  // A version of a skill the history kept, or a removed skill, put back.
  'skill-version',
  'skills',
  'stop',
  'stop-command',
  'stop-job',
  'stop-step',
  'take-back',
  'terminal-clear',
  'terminal-close',
  'terminal-follow',
  'terminal-front',
  'terminal-give-back',
  'terminal-open',
  'terminal-rename',
  'terminal-resize',
  'terminal-seen',
  'terminal-shells',
  'terminal-unfollow',
  'terminal-write',
  'terminals',
  'test-model',
  'thinking',
  'tidy',
  'told',
  // When a session did what, for the workbench (`track.ts`).
  'track',
  'tree',
  'trial-back',
  'try-connection',
  'undo',
  'undo-plan',
  // Words said to the turn at work, taken back while the model has not read them.
  'unsay',
  'usage',
  'watch-drop',
  // How the last turn of a session went, for the workbench: open or not (`went.ts`).
  'went',
  'when-next',
];
/** What the host tells faces (`protocol.ts`, `Notice`). */
const NOTICES = ['aside', 'background', 'browser', 'browser-picture', 'doing', 'fact', 'folders',
  // A goal set while a turn runs: seen, and ended or held, before it begins.
  'goal-next', 'growth', 'job', 'jobs', 'later', 'learning', 'listed', 'live', 'members',
  // What came of a model chosen for a conversation too long for it: its handoff is written after the answer.
  'model', 'notes', 'plan', 'question',
  // What of the person's rules cannot be used: found while a session works, not only when their page is opened.
  'rules', 'scheduled', 'schedules-changed',
  // How the servers stand, what of it the person is told once, and which a session is joined to.
  'server-news', 'servers',
  'services', 'session-servers', 'settled',
  // Words said that no turn has in the record yet: a face shows them at once, and the same ones after it was closed.
  'spoken', 'terminal-front', 'terminal-output', 'terminals', 'turn',
  // The record could not be written: something of the session is missing there.
  'unsaved'];

/** Every part of what a tool takes says its type: some services check the whole of it and refuse the question otherwise. */
const untyped = (schema: unknown, at = ''): string[] => {
  if (typeof schema !== 'object' || schema === null) return [];
  const { type, anyOf, oneOf, properties = {}, items } = schema as { type?: unknown; anyOf?: unknown; oneOf?: unknown; properties?: Record<string, unknown>; items?: unknown };
  return [...(type === undefined && anyOf === undefined && oneOf === undefined ? [at] : []), ...Object.entries(properties).flatMap(([name, one]) => untyped(one, `${at}.${name}`)), ...(items === undefined ? [] : untyped(items, `${at}[]`))];
};

const made: string[] = [];
const open: Session[] = [];
afterAll(async () => {
  for (const session of open) await session.close();
  for (const dir of made) rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
});

const notShutIn: Confinement = { kind: 'none', working: false, why: 'test', wrap: (argv) => [...argv] };
const said = (text: string, calls: Answer['calls'] = []): Answer => ({ said: text === '' ? [] : [{ type: 'text', text }], calls, cost: { in: 10, out: 1 }, finish: calls.length > 0 ? 'calls' : 'end' });
const isMember = (request: Request): boolean => request.messages[0]?.role === 'user' && request.messages[0].who === 'lead';
const names = (request: Request | undefined): string[] => (request?.tools ?? []).map((tool) => tool.name);

describe('the inventory', () => {
  it('the hands a lead and a member are shown, and what code reaches through sccode', async () => {
    const root = mkdtempSync(join(tmpdir(), 'sccode-inventory-'));
    made.push(root);
    const home = openHome(join(root, '.sccode'), APP_SEED);
    const project = join(root, 'project');
    mkdirSync(project);
    const lead: Request[] = [];
    const member: Request[] = [];
    const model: Model = {
      async ask(request) {
        if (isMember(request)) {
          member.push(request);
          return said('Done.');
        }
        lead.push(request);
        if (lead.length === 1) return said('', [{ tool: 'shell', args: { command: 'sccode list' } }]);
        if (lead.length === 2) return said('', [{ tool: 'member', args: { task: 'Nothing to do.' } }]);
        return said('Counted.');
      },
    };
    const connections = openConnections({ home, confinement: notShutIn, now: () => new Date(), folders: foldersTo, running: () => [], changed: () => undefined, env: process.env });
    const session = openSession({ home, project, model, confinement: notShutIn, snapshots: false, shell: posixShell, env: process.env, timeZone: 'UTC', servers: noServers, connections, draws: whoDraws()!, book: openSkillBook({ home, history: openHistory(home, async () => process.env), confined: false }) });
    open.push(session);
    await session.send('Count what there is.');

    expect(names(lead[0])).toEqual(LEAD);
    expect(names(member[0])).toEqual(MEMBER);
    expect(lead[0]!.tools.flatMap((tool) => untyped(tool.parameters, tool.name))).toEqual([]);
    const listed = session.lines().find((line) => line.kind === 'result' && line.call === 'c1.1');
    const text = listed?.kind === 'result' ? (listed.text ?? '') : '';
    // `sccode list`: a line each, its name first; a blank line, then how to call one.
    const entries = text.split('\n\n')[0]!.split('\n').map((line) => /^[\w.-]+/.exec(line)?.[0] ?? line);
    expect([...entries].sort()).toEqual(LIBRARY);
  });

  it('which of the hands go on together is the same for the line on the workbench as for the turn', () => {
    const sources = ['./', '../hands/'].flatMap((folder) => {
      const at = fileURLToPath(new URL(folder, import.meta.url));
      return readdirSync(at).flatMap((name) => (name.endsWith('.ts') && !name.endsWith('.test.ts') ? [readFileSync(join(at, name), 'utf8')] : []));
    });
    const says = (hand: string): string[] => sources.flatMap((text) => new RegExp(`^ +name: '${hand}',\\n[^]*?^ +concurrent: (true|false),`, 'm').exec(text)?.[1] ?? []);
    expect(LEAD.map((hand) => [hand, says(hand)])).toEqual(LEAD.map((hand) => [hand, [String(TOGETHER.has(hand))]]));
  });

  it('the requests a face may make and the notices it is told', () => {
    const protocol = readFileSync(fileURLToPath(new URL('./protocol.ts', import.meta.url)), 'utf8');
    const between = (from: string, to: string): string => protocol.slice(protocol.indexOf(from), to === '' ? undefined : protocol.indexOf(to));
    const found = (text: string, field: string): string[] => [...new Set([...text.matchAll(new RegExp(`readonly ${field}: '([a-z-]+)'`, 'g'))].map((match) => match[1]!))].sort();
    // Each area's own, in its file (`requests/`), before what it exports to answer them.
    const folder = fileURLToPath(new URL('./requests/', import.meta.url));
    const areas = readdirSync(folder).filter((name) => name.endsWith('.ts') && !name.endsWith('.test.ts') && name !== 'kit.ts' && name !== 'index.ts').map((name) => readFileSync(join(folder, name), 'utf8'));
    const part = (text: string, from: string, to: string): string => text.slice(text.indexOf(from), text.indexOf(to, text.indexOf(from)));
    const requests = [between('export type Request =', 'export type Response ='), ...areas.map((text) => part(text, 'export type Requests =', 'export type Answers ='))].join('\n');
    const notices = [between('export type Notice =', ''), ...areas.map((text) => part(text, 'export type Notices =', 'export function '))].join('\n');
    expect(found(requests, 'kind')).toEqual(REQUESTS);
    expect(found(notices, 'notice')).toEqual(NOTICES);
  });
});
