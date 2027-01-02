/** The words a face uses: steps, stretches of work, the line a turn ends with, the pace of the model's words. */

import { describe, expect, it } from 'vitest';

import type { CallView, TurnView } from './transcript.ts';
import { answersIn, answersSaid, goingWords, kindOfStep, meant, reveal, step, stretch, tookWords, turnLine } from './words.ts';

const call = (tool: string, args: unknown): CallView => ({ id: 'c1.1', tool, args, nested: [] });
const project = '/work/shop';

describe('a step', () => {
  it('a script that is one call of the library, in the shell or in Python, is that call; one that does more is itself', () => {
    const inner = call('picture.make', { prompt: 'a kitten', path: 'a.png' });
    const python = (code: string): CallView => ({ ...call('python', { code }), nested: [inner] });
    expect(meant(python("sccode.call('picture.make', {'prompt':'a kitten','path':'a.png'})"))).toEqual([inner]);
    for (const code of ["made = 1\nsccode.call('picture.make', {})", "sccode.call('picture.make', {})\nprint(1)"]) expect(meant(python(code))[0]!.tool).toBe('python');
  });
  it('a verb and what it acts on: paths within the project, the first line of a command, an address', () => {
    expect(step(call('read', { path: '/work/shop/src/cart.ts' }), project, 'zh')).toEqual({ verb: '读取', object: 'src/cart.ts' });
    expect(step(call('edit', { path: '/elsewhere/a.ts' }), project, 'en')).toEqual({ verb: 'Editing', object: '/elsewhere/a.ts' });
    expect(step(call('shell', { command: 'pnpm test\n--watch=false' }), project, 'zh')).toEqual({ verb: '运行', object: 'pnpm test' });
    expect(step(call('web.fetch', { url: 'https://docs.example/api' }), project, 'en')).toEqual({ verb: 'Opening', object: 'docs.example/api' });
    expect(step(call('web.search', { query: 'tray icon' }), project, 'en', true)).toEqual({ verb: 'Searched the web for', object: 'tray icon' });
    expect(stretch([call('web.search', { query: 'a' }), call('web.search', { query: 'b' })], project, 'zh', false)).toBe('已搜索 2 次网页');
    expect(step(call('python', { code: 'x = 1' }), project, 'zh')).toEqual({ verb: '运行 Python', object: '' });
    expect(step(call('read', { path: 'C:\\shop\\src\\a.ts' }), 'C:\\shop', 'zh')).toEqual({ verb: '读取', object: 'src\\a.ts' });
  });

  /** What of a command its step says. */
  /** What the row says it is done to; what it says is done, where that is known, is for `plainly.test.ts`. */
  const ran = (command: string): string => {
    const { verb, object } = step(call('shell', { command }), project, 'zh');
    expect(verb).not.toBe('');
    return object;
  };
  it('a command by the line that does something, not by the shell settings, the folder, the remarks before it', () => {
    expect(ran('set -eu\npnpm test')).toBe('pnpm test');
    expect(ran('set -euo pipefail; shopt -s nullglob\n\n  pnpm test --run\npnpm lint')).toBe('pnpm test --run');
    expect(ran('cd app && pnpm test')).toBe('pnpm test');
    expect(ran('cd app && pnpm test && pnpm lint')).toBe('pnpm test && pnpm lint');
    expect(ran('cd "/work/my shop"; cd "$(git rev-parse --show-toplevel)" && ls -la src')).toBe('src');
    expect(ran('cd app || exit 1\nmake')).toBe('make');
    expect(ran('cd app || { echo "no app"; exit 1; }\nmake')).toBe('make');
    expect(ran('source ~/.zshrc && . ./env.sh && node x.mjs')).toBe('node x.mjs');
    expect(ran("set -e\r\ntrap 'rm -rf \"$S\"; exit' EXIT\r\nmake\r\n")).toBe('make');
    expect(ran('# The types first; it\'s quick\npnpm typecheck')).toBe('pnpm typecheck');
    expect(ran("#!/bin/sh\ncd app # where it's kept\nmake all")).toBe('make all');
    // They only begin alike.
    for (const command of ['cdk deploy', './run.sh', 'setsid node x.mjs', 'set', 'exports --all', 'sources.sh', '(cd app && make)', '[ -d out ] && rm -r out', 'for f in a b; do echo "$f"; done']) expect(ran(command)).toBe(command);
  });
  it('a command that names values first by what is run with them; what a command prints is had by running it', () => {
    expect(ran('S=/tmp/a; zsh $S/one.sh')).toBe('zsh $S/one.sh');
    expect(ran('A=1 B="two words" # both\nexport C=$A D\nnode x.mjs')).toBe('node x.mjs');
    expect(ran('SAID="one\ntwo; three && four"\ngit commit -m "$SAID"')).toBe('$SAID');
    expect(ran('HERE="$(cd "$(dirname "$0")" && pwd)"\nS=$(mktemp -d)\nN=$((N + 1))\nnode "$HERE/x.mjs"')).toBe('node "$HERE/x.mjs"');
    expect(ran('NODE_ENV=test pnpm test')).toBe('pnpm test');
    expect(ran('set -e\nOUT=$(pnpm test 2>&1)\necho "$OUT" | tail -5')).toBe('OUT=$(pnpm test 2>&1)');
    expect(ran('set -e\nexport OUT=$(pnpm test 2>&1)\necho "$OUT" | tail -5')).toBe('export OUT=$(pnpm test 2>&1)');
    expect(ran('export HERE="$(pwd)" CI=1\nnode x.mjs')).toBe('node x.mjs');
  });
  it('a command of one line as it is; one that hands over a text by its beginning; one carried on over several lines as one', () => {
    for (const command of ['', 'pnpm test', 'set -eu', 'cd app', 'A=1', '# nothing yet']) expect(ran(command)).toBe(command);
    expect(ran("set -e\ncat > a.sh <<'EOF'\nset -eu\necho it's\nEOF\nsh a.sh")).toBe("cat > a.sh <<'EOF'");
    expect(ran("cd app && python3 - <<'EOF'\nimport os\nEOF")).toBe('import os');
    expect(ran('docker run \\\n  --rm \\\n  shop')).toBe('docker run --rm shop');
    expect(ran('CI=1 \\\n  pnpm test')).toBe('pnpm test');
  });
  it('a command that only makes ready by what of it says most', () => {
    expect(ran('set -eu\n# Where it is\ncd app\nexport A=1')).toBe('cd app');
    expect(ran('# Quiet\nset +x')).toBe('# Quiet');
  });
  it('a command written for PowerShell in the same way', () => {
    expect(ran("$ErrorActionPreference = 'Stop'\r\nSet-StrictMode -Version Latest\r\nSet-Location \"C:\\my shop\"\r\nnpm test\r\n")).toBe('npm test');
    expect(ran('$env:CI = "1"; cd C:\\shop; npm test')).toBe('npm test');
    expect(ran('cd C:\\shop\\\nnpm test')).toBe('npm test');
    expect(ran('[Console]::OutputEncoding = [System.Text.Encoding]::UTF8; Get-Content a.txt')).toBe('Get-Content a.txt');
    expect(ran('$root = Join-Path $PSScriptRoot ".."\nPush-Location $root\nnpm run build')).toBe('npm run build');
    expect(ran('$r = Invoke-WebRequest https://a.example\n$r.StatusCode')).toBe('$r = Invoke-WebRequest https://a.example');
    expect(ran('docker run `\r\n  --rm shop')).toBe('docker run --rm shop');
    for (const command of ['Get-ChildItem | Where-Object { $_.Length -gt 1 }', '& "C:\\Program Files\\x.exe" --help', '$list | Format-Table']) expect(ran(command)).toBe(command);
  });
  it('a command of any length in no time', () => {
    const began = performance.now();
    for (const piece of ['(', '"$(', '{', "'", '`', 'A=1 ', 'cd a && ', '# a\n', '$x = ', ' \\\n', '&', ';']) ran(piece.repeat(200_000));
    expect(performance.now() - began).toBeLessThan(1000);
  });
});

