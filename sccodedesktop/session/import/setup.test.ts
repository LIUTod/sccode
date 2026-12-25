/** Outside services and skills of another agent, read from files made up in every way they are written. The catalogue is made up too; ours is `agents.test.ts`. */

import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, statSync, symlinkSync, truncateSync, utimesSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

import { afterAll, describe, expect, it } from 'vitest';

import { homeAt, openHome, setSkill, type Home } from '@sccode/home/store';

import { homeOf, type OtherAgent } from './catalog.ts';
import { openDesk, type Desk } from './desk.ts';
import { readyServices, shownService } from './offered.ts';
import { hereNow, offersOf as offersBeside, serviceFiles } from './setup.ts';

const made: string[] = [];
const desks: Desk[] = [];
afterAll(() => {
  for (const desk of desks) desk.close();
  for (const dir of made) rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
});

const offersOf = (agent: OtherAgent, person: string, home?: Home): ReturnType<typeof offersBeside> => offersBeside(agent, person, home === undefined ? undefined : hereNow(home, person));

const AGENT: OtherAgent = {
  id: 'made-up', name: 'Made up', format: 'projects', home: ['.made-up'], sessions: ['projects'],
  services: { files: [['settings.json']], under: [['mcp', 'servers'], ['mcpServers']], off: ['mcp', 'excluded'], variable: '\\$(?:([$!])|([A-Za-z_]\\w*))|\\{env:(\\w+)\\}|^%([A-Za-z_]\\w*)%$', made: '^!|\\{file:[^}]*\\}', own: ['its-own'] },
  skills: { folders: [['skills'], ['workspace', 'skills']], bundled: '.bundled' },
};
const IN_TOML: OtherAgent = { ...AGENT, id: 'in-toml', home: ['.in-toml'], services: { files: [['config.toml']], under: [['mcp_servers']] } };

function world(agents: readonly OtherAgent[] = [AGENT, IN_TOML]) {
  const root = realpathSync.native(mkdtempSync(join(tmpdir(), 'sccode-setup-')));
  made.push(root);
  const person = join(root, 'person');
  mkdirSync(join(root, 'agents'));
  mkdirSync(person);
  writeFileSync(join(root, 'agents', 'agents.json'), JSON.stringify({ agents }));
  const home = openHome(join(root, '.sccode'), '');
  const desk = openDesk({ old: join(root, 'none'), person, home: home.root, copies: join(root, 'copies'), agents: join(root, 'agents') });
  desks.push(desk);
  const put = (path: string, text: string | Buffer): string => {
    const file = join(person, ...path.split('/'));
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, text);
    return file;
  };
  const skill = (folder: string, name: string, files: Readonly<Record<string, string>> = {}): string => {
    for (const [path, text] of Object.entries({ 'SKILL.md': `---\nname: ${name}\ndescription: What ${name} does.\n---\n\nSteps.\n`, ...files })) {
      mkdirSync(dirname(join(folder, path)), { recursive: true });
      writeFileSync(join(folder, path), text);
    }
    return folder;
  };
  const settings = (file: object, agent = AGENT): ReturnType<typeof offersOf> => {
    put('.made-up/settings.json', JSON.stringify(file));
    return offersOf(agent, person, home);
  };
  return { root, person, home, desk, put, skill, settings };
}
const is = (offers: ReturnType<typeof offersOf>): Record<string, unknown> => Object.fromEntries(offers.services.map((one) => [one.id, one.is]));

