// A small project for the changes area: files to change, a long one, one with Chinese in its name, one binary, some ignored.
import { spawnSync } from 'node:child_process';
import { appendFileSync, chmodSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { crc32, deflateSync } from 'node:zlib';

/** A PNG of `width` × `height`, each point's colour given by `at`. */
function png(width, height, at) {
  const rows = Buffer.alloc((width * 3 + 1) * height);
  for (let y = 0; y < height; y += 1) for (let x = 0; x < width; x += 1) rows.set(at(x, y), y * (width * 3 + 1) + 1 + x * 3);
  const chunk = (name, data) => {
    const body = Buffer.concat([Buffer.from(name), data]);
    const [size, sum] = [Buffer.alloc(4), Buffer.alloc(4)];
    size.writeUInt32BE(data.length);
    sum.writeUInt32BE(crc32(body));
    return Buffer.concat([size, body, sum]);
  };
  const head = Buffer.alloc(13);
  head.writeUInt32BE(width, 0);
  head.writeUInt32BE(height, 4);
  head.set([8, 2, 0, 0, 0], 8);
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', head), chunk('IDAT', deflateSync(rows)), chunk('IEND', Buffer.alloc(0))]);
}

export default function seed({ project }) {
  const put = (path, text) => {
    mkdirSync(dirname(join(project, path)), { recursive: true });
    writeFileSync(join(project, path), text);
  };
  put('.gitignore', 'node_modules/\ndist/\n*.local\n');
  put('package.json', `${JSON.stringify({ name: 'example', version: '0.1.0', scripts: { test: 'node --test' } }, null, 2)}\n`);
  put('src/config.ts', 'export const config = {\n  baseUrl: process.env.API_URL ?? "",\n  retries: 1,\n};\n');
  put('src/auth/refresh.ts', 'import { client } from "../http/client";\n\nexport const refresh = (token: string): Promise<string> => client.post("/api/refresh", { token });\n');
  put(
    'src/auth/session.ts',
    [
      "import { refresh } from './refresh';",
      "import { Unauthorized } from './errors';",
      "import { log } from '../log';",
      '',
      'export interface Session {',
      '  readonly user: string;',
      '  token: string;',
      '  expires: number;',
      '}',
      '',
      '/** 到期前五分钟视为即将过期。 */',
      'const SOON = 5 * 60 * 1000;',
      '',
      'export const expired = (session: Session): boolean => session.expires < Date.now() + SOON;',
      '',
      'export async function renew(token: string): Promise<string> {',
      "  log.debug('renew', token.slice(0, 6));",
      '  const fresh = await refresh(token);',
      '  if (!fresh) throw new Unauthorized();',
      '  return fresh;',
      '}',
      '',
      'export async function current(session: Session): Promise<Session> {',
      '  if (!expired(session)) return session;',
      '  return { ...session, token: await renew(session.token) };',
      '}',
      '',
    ].join('\n'),
  );
  put('src/auth/errors.ts', 'export class Unauthorized extends Error {\n  readonly status = 401;\n}\n');
  put('src/auth/legacy-retry.ts', Array.from({ length: 9 }, (_, i) => `export const attempt${i + 1} = ${i + 1};`).join('\n') + '\n');
  put('src/http/client.ts', 'export const client = {\n  post: async (path: string, body: unknown): Promise<string> => (await fetch(path, { method: "POST", body: JSON.stringify(body) })).text(),\n};\n');
  put('src/log.ts', 'export const log = { debug: (...words: unknown[]): void => void words };\n');
  put('test/auth/refresh.test.ts', "import { describe, expect, it } from '../harness';\nimport { renew } from '../../src/auth/session';\n\ndescribe('renew', () => {\n  it('returns the fresh token', async () => {\n    expect(await renew('old')).toBe('new');\n  });\n});\n");
  put('docs/超时设置 说明.md', '# 超时设置\n\n刷新请求默认不设超时。\n');
  put('docs/long.txt', Array.from({ length: 6000 }, (_, i) => `row ${i + 1}: ${'the quick brown fox '.repeat((i % 7) + 1).trim()}`).join('\n') + '\n');
  put('assets/data.bin', Buffer.from(Array.from({ length: 4096 }, (_, i) => (i * 37) % 256)));
  put('assets/logo.png', png(320, 240, (x, y) => ((x - 160) ** 2 + (y - 120) ** 2 < 70 ** 2 ? [120, 160, 255] : [28, 31, 40])));
  put('assets/chart.png', png(480, 270, (x, y) => (x % 80 > 24 && 250 - y > 0 && 250 - y < 60 + ((x / 80) | 0) * 28 ? [160, 170, 190] : [36, 39, 48])));
  put('notes.local', 'only on this computer\n');
  put('node_modules/left/index.js', 'module.exports = 1;\n');
  const git = (...args) => spawnSync('git', ['-C', project, '-c', 'user.name=selftest', '-c', 'user.email=selftest@example.invalid', ...args], { stdio: 'ignore' });
  git('add', '-A');
  git('commit', '-m', 'the example project');
  // A remote with an address at a code host, which is a bare repository beside the project: nothing leaves this computer.
  const remote = join(project, '..', 'remote.git');
  spawnSync('git', ['init', '--bare', '-b', 'main', remote], { stdio: 'ignore' });
  // At a kind of host nobody has a tool for, and at one the stand-in tool is signed in to (`surfaces/service/scripts/requests.ts`).
  appendFileSync(join(project, '..', 'gitconfig'), `[url "${remote.replaceAll('\\', '/')}"]\n\tinsteadOf = https://code.example.com/team/example.git\n\tinsteadOf = https://github.example.com/team/example.git\n`);
  const settings = { ...process.env, GIT_CONFIG_GLOBAL: join(project, '..', 'gitconfig'), GIT_CONFIG_NOSYSTEM: '1' };
  for (const args of [['remote', 'add', 'origin', 'https://code.example.com/team/example.git'], ['push', '-u', 'origin', 'main'], ['branch', 'docs/超时说明']]) spawnSync('git', ['-C', project, ...args], { stdio: 'ignore', env: settings });
  // A hook of the person's that wants to know why.
  writeFileSync(join(project, '.git', 'hooks', 'commit-msg'), '#!/bin/sh\nif [ "$(wc -l < "$1")" -lt 2 ]; then\n  echo "commit-msg: 说明只有一行"\n  echo "commit-msg: 请在正文中写明原因"\n  exit 1\nfi\n');
  chmodSync(join(project, '.git', 'hooks', 'commit-msg'), 0o755);
  shared(join(project, '..'));
}

/** A project others work on too: they pushed since it was cloned, on one branch beside commits made here. */
function shared(root) {
  const env = { ...process.env, GIT_CONFIG_GLOBAL: join(root, 'gitconfig'), GIT_CONFIG_NOSYSTEM: '1' };
  const [project, theirs, remote] = [join(root, 'pulling'), join(root, 'pulling-theirs'), join(root, 'pulling.git')];
  const git = (cwd, who, ...args) => spawnSync('git', ['-C', cwd, '-c', `user.name=${who}`, '-c', 'user.email=selftest@example.invalid', ...args], { stdio: 'ignore', env });
  const put = (cwd, path, content) => {
    mkdirSync(join(cwd, path, '..'), { recursive: true });
    writeFileSync(join(cwd, path), content);
  };
  const timeouts = (ms) => `export const timeouts = {\n  connect: 1000,\n  refresh: ${ms},\n};\n`;
  mkdirSync(theirs, { recursive: true });
  spawnSync('git', ['init', '--bare', '-b', 'main', remote], { stdio: 'ignore' });
  git(theirs, '林溪', 'init', '-b', 'main');
  put(theirs, 'README.md', '# 示例\n\n两个人一起做的项目。\n');
  put(theirs, 'src/timeouts.ts', timeouts(3000));
  git(theirs, '林溪', 'add', '-A');
  git(theirs, '林溪', 'commit', '-m', 'start');
  git(theirs, '林溪', 'branch', 'fix/超时');
  git(theirs, '林溪', 'remote', 'add', 'origin', remote);
  git(theirs, '林溪', 'push', '-u', 'origin', 'main', 'fix/超时');
  spawnSync('git', ['clone', remote, project], { stdio: 'ignore', env });
  git(project, '示例', 'switch', '-c', 'fix/超时', '--track', 'origin/fix/超时');
  put(project, 'src/timeouts.ts', timeouts(5000));
  git(project, '示例', 'commit', '-am', 'fix: 刷新令牌的超时改为 5 秒');
  git(project, '示例', 'switch', 'main');
  put(project, 'README.md', '# 示例\n\n两个人一起做的项目。\n\n运行：pnpm dev\n');
  for (const [path, content, subject] of [
    ['src/retry.ts', 'export const retries = 2;\n', 'feat: 失败后重试两次'],
    ['test/retry.test.ts', "import { retries } from '../src/retry';\n\nif (retries !== 2) throw new Error();\n", 'test: 重试次数'],
    ['docs/重试.md', '# 重试\n\n请求失败后重试两次，间隔加倍；仍然失败时返回最后一次的错误。\n', 'docs: 写明重试的次数、间隔，以及仍然失败时返回什么'],
  ]) {
    put(theirs, path, content);
    git(theirs, '林溪', 'add', '-A');
    git(theirs, '林溪', 'commit', '-m', subject);
  }
  git(theirs, '周舟', 'switch', 'fix/超时');
  put(theirs, 'src/timeouts.ts', timeouts(8000));
  put(theirs, 'README.md', '# 示例\n\n三个人一起做的项目。\n');
  git(theirs, '周舟', 'commit', '-am', 'fix: 刷新令牌的超时改为 8 秒');
  git(theirs, '林溪', 'push', 'origin', 'main', 'fix/超时');
}