describe('a step that is over', () => {
  it('in the past in English; the same in Chinese', () => {
    const read = { id: 'c1.1', tool: 'read', args: { path: '/p/src/a.ts' }, nested: [] };
    expect(step(read, '/p', 'en')).toEqual({ verb: 'Reading', object: 'src/a.ts' });
    expect(step(read, '/p', 'en', true)).toEqual({ verb: 'Read', object: 'src/a.ts' });
    expect(step(read, '/p', 'zh', true)).toEqual({ verb: '读取', object: 'src/a.ts' });
    expect(step({ ...read, tool: 'shell', args: { command: "sccode call jobs.list '{}'" } }, '/p', 'en', true)).toEqual({ verb: 'Listed background commands', object: '' });
    expect(step({ ...read, tool: 'shell', args: { command: `sccode call about '{"topic":"memory"}'` } }, '/p', 'zh')).toEqual({ verb: '查阅 sccode 的功能说明', object: '' });
    expect(kindOfStep({ ...read, tool: 'shell', args: { command: "sccode call web.fetch '{}'" } })).toBe('fetch');
  });
});

describe('a step through the library', () => {
  it('each has its own verb: a member by its name, pages, schedules, an outside service', () => {
    const zh = (tool: string, args: unknown): string => Object.values(step(call(tool, args), project, 'zh')).join(' ').trim();
    expect(zh('member', { name: 'api', task: 'Change the API.\nAll of it.' })).toBe('派给成员 api · Change the API.');
    expect(zh('member', { to: 'api', task: 'Also the tests.' })).toBe('继续 api · Also the tests.');
    expect(zh('browser.open', { url: 'https://a.example/b' })).toBe('打开网页 a.example/b');
    // A page of the project's own, as any file of it; its whole address says where this computer keeps the project.
    expect(zh('browser.open', { url: 'file:///work/shop/out/%E9%A6%96%E9%A1%B5.html?a=1' })).toBe('打开网页 out/首页.html');
    expect(zh('browser.open', { url: 'file:///elsewhere/a.html' })).toBe('打开网页 /elsewhere/a.html');
    expect(zh('browser.open', { url: 'file:///bad%.html' })).toBe('打开网页 file:///bad%.html');
    expect(zh('browser.type', { ref: 'e4', text: 'hello', page: 2 })).toBe('在 2 号页输入 hello');
    expect(zh('browser.click', { ref: 'e21', page: 2 })).toBe('在 2 号页点击');
    // The page it worked on last, when none is named.
    expect(zh('browser.click', { ref: 'e21' })).toBe('在网页中点击');
    // What the page calls it, once it is told apart; its number says nothing to a person.
    expect(Object.values(step({ ...call('browser.click', { ref: 'e21' }), gate: { allow: true, by: 'rule', about: '保存地址' } }, project, 'zh')).join(' ')).toBe('在网页中点击 保存地址');
    expect(zh('browser.snapshot', { page: 3 })).toBe('读取 3 号页');
    expect(zh('browser.show', { page: 3 })).toBe('显示 3 号页');
    expect(zh('browser.press', { key: 'Enter' })).toBe('在网页中按键 Enter');
    expect(zh('browser.upload', { files: ['/work/shop/a.png', '/work/b.pdf'], page: 1 })).toBe('向 1 号页上传文件 a.png, b.pdf');
    expect(zh('browser.wait', { until: 'text', text: 'Done', page: 1 })).toBe('等待 1 号页 Done');
    expect(zh('terminal.wait', { terminal: 1, until: 'ready on' })).toBe('等待 1 号终端 ready on');
    expect(zh('terminal.wait', { terminal: 1, until: 'text', text: 'ready on' })).toBe('等待 1 号终端 ready on');
    expect(zh('terminal.wait', { terminal: 1, until: 'quiet' })).toBe('等待 1 号终端');
    expect(zh('browser.choose', { ref: 'e4', choices: ['红', '蓝'] })).toBe('在网页中选择 红, 蓝');
    expect(zh('browser.scroll', { down: 400, page: 2 })).toBe('滚动 2 号页');
    expect(zh('browser.save', { url: 'https://a.example/b.pdf' })).toBe('从网页保存文件 a.example/b.pdf');
    expect(step(call('browser.reload', { page: 1 }), project, 'en', true)).toEqual({ verb: 'Reloaded page 1', object: '' });
    expect(step(call('browser.eval', { js: '1', page: 1 }), project, 'en')).toEqual({ verb: 'Running a script on page 1', object: '' });
    expect(step(call('browser.pages', {}), project, 'en')).toEqual({ verb: 'Listing pages', object: '' });
    expect(zh('schedule.add', { task: 'Check the dependencies.' })).toBe('设置定时任务 Check the dependencies.');
    expect(zh('todo', { items: [{ text: 'a', state: 'completed' }, { text: 'b', state: 'doing' }] })).toContain('1/2');
    expect(zh('jobs.stop', { id: 'j1' })).toBe('停止后台命令');
    expect(zh('mcp.files.read_file', {})).toBe('调用 MCP 服务 files · read_file');
    expect(step(call('goal.done', {}), project, 'en')).toEqual({ verb: 'Marking the goal as done', object: '' });
    // By the goal, whichever the model wrote first.
    expect(step(call('goal.set', { check: 'npm test', goal: '测试全部通过', turns: 5 }), project, 'zh')).toEqual({ verb: '设定目标', object: '测试全部通过' });
    expect(step(call('something.new', {}), project, 'zh')).toEqual({ verb: '调用', object: 'something.new' });
  });

  it('terminals by their numbers: opened, typed in, a key pressed, read, waited on, shown, closed', () => {
    const said = (tool: string, args: unknown, language: 'zh' | 'en' = 'zh'): string => Object.values(step(call(`terminal.${tool}`, args), project, language)).join(' ').trim();
    expect(said('open', { command: 'pnpm dev\n', name: 'dev' })).toBe('打开终端 pnpm dev');
    expect(said('open', { name: 'dev' })).toBe('打开终端 dev');
    expect(said('open', {})).toBe('打开终端');
    expect(said('type', { terminal: 2, text: 'rs\n' })).toBe('在 2 号终端输入 rs');
    expect(said('press', { terminal: 2, key: 'Down', times: 3 })).toBe('在 2 号终端按键 Down ×3');
    expect(said('press', { terminal: 2, key: 'Enter' }, 'en')).toBe('Pressing a key in terminal 2 Enter');
    expect(said('read', { terminal: 1 })).toBe('读取 1 号终端');
    expect(said('wait', { terminal: 1, until: 'text', text: 'ready' })).toBe('等待 1 号终端 ready');
    expect(said('wait', { terminal: 1, until: 'ended' }, 'en')).toBe('Waiting for terminal 1');
    expect(said('show', { terminal: 1 })).toBe('切换到 1 号终端');
    expect(said('close', { terminal: 1 })).toBe('关闭 1 号终端');
    expect(said('list', {})).toBe('查看终端');
    expect(said('read', {}, 'en')).toBe('Reading a terminal');
    const done = [call('terminal.open', {}), call('terminal.type', { terminal: 1 }), call('terminal.press', { terminal: 1 }), call('terminal.read', { terminal: 1 }), call('terminal.wait', { terminal: 1 }), call('terminal.list', {})];
    expect(stretch(done, project, 'zh', false)).toBe('已打开 1 个终端、在终端输入 2 次并读取 3 次终端');
    expect(stretch(done, project, 'en', false)).toBe('Opened 1 terminal, typed in terminals 2 times and read terminals 3 times');
  });

  it('a command that only calls the library reads as what it calls, not as a command with JSON in it', () => {
    const wrapped: CallView = { ...call('shell', { command: `sccode call browser.open '{"url":"https://a.example"}'` }), nested: [call('browser.open', { url: 'https://a.example' })] };
    expect(step(wrapped, project, 'zh')).toEqual({ verb: '打开网页', object: 'a.example' });
    expect(stretch([wrapped, wrapped], project, 'zh', false)).toBe('已打开 2 个网页');
    // Before the library has heard of it, its name is read from the command.
    expect(step(call('shell', { command: `sccode call browser.open '{"url":"https://a.example"}'` }), project, 'zh')).toEqual({ verb: '打开网页', object: 'a.example' });
    // A script that also calls it stays a script.
    expect(step({ ...call('shell', { command: 'node build.mjs' }), nested: [call('web.fetch', {})] }, project, 'zh')).toEqual({ verb: '运行脚本', object: 'node build.mjs' });
  });

  it('what was stopped is not among what was done', () => {
    const [done, cut] = [{ ok: true, text: '' }, { ok: false, text: '', stopped: true }];
    const one = (tool: string, args: object, result: object): CallView => ({ ...call(tool, args), result } as CallView);
    const made = [one('write', { path: 'a.ts' }, done), one('write', { path: 'b.ts' }, cut), one('shell', { command: 'node --test' }, cut)];
    expect(stretch(made, project, 'zh', false)).toBe('已写入 1 个文件，2 步已停止');
    expect(stretch(made, project, 'en', false)).toBe('Wrote 1 file, 2 steps stopped');
    expect(stretch(made.slice(1, 2), project, 'zh', false)).toBe('1 步已停止');
    expect(stretch([...made, { ...one('shell', { command: 'rm a' }, done), gate: { allow: false, by: 'person' } } as CallView], project, 'zh', false)).toBe('已写入 1 个文件，1 步未执行，2 步已停止');
    // A member was given its task, whatever became of it.
    expect(stretch([one('member', { task: 'a' }, cut)], project, 'zh', false)).toBe('已派出 1 个成员');
  });

  it('several members given tasks are counted as members', () => {
    const [a, b] = [call('member', { task: 'a' }), { ...call('member', { task: 'b' }), id: 'c1.2' }];
    expect(stretch([a, b], project, 'zh', false)).toBe('已派出 2 个成员');
    // The same one, told more and sent back: one member; only told: words to it.
    const [first, more, back] = [a, call('member', { to: 'api', task: 'b' }), call('member', { to: 'api', task: 'c' })].map((one) => ({ ...one, result: { ok: true, text: '', session: 's1' } }));
    expect(stretch([first!, more!, back!], project, 'zh', false)).toBe('已派出 1 个成员');
    // Cut off by a crash, a call has no session: it is known by the name.
    expect(stretch([{ ...first!, args: { name: 'api', task: 'a' } }, { ...back!, id: 'c1.3', result: { ok: false, text: '', lost: true } }], project, 'zh', false)).toBe('已派出 1 个成员');
    expect(stretch([more!, back!], project, 'zh', false)).toBe('已向 1 个成员发送消息');
    expect(stretch([more!], project, 'en', false)).toBe('Sent words to 1 member');
    expect(step({ ...more!, gate: { allow: true, by: 'rule', rule: 'own-member-at-work' } }, project, 'zh')).toMatchObject({ verb: '补充' });
    expect(step({ ...back!, gate: { allow: true, by: 'rule', rule: 'own-member' } }, project, 'zh')).toMatchObject({ verb: '继续' });
    expect(stretch([call('member', { task: 'a' })], project, 'en', false)).toBe('Assigned tasks to 1 member');
  });
});

