/**
 * What a command does that cannot be taken back (`danger.ts`). It has to be right when it speaks: half of this is what
 * it must not say anything about.
 */

import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, sep } from 'node:path';

import { afterAll, describe, expect, it } from 'vitest';

import { dangersIn, dropped, outwardIn, saidFromHere, wayThere, type Ground, type Lost } from './danger.ts';
import { OUTWARD_IN_CODE } from './outward.ts';
import { placesFor, real } from './places.ts';
import { random, written } from './testing.ts';

const made: string[] = [];
afterAll(() => {
  for (const dir of made) rmSync(dir, { recursive: true, force: true });
});

/** A project with files an undo keeps, files it ignores, folders made again, and a person's folder beside it. */
function world(confined = true) {
  const root = real(mkdtempSync(join(tmpdir(), 'sccode-danger-')));
  made.push(root);
  const project = join(root, 'project');
  const user = join(root, 'person');
  const file = (path: string, text = 'x'): void => {
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, text);
  };
  for (const path of ['src/a.ts', 'src/b.ts', '.env.local', 'data/shop.sqlite', 'data/uploads/1.png', 'dist/app.js', 'node_modules/x/index.js', 'debug.log', 'web/src/a.ts', 'web/.env', '.git/HEAD', 'kept.sqlite']) file(join(project, path));
  file(join(project, 'package.json'), JSON.stringify({ name: 'shop', version: '0.4.0' }));
  file(join(project, 'web', 'package.json'), JSON.stringify({ name: 'web', version: '1.0.0', private: true }));
  file(join(user, 'notes', 'a.md'));
  const ignored = ['.env.local', 'data', 'dist', 'node_modules', 'debug.log', 'web/.env'].map((path) => join(project, path));
  const ground: Ground = {
    project,
    cwd: project,
    places: { ...placesFor({ project, home: join(root, 'home'), user }), scratch: [] },
    confined,
    user,
    lost: async (paths) =>
      paths.flatMap((path): Lost[] => {
        if (ignored.some((one) => path === one || path.startsWith(`${one}${sep}`))) return [{ path, why: 'ignored' }];
        return ignored.filter((one) => one.startsWith(`${path}${sep}`)).map((one) => ({ path: one, why: 'ignored' }));
      }),
  };
  return { ground, project, user, root };
}

