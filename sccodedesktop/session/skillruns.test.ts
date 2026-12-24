/** A skill's scripts as they ran: which commands run one, and which ends are the script's own. What is printed here is what the programs print. */

import { describe, expect, it } from 'vitest';

import type { Line } from '@sccode/home/format';

import { skillRuns } from './skillruns.ts';

const at = '2026-12-01T09:00:00.000Z';
const X = '/Users/me/.sccode/skills/x';
/** One call in one turn, and what it gave back. */
function ran(given: string | { tool?: string; args: object }, text: string, more: object = {}): string | undefined {
  const { tool = 'shell', args } = typeof given === 'string' ? { args: { command: given } } : given;
  const ok = !/\((?:exit code \d+|stopped after .*)\)$/.test(text);
  const facts = [{ kind: 'turn-start', n: 1, after: 0, by: 'person' }, { kind: 'call', id: 'c1.1', tool, args }, { kind: 'result', call: 'c1.1', ok, text, ...more }, { kind: 'turn-end', n: 1, reason: 'done' }];
  const found = skillRuns(facts.map((fact, line) => ({ ...fact, at, line })) as unknown as Line[], '.sccode/skills/');
  expect(found.length).toBeLessThan(2);
  return found[0] === undefined ? undefined : `${found[0].skill} ${found[0].went}${found[0].said === undefined ? '' : `: ${found[0].said}`}`;
}
const TRACEBACK = (file = `${X}/run.py`): string => `begin\nTraceback (most recent call last):\n  File "${file}", line 5, in <module>\n    total({})\n    ~~~~~^^^^\n  File "${file}", line 3, in total\n    return d["total"]\n           ~^^^^^^^^^\nKeyError: 'total'`;

describe('which commands run a script of a skill\'s', () => {
  it('named by its path, after an interpreter, from its own folder, through a variable, on another system', () => {
    for (const command of [
      `${X}/run.py --all`,
      'python3 ~/.sccode/skills/x/run.py',
      'python3 -u "$HOME/.sccode/skills/x/scripts/run.py" a b',
      `cd ${X} && ./run.sh`,
      `cd ~/.sccode/skills && cd x && bash scripts/run.sh`,
      `S=${X}; python3 "$S/run.py"`,
      `timeout 60 env A=1 python3 ${X}/run.py`,
      `uv run ${X}/run.py`,
      `git log --oneline | python3 ${X}/run.py`,
      '& "C:\\Users\\王小明\\.sccode\\skills\\x\\run.ps1"',
      'python C:\\Users\\王小明\\.sccode\\skills\\x\\run.py',
    ])
      expect(ran(command, 'ok'), command).toBe('x worked');
    expect(ran({ args: { command: './run.sh', cwd: X } }, 'ok')).toBe('x worked');
    expect(ran(`python3 '/Users/me/.sccode/skills/release notes/run.py'`, 'ok')).toBe('release notes worked');
  });

  it('not what only reads it, writes it, or stands in a text; nor a script elsewhere', () => {
    for (const command of [
      `cat ${X}/run.py`,
      `cat ${X}/SKILL.md; ls ${X}/`,
      `chmod +x ${X}/run.sh`,
      `cat > ${X}/run.sh <<'EOF'\npython3 ${X}/other.py\nEOF`,
      `echo "python3 ${X}/run.py"`,
      `python3 -m json.tool ${X}/data.json`,
      `(cd ${X} && ls); ./build.sh`,
      `cd ${X}; cd /work/app; ./build.sh`,
      'python3 /work/app/skills/x/run.py',
      `python3 ${X}/run.py &`,
    ])
      expect(ran(command, 'ok'), command).toBeUndefined();
  });
});

