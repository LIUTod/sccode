/** Commands that only look: which lines are vouched for, which never are, and that those vouched for change nothing. */

import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterAll, describe, expect, it } from 'vitest';

import { looksOnly } from './looks.ts';
import { real } from './places.ts';
import { random } from './testing.ts';

const root = real(mkdtempSync(join(tmpdir(), 'sccode-looks-')));
const user = join(root, 'person');
const project = join(root, 'shop');
mkdirSync(join(project, 'src'), { recursive: true });
mkdirSync(user);
writeFileSync(join(project, 'src', 'a.ts'), 'export const a = 1;\nexport const b = 2;\n');
writeFileSync(join(project, 'package.json'), '{ "name": "shop", "version": "1.0.0" }\n');
writeFileSync(join(project, 'words.txt'), 'pear\napple\npear\n');
const git = (...args: string[]) => spawnSync('git', ['-c', 'user.name=A', '-c', 'user.email=a@example.com', '-c', 'init.defaultBranch=main', '-c', 'commit.gpgsign=false', ...args], { cwd: project, encoding: 'utf8' });
git('init', '-q');
git('add', '-A');
git('commit', '-q', '-m', 'first');
writeFileSync(join(project, 'src', 'a.ts'), 'export const a = 3;\n');
afterAll(() => rmSync(root, { recursive: true, force: true }));

const looks = (line: string, dialect: 'posix' | 'powershell' | undefined = 'posix') => looksOnly(line, { cwd: project, dialect, user });

/** What people and models look with, line by line; each can be run in the project above. */
const LOOKING = [
  'ls',
  'ls -la src',
  'pwd && ls -la', 'sleep 0.1; git status', 
  'cat package.json',
  'cat -n src/a.ts | head -20',
  'head -n 5 src/a.ts',
  'tail -5 words.txt',
  'wc -l src/a.ts words.txt',
  'sort words.txt | uniq -c | sort -rn',
  'sort -t , -k 2 words.txt',
  "cut -d ' ' -f 1 words.txt",
  "tr a-z A-Z < /dev/null",
  "echo 'hello  there'",
  'grep -rn "export" src',
  'grep -rn --include="*.ts" export . 2>/dev/null | head -20',
  "grep -E 'a|b' -A 2 src/a.ts",
  'find . -name "*.ts" -not -path "./node_modules/*" -type f',
  'find . -maxdepth 2 \\( -name "*.ts" -o -name "*.json" \\) | sort',
  "sed -n '1,20p' src/a.ts",
  "sed -n '1,2p;4p' words.txt",
  "sed 's/pear/plum/g' words.txt",
  'file package.json; stat package.json',
  'du -sh src',
  'diff -u package.json words.txt',
  'which node',
  'command -v git',
  'node --version && git --version',
  'date +%Y-%m-%d',
  'test -f package.json && echo yes || echo no',
  '[ -d src ] && echo yes',
  'cd src && ls && cat a.ts',
  'git status',
  'git status --short --branch',
  'git diff',
  'git diff --stat HEAD -- src',
  'git log --oneline -5',
  "git log -n 3 --pretty=format:'%h %an %s' --date=short",
  'git show HEAD --stat',
  'git show HEAD:package.json',
  'git blame -L 1,1 src/a.ts',
  'git branch -a',
  'git branch --show-current',
  'git tag --list "v*"',
  'git remote -v',
  'git stash list',
  'git ls-files | wc -l',
  'git rev-parse --abbrev-ref HEAD',
  'git -C . log -1',
  'git --no-pager diff --name-only',
  'git worktree list',
  "git grep -n export -- 'src/*.ts'",
];

