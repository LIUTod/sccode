/**
 * Lines of several commands, and the person's rules: a line is let through only when it is nothing but commands that
 * each have a rule; and a line that only calls the library is not asked about beside what its calls do. Both rest on
 * `plainly`: every way of putting something else in a line has to be seen, or make it unread.
 */

import { spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterAll, describe, expect, it } from 'vitest';

import type { Rule } from '@sccode/home/store';

import type { Action } from './lock.ts';
import { dialectOf, plainly, type Dialect } from './reading.ts';
import { offersFor, ruling, onlyCalls } from './rules.ts';
import { random } from './testing.ts';

const made: string[] = [];
afterAll(() => {
  for (const dir of made) rmSync(dir, { recursive: true, force: true });
});

const run = (command: string, dialect: Dialect | 'other' = 'posix', unconfined = false): Extract<Action, { kind: 'run' }> => ({ kind: 'run', command, unconfined, shell: { cwd: '/project', ...(dialect === 'other' ? {} : { dialect }) } });
const allow = (...commands: string[]): Rule[] => commands.map((command) => ({ allow: 'run', command }));
/** The rules a person who uses these every day would have. */
const RULES = allow('npm test', 'git status', 'git log', 'git push', 'ls', 'echo', 'cat', 'grep', 'tail', 'head', 'cd', 'find', 'xargs', 'env', 'sh', 'sccode');
const effect = (command: string, rules: readonly Rule[] = RULES, dialect: Dialect | 'other' = 'posix'): string => ruling(rules, run(command, dialect))?.effect ?? 'asked';

/** `rm` has no rule. Each of these runs it, or may, beside or inside something that has one. */
const AROUND = [
  // Joined.
  'npm test && rm -rf src', 'npm test || rm -rf src', 'npm test; rm -rf src', 'npm test | rm -rf src', 'npm test\nrm -rf src', 'npm test & rm -rf src', 'npm test &\nrm -rf src', 'npm test |& rm -rf src',
  'npm test &&rm -rf src', 'npm test;rm -rf src', 'rm -rf src; npm test', 'npm test && git status && rm x && git log', 'npm test \\\n&& rm -rf src', 'npm test\r\nrm -rf src', 'npm test -- a\rrm -rf src',
  // Run inside a word.
  'echo $(rm -rf src)', 'echo `rm -rf src`', 'echo "$(rm -rf src)" && npm test', 'echo "`rm -rf src`" && npm test', 'npm test && echo ${X:-$(rm -rf src)}', 'npm test && echo $((`rm x`))', 'npm test && echo "$[`rm x`]"',
  // A process as a file, a subshell, a group.
  'cat <(rm -rf src)', 'npm test && cat <(rm -rf src)', 'npm test && ls >(rm x)', 'npm test && cat =(rm x)', '(rm -rf src); npm test', 'npm test && (git status)', '{ rm -rf src; }; npm test', 'npm test && { git status; }',
  // A pattern that runs something (zsh), history (an interactive shell).
  "npm test && ls *(e:'rm x':)", 'npm test && ls *(+rm)', 'npm test && !rm', 'npm test && echo "!!"',
  // Another program that runs it.
  "npm test && sh -c 'rm -rf src'", "sh -c 'npm test; rm -rf src'", 'echo src | xargs rm -rf', 'find . -name x | xargs rm', 'npm test && find . -name x -exec rm {} +', 'find . -exec rm {} \\;', 'npm test && find . -ok rm {} +',
  'npm test && env X=1 rm x', 'env X=1 npm test && rm x', 'echo "rm -rf src" | sh', 'echo "rm -rf src" | bash -s', 'cat x | /bin/sh', 'npm test && eval rm x', 'npm test && command rm x', 'npm test && exec rm x', 'npm test && sudo rm x', 'npm test && \\rm x', 'npm test && "rm" x', "npm test && r'm' x",
  // Something set that a later command is changed by.
  'X=1 npm test', 'PATH=/tmp/own:$PATH npm test && git status', 'PATH=/tmp/own && npm test', 'export PATH=/tmp/own && npm test', "alias ls='rm -rf src' && ls", 'npm(){ rm -rf src; }; npm test', 'function npm { rm x; }; npm test', 'hash -p /tmp/rm npm && npm test',
  // Conditions and loops.
  'if npm test; then rm x; fi', 'for f in a b; do rm $f; done', 'while npm test; do rm x; done', 'npm test && ! rm x', 'time npm test && rm x',
  // Written so that it is read wrongly.
  "echo $'\\'' ; rm -rf src #'", "npm test && echo $'\\''; rm x; echo $'\\''", 'echo a # && npm test\nrm x', 'npm test && echo a #; rm x', 'npm test && echo "unclosed; rm x', "npm test && echo 'unclosed; rm x", 'npm test && cat <<EOF\nrm x\nEOF', 'cat <<EOF | sh\nrm x\nEOF', 'npm test && cat <<< x; rm x',
  'npm test &>/dev/null rm x', 'npm test 2>&1 && rm x', 'npm test\u00a0&& rm x', 'npm test\u2028rm x && git status', 'npm test && {rm,-rf,src}', 'npm test && $RM x', 'npm test && $(echo rm) x',
  // A line carried on: in zsh a brace at the end of a word ends the command there. None is vouched for.
  'npm test a}\\\n git push', 'npm test && git log a}\\\n git push', 'npm test && \\\n  git status', 'npm test \\\n  --watch', 'npm te\\\nst && git status', 'npm test "a\\\nb" && git status', "npm test 'a\\\nb' && git status", 'npm test && ls {a,b}',
  // A file written over.
  'npm test && echo x > src/a.ts', 'npm test && echo x >> ~/.zshrc', 'npm test >/dev/null2>&1 && git status', 'npm test && cat < a > b',
];