describe('a stretch of work', () => {
  const calls = [call('read', { path: 'a' }), call('read', { path: 'b' }), call('read', { path: 'c' }), call('shell', { command: 'pnpm test' }), call('shell', { command: 'pnpm lint' })];
  it('running: its latest step', () => {
    expect(stretch(calls, project, 'zh', true)).toBe('检查代码 pnpm lint');
  });
  it('done: what it did, by kind, in both languages', () => {
    expect(stretch(calls, project, 'zh', false)).toBe('已读取 3 个文件并运行 2 条命令');
    expect(stretch(calls, project, 'en', false)).toBe('Read 3 files and ran 2 commands');
    expect(stretch([call('edit', { path: 'a' })], project, 'en', false)).toBe('Edited 1 file');
    // What was refused did not happen, and is not counted as if it had.
    const refused: CallView = { ...call('shell', { command: 'git push' }), gate: { allow: false, by: 'person' } };
    expect(stretch([...calls, refused], project, 'zh', false)).toBe('已读取 3 个文件并运行 2 条命令，1 步未执行');
    expect(stretch([refused, { ...call('shell', { command: 'node x.mjs' }), nested: [refused] }], project, 'en', false)).toBe('Ran 1 command, 1 step not run');
    expect(stretch([refused], project, 'zh', false)).toBe('1 步未执行');
    expect(stretch([...calls, call('edit', {}), call('ask', {})], project, 'zh', false)).toBe('已读取 3 个文件、运行 2 条命令并修改 1 个文件 等 7 步');
    const twice = (tool: string) => [call(tool, {}), call(tool, {})];
    expect(stretch([...twice('remember'), ...twice('recall'), ...twice('seed')], project, 'en', false)).toBe('Added 2 Agent notes, ran 2 record searches and updated the standing instructions 2 times');
  });
});

