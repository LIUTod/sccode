// Keeps a home as a released version leaves it, for `session/older.test.ts` and `surfaces/desktop/src/renderer/older.test.ts`.
//   node home/format/kept/make.mjs <the sccodedesktop folder of that version, its packages linked> <version>
// That version's own host works through a short play against a model made up, in a folder of its own; its program is
// ended in the middle of a turn, and started again it says what it shows of all that. Written beside this file, the
// folder's name as `{root}` and the computer's as `{host}`: `home.json` (every file, with when it was changed),
// `answers.json` (what it answered to each question the window asks: `working`, just before it was ended; `asked`, once
// started again; and each kind of thing it told). `open.ts` reads them.

import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { hostname, tmpdir } from 'node:os';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const [, self, sources, version, part, given] = process.argv;
if (sources === undefined || version === undefined) throw new Error('say which sources, and which version they are');

const placesIn = (root) => ({ home: join(root, 'home'), project: join(root, 'shop'), other: join(root, 'docs'), person: join(root, 'person') });
const ZONE = 'Asia/Shanghai';
const wait = (ms) => new Promise((done) => setTimeout(done, ms));
const until = async (what) => {
  for (let tries = 0; !(await what()); tries += 1) {
    if (tries > 600) throw new Error(`it did not come to be: ${String(what)}`);
    await wait(20);
  }
};

