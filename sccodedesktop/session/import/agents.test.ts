/** The catalogue of other agents (`agents.json`): complete, read end to end with conversations made up, and the only place that names them. */

import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { afterAll, describe, expect, it } from 'vitest';

import { markOf, otherAgents } from './catalog.ts';
import { openDesk } from './desk.ts';
import { madeUpElsewhere, TOLD } from './madeup.ts';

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

  it('is the only place that names them in what brings conversations in', () => {
    const repository = fileURLToPath(new URL('../../', import.meta.url));
    const files = execFileSync('git', ['-C', repository, 'ls-files', '--cached', '--others', '--exclude-standard'], { encoding: 'utf8' }).split('\n').filter((file) => /import|from-scream-code/.test(file) && !file.startsWith('session/agents/'));
    const words = [...new Set(agents.flatMap((agent) => [agent.name, agent.moved?.by ?? '', ...agent.home, ...(agent.places ?? []), agent.answers ?? '', agent.summary ?? '']))].filter((word) => word.length > 3 && !['.local', 'share', 'agent', 'XDG_DATA_HOME'].includes(word));
    const wrong = files.flatMap((file) => { const text = readFileSync(join(repository, file), 'utf8').toLowerCase(); return words.filter((word) => text.includes(word.toLowerCase())).map((word) => `${file}: ${word}`); });
    expect(files.length).toBeGreaterThan(8);
    expect(wrong).toEqual([]);
  });
});
