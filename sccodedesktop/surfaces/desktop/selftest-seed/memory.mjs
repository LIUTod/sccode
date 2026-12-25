// What it knows, for the memory area's part of the self-test: notes of every sort with the conversations they come from,
// two of them on files that changed since, a night's tidying that can be taken back, a week of keeping by itself, and one
// session gone quiet with something in it to keep. Written the way sccode writes them; nothing in it is anyone's.
import { createHash } from 'node:crypto';
import { appendFileSync, existsSync, mkdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

import { areasAsked } from '../selftest-areas.mjs';

const HOUR = 3_600_000;

export default async function seed({ home: root, project: given }) {
  const areas = areasAsked();
  // Another area's run shows that area alone.
  if (areas.length > 0 && !areas.includes('memory') && !areas.includes('looks')) return;
  const { madeUp } = await import('../../../session/madeup.ts');
  const { projectNotesFile } = await import('../../../session/prompt.ts');
  const project = realpathSync.native(given);
  const now = Date.now();
  const ago = (days, hours = 0) => new Date(now - days * 24 * HOUR - hours * HOUR);
  const day = (at) => `${String(at.getFullYear())}-${String(at.getMonth() + 1).padStart(2, '0')}-${String(at.getDate()).padStart(2, '0')}`;
  const life = madeUp(root, project, ago(12));
  const { home, history } = life;

  const said = (id, at, turns) => life.session(id, at, turns);
  said('mem-tests', ago(9, 3), ['看看跳过的测试', '提交说明用英文，不用加署名']);
  said('mem-pages', ago(6, 2), ['给列表加分页', '默认每页 20 条就行，最多 100', '再补一个空列表的提示']);
  said('mem-memory', ago(5, 1), ['排查内存上涨', '先看缓存，不要动已发布的迁移', '只读账号找运维要']);
  said('mem-login', ago(3, 4), ['登录页在 Safari 里白屏，看看是哪里的脚本', '改用旧语法的构建目标']);
  // Quiet for longer than it takes: looked back over once the app runs (`scripts/memory.ts` drafts from it).
  said('mem-quiet', new Date(now - 24 * 60_000), ['导出的文件名带上日期，格式一律用 YYYY-MM-DD']);

  const files = { person: join(home.notes, 'person.md'), self: join(home.notes, 'self.md'), project: projectNotesFile(home, project), retired: join(home.notes, 'retired.md') };
  const read = (file) => (existsSync(file) ? readFileSync(file, 'utf8') : '');
  const put = (file, lines) => {
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, `${read(file)}${lines.join('\n')}\n`);
  };
  const hash = createHash('sha256').update(readFileSync(join(project, 'README.md'))).digest('hex').slice(0, 8);
  const note = (at, kind, text, rest) => `- ${day(at)} · ${kind} · ${text}${rest === undefined ? '' : ` · ${rest}`}`;

  const moved = note(ago(9, 3), 'environment', '使用 pnpm 11', `from mem-tests#1 · files: README.md@${hash}`);
  const dropped = note(ago(9, 3), 'fact', '提交说明用英文写', 'said "提交说明用英文" · from mem-tests#2');
  const kept = note(ago(9, 3), 'fact', '提交说明用英文写，不加署名', 'said "提交说明用英文，不用加署名" · from mem-tests#2');
  const retired = note(ago(9, 3), 'fact', '测试环境的地址为 10.0.0.12', 'said "测试环境在 10.0.0.12" · from mem-tests#1');
  put(files.person, [note(ago(9, 2), 'fact', '主要使用 TypeScript 和 Go', 'said "平时写 TypeScript 和 Go" · from mem-tests#1'), moved]);
  const [speaks, frozen] = [
    note(ago(5, 1), 'fact', '用中文交流，代码注释用英文', 'said "说中文，注释写英文" · from mem-memory#1 · by review'),
    note(ago(5, 1), 'correction', '不修改 migrations/ 下已发布的文件，需要改动时新增一个迁移', 'said "不要动已发布的迁移" · from mem-memory#2 · by review'),
  ];
  put(files.self, [speaks]);
  put(files.project, [
    dropped,
    kept,
    retired,
    note(ago(6, 2), 'environment', '测试框架为 vitest，命令 `pnpm test`，单个文件用 `pnpm vitest run <file>`', `from mem-pages#1 · files: README.md@${hash}`),
    note(ago(6, 2), 'decision', '列表接口分页：默认每页 20 条，上限 100', 'said "默认每页 20 条就行，最多 100" · from mem-pages#2'),
    frozen,
    note(ago(5, 1), 'fact', '生产数据库的只读账号由运维提供', 'said "只读账号找运维要" · from mem-memory#3'),
    note(ago(4), 'fact', '数据库的生产只读账号由运维提供', 'said "只读账号找运维要" · from mem-gone#2'),
    note(ago(4), 'environment', '构建脚本为 `scripts/build.ts`，产物写入 `dist/`', 'from mem-login#1 · files: scripts/build.ts@0a1b2c3d'),
    note(ago(3, 4), 'decision', '浏览器最低支持 Safari 15.4、Chrome 109、Firefox 115；构建目标写在 `vite.config.ts` 的 `build.target`，不引入额外的 polyfill 包。登录页、支付页和对外的分享页在这三个版本上逐一打开检查，后台页面只要求 Chrome。', 'said "改用旧语法的构建目标，Safari 15.4 也要能打开，登录、支付、分享这三个页面都要在老版本上看过，后台页面只管 Chrome 就行，不要再加 polyfill 包了，之前加的那个体积太大" · from mem-login#2 · by review'),
    note(ago(2), 'environment', '入口说明见 README.md 的第一节', 'from mem-login#1 · files: README.md@00000000'),
    note(ago(1), 'decision', '发布前先在预发环境运行一遍冒烟测试', 'by the person'),
  ]);
  life.to(new Date(now - 14 * HOUR));
  await history.keep('remember (decision): 列表接口分页：默认每页 20 条，上限 100');

  // In the night: two said the same, one was in the wrong file, one no longer held.
  const night = new Date(now);
  night.setHours(3, 12, 0, 0);
  if (night.getTime() > now) night.setDate(night.getDate() - 1);
  const take = (file, line) => writeFileSync(file, read(file).split('\n').filter((one) => one !== line).join('\n'));
  take(files.person, moved);
  take(files.project, dropped);
  take(files.project, retired);
  appendFileSync(files.project, `${moved}\n`);
  put(files.retired, [retired]);
  life.to(night);
  const change = await history.keep('notes tidied: 1 moved, 1 merged, 1 retired');
  const key = `projects/${files.project.split(/[\\/]/).at(-1)}`;
  const ops = [{ op: 'merge', file: key, keep: kept, drop: [dropped] }, { op: 'move', from: 'person.md', line: moved, to: key }, { op: 'retire', file: key, line: retired, why: '测试环境已换地址' }];
  mkdirSync(home.derived, { recursive: true });
  appendFileSync(join(home.derived, 'tidy.jsonl'), `${JSON.stringify({ at: night.toISOString(), applied: true, moved: 1, merged: 1, retired: 1, tokens: 3180, hash: '', ops, left: ['a correction is never let go'], change })}\n`);
  const looked = [['mem-memory', ago(5), 2, 2140], ['mem-login', ago(3, 3), 1, 2610], ['mem-pages', ago(6, 1), 0, 1980]];
  // What one of them kept, by its lines: told in the first session opened.
  const lines = { 'mem-memory': { project, notes: [{ about: 'self', line: speaks }, { about: 'project', line: frozen }] } };
  // Up to where each was read: not looked at again.
  appendFileSync(join(home.derived, 'reflect.jsonl'), looked.map(([session, at, count, tokens]) => `${JSON.stringify({ at: at.toISOString(), session, read: readFileSync(join(home.sessions, session, 'records.jsonl')).length, kept: count, ...lines[session], tokens })}\n`).join(''));
  // Since then the model did not answer, until the quiet one is looked back over.
  appendFileSync(join(home.derived, 'reflect.jsonl'), [ago(2), ago(1)].map((at) => `${JSON.stringify({ at: at.toISOString(), session: 'mem-pages', failed: 'connect ECONNREFUSED 10.0.0.12:443' })}\n`).join(''));
  life.close();
}
