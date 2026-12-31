/**
 * What a host could say of what grew, made up for the walk of it (`evolve.ts`): few branches, a year's, or hundreds; the
 * learning by itself; what an answer used. It answers as the contract has it (`session/requests/learning.ts`) and goes
 * by what is asked: a branch cut is cut in the next tree. Every other request goes to the host.
 */

import type { FoundView, LearningView, LimbDetail, LimbKind, LimbState, LimbView, RunCount } from '@sccode/session/protocol';

import { actions } from '../store.ts';

const DAY = 86_400_000;
const ago = (days: number): string => new Date(Date.now() - days * DAY).toISOString();
const run = (steps: number, tests: RunCount['tests'] = 'passed'): RunCount => ({ steps, failed: 0, tokens: steps * 9000, ms: steps * 8000, tests });

interface Made {
  tree?: { limbs: LimbView[]; found: FoundView[]; began?: string } | undefined;
  learning?: LearningView | undefined;
  details: Record<string, Partial<LimbDetail>>;
  /** What each session's last turn used and made, by the branches' ids. */
  last: Record<string, { readonly turn: number; readonly used: readonly string[]; readonly made: readonly string[] }>;
  /** What was asked, by its kind. */
  readonly asked: string[];
}
export const made: Made = { details: {}, last: {}, asked: [] };

const limb = (id: string, kind: LimbKind, name: string, days: number, more: Partial<LimbView> = {}): LimbView => ({ id, kind, name, state: 'on', at: ago(days), changed: ago(days), by: 'agent', ...more });

/** What grew in seven weeks, in `project` and in all of them. */
export function few(project: string, session: string): void {
  made.tree = {
    began: ago(49),
    found: [],
    limbs: [
      limb('tests', 'skill', '运行测试', 1, { project, uses: { count: 3, last: ago(0) } }),
      limb('pay', 'rule', '改支付代码时，同时检查数据库迁移', 1.2, { state: 'trying', project }),
      limb('weekly', 'schedule', '每周五整理更新说明', 13, { by: 'person', uses: { count: 2, last: ago(6) } }),
      limb('staging', 'note', '测试环境的地址是 `staging.shop.test`', 17, { project }),
      limb('check', 'skill', '发布前检查', 22, { project, uses: { count: 6, last: ago(2) } }),
      limb('first', 'rule', '回答先给结论', 28),
      limb('english', 'skill', '翻译更新说明', 31, { state: 'cut', changed: ago(10), project, uses: { count: 0 } }),
      limb('plan', 'rule', '改动前先列出计划', 35, { state: 'cut', changed: ago(29) }),
      limb('migrate', 'skill', '编写数据库迁移', 42, { state: 'cut', changed: ago(15), project, uses: { count: 4, last: ago(20) } }),
      limb('script', 'note', '新文件使用 TypeScript', 48, { by: 'person' }),
      limb('logs', 'skill', '查找线上日志', 49, { project, uses: { count: 11, last: ago(2) } }),
    ],
  };
  made.details = {
    tests: {
      from: [
        { words: '`npm test`：连接数据库失败（127.0.0.1:5432）', session, title: '给优惠券加上有效期', turn: 1, at: ago(2) },
        { words: '测试又没启动数据库', session, title: '修复购物车合计', turn: 1, at: ago(4) },
      ],
      proof: {
        how: 'redone',
        at: ago(1),
        came: 'better',
        tasks: [
          { words: '给优惠券加上有效期', session, turn: 1, without: [run(8), run(9), run(8)], with: [run(4), run(4), run(5)], came: 'better' },
          { words: '修复购物车合计', session, turn: 1, without: [run(9, 'failed')], with: [run(4)], came: 'better' },
          { words: '调整首页标题', session, turn: 1, other: true, without: [run(3)], with: [run(3)], came: 'same' },
        ],
      },
    },
    pay: { from: [{ words: '迁移又漏了，改支付要一起改', session, title: '增加退款原因', turn: 1, at: ago(3) }] },
    migrate: { from: [{ words: '迁移文件的格式出错', session, title: '订单增加备注', turn: 1, at: ago(42) }], cut: { by: 'ruler', at: ago(15) } },
    check: { from: [{ words: '发布前先看一眼价格页', session, title: '发布 2.3.0', turn: 1, at: ago(27) }], proof: { how: 'work', turns: 6, bad: 1 } },
  };
}

const SKILLS = ['运行测试', '发布前检查', '查找线上日志', '退款对账', '压缩图片', '检查失效链接', '生成分享图', '上传体验版', '真机截图', '整理会议记录', '核对依赖的更新', '写更新说明'];
const RULES = ['改支付代码时，同时检查数据库迁移', '金额一律用分计算', '先改接口，再改页面', '新接口写明错误码', '标题不超过 12 个字', '包体不超过 2 MB', '提交说明用英文', '数字注明来源'];
const NOTES = ['测试环境的地址', '每周五发布', '支付渠道的限制', '部署在静态托管', '审核被退回的原因'];
const LONG = ['Check the price page and the checkout on a phone before every release', 'Regenerate the API client whenever the schema changes'];

