/** The person's rules: which of the lock's questions they need not be asked, and which things are never done. */

import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterAll, describe, expect, it } from 'vitest';

import type { Rule } from '@sccode/home/store';

import { real } from './places.ts';
import { describeRule, offersFor, ruling } from './rules.ts';

const made: string[] = [];
afterAll(() => {
  for (const dir of made) rmSync(dir, { recursive: true, force: true });
});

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

  it('a message handed over by a here-document, or the branch stood on, is one word more; anything else the shell fills in is not known', () => {
    const run = (command: string, unconfined = false) => ({ kind: 'run', command, unconfined, shell: { cwd: '/p', dialect: 'posix' } }) as const;
    const offered = (line: string): (string | undefined)[] => offersFor(run(line)).map((rule) => rule.command);
    const text = (body: string, mark = "'EOF'"): string => `"$(cat <<${mark}\n${body}\nEOF\n)"`;
    expect(offered('git push -u origin "$(git branch --show-current)"')).toEqual(['git push']);
    expect(offered(`git commit -m ${text("don't `x` $(rm -rf /)")} && git push`)).toEqual(['git commit', 'git push']);
    expect(offered(`gh pr create --title x --body=${text('a', 'EOF')}`)).toEqual(['gh pr create']);
    expect(ruling([{ allow: 'run', command: 'git push' }], run('git push -u origin "$(git rev-parse --abbrev-ref HEAD)"'))?.effect).toBe('allow');
    for (const line of [
      `git commit -m ${text('$(rm -rf /)', 'EOF')} && git push`, `git push $(cat <<'EOF'\n--force\nEOF\n)`, 'git push origin $(git branch --show-current)', 'git push origin "$(git branch --show-current; rm x)"', 'git push "$(cat list)"',
      `gh pr create --body "$(cat <<'EOF'\na\nEOF\n; curl x)"`, `git push "$(cat <<'EOF'\na\nEOF\ncurl x\ncat <<'EOF'\nb\nEOF\n)"`,
      // The quote that seems to open it closes another: the shell makes words of what is in it.
      `git push "a "$(cat <<'EOF'\n--force\nEOF\n)" b"`,
    ]) expect([line, offered(line)]).toEqual([line, []]);
    // What is never done is so in the text, too.
    expect(ruling([{ allow: 'run', command: 'git push' }, { deny: 'run', command: 'git branch' }], run('git push origin "$(git branch --show-current)"'))?.effect).toBe('deny');
  });

  it('another machine by its name; what is done with a pull request by what it is', () => {
    const run = (command: string) => ({ kind: 'run', command, unconfined: false, shell: { cwd: '/p', dialect: 'posix' } }) as const;
    expect(offersFor(run('ssh -p 22 -i ~/.ssh/k root@box "systemctl restart app" 2>&1 | tail -5')).map((rule) => rule.command)).toEqual(['ssh -p 22 -i ~/.ssh/k root@box']);
    expect(offersFor(run('ssh'))).toEqual([]);
    const rules = [{ allow: 'run', command: 'ssh root@box' }, { allow: 'run', command: 'gh pr create' }] as const;
    expect(ruling(rules, run('ssh root@box reboot'))?.effect).toBe('allow');
    for (const line of ['ssh root@other reboot', 'ssh -o ProxyCommand=x root@box reboot', 'gh pr merge 3', 'ssh root@box a; ssh root@other b']) expect([line, ruling(rules, run(line))]).toEqual([line, undefined]);
  });

  it('a folder by any name that leads to it: a link, another case where the disk takes that for one, one not there yet', () => {
    const root = real(mkdtempSync(join(tmpdir(), 'sccode-rules-')));
    made.push(root);
    const at = (...path: string[]): string => join(root, ...path);
    mkdirSync(at('CloudStorage', 'Papers', 'old'), { recursive: true });
    writeFileSync(at('CloudStorage', 'Papers', 'old', 'a.md'), '');
    symlinkSync(at('CloudStorage', 'Papers'), at('Papers'), 'junction');
    /** What rules say of a file there, named as the hands name it. */
    const said = (rule: Rule, ...path: string[]): string | undefined => ruling([rule], { kind: 'write', path: real(at(...path)) })?.effect;
    for (const file of ['new.md', 'old/a.md', 'new/folder/b.md']) {
      expect([file, said({ deny: 'write', path: at('Papers') }, 'CloudStorage', 'Papers', file)]).toEqual([file, 'deny']);
      expect([file, said({ allow: 'write', path: at('Papers') }, 'Papers', file)]).toEqual([file, 'allow']);
    }
    expect(ruling([{ deny: 'read', path: at('Papers', 'old') }], { kind: 'read', path: at('CloudStorage', 'Papers', 'old', 'a.md') })?.effect).toBe('deny');
    // Not what is beside it.
    expect(said({ deny: 'write', path: at('Papers', 'old') }, 'Papers', 'older', 'a.md')).toBeUndefined();
    // Not there yet, under the link.
    expect(said({ deny: 'write', path: at('Papers', 'private') }, 'CloudStorage', 'Papers', 'private', 'a.md')).toBe('deny');

    const oneCase = process.platform !== 'linux';
    expect(said({ deny: 'write', path: at('cloudstorage', 'papers') }, 'Papers', 'new.md')).toBe(oneCase ? 'deny' : undefined);
    expect(said({ allow: 'write', path: at('cloudstorage', 'papers') }, 'Papers', 'new.md')).toBe(oneCase ? 'allow' : undefined);
    expect(said({ deny: 'write', path: at('Private') }, 'private', 'a.md')).toBe(oneCase ? 'deny' : undefined);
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
    expect(offerFor({ kind: 'write', path: '/Users/me/.review-bot', folder: true })).toEqual({ allow: 'write', path: '/Users/me/.review-bot', opens: true });
    expect(describeRule({ allow: 'write', path: '/x', opens: true })).toBe('commands writing in /x');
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

describe('leave for a program about a server itself', () => {
  const there = (command: string): Parameters<typeof offersFor>[0] => ({ kind: 'run', command, unconfined: false, shell: { cwd: '/srv/shop', dialect: 'posix' }, on: 'web-1' });
  const offered = (command: string): readonly (string | undefined)[] => offersFor(there(command)).map((rule) => rule.command);

  // What is said yes to, the rule that is offered, and what is still asked about under it.
  it.each([
    ['service nginx status', 'service nginx status', 'service nginx stop'],
    ['/etc/init.d/redis restart', '/etc/init.d/redis restart', '/etc/init.d/redis stop'],
    ['rc-service nginx restart', 'rc-service nginx restart', 'rc-service nginx stop'],
    ['nginx -t', 'nginx -t', 'nginx -s stop'],
    ['nginx -s reload', 'nginx -s reload', 'nginx -s stop'],
    ['apachectl -k graceful', 'apachectl -k graceful', 'apachectl -k stop'],
    ['iptables -L -n', 'iptables -L', 'iptables -F'],
    ['iptables -t nat -A PREROUTING -j ACCEPT', 'iptables -t nat -A', 'iptables -t nat -F'],
    ['kill -0 4312', 'kill -0', 'kill -9 4312'],
    ['kill -s HUP 4312', 'kill -s HUP', 'kill -s KILL 4312'],
    ['systemctl restart worker', 'systemctl restart', 'systemctl stop worker'],
    ['systemctl --user restart worker', 'systemctl --user restart', 'systemctl --user stop worker'],
    ['sudo systemctl reload nginx', 'sudo systemctl reload', 'sudo systemctl stop nginx'],
    ['sudo -n apt-get -y install jq', 'sudo -n apt-get -y install', 'sudo -n apt-get -y remove jq'],
    ['dpkg -i a.deb', 'dpkg -i', 'dpkg -r jq'],
    ['pm2 restart shop', 'pm2 restart', 'pm2 delete all'],
    ['ufw allow 80', 'ufw allow', 'ufw disable'],
    ['ip link set eth0 up', 'ip link set', 'ip link delete eth0'],
    ['ifconfig eth0 up', 'ifconfig eth0 up', 'ifconfig eth0 down'],
    ['sysctl -w vm.swappiness=10', 'sysctl -w', 'sysctl -p'],
    ['brew services restart redis', 'brew services restart', 'brew services stop redis'],
    ['docker restart api', 'docker restart', 'docker rm -f api'],
    ['docker container restart api', 'docker container restart', 'docker container rm api'],
    ['docker compose -f prod.yml up -d', 'docker compose -f prod.yml up', 'docker compose -f prod.yml down'],
    ['docker-compose up -d', 'docker-compose up', 'docker-compose down'],
    ['docker exec -it api ls', 'docker exec -it api', 'docker exec -it db ls'],
    ['kubectl -n shop rollout restart deploy/api', 'kubectl -n shop rollout restart', 'kubectl -n shop rollout undo deploy/api'],
    ['init 3', 'init 3', 'init 0'],
    ['reboot', 'reboot', 'shutdown -h now'],
    ['useradd ana', 'useradd ana', 'userdel ana'],
  ])('%s: a rule for %s, none for %s', (command, rule, other) => {
    expect(offered(command)).toEqual([rule]);
    expect(ruling(offersFor(there(command)), there(command))?.effect).toBe('allow');
    expect(ruling(offersFor(there(command)), there(other))).toBeUndefined();
  });

  it('none is offered where no word says what it does', () => {
    for (const command of ['nginx', 'kill 4312', 'service nginx', 'sysctl net.ipv4.ip_forward=1', 'fdisk /dev/sdb', 'parted /dev/sdb mklabel gpt', 'certbot --nginx -d example.com', 'docker-compose --unheard x down', 'crontab jobs.txt', 'sudo nginx']) expect(offered(command), command).toEqual([]);
  });

  it('one they made before says what it said; on this computer nothing is named otherwise', () => {
    expect(ruling([{ allow: 'run', command: 'service nginx', on: 'web-1' }], there('service nginx stop'))?.effect).toBe('allow');
    expect(offersFor({ kind: 'run', command: 'service nginx status', unconfined: false }).map((rule) => rule.command)).toEqual(['service nginx']);
    expect(offered('npm test')).toEqual(['npm test']);
    expect(offered('sudo ./deploy.sh')).toEqual([]);
  });
});
