// What the `year` area opens, only when it is asked for by name: a year of work, 200 scheduled tasks with their runs.
// After the others by its name: it adds to what they made. Nothing in it is anyone's.
import { appendFileSync, mkdirSync, readFileSync, realpathSync, utimesSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;

export default function seed({ home, project: given }) {
  if (!(process.env.SCCODE_SELFTEST_AREAS ?? '').split(',').includes('year')) return;
  const project = realpathSync.native(given);
  const now = Date.now();
  const iso = (at) => new Date(at).toISOString();
  let made = 0;
  /** A session of `calls` steps, about 250 bytes each. */
  const session = (at, where, { by = 'person', calls = 4, failed = false, model } = {}) => {
    made += 1;
    const id = `${iso(at).replace(/[-:]/g, '').replace(/\.\d{3}/, '')}-y${made.toString(16).padStart(3, '0')}`;
    let t = at;
    const lines = [{ kind: 'session', at: iso(at), format: 1, id, project: where, app: 'sccode', parent: null, from: null }];
    const add = (fact) => lines.push({ kind: fact.kind, at: iso((t += 1000)), ...fact });
    if (model !== undefined) add({ kind: 'set', what: 'model', to: `${model} (${model})`, by: 'person' });
    add({ kind: 'turn-start', n: 1, after: 0, by });
    add({ kind: 'said', who: by === 'person' ? 'person' : 'app', text: `检查第 ${made} 项` });
    for (let n = 1; n <= calls; n += 1) {
      add({ kind: 'model', in: 900 + made, out: 300, cacheRead: 9000, cacheWrite: 200, ms: 3000, firstMs: 500 });
      add({ kind: 'call', id: `c${n}`, tool: 'shell', args: { command: `pnpm test ${n}` } });
      add({ kind: 'gate', call: `c${n}`, allow: true, by: 'rule', rule: 'reads' });
      add({ kind: 'result', call: `c${n}`, ok: true, text: 'ok '.repeat(60) });
    }
    add({ kind: 'said', who: 'agent', parts: [{ type: 'text', text: '已完成。' }] });
    add({ kind: 'turn-end', n: 1, reason: failed ? 'failed' : 'done', ...(failed ? { error: '模型服务不可用（503）' } : {}) });
    const dir = join(home, 'sessions', id);
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, 'records.jsonl'), `${lines.map((line) => JSON.stringify(line)).join('\n')}\n`);
    utimesSync(join(dir, 'records.jsonl'), new Date(t), new Date(t));
    return id;
  };

  const projects = Array.from({ length: 30 }, (_, n) => join(project, '..', `service-${String(n + 1)}`));
  for (const one of projects) mkdirSync(one, { recursive: true });
  for (let back = 365; back >= 1; back -= 1) session(now - back * DAY, projects[back % projects.length], { model: ['main', 'fast', 'small', 'review', 'long'][back % 5] });

  const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const schedules = Array.from({ length: 200 }, (_, n) => ({
    id: `s-year${String(n).padStart(3, '0')}`,
    ...(n % 3 === 0 ? { name: `每日检查 ${n + 1}` } : {}),
    project: projects[n % projects.length],
    task: `检查第 ${n + 1} 个服务的依赖和日志，列出需要处理的。`,
    every: n % 2 === 0 ? { kind: 'day', at: `${String(n % 24).padStart(2, '0')}:15` } : { kind: 'rule', rule: `FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR;BYHOUR=${n % 24};BYMINUTE=45` },
    budget: 100_000,
    created: iso(now - 200 * DAY),
    timeZone,
    last: iso(now),
    ...(n % 10 === 9 ? { paused: iso(now - DAY) } : {}),
  }));
  const runs = schedules.flatMap((one, n) =>
    [3, 2, 1].map((back) => {
      const at = now - back * DAY - n * MINUTE;
      return { schedule: one.id, ...(one.name === undefined ? {} : { name: one.name }), due: iso(at), at: iso(at + 1000), session: session(at, one.project, { by: 'schedule', calls: 60, failed: back === 1 && n % 25 === 3 }) };
    }),
  );
  runs.sort((a, b) => (a.at < b.at ? -1 : 1));
  const file = join(home, 'schedules.json');
  writeFileSync(file, JSON.stringify([...JSON.parse(readFileSync(file, 'utf8')), ...schedules]));
  appendFileSync(join(home, 'schedule-runs.jsonl'), `${runs.map((run) => JSON.stringify(run)).join('\n')}\n`);
}