if (part === undefined) {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'kept-')));
  const { home, project, other, person } = placesIn(root);
  for (const dir of [project, other, person]) mkdirSync(dir);
  // Nothing of whoever runs this is read, or said.
  const env = { PATH: '/usr/bin:/bin:/usr/sbin:/sbin', HOME: person, TMPDIR: root, LANG: 'en_US.UTF-8', GIT_CONFIG_GLOBAL: join(person, 'gitconfig'), GIT_CONFIG_NOSYSTEM: '1' };
  writeFileSync(join(person, 'gitconfig'), '[user]\n\tname = Person\n\temail = person@example.invalid\n[init]\n\tdefaultBranch = main\n');
  writeFileSync(join(project, 'readme.md'), '# 商店\n');
  for (const args of [['init', '-q'], ['add', '-A'], ['commit', '-qm', '开始']]) execFileSync('git', args, { cwd: project, env });
  process.on('exit', () => rmSync(root, { recursive: true, force: true }));
  // The notes about a project are in a file named by where it is.
  const named = (place) => createHash('sha256').update(place).digest('hex').slice(0, 8);
  /** Neither where it was made nor on which computer; and a program that is gone by a number none is given. */
  const said = (text) => text.replaceAll(root, '{root}').replaceAll(hostname(), '{host}').replaceAll(named(project), '{shop}').replaceAll(named(other), '{docs}').replace(/^\{"pid":\d+,(?:"started":"[^"]*",)?(.*"at":("[^"]*").*)$/s, '{"pid":999999999,"started":$2,$1');
  const run = (which) => spawnSync(process.execPath, [self, sources, version, which, root], { env, stdio: ['ignore', 'inherit', 'inherit'] });
  const played = run('play');
  if (played.signal !== 'SIGKILL') throw new Error(`the play ended by itself (${String(played.status)})`);
  // As it was left, before anything is mended.
  const files = {};
  const walk = (dir) => {
    const names = readdirSync(dir).toSorted();
    // Git knows a store by the folders in it, empty or not.
    if (names.length === 0) files[`${said(relative(root, dir))}/`] = { at: Math.floor(lstatSync(dir).mtimeMs) };
    for (const name of names) {
      const path = join(dir, name);
      const its = lstatSync(path);
      if (its.isDirectory()) walk(path);
      else if (its.isFile()) {
        const bytes = readFileSync(path);
        const text = bytes.toString('utf8');
        const plain = !bytes.includes(0) && Buffer.from(text).equals(bytes);
        files[said(relative(root, path))] = { at: Math.floor(its.mtimeMs), ...(plain ? { text: said(text) } : { bytes: bytes.toString('base64') }), ...((its.mode & 0o111) === 0 ? {} : { runs: true }) };
      }
    }
  };
  for (const dir of [home, project, other]) walk(dir);
  // Not what git writes for whoever wants it, nor what is made again when it is missing: the search's index, how to reach the program.
  for (const path of Object.keys(files)) if (/\/hooks\/|\/description$|^home\/run\/|^home\/derived\/(?!spent)/.test(path)) delete files[path];
  if (run('look').status !== 0) throw new Error('it could not be opened again');
  const out = join(dirname(self), version);
  mkdirSync(out, { recursive: true });
  const read = (name) => JSON.parse(said(readFileSync(join(root, name), 'utf8')));
  // One to a line, so what is another in a later one is seen.
  const list = (all) => `[\n${all.map((one) => JSON.stringify(one)).join(',\n')}\n]`;
  writeFileSync(join(out, 'home.json'), `{\n${Object.entries(files).map(([path, its]) => `${JSON.stringify(path)}: ${JSON.stringify(its)}`).join(',\n')}\n}\n`);
  const { now, asked } = read('answers.json');
  // Which programs whoever runs this has installed is not said.
  for (const { answer } of asked) for (const { program } of answer.serviceList?.presets ?? []) if (program !== undefined) delete program.at;
  const { working, told } = read('working.json');
  writeFileSync(join(out, 'answers.json'), `{\n"now": ${JSON.stringify(now)},\n"working": ${list(working)},\n"asked": ${list(asked)},\n"told": ${list(told)}\n}\n`);
} else {
  const root = given;
  const { home, project, other, person } = placesIn(root);
  const { openHost } = await import(pathToFileURL(join(sources, 'session', 'host.ts')).href);
  const say = (text, calls = []) => ({ said: text === '' ? [] : [{ type: 'text', text }], calls, cost: { in: 1200, out: 80, cacheRead: 900, ms: 900, firstMs: 300 }, finish: calls.length > 0 ? 'calls' : 'end' });
  const call = (tool, args) => ({ tool, args });
  /** What the model does for each thing it is told, step by step. */
  const PLAY = {
    写一份清单: [
      say('先列出要做的，再写。', [call('todo', { items: [{ text: '写 list.md', state: 'doing' }, { text: '核对', state: 'todo' }] }), call('write', { path: 'list.md', content: '一\n二\n三\n' })]),
      say('', [call('shell', { command: 'echo 1 > made.txt && wc -l list.md' })]),
      say('清单已写好，见 `list.md`。'),
    ],
    让成员核对清单: [say('', [call('member', { name: '核对', task: '核对 list.md 的三行' })]), say('成员核对完毕，没有问题。')],
    '核对 list.md 的三行': [say('', [call('read', { path: 'list.md' })]), say('三行都在。')],
    '第二行改成「贰」。发布分支是 release，记住。': [
      say('', [call('edit', { path: 'list.md', old_string: '二', new_string: '贰' }), call('remember', { kind: 'decision', about: 'project', note: '发布分支是 release。', quote: '发布分支是 release' })]),
      say('已改，也记下了。'),
    ],
    '删掉 made.txt，清单加一行': [say('', [call('shell', { command: 'rm made.txt' }), call('write', { path: 'list.md', content: '一\n贰\n三\n四\n' })]), say('已删除并加了一行。')],
    启动服务: [say('', [call('shell', { command: 'sleep 60' })]), say('不会到这里。')],
    '第一行是什么？': [say('第一行是「一」。')],
    整理目录: [say('', [call('shell', { command: 'mkdir -p src && echo x > src/x.txt' })]), say('', [call('shell', { command: 'echo half > half.txt; sleep 60' })]), say('不会到这里。')],
    试一下: [say('好的。')],
    建一个文件夹: [say('', [call('shell', { command: 'mkdir drafts' })]), say('不会到这里。')],
  };
  const wordsOf = (message) => message.parts.flatMap((one) => (one.type === 'text' ? [one.text] : [])).join('\n');
  const model = {
    async ask(request, signal, live) {
      const at = request.messages.findLastIndex((message) => message.role === 'user' && Object.keys(PLAY).some((one) => wordsOf(message).includes(one)));
      const last = request.messages.at(-1);
      const step = at < 0 ? 0 : request.messages.slice(at + 1).filter((message) => message.role === 'assistant').length;
      const steps = at < 0 ? undefined : PLAY[Object.keys(PLAY).find((one) => wordsOf(request.messages[at]).includes(one))];
      // The program's own request (a summary), a goal's turn, a title: words.
      const answer = steps?.[step] ?? say(last?.role === 'user' && last.who === 'app' ? '目前：清单写好并核对过，第二行已改。' : '继续中。');
      for (const part of answer.said) live({ kind: 'delta', part });
      return signal.aborted ? { ...answer, calls: [], finish: 'stopped' } : answer;
    },
  };
  const notices = [];
  let host;
  /** The session whose question is not answered. */
  let waiting;
  let id = 0;
  const ask = async (kind, more = {}) => {
    const answer = await host.handle({ id: (id += 1), kind, ...more });
    const { id: _, ok, ...rest } = answer;
    if (!ok) throw new Error(`${kind}: ${answer.error}`);
    return rest;
  };
  const open = (now) =>
    openHost(
      {
        home, user: person, oldHome: join(root, 'none'), agents: join(root, 'none'), env: process.env, shell: '/bin/zsh', timeZone: ZONE, scheduleEveryMs: 0, face: 'window', plainShells: true,
        confinement: { kind: 'none', working: false, why: 'tried without it', wrap: (argv) => [...argv] },
        connect: () => ({ model, window: 200_000 }),
        pullCatalog: () => Promise.reject(new Error('no network here')),
        fetchJson: () => Promise.reject(new Error('no network here')),
        ...(now === undefined ? {} : { now }),
      },
      (notice) => {
        notices.push(structuredClone(notice));
        if (notice.notice === 'question' && notice.session !== waiting) void ask('answer', { question: notice.question, value: true, ...(notice.rule === undefined ? {} : { remember: 'session' }) });
      },
    );
  /** Asks as the window does, and keeps what was answered. One it does not know, or not so, is not in the list. */
  const looking = (list) => async (kind, more = {}) => {
    const answer = await ask(kind, more).catch(() => undefined);
    if (answer !== undefined) list.push({ kind, ...(Object.keys(more).length === 0 ? {} : { with: more }), answer });
    return answer;
  };
  const turn = async (session, text) => {
    const over = () => notices.filter((one) => one.notice === 'turn' && one.session === session && !one.running).length;
    const before = over();
    await ask('send', { session, text });
    await until(() => over() > before);
    // What is kept of the project after a turn.
    await wait(300);
  };

  if (part === 'play') {
    host = open();
    await ask('save-settings', { models: { default: 'main', models: { main: { protocol: 'anthropic', model: 'large', baseUrl: 'https://models.example.com' }, small: { protocol: 'openai', model: 'small', baseUrl: 'https://models.example.com/v1', window: 64_000 } } }, keys: { main: 'made-up' } });
    await ask('add-rule', { rule: { deny: 'run', command: 'rm -rf dist' } });
    await ask('add-rule', { rule: { allow: 'run', command: 'pnpm test' } });
    await ask('add-rule', { rule: { allow: 'write', path: other } });
    await ask('keep-project', { project: other, added: true });
    await ask('keep-project', { project, pinned: true });
    await ask('note-add', { about: 'person', noteKind: 'fact', text: '习惯先看测试' });
    mkdirSync(join(home, 'skills', 'release'), { recursive: true });
    writeFileSync(join(home, 'skills', 'release', 'SKILL.md'), '---\nname: release\ndescription: 发布前的检查\n---\n\n1. 跑测试。\n');

    const { session: main } = await ask('open', { project });
    await ask('mode', { session: main, mode: 'careful' });
    await turn(main, '写一份清单');
    await ask('mode', { session: main, mode: 'trust' });
    await turn(main, '让成员核对清单');
    await ask('model', { session: main, name: 'small' });
    await turn(main, '第二行改成「贰」。发布分支是 release，记住。');
    await ask('compact', { session: main });
    await turn(main, '删掉 made.txt，清单加一行');
    await ask('undo', { session: main, to: 3 });
    await ask('keep-session', { session: main, title: '清单', pinned: true });

    await ask('send', { session: main, text: '启动服务' });
    await until(() => notices.some((one) => one.notice === 'fact' && one.line.kind === 'gate' && one.line.call.startsWith('c5')));
    await ask('stop', { session: main });
    await until(() => notices.some((one) => one.notice === 'fact' && one.session === main && one.line.kind === 'turn-end' && one.line.reason === 'stopped'));

    const { forked: fork } = await ask('fork', { session: main, turn: 1 });
    await turn(fork, '第一行是什么？');

    const { session: goal } = await ask('open', { project: other });
    await ask('mode', { session: goal, mode: 'trust' });
    await ask('goal', { session: goal, set: { text: '把文档补全', budget: { turns: 2 } } });
    await until(async () => (await ask('goal', { session: goal })).goal?.state !== 'active');

    const { session: shelved } = await ask('open', { project: other });
    await turn(shelved, '试一下');
    await ask('keep-session', { session: shelved, archived: true });
    const { session: gone } = await ask('open', { project: other });
    await turn(gone, '试一下');
    await ask('delete-session', { session: gone });

    await ask('save-schedule', { set: { name: '夜间检查', task: '跑一遍测试。', project, every: { kind: 'day', at: '03:00' }, budget: 5000, timeZone: ZONE } });
    const { schedule } = await ask('save-schedule', { set: { task: '整理笔记。', project: other, every: { kind: 'day', at: '09:00' }, budget: 3000, mode: 'read-only' } });
    await ask('save-schedule', { schedule: schedule.id, set: { paused: true } });
    await ask('memory-settings', { keep: false });

    ({ session: waiting } = await ask('open', { project: other }));
    await ask('mode', { session: waiting, mode: 'careful' });
    await ask('send', { session: waiting, text: '建一个文件夹' });
    await until(() => notices.some((one) => one.notice === 'question' && one.session === waiting));

    const { session: cut } = await ask('open', { project });
    await ask('mode', { session: cut, mode: 'trust' });
    await ask('send', { session: cut, text: '整理目录' });
    await until(() => existsSync(join(project, 'half.txt')));
    // Said into the turn at work, and for after it.
    await ask('send', { session: cut, text: '每个文件夹放一份说明' });
    await ask('later', { session: cut, add: { text: '然后核对一遍' } });
    await wait(1500);
    const working = [];
    const look = looking(working);
    for (const kind of ['sessions', 'projects', 'questions', 'doing', 'usage', 'copies', 'schedules', 'all-schedules']) await look(kind);
    for (const session of [cut, waiting]) for (const kind of ['open', 'later', 'members', 'composition', 'changed', 'jobs', 'folders', 'goal', 'session-rules']) await look(kind, { session });
    // One of each: what it told, by its kind and by what is in it.
    const shapes = new Map();
    for (const one of notices) shapes.set(JSON.stringify([one.notice, one.line?.kind, Object.keys(one).toSorted()]), one);
    writeFileSync(join(root, 'working.json'), JSON.stringify({ working, told: [...shapes.values()] }));
    process.kill(process.pid, 'SIGKILL');
    await wait(10_000);
  }

  // The day after: what is said of yesterday, and what is due next, is by this clock.
  const began = Date.now();
  host = open(() => new Date(began + 86_400_000));
  const answers = { now: new Date(began + 86_400_000).toISOString(), asked: [] };
  const look = looking(answers.asked);
  const { sessions } = await look('sessions');
  await look('projects');
  for (const { id: session, title } of sessions) {
    await look('open', { session });
    await look('goal', { session });
    // The one with a bit of everything, and the one that was cut off: what there is of the others is like these.
    if (!['清单', '整理目录'].includes(title)) continue;
    for (const kind of ['later', 'members', 'composition', 'changed', 'jobs', 'folders', 'browser', 'session-rules']) await look(kind, { session });
    await look('undo-plan', { session, to: title === '清单' ? 1 : 0 });
  }
  for (const at of [project, other]) for (const kind of ['repository', 'repository-branches', 'memory', 'notes', 'skills', 'services', 'terminals']) await look(kind, { project: at });
  for (const kind of ['schedules', 'all-schedules', 'schedule-runs', 'history', 'rules', 'settings', 'memory-settings', 'background-settings', 'usage', 'questions', 'computer', 'doing', 'copies', 'room', 'growth', 'growth-steps', 'deleted-sessions', 'old-setup', 'import-sources', 'browser-sites', 'terminal-shells', 'balance', 'own-instructions', 'jobs', 'notes', 'skills', 'services', 'browser', 'went', 'offers']) await look(kind);
  await look('report', { since: new Date(began - 86_400_000).toISOString() });
  await look('notes-kept', { since: new Date(began - 86_400_000).toISOString() });
  await look('search', { query: '清单' });
  await look('when-next', { every: { kind: 'day', at: '03:00' }, timeZone: ZONE });
  writeFileSync(join(root, 'answers.json'), JSON.stringify(answers));
  await host.close();
  process.exit(0);
}