/** So many of them, over a year, in three projects and in all. */
export function many(project: string, count: number): void {
  const places = [project, project, project, `${project}/site`, `${project}/mini`, undefined];
  const names: readonly (readonly [LimbKind, readonly string[]])[] = [['skill', SKILLS], ['rule', RULES], ['skill', LONG], ['note', NOTES], ['schedule', ['每周五整理更新说明', '每天检查失败的订单']]];
  made.tree = {
    began: ago(360),
    found: [],
    limbs: Array.from({ length: count }, (_, n) => {
      const [kind, all] = names[n % names.length]!;
      const place = places[(n * 7) % places.length];
      const state: LimbState = n % 4 === 3 ? 'cut' : n % 19 === 5 ? 'trying' : 'on';
      const days = n < 5 ? n + 1 : 8 + (n * 350) / count;
      const round = Math.floor(n / names.length / all.length);
      return limb(`m${String(n)}`, kind, `${all[Math.floor(n / names.length) % all.length]!}${round === 0 ? '' : ` ${String(round + 1)}`}`, days, {
        state,
        ...(place === undefined ? {} : { project: place }),
        ...(kind === 'skill' || kind === 'schedule' ? { uses: { count: (n * 13) % 60, last: ago(days / 2) } } : {}),
      });
    }),
  };
  made.details = {};
}

export function found(project: string, session: string): FoundView {
  return {
    id: 'shots',
    name: '发布后自动截图，放进更新说明',
    why: '在项目副本中试过，得到 4 张截图',
    at: ago(0.2),
    project,
    from: [
      { title: '官方文档 · 页面截图', url: 'https://docs.example.com/screenshots' },
      { title: '博客 · 发布流程中的截图', url: 'https://blog.example.com/release-shots' },
    ],
    proof: { how: 'redone', at: ago(0.2), came: 'better', tasks: [{ words: '发布 2.4.0', session, turn: 1, without: [run(12, 'none')], with: [run(5, 'none')], came: 'better' }] },
    session,
  };
}

export function learns(project: string, session: string): void {
  made.learning = {
    on: true,
    web: false,
    cap: 1_000_000,
    spent: 230_000,
    least: 60_000,
    watch: [
      { id: 'w1', words: '发布后手动截取 4 个页面', why: 'repeated', times: 4, sessions: ['a', 'b', 'c', 'd'], project },
      { id: 'w2', words: '`npm run build` 首次失败', why: 'failed', times: 6, sessions: ['a', 'b'], project },
      { id: 'w3', words: '迁移又漏了，改支付要一起改', why: 'corrected', times: 2, sessions: ['a', 'b'], project },
    ],
    runs: [
      { at: ago(0.3), session, tokens: 140_000, made: [{ id: 'tests', name: '运行测试' }], dropped: 0, ended: 'finished' },
      { at: ago(2.3), session, tokens: 90_000, made: [], dropped: 1, ended: 'finished' },
      { at: ago(3.3), session, tokens: 1_000_000, made: [{ id: 'check', name: '发布前检查' }, { id: 'pay', name: '改支付代码时，同时检查数据库迁移' }], dropped: 0, ended: 'budget' },
    ],
  };
}

type Asked = Parameters<typeof actions.ask>[0];
const refused = (kind: string): object => ({ id: 0, ok: false, error: `there is no request ${kind}` });

function answer(request: Asked): object | undefined {
  const { tree, learning } = made;
  switch (request.kind) {
    case 'tree':
      return tree === undefined ? refused(request.kind) : { tree };
    case 'limb':
      return { limb: { id: request.limb, from: [], ...made.details[request.limb] } };
    case 'limb-cut':
    case 'limb-back': {
      const cut = request.kind === 'limb-cut';
      const { cut: _, ...rest } = made.details[request.limb] ?? {};
      made.details[request.limb] = cut ? { ...rest, cut: { by: 'person', at: ago(0) } } : rest;
      made.tree = { ...tree!, limbs: tree!.limbs.map((one) => (one.id === request.limb ? { ...one, state: cut ? 'cut' : 'on', changed: ago(0) } : one)) };
      return { tree: made.tree };
    }
    case 'found-answer': {
      const its = tree!.found.find((one) => one.id === request.found)!;
      made.tree = { ...tree!, found: tree!.found.filter((one) => one !== its), limbs: request.yes ? [limb(its.id, 'skill', its.name, 0, { state: 'trying', uses: { count: 0 }, ...(its.project === undefined ? {} : { project: its.project }) }), ...tree!.limbs] : tree!.limbs };
      return { tree: made.tree, ...(request.yes ? { became: its.id } : {}) };
    }
    case 'learning':
      return learning === undefined ? refused(request.kind) : { learning };
    case 'learning-set': {
      const { kind: _, ...change } = request;
      made.learning = { ...learning!, ...change };
      return { learning: made.learning };
    }
    case 'learn-now': {
      const { waits: _, ...rest } = learning!;
      made.learning = { ...rest, running: rest.runs[0]!.session };
      return { learning: made.learning };
    }
    case 'learn-stop': {
      const { running: _, ...rest } = learning!;
      made.learning = rest;
      return { learning: rest };
    }
    case 'watch-drop':
      made.learning = { ...learning!, watch: learning!.watch.filter((one) => one.id !== request.watch) };
      return { learning: made.learning };
    case 'limbs-of': {
      const last = made.last[request.session] ?? { turn: 0, used: [], made: [] };
      const of = (ids: readonly string[]): LimbView[] => ids.flatMap((id) => tree?.limbs.find((one) => one.id === id) ?? []);
      return { limbs: { turn: last.turn, used: of(last.used), made: of(last.made) } };
    }
    default:
      return undefined;
  }
}

/** From here on these are answered here; gives the way back. */
export function madeUp(): () => void {
  const ask = actions.ask;
  actions.ask = async (request) => {
    const its = answer(request);
    if (its === undefined) return ask(request);
    made.asked.push(request.kind);
    // As over the wire: later, and nothing of it is shared.
    await new Promise((done) => setTimeout(done, 20));
    return { id: 0, ok: true, ...structuredClone(its) } as never;
  };
  return () => void (actions.ask = ask);
}