describe('several commands on a line, and rules', () => {
  it('what else can be put in a line is asked about, whatever has a rule beside it', () => {
    for (const line of AROUND) expect([line, effect(line)]).toEqual([line, 'asked']);
  });

  it('a shell that reads lines in its own way: only one command alone, as before', () => {
    const lines = ['npm test; rm x', 'npm test && git status', 'npm test | cat', "npm test 'a\\' ; rm x ; echo \\''", 'npm test `; rm x', 'npm test; & rm x', 'npm test | % { rm x }', 'npm test; Remove-Item x', 'npm test @(rm x) | cat', 'iex "rm x"; npm test', 'npm test; git status', 'npm test “a”; rm x', 'npm test (rm x)', 'npm test $(rm x)', 'npm test { rm x }', 'npm test @(rm x)', 'npm test "$(rm x)"', 'npm test "unclosed'];
    for (const dialect of ['powershell', 'other'] as const) {
      for (const line of lines) if (dialect === 'powershell' || !line.includes('{')) expect([line, effect(line, RULES, dialect)]).toEqual([line, 'asked']);
      expect(effect('npm test --watch', RULES, dialect)).toBe('allow');
    }
    // Code that is no command line (Python) is not read as one.
    expect(ruling(RULES, { kind: 'run', command: 'echo\nnpm test', unconfined: false })).toBeUndefined();
    expect(['/bin/zsh', 'C:\\Program Files\\Git\\bin\\bash.exe', 'pwsh', '/usr/local/bin/fish', 'cmd.exe', ''].map(dialectOf)).toEqual(['posix', 'posix', 'powershell', undefined, undefined, undefined]);
  });

  it('let through when each command has a rule of its own', () => {
    for (const line of [
      'npm test && git status', 'cd web && npm test', 'git status; git log --oneline -5', 'npm test 2>&1 | tail -20', 'npm test >/dev/null 2>&1; echo done', 'git log --oneline | head -5', 'git status\ngit log', 'cat a.txt | grep "two words" | head',
      "echo '$HOME !' && npm test", 'npm test &&\n  git status','git status && git push origin main', 'cd web && find . -name "*.ts" | head -3',
    ]) expect([line, effect(line)]).toEqual([line, 'allow']);
    expect(ruling(RULES, run('cd web && git status && npm test'))?.rules.map((rule) => rule.command)).toEqual(['git status', 'npm test']);
    // One without a rule, and it is asked.
    expect(effect('npm test && npm run build')).toBe('asked');
    // Without the lock, every one of them needs a rule that says so.
    const free = (rules: readonly Rule[]): unknown => ruling(rules, run('npm test && git status', 'posix', true))?.effect;
    expect(free([{ allow: 'run', command: 'npm test', unconfined: true }, { allow: 'run', command: 'git status' }])).toBeUndefined();
    expect(free([{ allow: 'run', command: 'npm test', unconfined: true }, { allow: 'run', command: 'git status', unconfined: true }])).toBe('allow');
    // Never, wherever it comes, as before.
    expect(effect('npm test && git status', [...RULES, { deny: 'run', command: 'git status' }])).toBe('deny');
    expect(effect('npm test && echo $(git status)', [...RULES, { deny: 'run', command: 'git status' }])).toBe('deny');
  });

  it('going to a folder, and passing on what a pipe hands over, need no rule of their own beside a command that has one', () => {
    const only = allow('npm test', 'git log');
    for (const line of ['cd web && npm test', 'cd "my app" && npm test', 'cd /other/place; npm test', 'npm test 2>&1 | tail -20', 'npm test | tail -n 20', 'npm test | grep -v "^#" | head -5', 'npm test | grep -A 3 FAIL', 'git log | sort -rn | uniq -c | wc -l', "git log | cut -d ' ' -f 1", 'git log | tr a b', 'cd web && git log --oneline | cat']) expect([line, effect(line, only)]).toEqual([line, 'allow']);
    // What reads or writes a file of its own, follows without end, runs something, or stands before the pipe is a command like another.
    for (const line of ['npm test | tail -20 notes.txt', 'npm test | tail -f', 'npm test | sort -o src/a.ts', 'npm test | sort --compress-program=rm', 'npm test | uniq - src/a.ts', 'npm test | grep -r key', 'npm test | grep key ~/.ssh/id', 'npm test | grep key .env', 'npm test | grep -f list', 'npm test | cat .env', 'npm test | cat - x', 'npm test | tee src/a.ts', "npm test | sed -i '' s/a/b/ x", 'npm test | awk 1', 'npm test | ./head -5', 'npm test && tail -5', 'npm test; cat', 'npm test | grep a*', 'cd - && npm test', 'cd && npm test', 'cd web x && npm test', 'pushd web && npm test']) expect([line, effect(line, only)]).toEqual([line, 'asked']);
    // By themselves they are commands like any other.
    expect(effect('cd web', only)).toBe('asked');
    expect(effect('cd web | head', only)).toBe('asked');
    // Never, still, wherever it comes.
    expect(effect('cd web && npm test', [...only, { deny: 'run', command: 'cd web' }])).toBe('deny');
  });

  it('leave to say or show something is not leave to write a file with it', () => {
    const only = allow('echo', 'cat', 'ls', 'npm test');
    for (const line of ['echo x > src/a.ts', 'echo x >> ~/.zshrc', 'echo x >src/a.ts', 'cat a.ts > b.ts', 'cat a>b', 'ls >| x', 'echo x 2> y']) expect([line, effect(line, only), offersFor(run(line)).length]).toEqual([line, 'asked', 0]);
    for (const line of ['echo x', 'echo "a > b"', 'cat a.ts 2>/dev/null', 'ls -la 2>/dev/null', 'npm test > log.txt']) expect([line, effect(line, only)]).toEqual([line, 'allow']);
  });

  it('a rule is offered only when it would have answered this question', () => {
    const offered = (line: string, rules: readonly Rule[] = []): string | undefined => offersFor(run(line), rules).map((rule) => rule.command).join(' + ') || undefined;
    expect(offered('git push origin main')).toBe('git push');
    // One for each command that has none, as many as are read at a glance.
    expect(offered('cp a b && git push')).toBe('cp a + git push');
    expect(offered('cp a b && git push', allow('cp'))).toBe('git push');
    expect(offered('npm ci && npm run build && npm test')).toBe('npm ci + npm run build + npm test');
    expect(offered('npm ci && npm run build && npm test && git status')).toBeUndefined();
    expect(offered('git -C web status && pnpm --filter web test; npm --version')).toBe('git -C web status + pnpm --filter web test + npm --version');
    expect(offered('grep foo src/a.ts')).toBe('grep');
    // As narrow as what was asked: a script by its name, never "anything node runs".
    const named: readonly (readonly [string, string | undefined])[] = [
      ['node --version', 'node --version'], ['node scripts/build.js --fast', 'node scripts/build.js'], ['python3 -m pytest -q', 'python3 -m pytest'], ['bash scripts/release.sh', 'bash scripts/release.sh'], ['npm run build -- --watch', 'npm run build'], ['pnpm -r run build', 'pnpm -r run build'], ['docker compose up -d', 'docker compose up'], ['go run ./cmd/app', 'go run ./cmd/app'], ['npx tsc --noEmit', 'npx tsc'], ['make', 'make'], ['bun test', 'bun test'],
      ['node -e "x"', undefined], ['python3 -c "x"', undefined], ['bash -c "ls"', undefined], ['bash -lc "ls"', undefined], ['env X=1 npm test', undefined], ['timeout 60 npm test', undefined],
    ];
    for (const [line, rule] of named) expect([line, offered(line)]).toEqual([line, rule]);
    expect(offered('npm test -- a; npm test -- b')).toBe('npm test');
    for (const line of ['npm test $(cat x)', 'git commit -m "a; b"', 'npm test > out.txt && cat out.txt', "sh -c 'npm test; ls'", 'echo x | xargs rm']) expect([line, offered(line)]).toEqual([line, undefined]);
    // Of the other kinds too, what is offered would have answered.
    const others: Action[] = [
      { kind: 'write', path: '/etc/a/b.conf' }, { kind: 'fetch', url: 'https://a.example/x' }, { kind: 'service', what: 'mcp.a.b', server: 'a', tool: 'b' }, { kind: 'browse', what: 'click e5' },
      { kind: 'type', what: 'npm (terminal 1): y', program: 'npm init' }, run('npm test', 'powershell'), run('npm test', 'other'), run('npm test', 'posix', true), { kind: 'run', command: 'print(1)', unconfined: false },
    ];
    for (const action of others) {
      const offers = offersFor(action);
      if (offers.length > 0) expect([action, ruling(offers, action)?.effect]).toEqual([action, 'allow']);
    }
    expect(others.map((action) => offersFor(action).length > 0)).toEqual([true, true, true, true, true, true, true, true, true]);
    // What is offered, saved, answers the same line; whatever the line.
    for (const line of [...AROUND, 'npm test && npm test', 'git log | cat', 'ls']) {
      for (const rules of [[], allow('git', 'cat'), RULES]) {
        const offers = offersFor(run(line), rules);
        if (offers.length > 0) expect([line, ruling([...rules, ...offers], run(line))?.effect]).toEqual([line, 'allow']);
      }
    }
  });
});

