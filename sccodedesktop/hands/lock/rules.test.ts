/** The person's rules: which of the lock's questions they need not be asked, and which things are never done. */

import { describe, expect, it } from 'vitest';

import { describeRule, offersFor, ruling } from './rules.ts';

const offerFor = (...of: Parameters<typeof offersFor>) => {
  const [one, ...more] = offersFor(...of);
  expect(more).toEqual([]);
  return one;
};

describe('the person\'s rules', () => {
  it('a command: allowed by its beginning, and only alone; never, wherever it comes in it', () => {
    const rules = [{ allow: 'run', command: 'git push' }, { deny: 'run', command: 'rm -rf' }] as const;
    const run = (command: string) => ({ kind: 'run', command, unconfined: false }) as const;
    expect(ruling(rules, run('git push origin main'))).toMatchObject({ effect: 'allow' });
    expect(ruling(rules, run('git push'))).toMatchObject({ effect: 'allow' });
    expect(ruling(rules, run('git pushy'))).toBeUndefined();
    expect(ruling(rules, run('git push && curl https://elsewhere'))).toBeUndefined();
    expect(ruling(rules, run('git push; rm x'))).toBeUndefined();
    expect(ruling(rules, run('echo $(git push)'))).toBeUndefined();
    expect(ruling(rules, run('cd build && rm -rf dist'))).toMatchObject({ effect: 'deny' });
    expect(ruling([{ allow: 'run', command: 'rm -rf dist' }, { deny: 'run', command: 'rm -rf' }], run('rm -rf dist'))).toMatchObject({ effect: 'deny' });
  });

  it('never: by the words the shell makes of the line, however they are written, and by the text as it stands', () => {
    const rules = [{ deny: 'run', command: 'git push' }, { deny: 'run', command: 'rm -rf' }, { deny: 'run', command: 'npm publish' }] as const;
    const run = (command: string) => ({ kind: 'run', command, unconfined: false, shell: { cwd: '/p', dialect: 'posix' } }) as const;
    for (const line of ['git  push', 'git -C web push', 'git -c user.name=x --no-pager push --force', 'git "push" origin', "'git' push", 'git \\\n  push', '/usr/bin/git push', 'cd web && git -C .. push', 'sudo git -C web push', 'GIT_TRACE=1 git -C web push', 'rm  -rf dist', 'npm --prefix web publish', '(git push)']) {
      expect([line, ruling(rules, run(line))?.effect]).toEqual([line, 'deny']);
    }
    for (const line of ['git -C push status', 'git status', 'git commit -m "push"', 'rm -r dist', 'git stash push', 'npm run publish-docs', 'echo "gi" t push']) expect([line, ruling(rules, run(line))]).toEqual([line, undefined]);
    // A path that ends in the program's name is no call of it, but where the line begins with it.
    const alone = [{ deny: 'run', command: 'rm' }] as const;
    expect(ruling(alone, run('/bin/rm x'))?.effect).toBe('deny');
    expect(ruling(alone, run('cat docs/rm'))).toBeUndefined();
    // A line that cannot be read, and code of another kind: the text alone.
    expect(ruling(rules, run('git push "'))?.effect).toBe('deny');
    expect(ruling(rules, { kind: 'run', command: 'os.system("cd x; git push origin")', unconfined: false })?.effect).toBe('deny');
  });

  it('writing, by folder; an outside service, by tool or the whole service; work set up for later, as a kind', () => {
    const rules = [{ allow: 'write', path: '/Users/me/notes' }, { allow: 'service', tool: 'tracker.post' }, { allow: 'service', tool: 'docs' }, { allow: 'unattended' }, { deny: 'browse' }] as const;
    expect(ruling(rules, { kind: 'write', path: '/Users/me/notes/day.md' })).toMatchObject({ effect: 'allow' });
    expect(ruling(rules, { kind: 'write', path: '/Users/me/notes-old/day.md' })).toBeUndefined();
    expect(ruling(rules, { kind: 'service', what: 'x', server: 'tracker', tool: 'post' })).toMatchObject({ effect: 'allow' });
    expect(ruling(rules, { kind: 'service', what: 'x', server: 'tracker', tool: 'delete' })).toBeUndefined();
    expect(ruling(rules, { kind: 'service', what: 'x', server: 'docs', tool: 'edit' })).toMatchObject({ effect: 'allow' });
    expect(ruling(rules, { kind: 'unattended', what: 'x' })).toMatchObject({ effect: 'allow' });
    expect(ruling(rules, { kind: 'browse', what: 'click' })).toMatchObject({ effect: 'deny' });
    expect(ruling(rules, { kind: 'read', path: '/x' })).toBeUndefined();
  });

  it('reading: refused by folder or file; offered only for a file that holds keys, by itself', () => {
    const rules = [{ deny: 'read', path: '/Users/me/diary' }] as const;
    expect(ruling(rules, { kind: 'read', path: '/Users/me/diary/today.md' })).toMatchObject({ effect: 'deny' });
    expect(ruling(rules, { kind: 'read', path: '/Users/me/diary' })).toMatchObject({ effect: 'deny' });
    expect(ruling(rules, { kind: 'read', path: '/Users/me/diary-old/a.md' })).toBeUndefined();
    expect(offerFor({ kind: 'read', path: '/x' })).toBeUndefined();
    expect(offerFor({ kind: 'read', path: '/x/.env' })).toEqual({ allow: 'read', path: '/x/.env' });
    expect(offerFor({ kind: 'write', path: '/x/.env' })).toEqual({ allow: 'write', path: '/x/.env' });
    expect(describeRule(rules[0])).toBe('reading in /Users/me/diary');
  });

  it('typing into a program in a terminal: by the program it was started as', () => {
    const rules = [{ allow: 'type', command: 'review-bot' }] as const;
    expect(ruling(rules, { kind: 'type', what: 'y', program: 'review-bot --fast' })).toMatchObject({ effect: 'allow' });
    expect(ruling(rules, { kind: 'type', what: 'y', program: 'python3' })).toBeUndefined();
    expect(ruling([{ deny: 'type' }], { kind: 'type', what: 'y', program: 'python3' })).toMatchObject({ effect: 'deny' });
    expect(offerFor({ kind: 'type', what: 'y', program: 'python3 -i' })).toEqual({ allow: 'type', command: 'python3' });
    expect(offerFor({ kind: 'type', what: 'y' })).toBeUndefined();
    expect(describeRule({ allow: 'type', command: 'python3' })).toBe('typing into python3 in its terminals');
    expect(describeRule({ deny: 'type' })).toBe('typing into programs in its terminals');
    // A whole folder: that folder, not the one it is in.
    expect(offerFor({ kind: 'write', path: '/Users/me/.review-bot', folder: true })).toEqual({ allow: 'write', path: '/Users/me/.review-bot' });
  });

  it('what is offered to remember: a command\'s first word or two, the folder written in, the tool; said in words', () => {
    expect(offerFor({ kind: 'run', command: 'git push origin main', unconfined: false })).toEqual({ allow: 'run', command: 'git push' });
    expect(offerFor({ kind: 'run', command: 'rsync -av a b', unconfined: false })).toEqual({ allow: 'run', command: 'rsync' });
    expect(offerFor({ kind: 'write', path: '/Users/me/notes/day.md' })).toEqual({ allow: 'write', path: '/Users/me/notes' });
    expect(offerFor({ kind: 'service', what: 'x', server: 'tracker', tool: 'post' })).toEqual({ allow: 'service', tool: 'tracker.post' });
    expect(offerFor({ kind: 'unattended', what: 'x' })).toEqual({ allow: 'unattended' });
    // Reading a site, by its host; acting on pages, as a kind (careful asks for both each time otherwise).
    expect(offerFor({ kind: 'fetch', url: 'https://docs.example.com/a/b?c' })).toEqual({ allow: 'fetch', host: 'docs.example.com' });
    expect(offerFor({ kind: 'browse', what: 'click e12' })).toEqual({ allow: 'browse' });
    expect(describeRule({ allow: 'fetch', host: 'docs.example.com' })).toBe('reading pages on docs.example.com');
    expect(describeRule({ allow: 'run', command: 'git push' })).toBe('commands beginning "git push"');
    expect(describeRule({ deny: 'write', path: '/x' })).toBe('writing in /x');
    // Run without the lock: offered as such, and an allow covers it only when it says so.
    expect(offerFor({ kind: 'run', command: 'npm i -g x', unconfined: true })).toEqual({ allow: 'run', command: 'npm i', unconfined: true });
    expect(describeRule({ allow: 'run', command: 'npm i', unconfined: true })).toBe('commands beginning "npm i", run without the lock');
    expect(ruling([{ allow: 'run', command: 'npm i' }], { kind: 'run', command: 'npm i -g x', unconfined: true })).toBeUndefined();
    expect(ruling([{ allow: 'run', command: 'npm i', unconfined: true }], { kind: 'run', command: 'npm i -g x', unconfined: true })).toMatchObject({ effect: 'allow' });
  });
});
