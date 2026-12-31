// For the folders area: a project and a second repository beside it, as a front end and a back end are.
import { spawnSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { areasAsked } from '../selftest-areas.mjs';

export default function seed({ project }) {
  const root = join(project, '..');
  const put = (folder, files) => {
    const at = join(root, 'beside', folder);
    mkdirSync(join(at, 'src'), { recursive: true });
    for (const [path, text] of Object.entries(files)) writeFileSync(join(at, path), text);
    const git = (...args) => spawnSync('git', ['-C', at, '-c', 'user.name=selftest', '-c', 'user.email=selftest@example.invalid', '-c', 'core.autocrlf=false', ...args], { stdio: 'ignore' });
    git('init', '-b', 'main');
    git('add', '-A');
    git('commit', '-m', 'start');
  };
  put('web', { 'README.md': '# web\n', 'src/orders.ts': "export const orders = () => fetch('/api/orders');\n" });
  put('api', { 'README.md': '# api\n', 'AGENTS.md': '接口改动同时更新 CHANGES.txt。\n', 'CHANGES.txt': 'start\n', 'src/orders.ts': 'export const orders = () => list();\n' });
  // What is chosen for the key of a server: a file, and no key.
  writeFileSync(join(root, 'beside', 'web.pem'), 'made up for the self-test\n', { mode: 0o600 });
  if (!areasAsked().includes('folders')) return;
  // Everything of a self-test is in the temporary folder, where a write is never asked about: here that is another one.
  const temp = join(root, 'temp');
  mkdirSync(temp, { recursive: true });
  return process.platform === 'win32' ? { TEMP: temp, TMP: temp } : { TMPDIR: temp };
}