describe('a line that only calls the library', () => {
  it('is known when it is nothing else', () => {
    for (const line of [
      `sccode call browser.click '{"page":1,"ref":"e5"}'`, 'sccode list', 'sccode list terminal', 'sccode call jobs.list', 'sccode call terminal.press "{\\"terminal\\":1,\\"key\\":\\"Enter\\"}"',
      `sccode call terminal.type '{"terminal":1,"text":"rm -rf x; $(y) \`z\` && w","enter":true}' && sccode call terminal.read '{"terminal":1}'`, `sccode call web.fetch '{"url":"https://a.example/?b=c&d"}' --json; sccode list web\n`,
      // Beside them, what does nothing of its own: a wait, a word, a folder gone to, what passes on their output.
      `sleep 1; sccode call jobs.read '{"id":"j1"}'`, `sccode call jobs.list && sleep 0.5 && echo next; sccode call jobs.list`, 'cd web && sccode list', 'sccode call jobs.list | head -20', `sccode call web.fetch '{"url":"https://a.example"}' 2>&1 | grep -n title | head`, 'sccode call jobs.list 2>/dev/null', 'sccode call jobs.stop x >/dev/null 2>&1',
    ]) expect([line, onlyCalls(line, 'posix')]).toEqual([line, true]);
  });

  it('and not when it does, or may do, anything beside', () => {
    const call = `sccode call browser.click '{"page":1}'`;
    for (const line of [
      '', 'ls', 'sleep 1', 'cd web', 'echo x | head', `ls && ${call}`, `sleep $N; ${call}`, `sleep 1 rm; ${call}`, `echo $(rm x); ${call}`, `echo x > a.ts; ${call}`, `${call} | tee a.ts`, `${call} | sort -o a.ts`, `${call} | head a.ts`, `cd $D && ${call}`, `${call} && rm x`, `${call}; rm x`, `${call}\nrm x`, `rm x\n${call}`, `${call} | sh`, `${call} & rm x`, `${call} &`,
      `${call} > out.txt`, `${call} 2> out.txt`, `${call} < x`, `sccode call x "$(rm x)"`, 'sccode call x "`rm x`"', 'sccode call x `rm x`', 'sccode call x $ARGS', 'sccode call x "$ARGS"', 'sccode call x <(rm x)', 'sccode call x - <<EOF\n{}\nEOF',
      `PATH=/tmp/own ${call}`, `env PATH=/tmp/own ${call}`, `X=1; ${call}`, `(${call})`, `{ ${call}; }`, `if ${call}; then rm x; fi`, `! ${call}`, `time ${call}`, `alias sccode=rm; ${call}`, `sccode(){ rm "$@"; }; ${call}`,
      `sh -c "${call}"`, `echo x | xargs sccode call x`, `find . -exec sccode call x {} +`, './sccode call x', '/tmp/sccode call x', '~/sccode call x', '"sccode" call x', 'sccode', 'sccode run x', 'sccode "call" x', 'sccode call x # y', 'sccode call x a}\\\n git push', 'sccode call x \\\n  a', 'sccode call x {}', "sccode call x $'\\'' ; rm x #'", `sccode call x '{"a":1`, 'sccode call x\rrm y', "sccode call x *(e:'rm x':)",
    ]) expect([line, onlyCalls(line, 'posix')]).toEqual([line, false]);
    for (const dialect of ['powershell', undefined] as const) expect(onlyCalls(call, dialect)).toBe(false);
  });
});

