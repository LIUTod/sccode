import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { join, posix } from 'node:path';

import { afterAll, describe, expect, it } from 'vitest';

import { homeAt, placeFar, standsFor } from '../../../../home/store/index.ts';
import { HERE } from '../../../../hands/lock/danger.ts';
import { lockOf, type Action, type Mode } from '../../../../hands/lock/lock.ts';
import { placesFor, real } from '../../../../hands/lock/places.ts';
import { describeRule, offersFor } from '../../../../hands/lock/rules.ts';

import { KEY_WHAT } from './approving.ts';
import { intoTerminal, keyOf, pageAct, partsOfRule, ruleWords } from './keyed.ts';

describe('what a key asks for, in the card’s words (prototype 3.3)', () => {
  it('the lock’s reason becomes what is done and to what', () => {
    expect(keyOf('run: pnpm test')).toEqual({ what: 'run', subject: 'pnpm test' });
    expect(keyOf('write: /p/src/a.ts')).toEqual({ what: 'write', subject: '/p/src/a.ts' });
    expect(['read', 'write', 'print'].map((act) => keyOf(`${act} a file that holds keys: /p/.env`))).toEqual(['read-keys', 'write-keys', 'print-keys'].map((what) => ({ what, subject: '/p/.env' })));
    expect(keyOf('write outside the project: /Users/me/.zshrc')).toEqual({ what: 'write-outside', subject: '/Users/me/.zshrc' });
    expect(keyOf('reaches beyond this computer: git push origin main')).toEqual({ what: 'outward', subject: 'git push origin main' });
    expect(keyOf('run without the lock: npm i -g x')).toEqual({ what: 'unconfined', subject: 'npm i -g x' });
    expect(keyOf('open a terminal without the lock: htop')).toEqual({ what: 'unconfined-terminal', subject: 'htop' });
    expect(keyOf('act on a page: click e12')).toEqual({ what: 'page', subject: 'click e12' });
    expect(keyOf('reach the network: https://docs.example.com/a')).toEqual({ what: 'network', subject: 'https://docs.example.com/a' });
    expect(keyOf('set up work that runs when no one is watching: every day 09:00')).toEqual({ what: 'unattended', subject: 'every day 09:00' });
    expect(keyOf('use an outside service, which may change things beyond this computer: tracker.post')).toEqual({ what: 'service', subject: 'tracker.post' });
    expect(keyOf('write in a folder outside the project: /Users/me/.review-bot')).toEqual({ what: 'write-folder', subject: '/Users/me/.review-bot' });
    expect(keyOf('change lines of your seed that the person wrote: /Users/me/.sccode/seed.md')).toEqual({ what: 'seed', subject: '/Users/me/.sccode/seed.md' });
    expect(keyOf('type into a program: review-bot (terminal 2): y')).toEqual({ what: 'type', subject: 'review-bot (terminal 2): y' });
    expect(keyOf("start the outside services this project's .mcp.json names: tracker: npx -y tracker-mcp")).toEqual({ what: 'services', subject: 'tracker: npx -y tracker-mcp' });
    expect(keyOf("start the outside services this project's .mcp.json names, changed since the person said yes: a: b\nc: d")).toEqual({ what: 'services-changed', subject: 'a: b\nc: d' });
    expect(keyOf('run while read-only, and nothing would stop it writing: ls')).toEqual({ what: 'run', subject: 'ls' });
    expect(keyOf('cannot be taken back: rm -rf data')).toEqual({ what: 'run', subject: 'rm -rf data' });
    expect(keyOf("names sccode's own folder, and nothing would stop it there: rm ~/.sccode/seed.md")).toEqual({ what: 'home', subject: 'rm ~/.sccode/seed.md' });
    expect(keyOf('run in a terminal, whose line does not show all that was typed: ls')).toEqual({ what: 'unread', subject: 'ls' });
    expect(keyOf('use a server this session is not joined to (web-1, db): ssh web-1 uptime')).toEqual({ what: 'join', subject: 'ssh web-1 uptime', servers: ['web-1', 'db'] });
    expect(keyOf('something the window has no words for')).toEqual({ what: 'other', subject: 'something the window has no words for' });
  });

  it('whatever the lock asks, the card has words for', async () => {
    const root = real(mkdtempSync(join(tmpdir(), 'sccode-keyed-')));
    afterAll(() => rmSync(root, { recursive: true, force: true }));
    const [project, home] = [join(root, 'project'), join(root, 'home')];
    for (const dir of [project, home]) mkdirSync(dir);
    writeFileSync(join(project, '.env'), 'KEY=1');
    const shell = { cwd: project, dialect: 'posix' as const };
    const run = (command: string, more: Partial<Extract<Action, { kind: 'run' }>> = {}): Action => ({ kind: 'run', command, unconfined: false, shell, ...more });
    const ACTIONS: readonly Action[] = [
      run('ls'), run('npm test'), run('npm test', { unconfined: true }), run('htop', { unconfined: true, begins: true }), run('git push'), run('git push --force'), run('ssh deploy@192.0.2.10 uptime'), run('cat .env'), run(`rm ${home}/seed.md`), run('ls', { unread: true, typed: true }),
      { kind: 'write', path: join(project, 'a.ts') }, { kind: 'write', path: join(project, '.env') }, { kind: 'write', path: join(homedir(), '.zshrc') }, { kind: 'write', path: join(root, 'elsewhere'), folder: true },
      { kind: 'read', path: join(project, 'a.ts') }, { kind: 'read', path: join(project, '.env') },
      { kind: 'note', text: 'a', theirs: true }, { kind: 'seed', path: join(home, 'seed.md'), theirs: true },
      { kind: 'unattended', what: 'a' }, { kind: 'service', what: 'a.b' }, { kind: 'service', what: 'a.b', reads: true }, { kind: 'services', what: 'a', changed: false }, { kind: 'services', what: 'a', changed: true },
      { kind: 'connect', how: 'adds', what: 'a: b' }, { kind: 'connect', how: 'changes', what: 'a: b' }, { kind: 'connect', how: 'removes', what: 'a: b' },
      { kind: 'server', how: 'adds', what: 'root@192.0.2.12' }, { kind: 'server', how: 'joins', what: 'web-1 (deploy@192.0.2.10)' },
      { kind: 'browse', what: 'a' }, { kind: 'type', what: 'a', program: 'a' }, { kind: 'type', what: 'a' }, { kind: 'fetch', url: 'https://a.example/' },
    ];
    const place = placeFar(homeAt(home), { server: 'web-1', added: '2026-12-30T10:00:00.000Z', to: 'deploy@192.0.2.9' }, '/srv/shop');
    const asked: string[] = [];
    for (const working of [true, false])
      for (const unread of [undefined, 'rules.json cannot be read'])
        for (const mode of ['careful', 'ask', 'trust', 'read-only'] as const satisfies readonly Mode[]) {
          const lock = lockOf({
            places: { ...placesFor({ project, home }), scratch: [] },
            confinement: working ? { kind: 'none', working, wrap: (argv) => [...argv] } : { kind: 'none', working, why: 'test', wrap: (argv) => [...argv] },
            mode: () => mode,
            ask: async ({ why }) => (asked.push(why), false),
            unread: () => unread,
            undo: { project },
            servers: { all: () => [{ name: 'web-1', hosts: ['192.0.2.10'], joined: false }], join: () => undefined },
          });
          for (const action of ACTIONS) await lock.check(action, new AbortController().signal);
          // And of a project that lies on a server.
          const there = lockOf({
            places: placesFor({ project: place.project, home, far: place.root }),
            confinement: { kind: 'none', working: false, why: 'test', wrap: (argv) => [...argv] },
            mode: () => mode,
            ask: async ({ why }) => (asked.push(why), false),
            unread: () => unread,
            on: { name: 'web-1', place, user: () => '/home/deploy', there: { ...HERE, path: posix, real: (path) => path, kind: () => undefined, isFolder: () => false, names: () => [], text: () => undefined, known: (path) => standsFor(place, path) } },
          });
          for (const command of ['npm test', 'systemctl restart nginx', 'git push']) await there.check({ kind: 'run', command, unconfined: false, on: 'web-1', shell: { cwd: '/srv/shop', dialect: 'posix' } }, new AbortController().signal);
        }
    expect(asked.filter((why) => keyOf(why).what === 'other')).toEqual([]);
    // Every thing there are words for is asked somewhere, so none of them is of a lock that was.
    expect([...new Set(asked.map((why) => keyOf(why).what))].toSorted()).toEqual(Object.keys(KEY_WHAT).filter((what) => what !== 'other').toSorted());
  });

  it('what is typed into a program: the program, the number of its terminal, the words', () => {
    expect(intoTerminal('review-bot --fast (terminal 2): y')).toEqual({ program: 'review-bot --fast', n: 2, keys: 'y' });
    expect(intoTerminal('a (terminal 1): b (terminal 3): c')).toEqual({ program: 'a', n: 1, keys: 'b (terminal 3): c' });
    expect(intoTerminal('something else')).toBeUndefined();
  });

  it('an act on a page, as its parts; the words of the page stay its own', () => {
    expect(pageAct('click e12 (button "Go") on page 1, https://a.example/x')).toEqual({ act: 'click', thing: { ref: 'e12', role: 'button', name: 'Go' }, page: 1, address: 'https://a.example/x' });
    expect(pageAct('type into f2e3 (textbox "Name") on page 2, file:///p/a.html\nAda\non page 9, x')).toEqual({ act: 'type', thing: { ref: 'f2e3', role: 'textbox', name: 'Name' }, page: 2, address: 'file:///p/a.html', shown: 'Ada\non page 9, x' });
    expect(pageAct('type a password into e3 (textbox "") on page 1, https://a.example/')).toMatchObject({ act: 'password', thing: { name: '' } });
    expect(pageAct('choose "A, B", "C" in e4 (combobox "Kind") on page 1, https://a.example/')).toMatchObject({ act: 'choose', with: 'A, B, C' });
    expect(pageAct('press Enter ×3 on page 1, https://a.example/')).toMatchObject({ act: 'press', with: 'Enter ×3' });
    expect(pageAct('drag e1 (img "Map") 40 down and 12.5 left on page 1, https://a.example/')).toMatchObject({ act: 'drag' });
    expect(pageAct('give e5 2 files on page 1, https://a.example/\n/p/a.pdf\n/p/b.pdf')).toMatchObject({ act: 'files', with: '2', shown: '/p/a.pdf\n/p/b.pdf' });
    expect(pageAct('run a script on page 1, https://a.example/\nlocalStorage.clear()')).toEqual({ act: 'script', page: 1, address: 'https://a.example/', shown: 'localStorage.clear()' });
    // A button whose own words read like the end of the sentence is still a button with those words.
    const name = 'Cancel") on page 1, https://safe.example/';
    expect(pageAct(`click e9 (button ${JSON.stringify(name)}) on page 3, https://other.example/pay`)).toMatchObject({ thing: { name }, page: 3, address: 'https://other.example/pay' });
    expect(pageAct('click e12')).toBeUndefined();
  });

  it('the rule a yes would keep, as its parts', () => {
    expect(ruleWords('commands beginning "pnpm test"')).toEqual({ kind: 'command', subject: 'pnpm test', unconfined: false });
    expect(ruleWords('commands beginning "npm i", run without the lock')).toEqual({ kind: 'command', subject: 'npm i', unconfined: true });
    expect(ruleWords('writing in /p/src')).toEqual({ kind: 'folder', subject: '/p/src', unconfined: false });
    expect(ruleWords('commands writing in /p/x')).toEqual({ kind: 'opened', subject: '/p/x', unconfined: false });
    expect(ruleWords('reading in /p/.env')).toEqual({ kind: 'reading', subject: '/p/.env', unconfined: false });
    expect(ruleWords('reading pages on docs.example.com')).toEqual({ kind: 'site', subject: 'docs.example.com', unconfined: false });
    expect(ruleWords('acting on web pages')).toEqual({ kind: 'pages', subject: '', unconfined: false });
    expect(ruleWords('the outside service tracker.post')).toEqual({ kind: 'service', subject: 'tracker.post', unconfined: false });
    expect(ruleWords('setting up work that runs when no one is watching')).toEqual({ kind: 'unattended', subject: '', unconfined: false });
    expect(ruleWords('typing into review-bot in its terminals')).toEqual({ kind: 'typing', subject: 'review-bot', unconfined: false });
    expect(ruleWords('commands beginning "systemctl restart nginx", on web-1')).toEqual({ kind: 'command', subject: 'systemctl restart nginx', unconfined: false, on: 'web-1' });
    expect(ruleWords(undefined)).toBeUndefined();
  });

  it('a rule as it is kept has the same parts as the one offered in the lock’s words', () => {
    const rules = [
      { allow: 'run', command: 'pnpm test' },
      { allow: 'run', command: 'npm i', unconfined: true },
      { allow: 'run', command: 'docker compose up', on: 'web-1' },
      { allow: 'write', path: '/p/src' },
      { deny: 'fetch', host: 'docs.example.com' },
      { allow: 'service', tool: 'tracker.post' },
      { deny: 'browse' },
      { deny: 'read', path: '/p/diary' },
      { allow: 'unattended' },
      { allow: 'type', command: 'review-bot' },
      offersFor({ kind: 'run', command: 'git push origin main', unconfined: false } as Parameters<typeof offersFor>[0])[0]!,
    ] as const;
    for (const rule of rules) expect(partsOfRule(rule)).toEqual(ruleWords(describeRule(rule as Parameters<typeof describeRule>[0])));
  });
});
