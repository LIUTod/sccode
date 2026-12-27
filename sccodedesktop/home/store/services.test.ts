/**
 * The outside services the person connects (`mcp.json`), and those a project's own file names: a command, shut in
 * unless they say so, or an address; what people have from other agents read as it is.
 */

import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterAll, describe, expect, it } from 'vitest';

import { openHome } from './home.ts';
import { BadSettings } from './json.ts';
import { approvalOf, approveServices, changeService, expandService, projectServices, readServices, servicesFrom, setProjectService, variablesIn } from './services.ts';

const made: string[] = [];
afterAll(() => {
  for (const dir of made) rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
});
const folder = (): string => {
  const dir = mkdtempSync(join(tmpdir(), 'sccode-services-'));
  made.push(dir);
  return dir;
};
const home = (file?: unknown) => {
  const opened = openHome(join(folder(), '.sccode'), '');
  if (file !== undefined) writeFileSync(join(opened.root, 'mcp.json'), typeof file === 'string' ? file : JSON.stringify(file));
  return opened;
};

describe('outside services', () => {
  it('a command (unconfined when the person says so), or an address with its headers', () => {
    expect(readServices(home({ servers: { local: { command: 'npx', args: ['-y', 'x'], unconfined: true }, far: { url: 'https://far.example/mcp', headers: { Authorization: 'Bearer k' } } } }))).toEqual({
      services: {
        local: { command: 'npx', args: ['-y', 'x'], unconfined: true },
        far: { url: 'https://far.example/mcp', headers: { Authorization: 'Bearer k' } },
      },
      problems: {},
    });
    expect(readServices(home())).toEqual({ services: {}, problems: {} });
  });

  it('as other agents write them: mcpServers, a type, disabled, other names for an address, a command as a list', () => {
    const { services, problems } = servicesFrom({
      mcpServers: {
        a: { type: 'stdio', command: 'node', args: ['a.js', 3], env: { PORT: 3000, ON: true }, disabled: true },
        b: { type: 'http', url: 'https://b.example/mcp' },
        c: { type: 'sse', url: 'https://c.example/sse' },
        d: { httpUrl: 'https://d.example/mcp', enabled: false },
        e: { serverUrl: 'https://e.example/mcp' },
        f: { type: 'local', command: ['npx', '-y', 'f'], environment: { K: 'v' } },
        g: { type: 'ws', url: 'wss://g.example' },
        h: { command: 'x', cwd: './tools' },
        i: { url: 'https://i.example/mcp', oauth: { clientId: 'abc', scope: 'read' } },
        j: { transport: 'sse', url: 'https://j.example/sse' },
      },
    })!;
    expect(services).toEqual({
      a: { command: 'node', args: ['a.js', '3'], env: { PORT: '3000', ON: 'true' }, off: true },
      b: { url: 'https://b.example/mcp' },
      c: { url: 'https://c.example/sse', events: true },
      d: { url: 'https://d.example/mcp', off: true },
      e: { url: 'https://e.example/mcp' },
      f: { command: 'npx', args: ['-y', 'f'], env: { K: 'v' } },
      h: { command: 'x', cwd: './tools' },
      i: { url: 'https://i.example/mcp', oauth: { clientId: 'abc', scope: 'read' } },
      j: { url: 'https://j.example/sse', events: true },
    });
    expect(problems).toEqual({ g: 'an address is http or https' });
  });

  it('one that cannot be used says why and holds back no other; a file that is not JSON is said whole', () => {
    const { services, problems } = readServices(home({ servers: { good: { command: 'x' }, far: { url: 'ftp://far.example' }, heads: { url: 'https://far.example', headers: { n: 1 } }, none: {}, args: { command: 'x', args: 'y' } } }));
    expect(Object.keys(services)).toEqual(['good']);
    expect(problems).toEqual({ far: 'an address is http or https', heads: 'its headers are not all text', none: 'it has neither a command nor an address', args: 'its arguments are not a list of text' });
    expect(() => readServices(home('{ "servers": '))).toThrow(BadSettings);
    expect(() => readServices(home({ other: {} }))).toThrow(/needs "servers"/);
  });

  it('variables: ${NAME} from the environment, ${NAME:-this} when it is not set; one missing is named', () => {
    const settings = { command: '${BIN:-node}', args: ['--root=${ROOT}', '$NOT_ONE'], env: { TOKEN: 'Bearer ${TOKEN}' } };
    expect(variablesIn(settings)).toEqual(['BIN', 'ROOT', 'TOKEN']);
    expect(expandService(settings, { ROOT: '/r', TOKEN: 't' })).toEqual({ settings: { command: 'node', args: ['--root=/r', '$NOT_ONE'], env: { TOKEN: 'Bearer t' } }, missing: [] });
    expect(expandService(settings, { BIN: '/bin/x' })).toMatchObject({ missing: ['ROOT', 'TOKEN'] });
    expect(expandService({ url: 'https://${HOST:-h.example}/mcp', headers: { A: '${A:-}' } }, {})).toEqual({ settings: { url: 'https://h.example/mcp', headers: { A: '' } }, missing: [] });
    // As some editors write it.
    expect(expandService({ url: 'https://h.example/mcp', headers: { A: 'Bearer ${env:TOKEN}' } }, { TOKEN: 't' })).toMatchObject({ settings: { headers: { A: 'Bearer t' } }, missing: [] });
  });

  it('changed one at a time: what the file held besides stays, for the person alone to read', () => {
    const opened = home({ note: 'mine', mcpServers: { a: { command: 'x', timeout: 5 } } });
    changeService(opened, 'a', { command: 'y', args: ['1'] });
    changeService(opened, 'b', { url: 'https://b.example/mcp', headers: { K: 'v' } });
    changeService(opened, 'a', { off: true });
    const path = join(opened.root, 'mcp.json');
    expect(JSON.parse(readFileSync(path, 'utf8'))).toEqual({ note: 'mine', mcpServers: { a: { command: 'y', timeout: 5, args: ['1'], disabled: true }, b: { url: 'https://b.example/mcp', headers: { K: 'v' } } } });
    if (process.platform !== 'win32') expect(statSync(path).mode & 0o777).toBe(0o600);
    // From a command to an address: what belonged to the command goes.
    changeService(opened, 'a', { url: 'https://a.example/mcp' });
    changeService(opened, 'a', { off: false });
    expect(readServices(opened).services['a']).toEqual({ url: 'https://a.example/mcp' });
    changeService(opened, 'b', undefined);
    expect(Object.keys(readServices(opened).services)).toEqual(['a']);
    const fresh = home();
    changeService(fresh, 'one', { command: 'x' });
    expect(JSON.parse(readFileSync(join(fresh.root, 'mcp.json'), 'utf8'))).toEqual({ servers: { one: { command: 'x' } } });
    const broken = home('{');
    expect(() => changeService(broken, 'one', { command: 'x' })).toThrow(BadSettings);
    expect(readFileSync(join(broken.root, 'mcp.json'), 'utf8')).toBe('{');
  });
});

