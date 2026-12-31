// How it grew over three weeks, for the growth area's part of the self-test: what the person said and how their turns
// went; what follows is done by the host's own code (`session/madeup.ts`). It ends with nothing under way and nothing to
// draft from: in a run of everything, other areas' turns come before this area's, and would end a trial that stood there.
// The walk has the app itself begin what it looks at.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { areasAsked } from '../selftest-areas.mjs';

export default async function seed({ home: root, project }) {
  const areas = areasAsked();
  // Another area's run shows that area alone: a trial under way or an offer would stand in its pictures.
  if (areas.length > 0 && !['growth', 'evolve', 'looks'].some((one) => areas.includes(one))) return;
  const { madeUp } = await import('../../../session/madeup.ts');

  /** A moment `days` before today, in the computer's own time. */
  const moment = (days, clock) => {
    const [hour, minute] = clock.split(':').map(Number);
    const at = new Date();
    at.setDate(at.getDate() - days);
    at.setHours(hour, minute, 0, 0);
    return at;
  };
  const life = madeUp(root, project, moment(22, '08:30'));
  const { home, history } = life;
  /** The next draft: the seed as it will be, and one line more, resting on both its notes. */
  const answer = (line, why) => life.answer({ seed: `${readFileSync(home.seed, 'utf8').replace(/<!--[\s\S]*?-->/, '').trim()}\n${line}`.trim(), lines: [{ line, notes: [1, 2] }], why });
  const tasks = ['看一下登录失败的日志', '给订单接口补测试', '列表页加分页', '把日期格式统一', '修复导出时的乱码', '更新依赖并跑测试', '整理 README 的安装说明', '查一下慢查询', '把配置移到环境变量', '删除不用的样式', '给上传加大小限制', '处理空列表的提示'];
  const some = (count, from = 0) => Array.from({ length: count }, (_, k) => tasks[(k + from) % tasks.length]);

  // Every week on the same day, before ten: a habit.
  const weekly = ['汇总上周合并的改动', '汇总一下上周合并的改动', '汇总上周合并的改动', '汇总上周合并的改动，按模块分组'];
  [22, 15, 8, 1].forEach((days, k) => life.session(`weekly-${k + 1}`, moment(days, `09:0${k}`), [weekly[k], '发给我一份 Markdown']));

  // The first weeks: what it is told, and enough turns to judge a change by.
  life.session('first', moment(20, '10:00'), ['先说说这个项目是做什么的', '改登录页的提示文字', ...some(12)], { bad: [6] });
  await life.note(moment(20, '10:06'), 'person.md', 'fact', '使用 pnpm，不使用 npm', '这个仓库用 pnpm', 'first#2');
  await life.beat(moment(20, '11:30'));
  life.session('second', moment(17, '14:00'), ['改一下支付模块的报错', ...some(9, 4)], { bad: [4] });
  await life.note(moment(17, '14:03'), 'self.md', 'correction', '修改多个文件前，先列出将修改的文件。', '先列出要改的文件，别直接改', 'second#1');
  await life.beat(moment(17, '15:10'));
  life.session('third', moment(13, '10:30'), ['重构通知模块', ...some(5, 2)], { bad: [5] });
  answer('- 修改 3 个以上文件前，先列出将修改的文件。', '改动多个文件前先列出文件：两次纠正都指向这一点。');
  await life.note(moment(13, '10:34'), 'self.md', 'correction', '修改多个文件之前，先列出将修改的文件。', '我说过先列出要改的文件', 'third#1 · again second#1');
  // Said again: drafted, on trial, and after thirty turns kept.
  await life.beat(moment(13, '11:05'));
  life.session('trial-a1', moment(12, '09:30'), some(17, 1), { bad: [7] });
  life.session('trial-a2', moment(11, '09:30'), some(14, 5));
  await life.beat(moment(11, '10:30'));

  // A skill it wrote for itself; the turns that used it went badly.
  const skill = 'release-notes';
  life.to(moment(10, '16:20'));
  life.session('skill', moment(10, '16:00'), ['写一份发布说明，以后都按这个格式'], { skill, write: [1] });
  mkdirSync(join(home.skills, skill), { recursive: true });
  writeFileSync(join(home.skills, skill, 'SKILL.md'), '---\nname: release-notes\ndescription: 按固定格式写发布说明\n---\n\n1. 读取上一个标签之后的提交。\n2. 按新增、修复、变更分组。\n3. 每条一行，写明影响。\n');
  await history.keep('changes found after turn 1 of session skill');
  life.session('uses', moment(9, '10:00'), ['写 0.4.1 的发布说明', '改成按模块分组', '再写一份英文的', '写 0.4.2 的发布说明', '去掉内部改动', '写 0.4.3 的发布说明', '合并重复的条目', '写 0.5.0 的发布说明', '补上破坏性变更'], { skill, use: [1, 2, 3, 4, 5, 6, 7, 8, 9], bad: [2, 3, 5, 7, 9] });
  await life.beat(moment(9, '11:20'));

  // A change that did harm: taken back after a few turns.
  life.session('fourth', moment(7, '10:00'), ['解释一下缓存的失效策略', ...some(3, 7)]);
  await life.note(moment(7, '10:03'), 'self.md', 'correction', '回答先说结论，再说依据。', '先说结论', 'fourth#1');
  life.session('fifth', moment(6, '15:00'), ['这个报错是什么原因', ...some(3, 8)]);
  answer('- 只回答结论，不写过程和依据。', '两次要求先说结论。');
  await life.note(moment(6, '15:04'), 'self.md', 'correction', '回答时先说结论，再说依据。', '说了先说结论', 'fifth#1 · again fourth#1');
  await life.beat(moment(6, '15:40'));
  life.session('trial-b', moment(5, '09:40'), ['为什么这样改', '依据是什么', '接口超时怎么处理', '列一下影响范围', '跑一下测试', '说明一下原因', '写出改动的文件', '再检查一遍'], { bad: [1, 2, 4, 6, 8], back: 6 });
  // Taken back; asked again the same day, the model finds nothing for it in the same notes.
  life.answer({ seed: null, why: '纠正只涉及回答的顺序，行为准则中没有需要改的内容。' });
  await life.beat(moment(5, '10:20'));

  // Notes tidied in the night; then the person writes a line of their own.
  life.to(moment(4, '03:12'));
  writeFileSync(join(home.notes, 'self.md'), readFileSync(join(home.notes, 'self.md'), 'utf8').split('\n').filter((line) => !line.includes('修改多个文件前，')).join('\n'));
  await history.keep('notes tidied: 0 moved, 1 merged, 0 retired');
  await life.edit(moment(3, '09:15'), `${readFileSync(home.seed, 'utf8').trimEnd()}\n- 提交说明用英文写。\n`);
  life.session('sixth', moment(2, '10:00'), ['检查一下权限判断', '导出接口为什么慢', '补一个回归测试', '合并两个重复的函数']);
  await life.note(moment(2, '10:40'), 'person.md', 'decision', '列表接口 `GET /orders` 默认每页 50 条', '默认每页 50 条', 'sixth#4');
  await life.beat(moment(2, '11:00'));

  // Skills it wrote with a script each. One never worked; one was changed and broke; one is new; one it removed itself.
  const about = (name, description, steps) => ({ 'SKILL.md': `---\nname: ${name}\ndescription: ${description}\n---\n\n${steps.map((one, k) => `${k + 1}. ${one}\n`).join('')}` });
  const missing = '重命名 48 张照片\nrun.sh: line 4: exiftool: command not found\n(exit code 127)';
  life.session('photos', moment(2, '13:00'), ['把照片按拍摄日期重命名，以后都这样做', '重命名 11 月的照片', '重命名旅行的照片', '重命名扫描件'], { skill: 'rename-photos', write: [1], run: { 2: missing, 3: missing, 4: missing } });
  await life.skill(moment(2, '13:03'), 'rename-photos', { ...about('rename-photos', '按拍摄日期重命名照片', ['运行 `run.sh <文件夹>`。', '列出新旧文件名。']), 'run.sh': '#!/bin/sh\nset -e\necho "重命名 $(ls "$1" | wc -l) 张照片"\nexiftool -r "$1"\n' }, 'photos#1');
  await life.beat(moment(2, '13:20'));
  const prices = about('price-table', '把报价单整理为对照表', ['运行 `run.sh <文件>`。', '检查合计一行。']);
  life.session('prices', moment(2, '14:00'), ['把供应商报价整理成对照表', '再整理一份第二家的', '第三家的也整理'], { skill: 'price-table', write: [1], run: { 2: '已写入 3 张表', 3: '已写入 2 张表' } });
  await life.skill(moment(2, '14:03'), 'price-table', { ...prices, 'run.sh': '#!/bin/sh\npython3 table.py "$1"\n' }, 'prices#1');
  const broken = 'run.sh: line 3: jq: command not found\n(exit code 127)';
  life.session('prices-2', moment(1, '10:00'), ['对照表里加上含税价', '整理第四家的报价', '整理第五家的报价', '整理第六家的报价'], { skill: 'price-table', write: [1], run: { 2: broken, 3: broken, 4: broken } });
  await life.skill(moment(1, '10:03'), 'price-table', { ...prices, 'run.sh': '#!/bin/sh\npython3 table.py "$1" > table.json\njq .total table.json\n' }, 'prices-2#1');
  await life.beat(moment(1, '10:20'));
  life.session('week', moment(1, '15:00'), ['写一份周报模板，之后都用它', '写这一周的周报', '补上下周的安排', '给另一个项目也写一份'], { skill: 'week-report', write: [1], use: [2, 3, 4] });
  await life.skill(moment(1, '15:03'), 'week-report', about('week-report', '按固定结构写周报', ['列出完成、进行中、受阻三部分。', '每条一行，附上提交。']), 'week#1');
  life.session('spell', moment(1, '16:00'), ['检查文档里的错别字', '不需要这个技能了，删掉'], { skill: 'spell-check', write: [1, 2] });
  await life.skill(moment(1, '16:03'), 'spell-check', about('spell-check', '检查文档中的错别字', ['逐个读取 docs/ 中的文件。']), 'spell#1');
  await life.skill(moment(1, '16:07'), 'spell-check', null, 'spell#2');
  await life.beat(moment(1, '16:20'));
  // An offer of some days ago not answered yet, under the one the walk accepts: the one it declines.
  const file = join(home.root, 'growth.jsonl');
  const seen = [['first', 8, 20], ['trial-a1', 5, 12], ['trial-a2', 1, 11]].map(([session, turn, days]) => ({ session, turn, at: moment(days, '10:00').toISOString() }));
  const older = { kind: 'offer', at: moment(11, '10:30').toISOString(), id: 'h-older', project, task: '更新依赖并跑测试：`pnpm test`', every: { kind: 'day', at: '09:30' }, timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone, budget: 200_000, seen };
  writeFileSync(file, `${JSON.stringify(older)}\n${readFileSync(file, 'utf8')}`);
  life.close();
}
