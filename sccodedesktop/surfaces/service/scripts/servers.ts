/**
 * The fake model's part of one area, and the servers it finds (`selftest/servers.ts`): made up, over a program that stands
 * for ssh and connects to nothing (`session/madeupservers.ts`). `servers: {…}` said in a session makes them stand otherwise.
 */

import { execFileSync } from 'node:child_process';
import { chmodSync, mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

import type { HostSetup } from '@sccode/session';
import { madeUpSsh, type MadeUpServer } from '@sccode/session/madeupservers';

import type { Script } from './kit.ts';

const unit = (name: string, is: 'running' | 'failed', restarts = 0): string => `Id=${name}.service\nActiveState=${is === 'running' ? 'active' : 'failed'}\nSubState=${is}\nNRestarts=${String(restarts)}\nActiveEnterTimestampMonotonic=1000000`;
const SHOP: MadeUpServer = {
  system: 'Ubuntu 24.04', at: '203.0.113.12', own: '10.0.4.12', cpu: 0.42, memory: 0.61, disk: 0.58,
  services: ['nginx', 'postgresql', 'shop-worker'].map((name) => unit(name, 'running', name === 'shop-worker' ? 3 : 0)).join('\n\n'),
  programs: { 'shop-worker': 9.8e9, postgres: 1.4e9, nginx: 6e7 },
  runs: {
    'systemctl status shop-worker --no-pager': '● shop-worker.service - Shop order worker\n     Active: active (running) since Wed 14:02:11; 3min ago\n   Main PID: 88213 (node)\n     Memory: 9.8G (peak: 9.9G)\n',
    'journalctl -u shop-worker -n 200 --no-pager': '14:02:11 systemd[1]: shop-worker.service: Scheduled restart job, restart counter is at 3.\n14:02:12 node[88213]: export: loading 48,210 rows\n14:04:40 node[88213]: queue: 1,284 waiting\n',
    'free -m': '               total        used        free\nMem:           15993       14874         402\n',
  },
};
const PLAIN: MadeUpServer = { system: 'Debian 12', services: ['nginx', 'cron'].map((name) => unit(name, 'running')).join('\n\n') };
/** One that is added from a session (`selftest/attached.ts`). */
const KNOWN: MadeUpServer = { ...PLAIN, at: '198.51.100.36', own: '10.0.4.36', cpu: 0.09, memory: 0.38, disk: 0.41, runs: { 'df -h': 'Filesystem      Size  Used Avail Use% Mounted on\n/dev/vda1       200G   82G  118G  41% /\n' } };
const PASSWORD = 'open sesame';
const NEW: MadeUpServer = { ...KNOWN, password: PASSWORD, unknown: true };
const TIMED_OUT = 'ssh: connect to host web-2.shop.test port 22: Operation timed out';
const WORLD: Readonly<Record<string, MadeUpServer>> = {
  'web-1.shop.test': SHOP,
  'db.shop.test': { ...PLAIN, at: '203.0.113.20', own: '10.0.4.20', cpu: 0.18, memory: 0.74, disk: 0.41, password: 'open sesame', runs: { 'df -h': 'Filesystem      Size  Used Avail Use% Mounted on\n/dev/vda1       200G   82G  118G  41% /\n' } },
  'web-2.shop.test': { ...PLAIN, down: TIMED_OUT },
  'staging.shop.test': { ...PLAIN, at: '198.51.100.8', own: '198.51.100.8', cpu: 0.06, memory: 0.31, disk: 0.22, unknown: true },
  'win.shop.test': { system: 'Windows Server 2022', windows: true, at: '203.0.113.50', own: '10.0.4.50', cpu: 0.24, memory: 0.56, disk: 0.63, services: ['W3SVC', 'MSSQLSERVER'].map((name) => unit(name, 'running')).join('\n\n') },
  'bsd.shop.test': { system: 'FreeBSD 14.2', unread: '', at: '203.0.113.51', own: '10.0.4.51' },
  '198.51.100.36': NEW,
  '198.51.100.37': { ...PLAIN, down: 'ssh: connect to host 198.51.100.37 port 22: Connection refused' },
  'nas.shop.test': { ...PLAIN, at: '192.168.1.20', own: '192.168.1.20', cpu: 0.05, memory: 0.22, disk: 0.71 },
  ...Object.fromEntries(Array.from({ length: 6 }, (_, n) => [`job-${String(n + 1)}.shop.test`, { ...PLAIN, at: `203.0.113.${String(31 + n)}`, own: `10.0.4.${String(31 + n)}`, cpu: 0.1 + n * 0.12, memory: 0.3 + n * 0.07, disk: 0.2 + n * 0.05 }])),
};
/** The account's own folder on the server that projects lie on (`selftest/there.ts`): a repository in it, a plain folder, and a site. */
const FILES: Readonly<Record<string, string>> = {
  'shop/package.json': '{\n  "name": "shop",\n  "type": "module",\n  "scripts": { "test": "node --test" }\n}\n',
  'shop/README.md': '# shop\n\nOrders of the shop.\n',
  'shop/src/orders.js': 'export const PAGE = 50;\n\nexport function page(orders, n) {\n  return orders.slice(n * PAGE, n * PAGE + PAGE);\n}\n',
  'shop/src/total.js': 'export const total = (lines) => lines.reduce((sum, { price, count }) => sum + price * count, 0);\n',
  'shop/test/total.test.js': "import { total } from '../src/total.js';\n",
  'blog/index.html': '<h1>Blog</h1>\n',
  'backup/2026-12-30.sql': '',
};
/** What the site serves there, at a port of that server. */
const ORDERS = `<!doctype html><meta charset="utf-8"><title>订单</title><style>body{font:15px/1.6 system-ui;margin:40px;color:#1d2126;background:#fff}table{border-collapse:collapse;margin-top:16px}td,th{padding:8px 24px 8px 0;text-align:left;border-bottom:1px solid #e3e6ea;font-weight:400}th{color:#69707a}</style><h1>订单</h1><table><tr><th>编号<th>客户<th>金额<tr><td>1042<td>林一<td>128.00<tr><td>1041<td>周南<td>64.50<tr><td>1040<td>何青<td>310.00</table>`;
let account: string | undefined;
const oldIn = (root: string): string => `${root}-git`;
function accountThere(): string {
  const root = (account = realpathSync.native(mkdtempSync(join(tmpdir(), 'web-3-'))));
  for (const [path, content] of Object.entries(FILES)) {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), content);
  }
  const git = (...args: string[]): void => void execFileSync('git', ['-c', 'user.name=deploy', '-c', 'user.email=deploy@shop.test', '-c', 'commit.gpgsign=false', ...args], { cwd: join(root, 'shop'), stdio: 'ignore' });
  git('init', '-q', '-b', 'main');
  git('add', '-A');
  git('commit', '-qm', 'Start');
  // Where the team's repository is, for that server: beside it. And who commits there.
  git('config', 'user.name', 'deploy');
  git('config', 'user.email', 'deploy@shop.test');
  git('config', 'commit.gpgsign', 'false');
  git('clone', '-q', '--bare', '.', join(root, 'team', 'shop.git'));
  git('remote', 'add', 'origin', join(root, 'team', 'shop.git'));
  git('fetch', '-q', 'origin');
  git('branch', '-q', '--set-upstream-to=origin/main');
  // Its git is an old one by the account's own settings, until it is brought up to date.
  const own = execFileSync('/bin/sh', ['-c', 'command -v git'], { encoding: 'utf8' }).trim();
  mkdirSync(oldIn(root));
  writeFileSync(join(oldIn(root), 'git'), `#!/bin/sh\nif [ -e "$0.old" ]; then for one; do [ "$one" = version ] && echo 'git version 1.8.3.1' && exit; done; fi\nexec '${own}' "$@"\n`);
  writeFileSync(join(oldIn(root), 'git.old'), '');
  writeFileSync(join(root, '.profile'), `PATH='${oldIn(root)}':"$PATH"\n`);
  chmodSync(join(oldIn(root), 'git'), 0o755);
  return root;
}
let made: ReturnType<typeof madeUpSsh> | undefined;
/** What the host is given in place of the system's ssh and of the person's own settings for it. */
export function madeUpServers(): NonNullable<HostSetup['servers']> {
  made ??= madeUpSsh({ ...WORLD, ...(process.platform === 'win32' ? {} : { 'web-3.shop.test': { ...PLAIN, at: '203.0.113.33', own: '10.0.4.33', cpu: 0.12, memory: 0.35, disk: 0.44, real: accountThere(), ports: { '3000': { page: ORDERS } } } }) }, 'Host staging\n  HostName staging.shop.test\n  User deploy\n\nHost nas\n  HostName nas.shop.test\n  User ops\n  Port 2222\n');
  return { ssh: made.ssh, person: made.home, paces: { near: 700, far: 2000, again: [1500], lasts: { cpu: 1500, memory: 1500, disk: 0 } } };
}

