import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { expect, test } from 'vitest';

import { openHome } from './home.ts';
import { addServer, changeServer, isServerAddress, isServerName, isUnlisted, readServers, removeServer, setUnlisted } from './servers.ts';

const newHome = () => openHome(join(mkdtempSync(join(tmpdir(), 'sccode-servers-')), 'home'), 'seed');
const ADDED = '2026-12-30T10:00:00.000Z';

test('a server is added, changed and taken away, and its name is given once', () => {
  const home = newHome();
  expect(readServers(home)).toEqual([]);
  expect(addServer(home, { name: 'web-1', to: 'deploy@web-1.example', port: 2222, added: ADDED })).toBeUndefined();
  expect(addServer(home, { name: 'web-1', to: 'other@elsewhere', added: ADDED })).toBe('there is a server named web-1');
  expect(changeServer(home, 'web-1', { lines: { memory: 0.95 }, patrol: '08:00', port: null })).toBe(true);
  expect(readServers(home)).toEqual([{ name: 'web-1', to: 'deploy@web-1.example', added: ADDED, lines: { memory: 0.95 }, patrol: '08:00' }]);
  expect(changeServer(home, 'web-2', { looks: true })).toBe(false);
  expect(() => changeServer(home, 'web-1', { to: '-oProxyCommand=x' })).toThrow('its address cannot be used');
  expect(removeServer(home, 'web-1')).toBe(true);
  expect(removeServer(home, 'web-1')).toBe(false);
  expect(readServers(home)).toEqual([]);
});

test('where the file of its key is and what it is reached through are kept; what ssh would take for something else is not', () => {
  const home = newHome();
  const key = join(home.root, 'web.pem');
  addServer(home, { name: 'web-1', to: 'web-1', key, jump: 'ops@gate.example:2222,[2001:db8::7]', added: ADDED });
  expect(readServers(home)).toEqual([{ name: 'web-1', to: 'web-1', key, jump: 'ops@gate.example:2222,[2001:db8::7]', added: ADDED }]);
  changeServer(home, 'web-1', { key: null, jump: null });
  expect(readServers(home)).toEqual([{ name: 'web-1', to: 'web-1', added: ADDED }]);
  for (const bad of ['web.pem', `${key}"\n  ProxyCommand x`, `${key}\nProxyCommand x`, `${key}\${HOME}`, 7]) {
    writeFileSync(join(home.root, 'servers.json'), JSON.stringify({ servers: [{ name: 'web-1', to: 'web-1', key: bad, added: ADDED }] }));
    expect(readServers(home), String(bad)).toEqual([{ name: 'web-1', to: 'web-1', added: ADDED }]);
  }
  for (const bad of ['a b', 'a;b', '-oProxyCommand=x', '%h', 'a\n  ProxyCommand x', '', 'a,']) {
    writeFileSync(join(home.root, 'servers.json'), JSON.stringify({ servers: [{ name: 'web-1', to: 'web-1', jump: bad, added: ADDED }] }));
    expect(readServers(home), bad).toEqual([{ name: 'web-1', to: 'web-1', added: ADDED }]);
  }
});

test('what the person wrote in the file stays: an entry that cannot be used, and fields of their own', () => {
  const home = newHome();
  const path = join(home.root, 'servers.json');
  writeFileSync(path, JSON.stringify({ note: 'mine', servers: [{ name: 'bad name', to: 'x' }, { name: 'db', to: 'db', shelf: 3, patrol: '25:00', lines: { cpu: 7, disk: 0.5 } }] }));
  expect(readServers(home)).toEqual([{ name: 'db', to: 'db', added: new Date(0).toISOString(), lines: { disk: 0.5 } }]);
  changeServer(home, 'db', { looks: true });
  addServer(home, { name: 'web', to: 'web', added: ADDED });
  expect(JSON.parse(readFileSync(path, 'utf8'))).toEqual({
    note: 'mine',
    servers: [{ name: 'bad name', to: 'x' }, { name: 'db', to: 'db', shelf: 3, patrol: '25:00', lines: { cpu: 7, disk: 0.5 }, looks: true }, { name: 'web', to: 'web', added: ADDED }],
  });
});

