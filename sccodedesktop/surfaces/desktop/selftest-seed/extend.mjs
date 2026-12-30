// What the window of skills and outside services shows in the self-test: skills of the home, of a project and of the
// person's shared folders, some of them broken; services that work, fail, are off and ask for a sign-in; a second
// project with services of its own; and in `bring/` what is installed (`src/main/areas/extend.ts` gives it instead of
// a dialog). The services are small stand-ins on this computer, and the sign-in is one of them too.
import { chmodSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { crc32 } from 'node:zlib';

import { areasAsked } from '../selftest-areas.mjs';

const hands = join(dirname(fileURLToPath(import.meta.url)), '../../../hands');
/** The key kept for a service: the walk looks for it on the page, where it must never be. */
const SECRET = 'not-to-be-shown-4417';

const write = (path, text) => {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, text);
};
const skill = (folder, name, description, body, files = {}) => {
  write(join(folder, 'SKILL.md'), `---\nname: ${name}\ndescription: ${description}\n---\n${body}\n`);
  for (const [file, text] of Object.entries(files)) write(join(folder, file), text);
};

/** A zip archive with its files as they are, none compressed. */
function zip(files) {
  const parts = [];
  const list = [];
  let at = 0;
  for (const [name, text] of Object.entries(files)) {
    const path = Buffer.from(name);
    const data = Buffer.from(text);
    const said = Buffer.alloc(26);
    said.writeUInt16LE(20, 0);
    said.writeUInt16LE(0x0800, 2);
    said.writeUInt32LE(crc32(data), 10);
    said.writeUInt32LE(data.length, 14);
    said.writeUInt32LE(data.length, 18);
    said.writeUInt16LE(path.length, 22);
    const head = Buffer.concat([Buffer.from('PK\x03\x04', 'latin1'), said, path, data]);
    const entry = Buffer.alloc(14);
    entry.writeUInt32LE(at, 10);
    list.push(Buffer.concat([Buffer.from('PK\x01\x02\x14\x00', 'latin1'), said, entry, path]));
    parts.push(head);
    at += head.length;
  }
  const names = Buffer.concat(list);
  const end = Buffer.alloc(18);
  end.writeUInt16LE(list.length, 4);
  end.writeUInt16LE(list.length, 6);
  end.writeUInt32LE(names.length, 8);
  end.writeUInt32LE(at, 12);
  return Buffer.concat([...parts, names, Buffer.from('PK\x05\x06', 'latin1'), end]);
}

/**
 * A stand-in for what the servers known beforehand are started with, so that nothing is brought from the network: the
 * first time it takes long, then it fails, then no program is behind it, and from then on all is well. Beside it the
 * programs the fake model mends other servers with (`surfaces/service/scripts/extend.ts`), and a key one of them wants.
 * The shell the environment is read from finds them before any there may be on this computer; the walk looks that it is
 * this one.
 */
function standIn(root) {
  const bin = join(root, 'bin');
  const server = `"${process.execPath}" "${join(hands, 'mcp-server.mjs')}"`;
  write(join(bin, 'uvx'), [
    '#!/bin/sh',
    `count="${join(bin, 'count')}"`,
    'n=$(cat "$count" 2>/dev/null || echo 0); echo $((n + 1)) > "$count"',
    'export FAKE_TOOLS=blender',
    'case $n in',
    `0) FAKE_DELAY=60000 FAKE_LOUD="Updating https://projects.blender.org/lab/blender_mcp.git (2cea8d5)\nDownloading cpython-3.13.9-macos-aarch64 (21.4MiB)\nDownloading pydantic-core (1.9MiB)\n   Building blender-mcp" exec ${server} ;;`,
    `1) FAKE_BROKEN="error: Failed to fetch https://pypi.org/simple/mcp/\n  Caused by: Request failed after 3 retries\n  Caused by: operation timed out" exec ${server} ;;`,
    `2) FAKE_PROGRAM=closed exec ${server} ;;`,
    `*) exec ${server} ;;`,
    'esac',
    '',
  ].join('\n'));
  const others = ['board-server', 'mail-server', 'search-server', 'notes-server'];
  for (const name of others) write(join(bin, name), `#!/bin/sh\nFAKE_TOOLS=few exec ${server}\n`);
  // Started as a login shell, or to run one command: what is before the command is left out either way.
  write(join(bin, 'shell'), `#!/bin/sh\nwhile [ $# -gt 1 ] && [ "$1" != -c ]; do shift; done\nMAIL_API_KEY=kept-for-mail PATH="${bin}:$PATH" exec /bin/sh "$@"\n`);
  for (const name of ['uvx', 'shell', ...others]) chmodSync(join(bin, name), 0o755);
  return { SHELL: join(bin, 'shell') };
}

