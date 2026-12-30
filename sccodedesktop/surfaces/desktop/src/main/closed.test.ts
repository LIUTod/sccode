/**
 * What may not be touched in sccode's home is written once (`home/store/closed.ts`): one more name there is kept from the
 * agent's hands, from the window under any other name, and from a copy of the home, and is there from the beginning.
 */

import { existsSync, linkSync, mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterAll, describe, expect, it, vi } from 'vitest';

vi.mock('../../../../home/store/closed.ts', async (original) => {
  const { KEY_FILES, UNREADABLE, ...rest } = await original<typeof import('../../../../home/store/closed.ts')>();
  return { ...rest, KEY_FILES: { ...KEY_FILES, 'later.json': {} }, UNREADABLE: [...UNREADABLE, 'later.json'] };
});

const { placesFor, readable } = await import('../../../../hands/lock/places.ts');
const { openHome } = await import('../../../../home/store/home.ts');
const { copyHome } = await import('../../../../session/housekeeping.ts');
const { ownGround, projectFiles } = await import('../../../../session/projectfiles.ts');

const root = realpathSync.native(mkdtempSync(join(tmpdir(), 'sccode-closed-')));
afterAll(() => rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }));

describe('a file with keys, named once', () => {
  it('is out of the hands’ reach, the window’s and a copy’s', async () => {
    const project = join(root, 'project');
    mkdirSync(project);
    const home = openHome(join(root, 'home'), 'seed');
    const file = join(home.root, 'later.json');
    expect(existsSync(file)).toBe(true);
    writeFileSync(file, '{"key":"secret"}');
    expect(readable(file, placesFor({ project, home: home.root, user: root }))).toBe(false);
    linkSync(file, join(project, 'innocent.json'));
    const files = projectFiles(ownGround({ home: home.root, spare: join(root, 'spare.git') }));
    await expect(files.read(project, 'innocent.json')).rejects.toThrow('kept out of reach');
    const copy = await copyHome(home, root, new Date());
    expect(existsSync(join(copy, 'seed.md'))).toBe(true);
    expect(existsSync(join(copy, 'later.json'))).toBe(false);
  });

  it('the agent’s own skills are open to both, the rest of the home to neither’s writing', async () => {
    const home = openHome(join(root, 'other'), 'seed');
    writeFileSync(join(home.skills, 'one.md'), 'One.\n');
    const files = projectFiles(ownGround({ home: home.root, spare: join(root, 'spare.git') }));
    expect(await files.read(root, 'other/skills/one.md')).toMatchObject({ text: 'One.\n' });
    await expect(files.read(root, 'other/seed.md')).rejects.toThrow('kept out of reach');
    expect(placesFor({ project: root, home: home.root, user: root }).writable).toContain(home.skills);
  });
});