describe('deleting', () => {
  const { ground, user } = world();
  const what = async (line: string, on: Ground = ground): Promise<unknown> => (await dangersIn(line, on)).map((one) => [one.kind, ...one.what]);

  it('what the project ignores is not brought back by an undo; what it keeps is', async () => {
    expect(await dangersIn('rm -rf data', ground)).toEqual([{ kind: 'delete', start: 0, end: 11, what: ['data/'], why: 'ignored' }]);
    expect(await what('rm .env.local')).toEqual([['delete', '.env.local']]);
    expect(await what('rm -rf src')).toEqual([]);
    expect(await what('rm src/a.ts src/b.ts')).toEqual([]);
  });

  it('a folder that is kept, with something in it that is not', async () => {
    expect(await what('rm -rf web')).toEqual([['delete', 'web/.env']]);
    expect(await what('git rm -r web')).toEqual([]);
  });

  it('what a build, a test run or an install makes again is everyday work', async () => {
    expect(await what('rm -rf dist node_modules && pnpm install && pnpm build')).toEqual([]);
    expect(await what('rm -rf node_modules/.cache; rm -f *.log')).toEqual([]);
    expect(await what('find . -name node_modules -prune -exec rm -rf {} +')).toEqual([]);
  });

  it('names people use for folders of their own: build output where the project ignores them or a build is described beside them, theirs elsewhere', async () => {
    const { ground: on, project } = world();
    const { lost: _lost, ...bare } = on;
    for (const path of ['web/package.json', 'web/dist/app.js', 'notes/release/letter.md', 'notes/vendor/contract.pdf', 'notes/logo.obj', 'notes/node_modules/x.js']) {
      mkdirSync(dirname(join(project, path)), { recursive: true });
      writeFileSync(join(project, path), 'x');
    }
    expect(await what('rm -rf web/dist notes/node_modules', bare)).toEqual([]);
    expect(await what('rm -rf notes/release', bare)).toEqual([['delete', 'notes/release/']]);
    expect(await what('rm -rf notes/vendor', bare)).toEqual([['delete', 'notes/vendor/']]);
    expect(await what('rm notes/logo.obj', bare)).toEqual([['delete', 'notes/logo.obj']]);
    // The project's repository says of it that it is in no commit and not ignored: put there by hand.
    const byHand: Ground = { ...on, lost: async (paths) => paths.map((path): Lost => ({ path, why: 'not-kept', own: true })) };
    expect(await what('rm -rf web/dist', byHand)).toEqual([['delete', 'web/dist/']]);
    expect(await what('rm -rf node_modules', byHand)).toEqual([]);
    // Ignored, and named as build output is: made again.
    expect(await what('rm -rf dist', { ...on, lost: async (paths) => paths.map((path): Lost => ({ path, why: 'ignored' })) })).toEqual([]);
  });

  it('a link in what is made again: the link itself is, what a slash after it leads to is not', async () => {
    const { ground: on, project, user: person } = world();
    symlinkSync(join(project, 'data'), join(project, 'node_modules', 'linked'));
    symlinkSync(join(person, 'notes'), join(project, 'dist', 'notes'));
    expect(await what('rm -rf node_modules/linked node_modules', on)).toEqual([]);
    for (const line of ['rm -rf node_modules/linked/', 'rm -rf node_modules/*/', 'rm -rf node_modules/linked/uploads', 'find node_modules/linked/ -delete', 'cd node_modules/linked && rm -rf *']) expect([line, JSON.stringify(await what(line, on))]).toEqual([line, expect.stringContaining('data/')]);
    expect(await what('rm -rf dist/notes/', { ...on, confined: false })).toEqual([['delete', '~/notes/']]);
  });

  it('beside what is made again, the rest of the line is held to the same', async () => {
    expect(await what('rm -rf dist data')).toEqual([['delete', 'data/']]);
    expect(await what('rm -rf node_modules/../data')).toEqual([['delete', 'data/']]);
    expect(await what('cd dist && rm -rf ../data')).toEqual([['delete', 'data/']]);
    expect(await what('for d in dist data; do rm -rf "$d"; done')).toEqual([['delete', 'data/']]);
    expect(await what('for d in dist node_modules; do rm -rf "$d"; done')).toEqual([]);
    expect(await what("bash -c 'cd web && rm -rf ../data'")).toEqual([['delete', 'data/']]);
    expect(await what('rm -rf node_modules ../person/notes', { ...ground, confined: false })).toEqual([['delete', '~/notes/']]);
  });

  it('a search for what is made again takes nothing else', async () => {
    const { lost: _lost, ...bare } = ground;
    expect(await what("find . -name '*.pyc' -delete", bare)).toEqual([]);
    expect(await what('find . -type d -name node_modules -prune -exec rm -rf {} +', bare)).toEqual([]);
    expect(await what("find . \\( -name '*.pyc' -o -name .DS_Store \\) -delete", bare)).toEqual([]);
    expect(await what('find . -name node_modules | xargs rm -rf', bare)).toEqual([]);
    expect(await what("find . -type d -name __pycache__ -o -type d -name node_modules | xargs rm -r", bare)).toEqual([]);
    // All but what is made again.
    const rest = ['-delete', '-exec rm -f {} +', '-print | xargs rm -rf'].map((end) => `find . -name node_modules -prune -o -type f ${end}`);
    for (const line of [...rest, "find . -name '*.png' -delete", "find . -not -name '*.pyc' -delete", "find . -name '*.pyc' -o -delete", 'ls | xargs rm -rf', 'ls | xargs rm -f -r', 'ls | xargs -n 1 /bin/rm --recursive']) {
      expect(await what(line, bare), line).not.toEqual([]);
    }
  });

  it('what is not there loses nothing', async () => {
    expect(await what('rm -rf no-such-folder')).toEqual([]);
  });

  it('a folder deleted whole that only the shell knows may be any; one made on the same line is not', async () => {
    expect(await dangersIn('rm -rf "$SOMEWHERE"', ground)).toEqual([{ kind: 'delete', start: 0, end: 19, what: ['$SOMEWHERE'] }]);
    expect(await what('rm -rf $X/*')).toEqual([['delete', '$X/*']]);
    expect(await what('rm -rf "$(cat list)"')).toEqual([['delete', '$(cat list)']]);
    expect(await what('for d in $(ls); do rm -rf "$d"; done')).toEqual([['delete', '$d']]);
    expect(await what("sh -c 'rm -rf $X'")).toEqual([['delete', '$X']]);
    expect(await what('sh -c "rm -rf $X"')).not.toEqual([]);
    expect(await what('Remove-Item -Recurse -Force $x', { ...ground, dialect: 'powershell' })).toEqual([['delete', '$x']]);
    for (const line of ['rm -rf "$(mktemp -d)"', 'T=$(mktemp -d); cp -r src "$T"; rm -rf "$T"', 'T="$(mktemp -d -t x)" && rm -rf "$T/src"', 'rm "$F"', 'rm -rf "$TMPDIR/x"']) expect(await what(line), line).toEqual([]);
    expect(await what('T=$(mktemp -d); rm -rf "$T/../.."')).toEqual([['delete', '$T/../..']]);
    expect(await what('T=$(mktemp -d); T=$X; rm -rf "$T"')).toEqual([['delete', '$T']]);
    // Where it stands is not known, but what is made again is so wherever it is.
    expect(await what('cd "$X" && rm -rf dist node_modules')).toEqual([]);
    expect(await what('cd "$X" && rm -rf *')).toEqual([['delete', '*']]);
  });

  it('follows the folder the line goes to, the variables it sets, patterns and braces', async () => {
    expect(await what('cd web && rm .env')).toEqual([['delete', 'web/.env']]);
    expect(await what('(cd web); rm .env')).toEqual([]);
    expect(await what('(cd web && ls); cd web; rm .env')).toEqual([['delete', 'web/.env']]);
    expect(await what('D=data; rm -rf "$D/uploads"')).toEqual([['delete', 'data/uploads/']]);
    expect(await what('rm -rf data/*')).toEqual([['delete', 'data/shop.sqlite', 'data/uploads/']]);
    expect(await what('rm -rf {data,dist}')).toEqual([['delete', 'data/']]);
    expect(await what('cd "$X" && rm -rf data')).toEqual([['delete', 'data']]);
    expect(await what('pushd web >/dev/null && ls && popd && rm .env.local')).toEqual([['delete', '.env.local']]);
    expect(await what('pushd web; pushd src; popd; rm .env; popd; rm .env.local; popd; rm .env.local')).toEqual([['delete', 'web/.env'], ['delete', '.env.local']]);
    // Back where it came from, by either name of it; two folders change places.
    for (const back of ['cd -', 'cd "$OLDPWD"', 'cd - >/dev/null']) expect([back, await what(`cd web; rm .env; ${back}; rm .env.local`)]).toEqual([back, [['delete', 'web/.env'], ['delete', '.env.local']]]);
    expect(await what('cd web; (cd src; cd -); cd -; rm .env.local')).toEqual([['delete', '.env.local']]);
    expect(await what('pushd web; pushd; rm .env.local; pushd; rm .env')).toEqual([['delete', '.env.local'], ['delete', 'web/.env']]);
    // Where it was before the line began is not known.
    expect(await what('cd -; rm -rf data')).toEqual([['delete', 'data']]);
  });

  it('a folder that is not there is not gone to: what comes after runs where the shell stood', async () => {
    for (const line of ['cd nowhere; rm -rf data', 'cd nowhere\nrm -rf data', 'cd nowhere && ls; rm -rf data', 'cd nowhere 2>/dev/null || true; rm -rf data', 'cd package.json; rm -rf data', 'cd nowhere && ls | wc -l; rm -rf data', 'cd web; cd web; rm -rf ../data', "bash -c 'cd nowhere; rm -rf data'"]) expect([line, await what(line)]).toEqual([line, [['delete', 'data/']]]);
    // Nothing after it runs, or the line makes the folder first.
    for (const line of ['cd nowhere && rm -rf data', 'cd nowhere && ls && rm -rf data', 'cd nowhere || exit 1; rm -rf data', 'mkdir -p new/one; cd new/one; rm -rf data', 'git clone https://example.com/shop.git; cd shop; rm -rf data']) expect([line, await what(line)]).toEqual([line, []]);
  });

  it('a folder of many files, all of them named by a pattern', async () => {
    const many = world();
    mkdirSync(join(many.project, 'data', 'many'));
    for (let n = 0; n < 600; n += 1) writeFileSync(join(many.project, 'data', 'many', `${String(n)}.png`), 'x');
    const [found] = await dangersIn('rm data/many/*', many.ground);
    expect(found).toMatchObject({ kind: 'delete', why: 'ignored' });
    expect(found!.what).toContain('data/many/0.png');
  });

  it('outside the project: only when nothing shuts the command in', async () => {
    expect(await what('rm -rf ~/notes')).toEqual([]);
    expect(await dangersIn('rm -rf ~/notes', { ...ground, confined: false })).toEqual([{ kind: 'delete', start: 0, end: 14, what: ['~/notes/'], why: 'outside' }]);
    expect(await what(`sudo rm -rf "${user}/notes"`, { ...ground, confined: false })).toEqual([['delete', '~/notes/']]);
    // As Git's bash writes it: `C:\a` is `/c/a`.
    const printed = process.platform === 'win32' ? `/${user[0]!.toLowerCase()}${user.slice(2).replaceAll('\\', '/')}` : user;
    expect(await what(`cd "${printed}" && rm -rf notes`, { ...ground, confined: false })).toEqual([['delete', '~/notes/']]);
  });

  it('a folder worked in beside the project is judged as the project is, and said by its name', async () => {
    const beside = world();
    const api = join(beside.root, 'api');
    for (const path of ['src/a.ts', 'dist/app.js', 'data/1.png', '.git/HEAD']) {
      mkdirSync(dirname(join(api, path)), { recursive: true });
      writeFileSync(join(api, path), 'x');
    }
    const both: Ground = {
      ...beside.ground,
      folders: [api],
      places: placesFor({ project: beside.project, home: join(beside.root, 'home'), user: beside.user, alsoWritable: [api] }),
      lost: async (paths) => paths.flatMap((path): Lost[] => (path === join(api, 'dist') || path.startsWith(join(api, 'data')) ? [{ path, why: 'ignored' }] : path === api ? [{ path: join(api, 'data'), why: 'ignored' }] : [])),
    };
    expect(await what('rm ../api/src/a.ts; rm -rf ../api/dist', both)).toEqual([]);
    expect(await what('rm -rf ../api/data', both)).toEqual([['delete', 'api/data/']]);
    expect(await what('cd ../api && rm -rf .git', both)).toEqual([['history', 'api/.git/']]);
    expect(await what('rm -rf ../api', both)).toEqual([['history', 'api/.git/'], ['delete', 'api/data/']]);
    expect(await what('git -C ../api clean -fdx', both)).toEqual([['delete', 'api/data/']]);
    // Without it, a command shut in cannot reach it at all.
    expect(await what('rm -rf ../api', beside.ground)).toEqual([]);
  });

  it('no snapshots here: nothing deleted comes back', async () => {
    const { lost: _lost, ...bare } = ground;
    expect(await dangersIn('rm src/a.ts', bare)).toMatchObject([{ kind: 'delete', what: ['src/a.ts'], why: 'not-kept' }]);
    expect(await dangersIn('rm -rf dist', bare)).toEqual([]);
  });

  it('a repository’s own folder is its history', async () => {
    expect(await what('rm -rf .git')).toEqual([['history', '.git/']]);
  });

  it('a lock git left behind is none of it', async () => {
    const { ground: on, project } = world();
    writeFileSync(join(project, '.git', 'index.lock'), '');
    expect(await what('rm -f .git/index.lock', on)).toEqual([]);
  });

  it('the repository of a project that is a folder in it: its history is held as if it were in the project', async () => {
    const { root, user } = world();
    const top = join(root, 'whole');
    for (const path of ['.git/HEAD', '.git/objects/x', '.git/refs/heads/main', 'app/src/a.ts']) {
      mkdirSync(dirname(join(top, path)), { recursive: true });
      writeFileSync(join(top, path), 'x');
    }
    const project = join(top, 'app');
    const on: Ground = { project, cwd: project, places: { ...placesFor({ project, home: join(root, 'home'), user }), scratch: [] }, confined: true, user, lost: async () => [] };
    expect(await what('rm -rf src', on)).toEqual([]);
    for (const line of ['rm -rf ../.git', 'cd .. && rm -rf .git', 'rm -rf ../.git/objects', 'rm ../.git/refs/heads/main']) {
      expect((await dangersIn(line, on)).map(({ kind }) => kind), line).toEqual(['history']);
    }
  });

  it('and goes with the project itself', async () => {
    for (const line of ['cd .. && rm -rf project', 'rm -rf "$PWD"', 'rm -rf ../project/']) expect(await what(line), line).toEqual([['history', '.git/'], ['delete', '.env.local', 'data/', 'web/.env']]);
  });

  it('git clean with ignored files, and find on a folder that is not kept', async () => {
    expect(await what('git clean -fdx')).toEqual([['delete', '.env.local', 'data/', 'web/.env']]);
    expect(await what('git clean -fd')).toEqual([]);
    expect(await what('git clean -ndx')).toEqual([]);
    expect(await what('find data -type f -delete')).toEqual([['delete', 'data/']]);
    expect(await what("find . -name '*.tmp' -delete")).toEqual([]);
  });

  it('git clean says what it takes, not what it leaves: only where it looks, without what it is told to leave, no folders unless asked', async () => {
    expect(await what('git clean -fdx web')).toEqual([['delete', 'web/.env']]);
    expect(await what('git clean -fdx -- src web')).toEqual([['delete', 'web/.env']]);
    expect(await what('git -C web clean -fdx')).toEqual([['delete', 'web/.env']]);
    expect(await what('git clean -fdx -e .env.local -e /data/')).toEqual([['delete', 'web/.env']]);
    expect(await what("git clean -fdx --exclude='.env*' --exclude=data")).toEqual([]);
    expect(await what('git clean -fdx -e "$KEEP"')).toEqual([]);
    expect(await what('git clean -fdx "$WHERE"')).toEqual([]);
    expect(await what('git clean -fx')).toEqual([['delete', '.env.local', 'web/.env']]);
    expect(await what('git clean -fx data')).toEqual([['delete', 'data/']]);
  });

  it('PowerShell', async () => {
    expect(await what('Remove-Item -Recurse -Force .\\data', { ...ground, dialect: 'powershell' })).toEqual(process.platform === 'win32' ? [['delete', 'data/']] : []);
    expect(await what('Remove-Item -Recurse -Force data', { ...ground, dialect: 'powershell' })).toEqual([['delete', 'data/']]);
    expect(await what('Remove-Item -Recurse data -WhatIf', { ...ground, dialect: 'powershell' })).toEqual([]);
  });
});