export default async function seed({ home, project, person }) {
  const areas = areasAsked();
  if (areas.length > 0 && !areas.includes('extend') && !areas.includes('looks')) return;
  const root = dirname(home);
  const command = process.execPath;
  const args = [join(hands, 'mcp-server.mjs')];

  // Shared by every agent the person has: one that works, one with no description.
  skill(join(person, '.agents/skills/dep-audit'), 'dep-audit', '列出过期和有已知漏洞的依赖', '\n1. 运行 audit.sh。\n2. 按严重程度排序。', { 'audit.sh': '#!/bin/sh\nnpm audit --json\n' });
  write(join(person, '.claude/skills/page-compare/SKILL.md'), '---\nname: page-compare\n---\n对比两次页面截图。\n');

  // The home's own, each with who added it: only when this area is run by itself, since another's seed makes the home's history.
  if (areas.length === 1) {
    const { madeUp } = await import('../../../session/madeup.ts');
    const at = (days) => new Date(Date.now() - days * 86_400_000);
    const life = madeUp(home, project, at(9));
    await life.history.keep('the home as it began');
    skill(join(home, 'skills/review-checklist'), 'review-checklist', '提交前按清单检查改动', '\n逐项检查：测试、类型、文案。');
    await life.history.keep('brought in from scream-code: 0 notes, 1 skills');
    life.to(at(4));
    skill(join(home, 'skills/db-migrate'), 'db-migrate', '生成数据库迁移文件并检查能否回滚', '\n1. 生成迁移。\n2. 回滚一次。', { 'check.py': 'print("ok")\n' });
    await life.history.keep('changes found before the person changed a skill');
    life.to(at(2));
    skill(join(home, 'skills/release-notes'), 'release-notes', '根据提交记录整理版本说明', '\n1. 读取上一个标签之后的提交。\n2. 按「新增、修复、其他」分组，每组按模块排序。\n3. 运行 collect.py 汇总改动的文件。', { 'collect.py': 'print("files")\n', 'group.sh': '#!/bin/sh\nsort\n' });
    await life.history.keep('changes found after turn 1 of session 20261221T090000Z-0001');
    life.close();
    for (const name of ['GIT_AUTHOR_DATE', 'GIT_COMMITTER_DATE']) delete process.env[name];
  }

  // Outside services of the person's: the sign-in is this program's own small server, gone when it ends.
  const { serve } = await import('../../../hands/oauth-server.ts');
  const { url } = await serve();
  const services = {
    tracker: { command, args, env: { FAKE_TOOLS: 'few', TRACKER_TOKEN: SECRET } },
    reports: { command, args },
    docs: { url },
    'files-sync': { command: 'files-sync', args: ['--stdio'] },
    wiki: { url: 'https://wiki.invalid/mcp', disabled: true },
  };
  mkdirSync(home, { recursive: true });
  writeFileSync(join(home, 'mcp.json'), JSON.stringify({ mcpServers: services }, null, 2), { mode: 0o600 });

  // A project with services of its own, not yet approved.
  const team = join(root, 'team-app');
  write(join(team, 'README.md'), '# 团队项目\n');
  write(join(team, '.mcp.json'), JSON.stringify({ mcpServers: { team: { command, args, env: { FAKE_TOOLS: 'few' } } } }, null, 2));
  skill(join(team, '.claude/skills/house-style'), 'house-style', '本项目的代码风格', '\n缩进两格。');

  // What is installed: a folder of three, one of them broken, and an archive of one.
  const bring = join(root, 'bring');
  skill(join(bring, 'checklists/api-review'), 'api-review', '检查接口改动是否兼容', '\n逐个比较请求和响应。', { 'compare.py': 'print("same")\n' });
  skill(join(bring, 'checklists/copy-check'), 'copy-check', '检查界面文案的用词', '\n对照用词表。', { 'words.md': '- 登录\n' });
  write(join(bring, 'checklists/draft/SKILL.md'), '还没写好\n');
  writeFileSync(join(bring, 'changelog-check.skill'), zip({
    'changelog-check/SKILL.md': '---\nname: changelog-check\ndescription: 检查变更说明是否覆盖本次的全部改动\n---\n\n1. 运行 collect.py。\n2. 对照变更说明。\n',
    'changelog-check/collect.py': 'print("changes")\n',
    'changelog-check/check.sh': '#!/bin/sh\nexit 0\n',
  }));
  return areas.length === 1 && process.platform !== 'win32' ? standIn(root) : undefined;
}
