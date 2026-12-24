// For the terminals' walk: a full-screen program to be used by the agent and the person, a page of colours, and a program that says which keys reach it.
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const REVIEW = `// A small full-screen program: three findings, and a menu moved with the arrows, chosen with Enter, left with q.
const { stdin, stdout } = process;
const items = ['应用补丁', '只看差异', '稍后'];
let at = 0;
const line = () => '─'.repeat(Math.max(10, stdout.columns - 2));
const draw = () => stdout.write('\\x1b[H\\x1b[2J' + [
  ' \\x1b[1mreview-bot\\x1b[0m \\x1b[90m· 4 files · src/auth\\x1b[0m',
  '\\x1b[90m ' + line() + '\\x1b[0m',
  '',
  ' \\x1b[32m✓\\x1b[0m 读取 session.ts、timeout.ts',
  '',
  ' 发现 3 个问题：',
  '   \\x1b[31m高\\x1b[0m  session.ts:42  未清除缓存的令牌',
  '   \\x1b[33m中\\x1b[0m  session.ts:57  重试没有上限',
  '   \\x1b[90m低\\x1b[0m  timeout.ts:12  超时写死',
  '',
  ...items.map((item, n) => (n === at ? ' \\x1b[36m❯\\x1b[0m \\x1b[7m ' + item + ' \\x1b[0m' : '    ' + item)),
].join('\\r\\n') + '\\x1b[' + stdout.rows + ';1H \\x1b[90m↑↓ 选择 · Enter 确认 · q 退出\\x1b[0m');
stdin.setRawMode(true);
stdout.write('\\x1b[?1049h\\x1b[?25l');
stdout.on('resize', draw);
draw();
stdin.on('data', (data) => {
  const key = data.toString();
  if (key === '\\x1b[B' || key === 'j') at = Math.min(items.length - 1, at + 1);
  else if (key === '\\x1b[A' || key === 'k') at = Math.max(0, at - 1);
  else if (key === '\\r' || key === 'q') {
    stdout.write('\\x1b[?1049l\\x1b[?25h');
    console.log(key === 'q' ? '已退出' : '已选择：' + items[at]);
    process.exit(0);
  }
  draw();
});
`;

const COLOURS = `const paint = (from) => Array.from({ length: 8 }, (_, n) => '\\x1b[' + String(from + n) + 'm 色彩 Aa \\x1b[0m').join('');
console.log(paint(30));
console.log(paint(90));
console.log(paint(40));
console.log('┌────────┬────────┐  中文与 English 对齐  ｜');
console.log('│ 表格   │ 12,480 │  あいう 한국어 🙂 ✓ ❯ │');
console.log('└────────┴────────┘  \\x1b[1m粗\\x1b[0m \\x1b[3m斜\\x1b[0m \\x1b[4m线\\x1b[0m \\x1b[2m淡\\x1b[0m \\x1b[7m反\\x1b[0m https://docs.example.com/a');
`;

const KEYS = `// A program in front that says which keys reach it: Escape as a key of its own, then Ctrl+C as the interrupt it is for most programs, which ends it.
const { stdin } = process;
stdin.setRawMode(true);
stdin.on('data', (data) => {
  if (data.toString() !== '\\x1b') return;
  stdin.setRawMode(false);
  console.log('escape came');
});
process.on('SIGINT', () => {
  console.log('interrupt came');
  process.exit(0);
});
console.log('waiting for keys');
`;

export default async ({ project }) => {
  mkdirSync(join(project, 'tools'), { recursive: true });
  writeFileSync(join(project, 'tools', 'review.mjs'), REVIEW);
  writeFileSync(join(project, 'tools', 'colours.mjs'), COLOURS);
  writeFileSync(join(project, 'tools', 'keys.mjs'), KEYS);
};