describe('the line a turn ends with', () => {
  const turn = (state: TurnView['state'], steps: number, ended?: string): TurnView => ({ n: 1, after: 0, by: 'person', state, started: '2026-12-17T09:00:00.000Z', ...(ended === undefined ? {} : { ended }), items: [], steps, tokens: 0, changed: [] });
  it('the state, how long, how many steps', () => {
    expect(turnLine(turn('done', 9, '2026-12-17T09:01:24.000Z'), 'zh')).toBe('已完成 · 用时 1 分 24 秒 · 9 步');
    expect(turnLine(turn('failed', 1, '2026-12-17T09:00:05.000Z'), 'en')).toBe('Failed · Took 5s · 1 step');
    expect(turnLine(turn('done', 0, '2026-12-17T09:00:02.000Z'), 'en')).toBe('Done · Took 2s');
    // Stopped by the person, or cut off as sccode closed.
    expect(turnLine({ ...turn('stopped', 0, '2026-12-17T09:00:02.000Z'), endedBy: 'person' }, 'zh')).toBe('已停止 · 用时 2 秒');
    expect(turnLine({ ...turn('stopped', 0, '2026-12-17T09:00:02.000Z'), endedBy: 'app' }, 'zh')).toBe('已中断 · 用时 2 秒');
    expect(turnLine({ ...turn('done', 2, '2026-12-17T09:00:02.000Z'), left: 'named' }, 'zh')).toBe('只说了下一步，没有执行 · 用时 2 秒 · 2 步');
    expect(turnLine(turn('running', 2), 'zh', new Date('2026-12-17T10:00:03.000Z'))).toBe('运行中 · 用时 1 小时 · 2 步');
    expect([200, 59_600, 192_000, 3_600_000 + 25 * 60_000 + 9000].map((ms) => tookWords(ms, 'zh'))).toEqual(['用时 1 秒', '用时 1 分', '用时 3 分 12 秒', '用时 1 小时 25 分']);
    expect(tookWords(192_000, 'en')).toBe('Took 3m 12s');
    // While it goes on none is left out and none is ahead of its time: the words stay as wide.
    expect([0, 59_900, 60_000, 304_000, 3_725_000].map((ms) => goingWords(ms, 'zh'))).toEqual(['0 秒', '59 秒', '1 分 00 秒', '5 分 04 秒', '1 小时 2 分']);
    expect(goingWords(304_000, 'en')).toBe('5m 04s');
  });
});