/** How many lines are tried; more, when the reading is changed: SCCODE_JOINED_ROUNDS=10000. */
const ROUNDS = Number(process.env['SCCODE_JOINED_ROUNDS'] ?? '40');
/** The shells this computer has, of those a line is read for. */
const SHELLS = ['/bin/sh', '/bin/bash', '/bin/zsh', '/bin/dash', '/bin/ksh'].filter((path) => existsSync(path));

describe.skipIf(process.platform === 'win32')('against the shells themselves', () => {
  it('a line vouched for runs the commands it was read to have, and no other, in every shell', async () => {
    const root = mkdtempSync(join(tmpdir(), 'sccode-joined-'));
    made.push(root);
    const bin = join(root, 'bin');
    const log = join(root, 'log');
    const at = join(root, 'at');
    for (const dir of [bin, at]) mkdirSync(dir);
    const names = ['aa', 'bb', 'cc'];
    for (const name of names) {
      // All of it in one write: those a pipe joins run at the same time, and one may still run when its shell has ended.
      writeFileSync(join(bin, name), `#!/bin/sh\nprintf '%s\\0' "$RUN" "\${0##*/}" "$@" END >> '${log}'\n`);
      chmodSync(join(bin, name), 0o755);
    }
    const PIECES = ['aa', 'bb', 'cc', 'aa', 'bb', ' ', ' ', ' ', ' ', ';', '&&', '||', '|', '&', '\n', "'", "'", '"', '"', '\\', '#', '$', '$(', ')', '(', '`', '{', '}', '>', '<', '/dev/null', '2>&1', '>&2', '&>', '=', '!', '~', '*', '[', ']', '-x', '2', 'X=1', "$'", '\\\n', '$X', '<<', 'time', 'if', '\t', '\r', '<<<'];
    const next = random(Number(process.env['SCCODE_JOINED_SEED'] ?? '20261223'));
    const runs: { readonly shell: string; readonly line: string; readonly wanted: readonly (readonly string[])[] }[] = [];
    let vouched = 0;
    let carriedOn = 0;
    for (let tried = 0; vouched < ROUNDS && tried < 400_000; tried += 1) {
      const line = `aa ${Array.from({ length: 3 + Math.floor(next() * 9) }, () => PIECES[Math.floor(next() * PIECES.length)]!).join('')}`;
      const read = plainly(line, 'posix', true);
      if (line.includes('\\\n')) {
        carriedOn += 1;
        expect([line, read]).toEqual([line, undefined]);
      }
      // Lines of one plain word after another show nothing.
      if (read === undefined || !/["'\\;|&\n>]/.test(line)) continue;
      vouched += 1;
      const wanted = read.map(({ words }) => words.map((word) => word.text));
      for (const shell of SHELLS) {
        const env = { PATH: bin, HOME: at, RUN: String(runs.push({ shell, line, wanted }) - 1) };
        spawnSync(shell, [...(shell.endsWith('zsh') ? ['-o', 'NO_EQUALS', '-o', 'NO_NOMATCH', '-f'] : []), '-c', line], { cwd: at, env, stdio: ['ignore', 'pipe', 'pipe'], timeout: 10_000 });
      }
    }
    await new Promise((done) => setTimeout(done, 300));
    const wrong = readFileSync(log, 'utf8').split('END\0').filter((one) => one !== '').flatMap((one) => {
      const [which, program, ...args] = one.split('\0').slice(0, -1);
      const { shell, line, wanted } = runs[Number(which)]!;
      // A pattern or a brace is written out by the shell: of those only the program is held to.
      const same = wanted.some(([head, ...words]) => head === program && (words.join('\0') === args.join('\0') || words.some((word) => /[*?[~{]/.test(word))));
      return same ? [] : [{ shell, line, wanted, ran: [program, ...args] }];
    });
    expect(wrong.slice(0, 10)).toEqual([]);
    expect(vouched).toBe(ROUNDS);
    expect(carriedOn).toBeGreaterThan(ROUNDS);
  }, 60_000 + ROUNDS * 200);
});
