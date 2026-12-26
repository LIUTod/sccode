// What the sessions area looks at: a month of sessions in four projects, scheduled tasks with their runs, last night's
// work. Everything is relative to now, and nothing in it is anyone's.
import { mkdirSync, realpathSync, utimesSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

export default function seed({ home, project: given }) {
  // By the folder's own name, as the host records it (the temporary folder is a link on macOS).
  const project = realpathSync.native(given);
  const now = Date.now();
  const iso = (at) => new Date(at).toISOString();
  const others = ['api', 'docs-site', '移动端 App'].map((name) => join(project, '..', name));
  // Two and two of one name: `selftest/sessions.ts` begins a session in each at its end.
  const namesakes = ['north/customer-portal', 'south/customer-portal', 'customer-one/src', 'customer-two/src', 'a-portal-for-the-customers-of-every-region-we-work-in'].map((name) => join(project, '..', name));
  for (const folder of [...others, ...namesakes]) mkdirSync(folder, { recursive: true });
  let made = 0;

  /** One session: `turns` of `{ said, answer?, by?, end?, error?, refused?, changed?, minutes?, tokens? }`, the first at `at`. */
  const session = ({ at, where = project, from = null, turns, sets = [], model, gap = 20 * MINUTE }) => {
    made += 1;
    const id = `${iso(at).replace(/[-:]/g, '').replace(/\.\d{3}/, '')}-${made.toString(16).padStart(4, '0')}`;
    const lines = [{ kind: 'session', at: iso(at), format: 1, id, project: where, app: 'sccode', parent: null, from }];
    let t = at;
    const add = (fact, after = 1000) => lines.push({ kind: fact.kind, at: iso((t += after)), ...fact });
    if (model !== undefined) add({ kind: 'set', what: 'model', to: `${model} (${model})`, by: 'person' });
    turns.forEach((turn, n) => {
      if (n > 0) t += gap;
      const by = turn.by ?? 'person';
      add({ kind: 'turn-start', n: n + 1, after: n, by });
      add({ kind: 'said', who: by === 'person' ? 'person' : 'app', text: turn.said });
      const spent = turn.tokens ?? 40_000;
      const step = (id, tool, args, result) => {
        add({ kind: 'call', id, tool, args });
        add({ kind: 'gate', call: id, ...(result.gate ?? { allow: true, by: 'rule', rule: 'reads' }) });
        add({ kind: 'result', call: id, ok: result.ok ?? true, text: result.text ?? '', ...(result.changed === undefined ? {} : { changed: result.changed }) }, (turn.minutes ?? 2) * MINUTE);
      };
      add({ kind: 'model', in: Math.round(spent * 0.12), out: Math.round(spent * 0.05), cacheRead: Math.round(spent * 0.8), cacheWrite: Math.round(spent * 0.03), ms: 9000, firstMs: 700 });
      step(`c${n + 1}.1`, 'shell', { command: 'pnpm test' }, { text: 'ok\n' });
      (turn.changed ?? []).forEach((file, k) => step(`c${n + 1}.${k + 2}`, 'edit', { path: join(where, file) }, { gate: { allow: true, by: 'rule', rule: 'writable' }, changed: [{ path: join(where, file) }] }));
      (turn.refused ?? []).forEach((command, k) => step(`c${n + 1}.${k + 8}`, 'shell', { command }, { ok: false, gate: { allow: false, by: 'rule', rule: 'no-one-to-ask', note: `Needs the person's yes, and no one can be asked now: reaches beyond this computer: ${command}` } }));
      if (turn.answer !== undefined) add({ kind: 'said', who: 'agent', parts: [{ type: 'text', text: turn.answer }] });
      add({ kind: 'turn-end', n: n + 1, reason: turn.end ?? 'done', ...(turn.error === undefined ? {} : { error: turn.error }) });
    });
    for (const set of sets) add({ kind: 'set', by: 'app', ...set });
    const dir = join(home, 'sessions', id);
    mkdirSync(join(dir, 'files'), { recursive: true });
    writeFileSync(join(dir, 'records.jsonl'), `${lines.map((line) => JSON.stringify(line)).join('\n')}\n`);
    // As old as its last fact: how long a session has been quiet goes by that (`session/reviews.ts`).
    utimesSync(join(dir, 'records.jsonl'), new Date(t), new Date(t));
    return id;
  };

  // A month of days: some busy, some quiet, the weekends mostly empty.
  const titles = ['升级测试框架', '排查内存上涨', '补齐接口文档', '迁移到新的构建脚本', '给首页加骨架屏', '修复深色模式下的对比度', '给接口加限流', '整理依赖', '看看跳过的测试', '列表页滚动卡顿', '导出改为分批', '统一错误码', '清理废弃的配置', '登录页换新图标', '压缩图片资源', '拆分大文件', '补充错误提示'];
  for (let back = 29; back >= 1; back -= 1) {
    const day = new Date(now - back * DAY);
    day.setHours(10, 5, 0, 0);
    const weekend = day.getDay() === 0 || day.getDay() === 6;
    const count = weekend ? (back % 5 === 0 ? 1 : 0) : 1 + (back * 7) % 3;
    for (let n = 0; n < count; n += 1) {
      const at = day.getTime() + n * 100 * MINUTE;
      session({
        at,
        where: [project, others[0], project, others[1], others[2]][(back + n) % 5],
        ...((back + n) % 4 === 0 ? { model: 'fast' } : {}),
        turns: Array.from({ length: 1 + ((back + n) % 3) }, (_, k) => ({ said: k === 0 ? titles[(back * 3 + n) % titles.length] : '再看一遍边界情况', answer: '改好了，测试全过。', tokens: 9000 + ((back * 37 + n * 53 + k * 11) % 90) * 1000 })),
      });
    }
  }
  // One day far above the others: in its morning, for near midnight its turns would be two days'.
  session({ at: new Date(now - 12 * DAY).setHours(9, 0, 0, 0), turns: [900_000, 700_000, 400_000].map((tokens, n) => ({ said: n === 0 ? '把全部接口改为流式返回' : '继续下一组接口', answer: '这一组改完了，测试全过。', tokens })) });
  // What sccode asked a model on its own, in no session's record.
  mkdirSync(join(home, 'derived'), { recursive: true });
  const dayOf = (at) => ((day) => `${day.getFullYear()}-${String(day.getMonth() + 1).padStart(2, '0')}-${String(day.getDate()).padStart(2, '0')}`)(new Date(at));
  const own = [[3, 'review', 21_000, project], [3, 'title', 900, others[0]], [3, 'tidy', 6_000], [8, 'growth', 15_000]];
  writeFileSync(join(home, 'derived', 'spent.jsonl'), own.map(([back, what, spent, where]) => `${JSON.stringify({ day: dayOf(now - back * DAY), what, model: 'fast', ...(where === undefined ? {} : { project: where }), spent: [spent, 300, 0, 0, 1] })}\n`).join(''));
  // Of a project whose folder is gone since.
  session({ at: now - 25 * DAY, where: join(project, '..', 'old-site'), turns: [{ said: '把旧站的内容导出', answer: '导出了 42 页。' }] });
  const paging = session({ at: now - 27 * HOUR, where: others[0], turns: [{ said: '给列表接口加分页，默认每页 20 条', answer: '分页参数 page 从 1 开始，默认每页 20 条，上限 100。', changed: ['src/list.ts'] }, { said: '导出时一次读出全部记录，内存会上涨，改为分页读取', answer: '改为分页读取，每批 500 条。', changed: ['src/export.ts'] }, { said: '补上测试', answer: '补了三个用例，全过。' }] });
  session({ at: now - 26 * HOUR, where: others[0], from: { session: paging, turn: 2 }, turns: [{ said: '换一种写法：用游标分页', answer: '游标分页写好了，和原来的接口并存。' }] });
  session({ at: now - 25 * HOUR, turns: [{ said: '把所有构建告警清掉', answer: '有两处需要先定下来。' }], sets: [{ what: 'goal', to: { text: '清掉构建时的全部告警', budget: { turns: 8 }, state: 'blocked', from: 0, why: '旧版浏览器还要支持吗？这决定两处告警怎么改。' } }] });

  // Last night, no one there: a nightly test that went well, one that could not reach its repository, one refused twice.
  const nightly = { id: 's-a1b2c3', name: '夜间测试', project, task: '运行完整测试（pnpm test）。有失败的，整理出错的用例、日志和可能的原因，写成一份说明；不修改代码。', every: { kind: 'day', at: '03:00' }, budget: 200000, created: iso(now - 12 * DAY), timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone, last: iso(now) };
  // Half a day from now: neither comes due while the self-test looks at it, whatever the hour it is run at.
  const far = (new Date(now).getHours() + 12) % 24;
  const docs = { id: 's-d4e5f6', name: '同步文档', project: others[1], task: '把 docs 目录同步到文档仓库。', every: { kind: 'day', at: `${String(far).padStart(2, '0')}:00` }, budget: 100000, created: iso(now - 9 * DAY), timeZone: nightly.timeZone, last: iso(now) };
  const weekly = { id: 's-0718ab', name: '周报草稿', project, task: '汇总本周的提交，起草周报。', every: { kind: 'rule', rule: `FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR;BYHOUR=${far};BYMINUTE=0` }, budget: 150000, lateHours: 1, created: iso(now - 9 * DAY), timeZone: nightly.timeZone, missed: { at: iso(now - 6 * HOUR), why: 'sccode was not running then' }, last: iso(now) };
  const deps = { id: 's-c0ffee', project: others[0], task: '检查依赖有没有新版本', every: { kind: 'rule', rule: 'FREQ=HOURLY;INTERVAL=4;BYMINUTE=30' }, budget: 80000, created: iso(now - 3 * DAY), timeZone: nightly.timeZone, paused: iso(now - 2 * DAY) };
  const runs = [];
  const scheduled = (task, at, turn) => {
    const id = session({ at, where: task.project, turns: [{ by: 'schedule', said: `A scheduled task (every day at 03:00, set up ${task.created.slice(0, 10)}). No one is watching this run. ${task.task}`, ...turn }] });
    runs.push({ schedule: task.id, name: task.name, due: iso(at), at: iso(at + 1000), session: id });
    shelf.sessions[id] = { title: task.name, titleBy: 'schedule' };
    return id;
  };
  const shelf = { sessions: {}, projects: {} };
  for (let back = 9; back >= 2; back -= 1) {
    const at = now - back * DAY - 9 * HOUR;
    if (back === 5) runs.push({ schedule: nightly.id, name: nightly.name, due: iso(at), at: iso(at + 14 * HOUR), why: 'sccode was not running then' });
    else scheduled(nightly, at, back === 3 ? { end: 'failed', error: '模型服务不可用（503）', tokens: 6200, minutes: 0.4 } : { answer: '测试全部通过。', tokens: 35_000 + back * 700, minutes: 3 + (back % 3) });
  }
  scheduled(nightly, now - 9 * HOUR, { answer: '测试全部通过。', tokens: 38_400, minutes: 4 });
  scheduled(docs, now - 7 * HOUR, { answer: '推送没有获准，改动留在本地。', refused: ['git push origin docs', 'gh release create'], changed: ['index.md', 'guide.md'], tokens: 21_000 });
  scheduled(docs, now - 5 * HOUR, { end: 'failed', error: '仓库拒绝访问（403）', tokens: 4_000, minutes: 0.5 });
  runs.push({ schedule: weekly.id, name: weekly.name, due: weekly.missed.at, at: iso(now - 4 * HOUR), why: weekly.missed.why });
  runs.sort((a, b) => (a.at < b.at ? -1 : 1));
  writeFileSync(join(home, 'schedules.json'), `${JSON.stringify([nightly, docs, weekly, deps], null, 2)}\n`);
  writeFileSync(join(home, 'schedule-runs.jsonl'), `${runs.map((run) => JSON.stringify(run)).join('\n')}\n`);
  shelf.sessions[paging] = { title: '给列表加分页', titleBy: 'model', pinned: iso(now - 20 * HOUR) };
  writeFileSync(join(home, 'shelf.json'), `${JSON.stringify(shelf, null, 2)}\n`);
}