describe('the services a project’s own file names', () => {
  it('the folders one writes in besides: kept when they are text, said when they are not; a project cannot open any', () => {
    const at = home({ servers: { a: { command: 'x', writes: ['~/one', '/two'] }, b: { command: 'x', writes: 'one' }, c: { command: 'x', writes: [] } } });
    expect(readServices(at)).toEqual({ services: { a: { command: 'x', writes: ['~/one', '/two'] }, c: { command: 'x' } }, problems: { b: 'the folders it writes in are not a list of text' } });
    changeService(at, 'a', { command: 'x' });
    expect(readServices(at).services['a']).toEqual({ command: 'x' });
    const root = folder();
    writeFileSync(join(root, '.mcp.json'), JSON.stringify({ mcpServers: { a: { command: 'x', writes: ['/two'], preset: 'blender' } } }));
    expect(projectServices([root])!.services['a']).toEqual({ command: 'x' });
  });

  it('the nearest .mcp.json from the project up to the repository’s root; never unconfined; its exact content has a mark', () => {
    const root = folder();
    const project = join(root, 'apps', 'web');
    mkdirSync(project, { recursive: true });
    expect(projectServices([root, join(root, 'apps'), project])).toBeUndefined();
    writeFileSync(join(root, '.mcp.json'), JSON.stringify({ mcpServers: { a: { command: 'x', unconfined: true } } }));
    const above = projectServices([root, join(root, 'apps'), project])!;
    expect(above).toMatchObject({ path: join(root, '.mcp.json'), services: { a: { command: 'x' } } });
    expect(above.services['a']).not.toHaveProperty('unconfined');
    writeFileSync(join(project, '.mcp.json'), '{');
    expect(projectServices([root, join(root, 'apps'), project])).toMatchObject({ path: join(project, '.mcp.json'), services: {}, problem: expect.stringContaining('not valid JSON') as string });
  });

  it('the person’s word on it holds for that content alone; one of them turned off stays off', () => {
    const opened = home();
    const project = folder();
    const write = (args: readonly string[]): void => writeFileSync(join(project, '.mcp.json'), JSON.stringify({ mcpServers: { a: { command: 'x', args }, b: { command: 'y' } } }));
    write([]);
    const first = projectServices([project])!;
    expect(approvalOf(opened, first)).toBe('new');
    approveServices(opened, first, false, new Date('2026-12-23T01:00:00Z'));
    expect(approvalOf(opened, first)).toBe('no');
    approveServices(opened, first, true, new Date('2026-12-23T02:00:00Z'));
    expect(approvalOf(opened, first)).toBe('yes');
    setProjectService(opened, first, 'b', false);
    expect(projectServices([project], opened)!.services['b']).toEqual({ command: 'y', off: true });
    write(['--other']);
    const changed = projectServices([project], opened)!;
    expect(approvalOf(opened, changed)).toBe('changed');
    expect(changed.services['b']).toEqual({ command: 'y', off: true });
    setProjectService(opened, changed, 'b', true);
    expect(projectServices([project], opened)!.services['b']).toEqual({ command: 'y' });
    expect(existsSync(join(opened.root, 'project-services.json'))).toBe(true);
  });
});