describe('outside services', () => {
  it('as the file has them, whatever the end of its lines, its mark at the front, its comments and quotes', () => {
    const { person, home, put } = world();
    const file = put('.made-up/settings.json', Buffer.from(['\uFEFF{', '  // the person wrote this // twice', "  theme: 'dark \"blue\"',", '  "mcpServers": {', '    /* the', '       tracker */', '    "tracker": { "command": "npx", "args": ["-y", "tracker-mcp", "https://a.example//b", "it\'s"], "env": { "TRACKER_TOKEN": "tok" }, },', "    docs: { url: 'https://docs.example/mcp', headers: { 'X-Key': 'it\\'s // \"one\"', } },", '  },', '}', ''].join('\r\n')));
    const before = readFileSync(file);
    const offers = offersOf(AGENT, person, home);
    expect(offers.problems).toEqual([]);
    expect(offers.services).toEqual([
      { id: 'tracker', name: 'tracker', about: ['npx', 'TRACKER_TOKEN'], without: [], is: { command: 'npx', args: ['-y', 'tracker-mcp', 'https://a.example//b', "it's"], env: { TRACKER_TOKEN: 'tok' } } },
      { id: 'docs', name: 'docs', about: ['docs.example', 'X-Key'], without: [], is: { url: 'https://docs.example/mcp', headers: { 'X-Key': 'it\'s // "one"' } } },
    ]);
    expect(readFileSync(file).equals(before)).toBe(true);
  });

  it('a variable of the environment is written as it is here, however it was; what stands for itself does', () => {
    const { settings, person } = world();
    const offers = settings({
      mcpServers: {
        one: { command: '{env:TOOLS}/run', args: ['--home', '$HOME/x', '${HOME}/y', '${env:HOME}/z', '${PORT:-80}', '^a$', 'costs 5$'], env: { A: '$TOKEN', B: '{env:TOKEN}', C: '%TOKEN%', D: 'pa$$word', E: '%20a%20', F: 8080, G: true }, cwd: '~/work' },
        two: { httpUrl: 'https://{env:HOST}/mcp', headers: { Authorization: 'Bearer $TOKEN' } },
      },
    });
    expect(is(offers)).toEqual({
      one: { command: '${TOOLS}/run', args: ['--home', '${HOME}/x', '${HOME}/y', '${HOME}/z', '${PORT:-80}', '^a$', 'costs 5$'], env: { A: '${TOKEN}', B: '${TOKEN}', C: '${TOKEN}', D: 'pa$word', E: '%20a%20', F: '8080', G: 'true' }, cwd: join(person, 'work') },
      two: { url: 'https://${HOST}/mcp', headers: { Authorization: 'Bearer ${TOKEN}' } },
    });
  });

  it('a value the agent works out is not one: left out and said, and without it nothing where it runs or leads', () => {
    const { settings } = world();
    const offers = settings({ mcpServers: { one: { command: 'npx', env: { TOKEN: '!pass show tracker', KEPT: 'x' } }, two: { url: 'https://a.example/mcp', headers: { 'X-Key': '{file:~/key}' } }, three: { url: 'https://a.example/{file:~/key}' }, four: { url: 'https://b.example/mcp', headersHelper: 'pass show b' } } });
    expect(offers.services).toEqual([
      { id: 'one', name: 'one', about: ['npx', 'KEPT'], without: ['worked-out'], is: { command: 'npx', env: { KEPT: 'x' } } },
      { id: 'two', name: 'two', about: ['a.example'], without: ['worked-out'], is: { url: 'https://a.example/mcp' } },
      { id: 'three', name: 'three', about: [], without: [], is: 'worked-out' },
      { id: 'four', name: 'four', about: ['b.example'], without: ['worked-out'], is: { url: 'https://b.example/mcp' } },
    ]);
  });

  it('one that cannot come says why, and holds back no other; what does not come along is said', () => {
    const { settings } = world();
    const offers = settings({
      mcp: { excluded: ['off by the list'] },
      mcpServers: {
        'socket': { type: 'ws', url: 'wss://a.example' }, 'other scheme': { url: 'unix:///tmp/a.sock' }, 'inside': { type: 'sdk', name: 'x' },
        'nothing': { args: ['x'] }, 'text': 'npx', 'list args': { command: 'npx', args: 'x' }, 'its-own': { command: 'own' },
        'far': { command: 'npx', environment_id: 'remote' }, 'near': { command: 'npx', executor: 'local' },
        'some tools': { command: 'npx', includeTools: ['a'], env: null }, 'all tools': { command: 'npx', excludeTools: [], args: null },
        'signed': { url: 'https://s.example/mcp', type: 'sse', oauth: { client_id: 'c', client_secret: 'not-a-secret', scopes: ['a', 'b'] } },
        'signed by a variable': { url: 'https://v.example/mcp', oauth: { clientId: 'c', clientSecret: '$SECRET' } },
        'off by the list': { command: 'npx', args: ['1'] }, 'off': { command: 'npx', args: ['2'], disabled: true }, 'off too': { command: ['npx', '3'], enabled: false, environment: { A: 'b' } },
        'out of the lock': { command: 'npx', args: ['4'], unconfined: true },
      },
    });
    expect(Object.fromEntries(offers.services.map((one) => [one.id, [one.is, one.without, one.off === true]]))).toEqual({
      'socket': ['interface', [], false], 'other scheme': ['interface', [], false], 'inside': ['interface', [], false],
      'nothing': ['unfinished', [], false], 'text': ['unfinished', [], false], 'list args': ['unfinished', [], false], 'its-own': ['theirs', [], false],
      'far': ['remote', [], false], 'near': [{ command: 'npx' }, [], false],
      'some tools': [{ command: 'npx' }, ['tools'], false], 'all tools': [{ command: 'npx' }, [], false],
      'signed': [{ url: 'https://s.example/mcp', events: true, oauth: { clientId: 'c', clientSecret: 'not-a-secret', scope: 'a b' } }, ['sign-in'], false],
      'signed by a variable': [{ url: 'https://v.example/mcp', oauth: { clientId: 'c' } }, ['sign-in'], false],
      'off by the list': [{ command: 'npx', args: ['1'] }, [], true], 'off': [{ command: 'npx', args: ['2'] }, [], true], 'off too': [{ command: 'npx', args: ['3'], env: { A: 'b' } }, [], true],
      'out of the lock': [{ command: 'npx', args: ['4'] }, [], false],
    });
    expect(offers.services.map((one) => one.name)).toContain('off_by_the_list');
  });

  it('in TOML, with the names it uses there', () => {
    const { person, home, put } = world();
    put('.in-toml/config.toml', ['\uFEFFmodel = "x"', '[mcp_servers.tracker]', 'command = "C:\\\\Tools\\\\tracker.exe"', "args = ['--root', 'C:\\My Files']", 'enabled_tools = ["list"]', '[mcp_servers.tracker.env]', 'TOKEN = "tok"', '[mcp_servers."my docs"]', 'url = "https://docs.example/mcp"', 'bearer_token_env_var = "DOCS_TOKEN"', 'enabled = false', 'http_headers = { "X-Team" = "a" }', 'env_http_headers = { "X-Key" = "DOCS_KEY" }', 'scopes = ["read"]', ''].join('\r\n'));
    expect(offersOf(IN_TOML, person, home)).toMatchObject({
      problems: [],
      services: [
        { id: 'tracker', about: ['tracker.exe', 'TOKEN'], without: ['tools'], is: { command: 'C:\\Tools\\tracker.exe', args: ['--root', 'C:\\My Files'], env: { TOKEN: 'tok' } } },
        { id: 'my docs', name: 'my_docs', off: true, is: { url: 'https://docs.example/mcp', headers: { Authorization: 'Bearer ${DOCS_TOKEN}', 'X-Key': '${DOCS_KEY}', 'X-Team': 'a' }, oauth: { scope: 'read' } } },
      ],
    });
  });

  it('an empty file holds nothing; one that cannot be read is said, by its line where one is known, without a word of it', () => {
    const { person, home, put, settings } = world();
    put('.made-up/settings.json', ' \r\n');
    expect(offersOf(AGENT, person, home)).toEqual({ services: [], skills: [], problems: [] });
    for (const text of ['{ "mcpServers": { "a": sk-secret }', '"', '[', "{'a: 1}"]) {
      put('.made-up/settings.json', text);
      expect(offersOf(AGENT, person, home)).toEqual({ services: [], skills: [], problems: [{ file: '~/.made-up/settings.json' }] });
    }
    put('.in-toml/config.toml', 'a = 1\n[mcp_servers.x]\ntoken = "sk-secret\n');
    expect(offersOf(IN_TOML, person, home).problems).toEqual([{ file: '~/.in-toml/config.toml', line: 3 }]);
    for (const file of [{}, [], null, 5, { mcpServers: [] }, { mcpServers: 'x' }, { mcp: { servers: null } }]) expect(settings(file as object)).toEqual({ services: [], skills: [], problems: [] });
  });

  it('of tens of megabytes only the services are kept, for as long as the file is the same; one larger than any is not read, and said', () => {
    const { person, home, put, desk } = world();
    const other = { projects: Object.fromEntries(Array.from({ length: 300 }, (_, n) => [`/work/${String(n)}`, { history: [{ display: 'x'.repeat(100_000) }] }])) };
    const written = (name: string): string => JSON.stringify({ ...other, mcpServers: { [name]: { command: 'npx' } } });
    const at = new Date('2026-12-01T10:00:00Z');
    const file = put('.made-up/settings.json', written('tracker'));
    utimesSync(file, at, at);
    expect(statSync(file).size).toBeGreaterThan(29_000_000);
    expect(is(offersOf(AGENT, person, home))).toEqual({ tracker: { command: 'npx' } });
    // Another of the same size and time is taken for the same: it was not read again.
    put('.made-up/settings.json', written('another'));
    utimesSync(file, at, at);
    expect(is(offersOf(AGENT, person, home))).toEqual({ tracker: { command: 'npx' } });
    utimesSync(file, at, new Date('2026-12-01T10:00:01Z'));
    expect(is(offersOf(AGENT, person, home))).toEqual({ another: { command: 'npx' } });
    truncateSync(file, 65 * 1_048_576);
    expect(offersOf(AGENT, person, home).problems).toEqual([{ file: '~/.made-up/settings.json', large: true }]);
    expect(desk.sources()).toMatchObject([{ id: 'made-up', empty: true, unread: true }]);
  });

  it('the first file there is, or all of them; beside its folder, and in it when that was moved; settings kept elsewhere', () => {
    const { person, home, put, root } = world();
    const first: OtherAgent = { ...AGENT, moved: { by: 'MADE_UP_HOME' }, services: { files: [['new.json'], ['old.json']], beside: '.made-up.json', under: [['mcpServers']] } };
    const one = (name: string): string => JSON.stringify({ mcpServers: { [name]: { command: name } } });
    put('.made-up.json', one('beside'));
    expect(Object.keys(is(offersOf(first, person, home)))).toEqual(['beside']);
    put('.made-up/old.json', one('old'));
    expect(Object.keys(is(offersOf(first, person, home)))).toEqual(['old']);
    put('.made-up/new.json', one('new'));
    expect(Object.keys(is(offersOf(first, person, home)))).toEqual(['new']);
    expect(is(offersOf({ ...first, services: { ...first.services!, every: true } }, person, home))).toEqual({ new: { command: 'new' }, old: { command: 'old' }, beside: { command: 'beside' } });
    // Moved by the person's own variable, which is looked at for nobody else.
    const moved = join(root, 'moved');
    expect(serviceFiles(first, homedir(), { MADE_UP_HOME: moved })).toEqual([join(moved, 'new.json'), join(moved, 'old.json'), join(moved, '.made-up.json')]);
    expect(serviceFiles(first, person, { MADE_UP_HOME: moved })).toEqual([join(person, '.made-up', 'new.json'), join(person, '.made-up', 'old.json'), join(person, '.made-up.json')]);
    const elsewhere: OtherAgent = { ...AGENT, setup: { home: ['.config', 'made-up'], moved: { by: 'MADE_UP_CONFIG', then: ['made-up'] }, elsewhere: [{ os: 'win32', under: 'APPDATA', path: ['made-up'], first: true }] } };
    put('.config/made-up/settings.json', one('elsewhere'));
    expect(Object.keys(is(offersOf(elsewhere, person, home)))).toEqual(['elsewhere']);
    expect(serviceFiles(elsewhere, homedir(), { MADE_UP_CONFIG: moved })).toEqual([join(moved, 'made-up', 'settings.json')]);
    mkdirSync(join(root, 'roaming', 'made-up'), { recursive: true });
    expect(homeOf(elsewhere.setup!, homedir(), { APPDATA: join(root, 'roaming') }, 'win32')).toBe(join(root, 'roaming', 'made-up'));
  });

  it('beside what is here: the same is there by any name, another by a taken name gets its own, and a key is only said', () => {
    const { settings, home } = world();
    writeFileSync(join(home.root, 'mcp.json'), JSON.stringify({ servers: { mine: { command: 'npx', args: ['a'], env: { K: 'tok' }, disabled: true }, tracker: { command: 'other' } } }));
    const { services } = settings({ mcpServers: { a: { command: 'npx', args: ['a'], env: { K: 'tok' } }, tracker: { command: 'npx', env: { K: '$K' } }, 'tracker!': { command: 'npx', env: { K: 'tok-secret' } } } });
    const views = readyServices(home, services).map(shownService);
    expect(views).toEqual([
      { id: 'a', name: 'a', about: ['npx', 'K'], state: 'there', key: true },
      { id: 'tracker', name: 'tracker-2', about: ['npx', 'K'], state: 'new' },
      { id: 'tracker!', name: 'tracker-3', about: ['npx', 'K'], state: 'new', key: true },
    ]);
  });
});