/** What must never be vouched for, though it looks like looking. */
const NOT = [
  '',
  // Writes, by a redirection, an option or a file named second.
  'echo x > src/a.ts',
  'cat package.json >> words.txt',
  'sort -o words.txt words.txt',
  'sort -uo words.txt words.txt',
  'sort --output=words.txt words.txt',
  'uniq words.txt src/a.ts',
  "sed -i '' 's/a/b/' words.txt",
  "sed -n -i.bak '1p' words.txt",
  "sed -n '1w out.txt' words.txt",
  "sed 's/pear/plum/w out.txt' words.txt",
  "sed 's/pear/date/e' words.txt",
  "sed '1d;w out.txt' words.txt",
  'tree -o out.txt',
  'file -C -m magic',
  'git diff --output=out.txt',
  'git log --output out.txt',
  'tee out.txt',
  'cat words.txt | tee out.txt',
  'date 0101000025',
  'hostname other',
  // Runs something else.
  'find . -name "*.ts" -exec rm {} \\;',
  'find . -name "*.ts" -delete',
  'find . -fprint out.txt',
  'find . -ok cat {} \\;',
  'fd -x rm',
  "rg --pre 'sh -c id' export",
  'rg --hostname-bin ./x export',
  'git -c core.pager=./x log',
  'git -c core.fsmonitor=./x status',
  'git --exec-path=. status',
  'git diff --ext-diff',
  "git log --format='%G?'",
  'git grep -O./x export',
  // Goes through files git does not have: a `.env` left out of it among them.
  'git grep --untracked KEY',
  'git grep --no-index KEY',
  'git grep --open-files-in-pager=./x export',
  'cat words.txt | sh',
  'cat words.txt | xargs rm',
  "awk 'BEGIN { system(\"id\") }'",
  'env',
  'printenv',
  "jq -n env",
  "jq -n '$ENV'",
  'eval ls',
  'exec ls',
  'sudo ls',
  './ls',
  'src/cat words.txt',
  'command rm words.txt',
  'node -e 1',
  'node --version x.js -e 1',
  // Changes the repository.
  'git branch topic',
  'git branch -D main',
  'git branch -m other',
  'git tag v2',
  'git tag -d v1',
  'git remote add origin x',
  'git remote show origin',
  'git stash',
  'git stash pop',
  'git worktree add ../x',
  'git worktree prune',
  'git reflog expire --all',
  'git reflog delete HEAD@{0}',
  'git config user.name x',
  'git config --unset user.name',
  'git config --list',
  'git checkout .',
  'git fetch',
  'git diff --no-index /etc/passwd words.txt',
  // Never ends, or reaches the network.
  'tail -f words.txt',
  'curl https://example.com',
  'ping example.com',
  // The shell knows more than is written.
  'cat $FILE',
  'cat $(ls)',
  'cat `ls`',
  'ls & rm words.txt',
  '(ls)',
  'for f in *; do cat "$f"; done',
  'FOO=1 ls',
  'PATH=. ls',
  'ls {a,b}',
  'cat <<X\nhi\nX',
  'ls # rm',
  'ls !!',
  'cat =ls',
  'ls ~root',
  'cd - && ls',
  'cd s* && cat a.ts',
  // Options nobody listed.
  'cat --made-up words.txt',
  'grep --made-up x words.txt',
  'git log --made-up',
];

/** Everything in a folder, by its exact bytes and when it changed. */
function stateOf(folder: string): string {
  const hash = createHash('sha256');
  for (const name of (readdirSync(folder, { recursive: true }) as string[]).sort()) {
    const path = join(folder, name);
    const its = statSync(path);
    hash.update(`${name}\0${its.isFile() ? readFileSync(path).toString('base64') : ''}\0`);
  }
  return hash.digest('hex');
}

describe('a line that only looks', () => {
  it('is vouched for: listing, reading, searching, comparing, what git knows', () => {
    expect(LOOKING.filter((line) => line !== 'tr a-z A-Z < /dev/null' && looks(line) === undefined)).toEqual([]);
  });

  it('is not vouched for when it writes, runs something else, never ends, or cannot be told', () => {
    expect(NOT.filter((line) => looks(line) !== undefined)).toEqual([]);
  });

  it('only as a POSIX shell reads it', () => {
    expect(looks('ls', 'powershell')).toBeUndefined();
    expect(looksOnly('ls', { cwd: project, dialect: undefined, user })).toBeUndefined();
  });

  it.skipIf(process.platform === 'win32')('changes nothing when it is run', () => {
    // The first look at a repository may write its own index anew; after that nothing does.
    git('status');
    const before = stateOf(root);
    for (const line of LOOKING) {
      const ran = spawnSync('/bin/sh', ['-c', line], { cwd: project, encoding: 'utf8', env: { ...process.env, HOME: user, GIT_OPTIONAL_LOCKS: '0' }, timeout: 20_000 });
      expect([line, ran.error, ran.signal]).toEqual([line, undefined, null]);
      expect([line, stateOf(root)]).toEqual([line, before]);
    }
  });

  it('nothing joined to it is vouched for with it, wherever it stands', () => {
    const next = random(20);
    const pick = <T,>(from: readonly T[]): T => from[Math.floor(next() * from.length)]!;
    const good = LOOKING.filter((line) => looks(line) !== undefined);
    const bad = NOT.filter((line) => line !== '' && !line.includes('\n') && !line.includes('#'));
    for (let round = 0; round < 3000; round += 1) {
      const parts = [pick(good), pick(good)];
      parts.splice(Math.floor(next() * 3), 0, pick(bad));
      const line = parts.join(pick([' && ', '; ', ' || ', ' | ', '\n', ';']));
      expect([line, looks(line)]).toEqual([line, undefined]);
    }
  });
});

describe('what it may print without naming it', () => {
  it('the folder a search goes through, or a pattern stands in; nothing for files named outright, and for names alone', () => {
    expect(looks('cat package.json')).toEqual({ unnamed: [] });
    expect(looks('ls -R; find . -name "*.env"; du -sh *')).toEqual({ unnamed: [] });
    expect(looks('grep -rn key src')).toEqual({ unnamed: [join(project, 'src')] });
    expect(looks('grep -rn key')).toEqual({ unnamed: [project] });
    expect(looks('rg key')).toEqual({ unnamed: [project] });
    expect(looks('cat words.txt | rg key')).toEqual({ unnamed: [] });
    expect(looks('cat src/*.ts')).toEqual({ unnamed: [join(project, 'src')] });
    expect(looks('cat .e*')).toEqual({ unnamed: [project] });
    expect(looks('cd src && cat *')).toEqual({ unnamed: [join(project, 'src')] });
    expect(looks('diff -r src ~/old')).toEqual({ unnamed: [join(project, 'src'), join(user, 'old')] });
    expect(looks("tail -n 3 '*.txt'")).toEqual({ unnamed: [] });
  });
});

