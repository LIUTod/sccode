// A project of its own for the edit area, beside the others' (what they count in theirs stays as it is): a file to
// change a value in, one in an older encoding with Windows line ends, a long one, one that is a single line.
import { spawnSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

export default function seed({ project }) {
  const own = join(project, '..', 'editing');
  const dir = join(own, 'edit');
  mkdirSync(dir, { recursive: true });
  writeFileSync(
    join(dir, 'server.ts'),
    ['/** 服务的默认设置。', ' *  超时以毫秒计。 */', 'export const server = {', "  host: '127.0.0.1',", '  port: 8080,', '  timeoutMs: 5000,', '  retries: 1,', '};', '', "export const greeting = '你好，世界';", '', 'export function address(): string {', '\t// 这一行用制表符缩进', '  return `http://${server.host}:${server.port}`;', '}', ''].join('\n'),
  );
  // 「品名,单价\r\n键盘,299\r\n鼠标,99\r\n」 in GB 18030.
  writeFileSync(join(dir, '价格.csv'), Buffer.from('c6b7c3fb2cb5a5bcdb0d0abcfcc5cc2c3239390d0acaf3b1ea2c39390d0a', 'hex'));
  writeFileSync(join(dir, 'long.ts'), Array.from({ length: 5000 }, (_, n) => (n % 50 === 0 ? `/** 第 ${n / 50 + 1} 节 */` : `export const value${n} = compute(${n}, "row ${n}"); // ${n % 7 === 0 ? '说明' : 'note'}`)).join('\n') + '\n');
  writeFileSync(join(dir, 'packed.js'), `var a=[${Array.from({ length: 6000 }, (_, n) => n).join(',')}];\n`);
  writeFileSync(join(dir, 'gone.txt'), 'one\ntwo\n');
  writeFileSync(join(own, 'README.md'), '# 示例\n');
  // What git ignores is not in a copy of the project.
  writeFileSync(join(own, '.gitignore'), 'node_modules/\n.env.local\n');
  writeFileSync(join(own, '.env.local'), 'KEY=1\n');
  mkdirSync(join(own, 'node_modules', 'left'), { recursive: true });
  writeFileSync(join(own, 'node_modules', 'left', 'index.js'), 'module.exports = 1;\n');
  const git = (...args) => spawnSync('git', ['-C', own, '-c', 'user.name=selftest', '-c', 'user.email=selftest@example.invalid', ...args], { stdio: 'ignore' });
  git('init', '-b', 'main');
  git('add', '-A');
  git('commit', '-m', 'start');
}
