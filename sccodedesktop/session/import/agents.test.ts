/** The catalogue of other agents (`agents.json`): complete, read end to end with conversations, services and skills made up, and the only place that names them. */

import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { afterAll, describe, expect, it } from 'vitest';

import { homeAt } from '@sccode/home/store';

import { markOf, otherAgents } from './catalog.ts';
import { openDesk } from './desk.ts';
import { madeUpElsewhere, madeUpSetup, SET_UP, TOLD } from './madeup.ts';
import { readyServices, shown, shownService } from './offered.ts';
import { serviceFiles } from './setup.ts';

const root = mkdtempSync(join(tmpdir(), 'sccode-agents-'));
afterAll(() => rmSync(root, { recursive: true, force: true }));
const agents = otherAgents();

describe('the catalogue', () => {
  it('has each agent once, with its mark', () => {
    expect(new Set(agents.map((agent) => agent.id)).size).toBe(agents.length);
    expect(agents.length).toBe(12);
    for (const agent of agents) expect(markOf(agent), agent.id).toMatch(/^data:image\//);
  });

  const [person, project] = [join(root, 'person'), join(root, 'shop')];
  mkdirSync(project);
  madeUpElsewhere(agents, person, project);
  const desk = openDesk({ old: join(root, 'none'), person, copies: join(root, 'copies') });
  afterAll(() => desk.close());
  it('finds every one of them on a computer that has it', () => {
    expect(desk.sources().map((source) => source.id)).toEqual(agents.map((agent) => agent.id));
  });
  for (const agent of agents)
    it(`${agent.id}: lists its conversation once, and reads what was said and done, nothing else`, async () => {
      const { entries, unread } = await desk.list(agent.id);
      expect(entries).toMatchObject([{ title: TOLD.title, project, there: true }]);
      expect(unread).toBe(0);
      const { from, markdown } = await desk.whole(agent.id, entries[0]!.key);
      expect(from).toBe(agent.name);
      // One format does not say which tool a result is of.
      const came = agent.format === 'steps' ? '' : `\n  ✓ ${TOLD.gave}`;
      expect(markdown.split('\n').slice(4).join('\n')).toBe(`**Person:** ${TOLD.asked}\n\n▸ Read \`${TOLD.path}\`${came}\n\n**Agent:** ${TOLD.said}\n`);
    });

  describe('what they were set up with', () => {
    const other = join(root, 'other');
    madeUpSetup(agents, other);
    const set = openDesk({ old: join(root, 'none'), person: other, home: join(root, 'home'), copies: join(root, 'copies-of-other') });
    afterAll(() => set.close());
    /** One keeps its skills where every agent's are looked for (`skills.ts`): they are used there already. */
    const inPlace = ({ id }: { readonly id: string }): boolean => id === 'projects';
    it('is found where each keeps it: services of all but two, whose files are not read, and skills', () => {
      expect(agents.filter((agent) => agent.services === undefined).map(({ id }) => id)).toEqual(['event-log', 'state-db']);
      expect(set.sources().map(({ id, empty, services, skills }) => ({ id, empty, services, skills }))).toEqual(agents.map((agent) => ({ id: agent.id, empty: true, services: agent.services === undefined ? undefined : { all: 2, new: 2 }, skills: { all: 1, new: inPlace(agent) ? 0 : 1 } })));
    });
    for (const agent of agents)
      it(`${agent.id}: as they are written there`, () => {
        const { services, skills, problems } = set.offers(agent.id);
        expect(problems).toEqual([]);
        expect(readyServices(homeAt(join(root, 'home')), services).map(shownService)).toEqual(agent.services === undefined ? [] : Object.entries(SET_UP.services).map(([name, about]) => ({ id: name, name, about, state: 'new', ...(name === 'tracker' ? { key: true } : {}) })));
        expect(skills.map((one) => shown(one, () => ({})))).toEqual([{ id: expect.stringMatching(`skills/${SET_UP.skill.name}-${agent.id}$`) as unknown, name: `${SET_UP.skill.name}-${agent.id}`, about: [SET_UP.skill.about], state: inPlace(agent) ? 'there' : 'new' }]);
      });
    it('patterns are ones, and every file is in the person\'s folder', () => {
      for (const { id, services } of agents) for (const pattern of [services?.variable, services?.made]) if (pattern !== undefined) expect(() => new RegExp(pattern), id).not.toThrow();
      for (const agent of agents) for (const file of serviceFiles(agent, other)) expect(file.startsWith(other), agent.id).toBe(true);
    });
  });

  it('is the only place that names them in what brings conversations in', () => {
    const repository = fileURLToPath(new URL('../../', import.meta.url));
    const files = execFileSync('git', ['-C', repository, 'ls-files', '--cached', '--others', '--exclude-standard'], { encoding: 'utf8' }).split('\n').filter((file) => /import|from-scream-code/.test(file) && !file.startsWith('session/agents/'));
    const words = [...new Set(agents.flatMap((agent) => [agent.name, agent.moved?.by ?? '', ...agent.home, ...(agent.places ?? []), agent.answers ?? '', agent.summary ?? '', agent.setup?.moved?.by ?? '', ...(agent.setup?.home ?? []), agent.services?.beside ?? '', ...(agent.services?.own ?? [])]))].filter((word) => word.length > 3 && !['.local', '.config', 'share', 'agent', 'XDG_DATA_HOME', 'XDG_CONFIG_HOME'].includes(word));
    const wrong = files.flatMap((file) => { const text = readFileSync(join(repository, file), 'utf8').toLowerCase(); return words.filter((word) => text.includes(word.toLowerCase())).map((word) => `${file}: ${word}`); });
    expect(files.length).toBeGreaterThan(8);
    expect(wrong).toEqual([]);
  });
});