describe('the pace of the model\'s words', () => {
  it('at least 60 a second; faster when they pile up, all out within 0.3 s; never past what arrived', () => {
    expect(reveal(0, 100, 16)).toBe(16);
    expect(reveal(0, 5, 16)).toBe(1);
    expect(reveal(0, 5, 1000)).toBe(5);
    expect(reveal(10, 10, 16)).toBe(10);
    let shown = 0;
    let t = 0;
    for (; t < 300; t += 16) shown = reveal(shown, 600, 16);
    expect(shown).toBeGreaterThanOrEqual(570);
    for (; shown < 600; t += 16) shown = reveal(shown, 600, 16);
    expect(t).toBeLessThan(600);
    expect(reveal(590, 600, 1000)).toBe(600);
  });
});

describe('what the person answered', () => {
  const options = ['A', 'A: with tests', 'B'];

  it('as the model is told it, and read back from the record', () => {
    for (const answers of [
      { chosen: ['A', 'B'], words: '' },
      { chosen: ['A: with tests'], words: 'only on x64\n- and later on arm' },
      { chosen: [], words: 'None of them.' },
    ]) expect(answersIn(answersSaid(answers), options)).toEqual(answers);
    expect(answersSaid({ chosen: ['A', 'B'], words: 'x' })).toBe('Chosen:\n- A\n- B\nWritten: x');
  });

  it('one chosen alone, as it is told where one may be, and own words that only look like a list', () => {
    expect(answersIn('B', options)).toEqual({ chosen: ['B'], words: '' });
    expect(answersIn('Chosen:\n- C', options)).toEqual({ chosen: [], words: 'Chosen:\n- C' });
    expect(answersIn('Chosen:\n- A\nand more', options)).toEqual({ chosen: [], words: 'Chosen:\n- A\nand more' });
    expect(answersIn('B', undefined)).toEqual({ chosen: [], words: 'B' });
  });
});