describe('skills', () => {
  const shown = (offers: ReturnType<typeof offersOf>): unknown[] => offers.skills.map(({ old, name, state }) => [old.id, name, state, ...(typeof old.is === 'string' ? [old.is] : []), ...old.without]);

  it('its own, in each of its folders, by where they are and what they are for; none it came with, none twice', () => {
    const { person, home, skill } = world();
    const its = join(person, '.made-up');
    skill(join(its, 'skills', 'review'), 'review', { 'check.sh': 'echo ok\n' });
    skill(join(its, 'skills', 'writing', 'changelog'), 'changelog');
    skill(join(its, 'skills', 'came-with-it'), 'came-with-it');
    skill(join(its, 'skills', 'folder'), 'came by its name');
    skill(join(its, 'skills', '.hidden', 'x'), 'x');
    writeFileSync(join(its, 'skills', '.bundled'), 'came-with-it:0123abcd\r\ncame by its name:4567\r\n');
    skill(join(its, 'workspace', 'skills', 'same'), 'review', { 'check.sh': 'echo ok\n' });
    skill(join(its, 'workspace', 'skills', 'review'), 'review', { 'check.sh': 'echo no\n' });
    const offers = offersOf(AGENT, person, home);
    expect(shown(offers)).toEqual([['skills/review', 'review', 'new'], ['skills/writing/changelog', 'changelog', 'new'], ['workspace/skills/review', 'review-2', 'new']]);
    expect(offers.skills[0]!.old).toEqual({ id: 'skills/review', name: 'review', about: ['What review does.'], without: [], is: expect.objectContaining({ folder: join(its, 'skills', 'review') }) as unknown });
  });

  it('beside what is here: the same content, the same folder and what was brought before are there; another of a taken name gets its own', () => {
    const { person, home, skill } = world();
    const its = join(person, '.made-up', 'skills');
    skill(join(its, 'alike'), 'alike', { 'a/b.md': 'one' });
    skill(join(home.skills, 'by-another-folder'), 'alike', { 'a/b.md': 'one' });
    skill(join(its, 'other'), 'other', { 'a.md': 'one' });
    skill(join(home.skills, 'other'), 'Other', { 'a.md': 'two' });
    skill(join(its, 'My Skill'), 'My Skill');
    skill(join(home.skills, 'My-Skill'), 'another name');
    skill(join(its, 'before'), 'before');
    setSkill(home, skill(join(home.skills, 'before-2'), 'before-2', { 'more.md': 'changed since' }), { from: { kind: 'folder', where: join(its, 'before') } });
    // Used where they are already: the place kept for every agent, which its own folder can lead to.
    skill(join(person, '.agents', 'skills', 'shared'), 'shared');
    if (process.platform !== 'win32') symlinkSync(join(person, '.agents', 'skills', 'shared'), join(its, 'shared'));
    else skill(join(its, 'shared'), 'shared');
    skill(join(person, '.agents', 'skills', 'covers'), 'covers', { 'a.md': 'theirs' });
    skill(join(its, 'covers'), 'covers', { 'a.md': 'another' });
    expect(shown(offersOf(AGENT, person, home))).toEqual([
      ['skills/My Skill', 'My Skill-2', 'new'], ['skills/alike', 'alike', 'there'], ['skills/before', 'before', 'there'], ['skills/covers', 'covers-2', 'new'], ['skills/other', 'other-2', 'new'], ['skills/shared', 'shared', 'there'],
    ]);
  });

  it('one that cannot be used, or is larger than one may be, says so; links in it stay behind and are said', () => {
    const { person, home, skill } = world();
    const its = join(person, '.made-up', 'skills');
    skill(join(its, 'empty'), 'empty', { 'SKILL.md': '' });
    skill(join(its, 'no-words'), 'no-words', { 'SKILL.md': '---\nname: no-words\n---\n' });
    skill(join(its, 'large'), 'large', { 'model.bin': '' });
    truncateSync(join(its, 'large', 'model.bin'), 51 * 1_048_576);
    skill(join(its, 'many'), 'many', Object.fromEntries(Array.from({ length: 2_001 }, (_, n) => [`f${String(n)}`, ''])));
    // What tools fill is not looked at, nor brought.
    skill(join(its, 'tools'), 'tools', Object.fromEntries(Array.from({ length: 2_001 }, (_, n) => [`node_modules/f${String(n)}`, ''])));
    skill(join(its, 'links'), 'links');
    if (process.platform !== 'win32') symlinkSync('/etc/hosts', join(its, 'links', 'hosts'));
    expect(shown(offersOf(AGENT, person, home))).toEqual([
      ['skills/empty', 'empty', 'cannot', 'unfinished'], ['skills/large', 'large', 'cannot', 'too-big'], ['skills/links', 'links', 'new', ...(process.platform === 'win32' ? [] : ['links'])],
      ['skills/many', 'many', 'cannot', 'too-big'], ['skills/no-words', 'no-words', 'cannot', 'unfinished'], ['skills/tools', 'tools', 'new'],
    ]);
  });
});