const there = (server: string, command: string): { readonly tool: string; readonly args: unknown } => ({ tool: 'shell', args: { command: `ssh ${server} '${command}'` } });
const adds = (at: string): { readonly tool: string; readonly args: unknown } => ({ tool: 'shell', args: { command: `sccode call server.add '${JSON.stringify({ at })}'` } });
const LOOKS = ['free -m', 'systemctl status shop-worker --no-pager', 'journalctl -u shop-worker -n 200 --no-pager'] as const;
const MENDS = there('web-1', 'sudo systemctl restart shop-worker');

/** What it is asked, the steps it takes, one at a time, and what it says before a step or at the end. */
const ASKED: readonly { readonly starts: string; readonly steps: readonly { readonly calls: ReturnType<typeof there>[]; readonly says?: string }[]; readonly ends: string }[] = [
  {
    starts: '服务器 web-1（',
    steps: [...LOOKS.map((command) => ({ calls: [there('web-1', command)] })), { calls: [MENDS], says: 'shop-worker 的订单导出任务没有释放内存，14:02 起从 1.2 GB 升到 9.8 GB。重启后内存会释放，队列中的任务会继续处理。' }],
    ends: '已重启 shop-worker。内存从 93% 降到 41%，队列继续处理。',
  },
  { starts: '@web-1 ', steps: [{ calls: [there('web-1', LOOKS[1])], says: '先看 web-1 上的服务状态、日志和内存。' }, { calls: [there('web-1', LOOKS[2])] }, { calls: [there('web-1', LOOKS[0])] }], ends: 'shop-worker 在 14:02 重启后一次读入 48,210 行订单，占用 9.8 GB 内存，队列有 1,284 条在等待。' },
  { starts: '帮我登录 root@198.51.100.36，看看磁盘', steps: [{ calls: [adds('root@198.51.100.36')], says: '先添加这台服务器，再查看磁盘。' }, { calls: [there('198.51.100.36', 'df -h')] }], ends: '磁盘共 200 GB，已用 82 GB（41%），剩余 118 GB。' },
  { starts: '帮我登录 root@198.51.100.36', steps: [{ calls: [adds('root@198.51.100.36')] }], ends: '没有登录，这台服务器未添加。' },
  { starts: '帮我登录 root@198.51.100.37', steps: [{ calls: [adds('root@198.51.100.37')] }], ends: '198.51.100.37 拒绝连接：SSH 服务可能没有运行，或端口不是 22。' },
  { starts: '看看数据库服务器的磁盘', steps: [{ calls: [there('db', 'df -h')] }], ends: 'db 的磁盘占用 41%。' },
];