test('the projects that work with it are folders, each once; what is no folder is passed over', () => {
  const home = newHome();
  addServer(home, { name: 'db', to: 'db', added: ADDED });
  changeServer(home, 'db', { projects: ['/work/shop', '/work/api', '/work/shop'] });
  expect(readServers(home)[0]!.projects).toEqual(['/work/shop', '/work/api']);
  changeServer(home, 'db', { projects: [] });
  expect(readServers(home)).toEqual([{ name: 'db', to: 'db', added: ADDED }]);
  writeFileSync(join(home.root, 'servers.json'), JSON.stringify({ servers: [{ name: 'db', to: 'db', added: ADDED, projects: [7, '', '/work/api'] }] }));
  expect(readServers(home)[0]!.projects).toEqual(['/work/api']);
});

test('a file that is no list of servers says so, and is not written over', () => {
  const home = newHome();
  const path = join(home.root, 'servers.json');
  writeFileSync(path, '{ "servers": { "web": 1 } }');
  expect(() => readServers(home)).toThrow('needs "servers"');
  expect(() => addServer(home, { name: 'web', to: 'web', added: ADDED })).toThrow('needs "servers"');
  expect(readFileSync(path, 'utf8')).toBe('{ "servers": { "web": 1 } }');
});

test('a host taken out of the list of those to add stays out until it is put back, or leads elsewhere', () => {
  const home = newHome();
  const path = join(home.root, 'servers.json');
  const old = { name: 'old', to: 'root@192.0.2.9', port: 2222 };
  expect(isUnlisted(home)(old)).toBe(false);
  setUnlisted(home, old, true);
  setUnlisted(home, old, true);
  setUnlisted(home, { name: 'nas', to: 'nas' }, true);
  expect(JSON.parse(readFileSync(path, 'utf8'))).toEqual({ servers: [], unlisted: [old, { name: 'nas', to: 'nas' }] });
  expect([isUnlisted(home)(old), isUnlisted(home)({ ...old, to: 'root@192.0.2.10' }), isUnlisted(home)({ name: 'old', to: old.to })]).toEqual([true, false, false]);
  addServer(home, { name: 'web', to: 'web', added: ADDED });
  setUnlisted(home, old, false);
  expect([isUnlisted(home)(old), isUnlisted(home)({ name: 'nas', to: 'nas' })]).toEqual([false, true]);
  expect(readServers(home).map(({ name }) => name)).toEqual(['web']);
  // What someone wrote there that is no host holds nothing back, and stays.
  writeFileSync(path, JSON.stringify({ servers: [], unlisted: [7, { name: 'x' }] }));
  setUnlisted(home, old, true);
  expect(JSON.parse(readFileSync(path, 'utf8'))).toEqual({ servers: [], unlisted: [7, { name: 'x' }, old] });
});

test('nothing that ssh, its settings or a shell would take for its own is a name or an address', () => {
  for (const good of ['deploy@web-1.example', 'web-1', '192.0.2.7', 'ops@2001:db8::7', 'root@10.0.0.5', '服务器', 'first.last@host']) expect(isServerAddress(good), good).toBe(true);
  for (const bad of ['', '-oProxyCommand=calc', 'a b', 'user@-x', 'x;reboot', "x'y", '$(id)', 'a\nHost *', '*', 'web-?', '!web', 'user@', '@host', 'a@b@c', '"x"', 'x#y', '`id`', '../x', 'a\\b']) expect(isServerAddress(bad), bad).toBe(false);
  for (const good of ['web-1', 'db.main', '北京-1', '10.0.0.5']) expect(isServerName(good), good).toBe(true);
  for (const bad of ['', '-x', 'a b', '*', 'a,b', 'a/b', "a'", '%h', '!a']) expect(isServerName(bad), bad).toBe(false);
});