describe('the list of agents', () => {
  it('says how many services and skills each has, and how many can still come; one with nothing but these is on it', () => {
    const { person, home, desk, put, skill } = world();
    expect(desk.sources()).toEqual([]);
    put('.made-up/settings.json', JSON.stringify({ mcpServers: { a: { command: 'a' }, b: { command: 'b' }, c: {} } }));
    writeFileSync(join(home.root, 'mcp.json'), JSON.stringify({ servers: { b: { command: 'b' } } }));
    skill(join(person, '.in-toml', 'skills', 'one'), 'one');
    expect(desk.sources()).toEqual([
      { id: 'made-up', name: 'Made up', empty: true, services: { all: 3, new: 1 } },
      { id: 'in-toml', name: 'Made up', empty: true, skills: { all: 1, new: 1 } },
    ]);
    put('.made-up/projects/shop/a.jsonl', `${JSON.stringify({ type: 'user', message: { content: 'x' } })}\n`);
    put('.in-toml/config.toml', 'no');
    // Our own file, broken by hand, is said where it is used: here nothing is known to be there.
    writeFileSync(join(home.root, 'mcp.json'), '{');
    expect(desk.sources()).toEqual([
      { id: 'made-up', name: 'Made up', services: { all: 3, new: 2 } },
      { id: 'in-toml', name: 'Made up', empty: true, skills: { all: 1, new: 1 }, unread: true },
    ]);
  });

  it.skipIf(process.platform === 'win32' || process.getuid?.() === 0)('a file or a folder that may not be read is said, and holds back nothing else', () => {
    const { person, home, put, skill, desk } = world();
    const file = put('.made-up/settings.json', '{}');
    chmodSync(file, 0);
    skill(join(person, '.made-up', 'skills', 'one'), 'one');
    chmodSync(join(person, '.made-up', 'skills', 'one', 'SKILL.md'), 0);
    skill(join(person, '.made-up', 'skills', 'two'), 'two');
    expect(offersOf(AGENT, person, home)).toMatchObject({ problems: [{ file: '~/.made-up/settings.json' }], skills: [{ state: 'cannot', old: { id: 'skills/one', is: 'unfinished' } }, { state: 'new', old: { id: 'skills/two' } }] });
    expect(desk.sources()).toMatchObject([{ unread: true, skills: { all: 2, new: 1 } }]);
  });

  it('without a home of ours nothing is there; what is not known of an agent is not offered', () => {
    const { person, put } = world();
    put('.made-up/settings.json', JSON.stringify({ mcpServers: { a: { command: 'a' } } }));
    expect(offersOf(AGENT, person).services).toHaveLength(1);
    expect(offersOf({ id: 'x', name: 'X', format: 'projects', home: ['.made-up'], sessions: [] }, person)).toEqual({ services: [], skills: [], problems: [] });
    expect(existsSync(homeAt(join(person, '.sccode')).root)).toBe(false);
  });
});