describe('how it ended', () => {
  it('broke: the error names a line of its own, in every interpreter\'s words', () => {
    expect(ran(`python3 ${X}/run.py`, `${TRACEBACK()}\n(exit code 1)`)).toBe("x broke: KeyError: 'total'");
    expect(ran(`bash ${X}/run.sh`, `begin\n${X}/run.sh: line 2: foo: command not found\n(exit code 1)`)).toBe('x broke: run.sh: line 2: foo: command not found');
    expect(ran(`cd ${X} && ./run.sh`, 'begin\n./run.sh: 行 2: foo: 未找到命令\n(exit code 1)')).toBe('x broke: ./run.sh: 行 2: foo: 未找到命令');
    expect(ran(`zsh ${X}/run.sh`, `begin\n${X}/run.sh:2: command not found: foo\n(exit code 1)`)).toBe('x broke: run.sh:2: command not found: foo');
    expect(ran(`sh ${X}/run.sh`, `begin\n${X}/run.sh: 2: foo: not found\n(exit code 1)`)).toBe('x broke: run.sh: 2: foo: not found');
    expect(ran(`node ${X}/run.mjs`, `begin\nfile://${X}/run.mjs:2\nnull.x\n     ^\n\nTypeError: Cannot read properties of null (reading 'x')\n    at file://${X}/run.mjs:2:6\n    at ModuleJob.run (node:internal/modules/esm/module_job:430:25)\n\nNode.js v24.14.0\n(exit code 1)`)).toBe("x broke: TypeError: Cannot read properties of null (reading 'x')");
    expect(ran(`ruby ${X}/run.rb`, `${X}/run.rb:2:in \`<main>': undefined method \`foo' for nil:NilClass (NoMethodError)\nb\n(exit code 1)`)).toMatch(/^x broke: run\.rb:2:in/);
    expect(ran(`perl ${X}/run.pl`, `no at ${X}/run.pl line 2.\nb\n(exit code 255)`)).toBe('x broke: no at run.pl line 2.');
    expect(ran('python C:\\Users\\me\\.sccode\\skills\\x\\run.py', `${TRACEBACK('C:\\Users\\me\\.sccode\\skills\\x\\run.py')}\n(exit code 1)`)).toBe("x broke: KeyError: 'total'");
  });

  it('broke: it could not be started', () => {
    expect(ran(`python3 ${X}/none.py`, `python3: can't open file '${X}/none.py': [Errno 2] No such file or directory\n(exit code 2)`)).toMatch(/^x broke: python3: can't open file/);
    expect(ran(`cd ${X} && ./run.sh`, 'sh: ./run.sh: Permission denied\n(exit code 126)')).toBe('x broke: sh: ./run.sh: Permission denied');
    expect(ran(`node ${X}/none.mjs`, `node:internal/modules/cjs/loader:1459\n  throw err;\n  ^\n\nError: Cannot find module '${X}/none.mjs'\n    at node:internal/main/run_main_module:33:47 {\n  code: 'MODULE_NOT_FOUND'\n}\n\nNode.js v24.14.0\n(exit code 1)`)).toMatch(/^x broke: Error: Cannot find module/);
  });

  it('failed: an error of its own, whose doing is not said', () => {
    expect(ran(`bash ${X}/run.sh`, 'begin\ncat: nothere: No such file or directory\n(exit code 1)')).toBe('x failed: cat: nothere: No such file or directory');
    expect(ran(`python3 ${X}/run.py`, `Traceback (most recent call last):\n  File "${X}/run.py", line 2, in <module>\n    subprocess.run(["false"], check=True)\nsubprocess.CalledProcessError: Command '['false']' returned non-zero exit status 1.\n(exit code 1)`)).toMatch(/^x failed: subprocess\.CalledProcessError/);
    expect(ran(`python3 ${X}/run.py; echo "exit: $?"`, 'the server did not answer\nexit: 3')).toMatch(/^x failed/);
  });

  it('nothing said of it: what it checked did not pass, it was stopped, or something else failed', () => {
    for (const [command, text] of [
      [`bash ${X}/check.sh`, 'Running the tests\n\n 3 failed | 12 passed\n(exit code 1)'],
      [`bash ${X}/lint.sh`, 'src/app.ts:12:3 no-unused-vars\n(exit code 1)'],
      [`bash ${X}/check.sh`, 'FAIL src/cart.test.ts\n(exit code 1)'],
      [`npm install && bash ${X}/run.sh`, 'npm error network\n(exit code 1)'],
      [`bash ${X}/run.sh`, 'begin\n(stopped after 120 s: it ran past its time)'],
      [`bash ${X}/run.sh`, 'begin\n(still running after 120 s: it goes on in the background as job j1; its whole output is in /f, and you are told when it ends)'],
      [`bash ${X}/run.sh`, 'Not run. The person said no.'],
      // Only the end is there: whose error it is cannot be seen.
      [`python3 ${X}/run.py 2>&1 | tail -1`, "KeyError: 'total'"],
    ] as const)
      expect(ran(command, text), text).toBeUndefined();
    expect(ran(`bash ${X}/run.sh`, 'begin', { ok: false, stopped: 'person' })).toBeUndefined();
    expect(ran(`bash ${X}/run.sh`, '', { ok: false, lost: true })).toBeUndefined();
  });

  it('behind a pipe the exit code is another\'s: the last thing printed tells', () => {
    expect(ran(`python3 ${X}/run.py 2>&1 | tail -20`, TRACEBACK())).toBe("x broke: KeyError: 'total'");
    expect(ran(`bash ${X}/run.sh | head -50`, 'a\nb')).toBe('x worked');
    // It went on after it, to its end.
    expect(ran(`python3 ${X}/run.py | cat`, `${X}/run.py:3: DeprecationWarning: old\n  old()\nWrote 3 files.`)).toBe('x worked');
    expect(ran(`python3 ${X}/run.py 2>&1; echo "exit: $?"`, `${TRACEBACK()}\nexit: 1`)).toBe("x broke: KeyError: 'total'");
    expect(ran(`cd ${X} && python3 run.py && echo done`, 'ok\ndone')).toBe('x worked');
  });

  it('from code', () => {
    const code = `import subprocess\nprint(subprocess.run(["bash", "${X}/run.sh"], capture_output=True, text=True).stderr)`;
    expect(ran({ tool: 'python', args: { code } }, 'fine')).toBe('x worked');
    expect(ran({ tool: 'python', args: { code } }, `${X}/run.sh: line 2: foo: command not found`)).toMatch(/^x broke/);
    expect(ran({ tool: 'python', args: { code: `print(open("${X}/run.py").read())` } }, 'x = 1')).toBeUndefined();
  });
});