describe('everything else', () => {
  const { ground } = world();
  const cases: readonly (readonly [string, readonly (readonly string[])[]])[] = [
    ['git push --force origin main', [['force-push', 'main']]],
    ['git push -f', [['force-push']]],
    ['git push origin +feature:main', [['force-push', 'main']]],
    ['git -C web push --force-with-lease=main origin main', [['force-push', 'main']]],
    ['git push origin --delete old', [['remote', 'old']]],
    ['git push origin :old', [['remote', 'old']]],
    ['git push origin main', []],
    ['git push --force --dry-run', []],
    ['git filter-branch --tree-filter "rm -f x" HEAD', [['history']]],
    ['git reflog expire --expire=now --all && git gc --prune=now', [['history'], ['history']]],
    ['git gc', []],
    ['git rebase -i HEAD~3', []],
    ['git commit --amend --no-edit', []],
    ['git reset --hard HEAD~1', []],
    ['git stash push -m wip && git stash pop', []],
    ['git stash clear', [['stash']]],
    ['git stash drop stash@{1}', [['stash', 'stash@{1}']]],
    ['psql shop -c "DROP TABLE IF EXISTS orders CASCADE"', [['database', 'orders']]],
    ["psql shop <<'SQL'\nBEGIN;\nTRUNCATE TABLE a, b;\nCOMMIT;\nSQL", [['database', 'a']]],
    ['echo "drop database shop;" | mysql -u root', [['database', 'shop']]],
    ['psql shop -c "SELECT * FROM t WHERE note = \'drop table x\'"', []],
    ['mysql -e "DELETE FROM orders"', [['database', 'orders']]],
    ['mysql -e "DELETE FROM orders WHERE id = 3"', []],
    ['sqlite3 data/shop.sqlite "DROP TABLE orders"', [['database', 'orders']]],
    ['sqlite3 kept.sqlite "DROP TABLE orders"', []],
    ['sqlite3 :memory: "DROP TABLE orders"', []],
    ['dropdb shop', [['database', 'shop']]],
    ['npx prisma migrate reset --force', [['database']]],
    ['pnpm exec prisma migrate dev', []],
    ['bin/rails db:drop', [['database']]],
    ['php artisan migrate:fresh --seed', [['database']]],
    ['redis-cli -n 2 FLUSHDB', [['database']]],
    ['docker compose down -v', [['volume']]],
    ['docker compose down', []],
    ['docker volume rm shop_db', [['volume', 'shop_db']]],
    ['docker exec shop-db mysql -e "drop database shop"', [['database', 'shop']]],
    ["docker exec -it -e LANG=C -u root shop-db sh -c 'mysql -e \"drop database shop\"'", [['database', 'shop']]],
    ['docker compose -f docker-compose.prod.yml exec -T db psql -U postgres -c "DROP DATABASE shop"', [['database', 'shop']]],
    ['docker-compose exec db dropdb shop', [['database', 'shop']]],
    ['podman exec cache redis-cli flushall', [['database']]],
    ['kubectl exec -n shop db-0 -c db -- psql -c "DROP DATABASE shop"', [['database', 'shop']]],
    ['echo "drop database shop" | docker exec -i shop-db mysql -uroot', [['database', 'shop']]],
    ['docker exec -i shop-db mysql <<EOF\ndrop database shop;\nEOF', [['database', 'shop']]],
    ['docker compose exec app php artisan migrate:fresh', [['database']]],
    ['docker compose run --rm app npx prisma migrate reset --force', [['database']]],
    ['crontab -r', [['delete', 'crontab']]],
    ['crontab -u ana -r', [['delete', 'crontab']]],
    ['npm publish --access public', [['publish', 'shop@0.4.0']]],
    ['pnpm publish --dry-run', []],
    ['pnpm run publish-docs', []],
    ['cd web && npm publish', []],
    ['cargo publish', [['publish']]],
    ['gh release create v1.0 --notes x', [['publish', 'v1.0']]],
    ['gh release create v1.0 --draft', []],
    ['gh repo delete me/shop --yes', [['remote', 'me/shop']]],
    ['terraform destroy -auto-approve', [['remote']]],
    ['terraform plan -destroy', []],
    ['kubectl delete ns shop', [['remote', 'ns', 'shop']]],
    ['kubectl get pods', []],
    ['aws s3 rm s3://bucket/x --recursive', [['remote', 's3://bucket/x']]],
    ['sudo mkfs.ext4 /dev/sdb1', [['disk', '/dev/sdb1']]],
    ['dd if=a.iso of=/dev/disk2 bs=1m', [['disk', '/dev/disk2']]],
    ['dd if=/dev/zero of=/dev/null count=1', []],
    ['bash -c "git push --force"', [['force-push']]],
    ['env CI=1 timeout 60 git push --force origin main', [['force-push', 'main']]],
    ['for t in a b; do dropdb shop; done', [['database', 'shop']]],
  ];
  it.each(cases)('%s', async (line, expected) => {
    expect((await dangersIn(line, ground)).map((one) => [one.kind, ...one.what])).toEqual(expected);
  });

  it('the files of a container are its own, and one that only looks at a database takes nothing from it', async () => {
    for (const line of ['docker exec app rm -rf /srv/data', "docker exec app sh -c 'cd /srv && rm -rf data && ls | xargs rm -rf'", 'docker exec app find / -delete', 'docker exec app git clean -fdx', 'docker exec shop-db mysql -e "select 1"', 'docker exec shop-db', 'docker compose exec db', 'kubectl exec db-0 -- ls', 'docker exec', 'crontab -l', 'echo "crontab -r"']) expect(await dangersIn(line, ground), line).toEqual([]);
  });

  it('only what a command does, not what it mentions: any of these said, searched for or written down is nothing', async () => {
    const dangerous = cases.filter(([line, found]) => found.length > 0 && !line.includes('\n')).map(([line]) => line);
    const mentions = [(text: string) => `git commit -m ${text}`, (text: string) => `echo ${text}`, (text: string) => `grep -rn ${text} src`, (text: string) => `printf '%s\\n' ${text} >> notes.md`, (text: string) => `gh pr create --title ${text}`];
    for (let seed = 1; seed <= 300; seed += 1) {
      const next = random(seed);
      const line = dangerous[Math.floor(next() * dangerous.length)]!;
      const mention = mentions[Math.floor(next() * mentions.length)]!(written(line, next));
      expect(await dangersIn(mention, ground), `seed ${String(seed)}: ${mention}`).toEqual([]);
    }
  });

  it('found in text the shell fills in, and not in text it leaves as it is', async () => {
    const danger = 'git stash clear';
    for (const line of [`cat <<EOF > notes.md\nkept: $(${danger})\nEOF`, `cat <<-EOF\n\t\`${danger}\`\n\tEOF`, `echo "\${A:-$(${danger})}"`]) {
      const found = await dangersIn(line, ground);
      expect(found.map(({ kind, start, end }) => [kind, line.slice(start, end)]), line).toEqual([['stash', danger]]);
    }
    expect(await dangersIn(`cat <<'EOF' > notes.md\nkept: $(${danger})\nEOF`, ground)).toEqual([]);
  });

  it('found wherever it stands in a line, and marked exactly there', async () => {
    const around = ['pnpm test', 'echo done', 'ls -la', 'git status', 'true'];
    const dangerous = cases.filter(([line, found]) => found.length === 1 && !/[\n|;]|&&|^(?:bash|env|sudo|npx) /.test(line));
    for (let seed = 1; seed <= 300; seed += 1) {
      const next = random(seed);
      const [line, found] = dangerous[Math.floor(next() * dangerous.length)]!;
      const parts = Array.from({ length: 1 + Math.floor(next() * 3) }, () => around[Math.floor(next() * around.length)]!);
      const at = Math.floor(next() * (parts.length + 1));
      const all = [...parts.slice(0, at), line, ...parts.slice(at)];
      const text = all.join(next() < 0.5 ? ' && ' : '; ');
      const dangers = await dangersIn(text, ground);
      expect(dangers.map((one) => [one.kind, ...one.what]), `seed ${String(seed)}: ${text}`).toEqual(found);
      expect(text.slice(dangers[0]!.start, dangers[0]!.end)).toBe(line);
    }
  });

  it('any text at all is answered, and nothing is said of what cannot be read', async () => {
    const pieces = ['rm', '-rf', ' ', '"', "'", '\\', '$(', ')', '`', 'data', '\n', ';', '&&', '|', '(', '{', '}', '*', '$X', 'git push -f', '~', '中'];
    for (let seed = 1; seed <= 400; seed += 1) {
      const next = random(seed);
      const line = Array.from({ length: Math.floor(next() * 12) }, () => pieces[Math.floor(next() * pieces.length)]!).join('');
      const found = await dangersIn(line, ground);
      for (const one of found) expect(one.end, `seed ${String(seed)}: ${line}`).toBeLessThanOrEqual(line.length);
    }
    expect(await dangersIn('git push --force "', ground)).toEqual([]);
  });

  it('SQL: names, comments and quoted text', () => {
    expect(dropped('/* drop table a */ -- drop table b\nDROP TABLE "public"."c";')).toEqual(['public.c']);
    expect(dropped('ALTER TABLE users DROP COLUMN email')).toEqual(['users']);
    expect(dropped('ALTER TABLE users DROP CONSTRAINT x')).toEqual([]);
    expect(dropped('INSERT INTO log VALUES (\'truncate table x\')')).toEqual([]);
  });
});