export const script: Script = (request, kit) => {
  const said = /^servers: (\{[\s\S]*\})$/.exec(kit.last)?.[1];
  if (said !== undefined) {
    const now = JSON.parse(said) as Readonly<Record<string, MadeUpServer>>;
    // Its files stay where they are; its git is brought up to date.
    if (now['web-3.shop.test']?.system !== undefined && account !== undefined) rmSync(join(oldIn(account), 'git.old'), { force: true });
    made?.set({ ...now, ...(now['web-3.shop.test'] === undefined || account === undefined ? {} : { 'web-3.shop.test': { ...now['web-3.shop.test'], real: account } }) });
    return kit.say('好。');
  }
  const asked = ASKED.find(({ starts }) => kit.last.startsWith(starts));
  if (asked === undefined) return undefined;
  const next = asked.steps[kit.step];
  return kit.wait(1100).then(() => {
    if (kit.signal.aborted) return { said: [], calls: [], cost: kit.cost(0), finish: 'stopped' as const };
    // Commands go through the connection that is signed in. Where the walk's own folder has too long a path for its socket, they would be asked again.
    if (asked.starts.startsWith('帮我登录')) made?.set({ '198.51.100.36': kit.step > 0 ? KNOWN : asked.starts.endsWith('看看磁盘') ? NEW : { ...KNOWN, password: PASSWORD } });
    if (next !== undefined) return kit.call(next.calls, next.says);
    // Restarted, it uses less again.
    if (asked.starts === '服务器 web-1（') made?.set({ 'web-1.shop.test': { ...SHOP, memory: 0.41 } });
    return kit.say(asked.ends);
  });
};
