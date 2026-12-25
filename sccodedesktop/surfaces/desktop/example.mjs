// A home with something in it, for the self-test and for looking at the app (preview.mjs): a fake model, a project with
// git and a picture, and what each area made up (selftest-seed/<area>.mjs). Never the person's own home.
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { deflateSync } from 'node:zlib';

const here = dirname(fileURLToPath(import.meta.url));

/** Its folders in `root`, and what the app is started with to use them. */
export function folders(root) {
  const [home, data, old, project, person] = ['home', 'userdata', 'oldhome', 'project', 'person'].map((name) => join(root, name));
  // Git goes by settings made here: no name, hook or signing key of whoever runs it.
  const env = { SCCODE_HOME: home, SCCODE_USER_DATA: data, SCREAM_CODE_HOME: old, SCCODE_PERSON: person, SCCODE_FAKE_MODEL: '1', GIT_CONFIG_GLOBAL: join(root, 'gitconfig'), GIT_CONFIG_NOSYSTEM: '1' };
  return { home, data, old, project, person, env };
}

/** Makes it; gives `folders`. `first`: as after installing it: no model, no session; the earlier app was used here, and the folder to work in is there. */
export async function example(root, { first = false } = {}) {
  const made = folders(root);
  const { home, data, old, project, person } = made;
  for (const folder of [home, data, old, project, person]) mkdirSync(folder, { recursive: true });
  writeFileSync(join(root, 'gitconfig'), '[user]\n\tname = selftest\n\temail = selftest@example.invalid\n');
  if (!first) writeFileSync(join(home, 'models.json'), JSON.stringify({ models: { main: { protocol: 'openai', model: 'large-2026', baseUrl: 'http://model.test/v1', key: 'example', window: 128000 } } }));
  writeFileSync(join(project, 'README.md'), '# Example\n');
  // A repository with one commit and one file not committed, for the title bar's git state.
  const git = (...args) => spawnSync('git', ['-C', project, '-c', 'user.name=selftest', '-c', 'user.email=selftest@example.invalid', ...args], { stdio: 'ignore' });
  git('init', '-b', 'main');
  git('add', 'README.md');
  git('commit', '-m', 'start');

  // What an area needs to be there before the window opens: selftest-seed/<area>.mjs, given the folders; what it gives
  // back is set in the app's environment.
  const seeds = join(here, 'selftest-seed');
  for (const name of existsSync(seeds) ? readdirSync(seeds).sort() : []) if (first ? ['settings.mjs', 'import.mjs'].includes(name) : name.endsWith('.mjs')) Object.assign(made.env, await (await import(pathToFileURL(join(seeds, name)).href)).default({ home, data, old, project, person, first }));
  // Each session's file is as old as the last fact in it: those that seem to have just gone quiet are looked back over first (`session/reviews.ts`).
  const sessions = join(home, 'sessions');
  for (const id of existsSync(sessions) ? readdirSync(sessions) : []) {
    const file = join(sessions, id, 'records.jsonl');
    const at = existsSync(file) ? new Date(/.*"at":"([^"]+)"/s.exec(readFileSync(file, 'utf8'))?.[1] ?? '') : undefined;
    if (at !== undefined && !Number.isNaN(at.getTime())) utimesSync(file, at, at);
  }
  // Just installed: only the catalogue that came with the program.
  if (first) rmSync(join(home, 'derived', 'model-catalog.json'), { force: true });

  // A picture to send: a small screen drawn in a PNG of our own.
  function png(width, height, paint) {
    const rows = Buffer.alloc((width * 3 + 1) * height);
    for (let y = 0; y < height; y += 1) for (let x = 0; x < width; x += 1) paint(x, y).forEach((v, i) => (rows[y * (width * 3 + 1) + 1 + x * 3 + i] = v));
    const table = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
    const crc = (bytes) => { let c = 0xffffffff; for (const b of bytes) c = table[(c ^ b) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
    const chunk = (type, body) => { const head = Buffer.alloc(4); head.writeUInt32BE(body.length); const kind = Buffer.from(type); const tail = Buffer.alloc(4); tail.writeUInt32BE(crc(Buffer.concat([kind, body]))); return Buffer.concat([head, kind, body, tail]); };
    const header = Buffer.alloc(13); header.writeUInt32BE(width, 0); header.writeUInt32BE(height, 4); header.set([8, 2, 0, 0, 0], 8);
    return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', header), chunk('IDAT', deflateSync(rows)), chunk('IEND', Buffer.alloc(0))]);
  }
  writeFileSync(join(project, 'screen.png'), png(480, 300, (x, y) => (y < 28 ? [60, 66, 80] : x > 160 && x < 320 && y > 70 && y < 240 ? (y > 190 && y < 214 ? [90, 120, 200] : [48, 52, 64]) : [28, 31, 40])));
  return made;
}
