/** Files that hold keys: which they are, those under a folder, and the ones a command would print. */

import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterAll, describe, expect, it } from 'vitest';

import { real } from './places.ts';
import { holdsKeys, keysNamed, keysUnder } from './secrets.ts';

const root = real(mkdtempSync(join(tmpdir(), 'sccode-secrets-')));
const user = join(root, 'person');
const project = join(root, 'shop');
for (const folder of [join(project, 'api', 'src'), join(project, 'node_modules', 'x'), join(user, '.ssh')]) mkdirSync(folder, { recursive: true });
for (const file of ['.env', '.env.example', 'api/.env.local', 'api/src/env.ts', 'node_modules/x/.env', 'notes.txt', '.gitignore']) writeFileSync(join(project, file), 'KEY=1\n');
writeFileSync(join(user, '.ssh', 'id_ed25519'), 'x');
symlinkSync(join(project, '.env'), join(project, 'plain.txt'));
afterAll(() => rmSync(root, { recursive: true, force: true }));

describe('a file that holds keys', () => {
  it('is known by its name and its folder', () => {
    const yes = ['/p/.env', '/p/.env.local', '/p/.env.production', '/p/.ENV', '/u/.ssh/id_rsa', '/u/.ssh/id_ed25519', '/u/.ssh/work', '/p/deploy/id_ecdsa', '/u/.aws/credentials', '/u/.netrc', '/u/.git-credentials', '/u/.pgpass', '/u/.kube/config', '/u/.docker/config.json', '/u/.config/gh/hosts.yml', '/u/.config/gcloud/application_default_credentials.json', '/u/.gnupg/private-keys-v1.d/a.key', '/p/server.p12', '/p/private-key.pem', '/p/credentials.json', '/u/.pypirc'];
    const no = ['/p/.env.example', '/p/.env.sample', '/p/.env.template', '/p/env.ts', '/p/.envrc.md', '/u/.ssh/id_rsa.pub', '/u/.ssh/known_hosts', '/u/.ssh/config', '/u/.ssh', '/p/src/credentials.ts', '/p/config.json', '/p/cert.pem', '/p/environment', '/u/.aws/config', '/p/keys.md'];
    expect(yes.filter((path) => !holdsKeys(path))).toEqual([]);
    expect(no.filter((path) => holdsKeys(path))).toEqual([]);
  });

  it('is found under a folder, but not among installed packages; too many files, and it is not known', async () => {
    expect([...((await keysUnder(project)) ?? [])].sort()).toEqual([join(project, '.env'), join(project, 'api', '.env.local')]);
    expect(await keysUnder(join(project, 'api', 'src'))).toEqual([]);
    expect(await keysUnder(join(root, 'not-there'))).toEqual([]);
    expect(await keysUnder(project, 3)).toBeUndefined();
  });
});

describe('a command that would print one', () => {
  const named = (line: string) => keysNamed(line, { cwd: project, dialect: 'posix', user }).map(({ path }) => path);
  it('is told by the files it names', () => {
    const env = join(project, '.env');
    expect(named('cat .env')).toEqual([env]);
    expect(named('cat ./api/../.env | head -3')).toEqual([env]);
    expect(named('ls && grep KEY .env notes.txt')).toEqual([env]);
    expect(named("sed -n '1p' '.env'")).toEqual([env]);
    expect(named("awk -F= '{print $2}' .env")).toEqual([env]);
    expect(named('cd api && cat .env.local')).toEqual([join(project, 'api', '.env.local')]);
    expect(named('cat ~/.ssh/id_ed25519')).toEqual([join(user, '.ssh', 'id_ed25519')]);
    expect(named('x=$(cat .env)')).toEqual([env]);
    expect(named('wc -l < .env')).toEqual([env]);
    // Under another name it is the same file.
    expect(named('cat plain.txt')).toEqual([env]);
    expect(named('git show HEAD:api/.env.local')).toEqual([join(project, 'api', '.env.local')]);
  });

  it('and not by one that only mentions it, copies the example, or hands it to a program that needs it', () => {
    for (const line of ['ls -la .env', 'test -f .env', 'cp .env.example .env', 'cat .env.example', 'grep .env .gitignore', 'echo .env >> .gitignore', 'node --env-file=.env x.js', 'git check-ignore .env', 'cat .env.not-there', 'rm .env', 'touch .env', "git commit -m 'read .env'"]) expect([line, named(line)]).toEqual([line, []]);
  });

  it('says where in the line it stands', () => {
    const line = 'cat notes.txt .env';
    const [one] = keysNamed(line, { cwd: project, dialect: 'posix', user });
    expect(line.slice(one!.start, one!.end)).toBe('.env');
  });
});