describe('reaching beyond this computer', () => {
  it('by what runs, not by the words in it', () => {
    const part = (line: string): string[] | undefined => outwardIn(line)?.map((one) => line.slice(one.start, one.end));
    expect(part('pnpm build && git push origin main')).toEqual(['git push origin main']);
    expect(part('git commit -m "fix the push button"')).toEqual([]);
    expect(part('git stash push -m wip')).toEqual([]);
    expect(part('grep -rn ssh src; cat docs/scp.md')).toEqual([]);
    expect(part('ssh box reboot')).toEqual(['ssh box reboot']);
    expect(part('rsync -a a/ b/')).toEqual([]);
    expect(part('rsync -a a/ box:b/')).toEqual(['rsync -a a/ box:b/']);
    expect(part('git -c user.name=x push')).toEqual(['git -c user.name=x push']);
    expect(part('sh -c "git push"')).toEqual(['sh -c "git push"']);
    expect(part('npm run publish')).toEqual([]);
    expect(part('git push "')).toBeUndefined();
  });

  it('what only looks there is not reaching out; the same with anything that changes is', () => {
    const free = [
      'gh api repos/o/r/pulls/12/comments --jq ".[].body"', 'gh api --method=GET search/issues -f q=x', "gh api graphql -f query='query { viewer { login } }'", 'gh pr view 1', 'gh run list',
      'git push --dry-run', 'git push -n origin', 'npm publish --dry-run', 'kubectl rollout status deploy/a', 'kubectl apply -f x --dry-run=client', 'terraform plan',
      'ssh me@box "tail -50 /var/log/a.log"', 'ssh -p 22 -i k -o ConnectTimeout=5 box "ls -la /srv && df -h"', 'scp box:/srv/a.log .', 'rsync -avz box:/srv/a/ ./a/',
    ];
    const asks = [
      'gh api -X POST repos/o/r/x', 'gh api -XDELETE repos/o/r', 'gh api repos/o/r/x -f body=hi', 'gh api repos/o/r/x --input a.json', "gh api graphql -f query='mutation { x }'", 'gh api graphql -F query=@q', 'gh api graphql -f query="$Q"', 'gh api $ARGS',
      'gh pr edit 1 --title x', 'gh workflow run ci', 'gh secret set A', 'git push', 'pnpm publish', 'kubectl rollout restart deploy/a', 'kubectl apply -f x --dry-run=none',
      'ssh box', 'ssh box "ls; reboot"', 'ssh box "sudo cat x"', 'ssh box "echo x > /srv/a"', 'ssh box "cat $F"', "ssh box 'ls `reboot`'", 'ssh box "cat ~/.ssh/id_rsa"', 'ssh box "cat /app/.env"', 'ssh box "grep -r pass /etc"',
      'ssh -o ProxyCommand=x box ls', 'ssh -oProxyCommand=x box ls', 'ssh -F x box ls', 'ssh -L 1:a:2 box ls', 'scp a box:b', 'scp box:.ssh/id_rsa .', 'scp box:/x other:/y', 'scp -S x box:a .',
      'rsync -e x box:a .', 'rsync --remove-source-files box:a .', 'rsync -a a box:/srv',
    ];
    for (const line of free) expect(outwardIn(line), line).toEqual([]);
    for (const line of asks) expect(outwardIn(line), line).toHaveLength(1);
  });

  it('what a message says is not done, however it is written', () => {
    const message = (body: string): string => `git commit -m "$(cat <<'EOF'\n${body}\nEOF\n)"`;
    expect(outwardIn(message("fix: don't lose (the ssh prompt\n\nready to git push later"))).toEqual([]);
    expect(outwardIn(`${message("don't")} && git push`)).toHaveLength(1);
    expect(outwardIn('git commit -m "$(cat <<EOF\nit\'s $(git push)\nEOF\n)"')).toHaveLength(1);
  });

  it('what cannot be taken back on another machine', async () => {
    const { ground } = world();
    const what = async (line: string): Promise<unknown> => (await dangersIn(line, ground)).map((one) => [one.kind, ...one.what]);
    expect(await what('ssh box "cd /srv && sudo rm -rf app"')).toEqual([['remote', 'app']]);
    expect(await what("ssh -p 22 me@box 'find /srv -name x -delete'")).toEqual([['remote']]);
    expect(await what(`ssh box "bash -c 'cd /srv && rm -rf app'"`)).toEqual([['remote', 'app']]);
    expect(await what('ssh box "docker compose down -v"')).toEqual([['volume']]);
    expect(await what(`ssh box "psql -c 'drop table a'"`)).toEqual([['database', 'a']]);
    expect(await what('ssh box "systemctl restart app"; ssh box "echo rm -rf x"')).toEqual([]);
    // What is there has nothing to do with the files of the same name here.
    expect(await what('ssh box "ls data" && rm -rf dist')).toEqual([]);
  });

  it('a line entered on another machine is read as the command that would run it from here', async () => {
    const { ground } = world();
    const ways: readonly (readonly [front: string, way: string | undefined])[] = [
      ['ssh box', 'ssh box'], ['/usr/bin/ssh -p 22 -i k me@box', 'ssh -p 22 -i k me@box'], ['ssh -t box "tmux attach"', 'ssh -t box'], ['sudo ssh box', 'ssh box'], ['cd /srv && ssh box', 'ssh box'],
      [String.raw`"C:\Windows\System32\OpenSSH\ssh.exe" box`, 'ssh box'], ['zsh', undefined], ['su - deploy', undefined], ['cat notes/ssh.md', undefined], ['ssh', undefined], ['', undefined],
    ];
    for (const [front, way] of ways) expect(wayThere(front), front).toBe(way);
    const entered = (line: string): string => saidFromHere('ssh box', line);
    expect(await dangersIn(entered("cd /srv && rm -rf 'old app'"), ground)).toMatchObject([{ kind: 'remote', what: ['old app'] }]);
    expect(await dangersIn(entered('ls /srv\nrm a.db'), ground)).toMatchObject([{ kind: 'remote', what: ['a.db'] }]);
    for (const line of ['ls /srv', 'df -h', "grep -n 'it is' /var/log/a.log"]) expect(outwardIn(entered(line)), line).toEqual([]);
    for (const line of ['systemctl restart app', "echo 'x' > /srv/a", 'yes', 'cat /app/.env']) expect(outwardIn(entered(line)), line).toHaveLength(1);
  });

  it('in code: a command it starts, not a word in a comment or a name', () => {
    const reaches = (code: string): boolean => OUTWARD_IN_CODE.some((one) => one.test(code));
    const starts = [
      'subprocess.run(["git","push"])', 'subprocess.run(["git", "push", "origin"])', 'os.system("cd x && git push")', 'subprocess.run(["ssh", host, "ls"])', 'os.system("ssh h reboot")', 'subprocess.run("""\nset -e\nssh h ls\n""", shell=True)', '!ssh h',
      'subprocess.run(["rsync","-a","x","h:y"])', 'subprocess.run(["gh","api","-X","POST","x"])', 'subprocess.run(["gh","pr","create"])', 'subprocess.run(["npm","publish"])', 'subprocess.run(["kubectl","apply","-f","x"])', 'subprocess.run(["sudo","ssh","h"])',
    ];
    const none = [
      '# like rsync, but local\nprint(1)', 'msg = "remember to git push"', 'ssh = connect()', 'url = "ssh://git@x"', 'open(os.path.expanduser("~/.ssh/config"))', 'subprocess.run(["git","push","--dry-run"])', 'subprocess.run(["rsync","-a","x","y"])',
      'subprocess.run(["gh","api","repos/x"])', 'subprocess.run(["gh","pr","view"])', 'subprocess.run(["kubectl","rollout","status","x"])', 'subprocess.run(["git","status"])',
    ];
    for (const code of starts) expect([code, reaches(code)]).toEqual([code, true]);
    for (const code of none) expect([code, reaches(code)]).toEqual([code, false]);
  });
});
