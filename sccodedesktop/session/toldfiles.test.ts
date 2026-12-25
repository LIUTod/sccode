import { describe, expect, it } from 'vitest';

import { INSTRUCTIONS_CHARACTERS, hereText, sectionsOf, type Instructions } from './prompt.ts';
import { toldFiles } from './toldfiles.ts';

const here = (instructions?: Instructions): string =>
  hereText(sectionsOf({ seed: '', notes: { project: '- uses pnpm' }, surroundings: { today: new Date(0), timeZone: 'UTC', computer: 'macOS 26.5 (arm64)', shell: 'zsh', project: '/work/shop', git: { branch: 'main' }, lock: { confined: true, mode: 'ask' }, home: '/home/.sccode', skills: [], ...(instructions === undefined ? {} : { instructions }) } }));

describe('the files of instructions a session was told', () => {
  it('are those it was told, in their order, whatever they say', () => {
    expect(toldFiles(here())).toEqual({ read: [] });
    expect(
      toldFiles(
        here({
          files: [
            { path: '/person/.agents/AGENTS.md', text: 'Be brief.\n\n# Instructions for agents (in general)\n\n- none' },
            { path: 'C:\\work (old)\\AGENTS.md', text: 'Use pnpm.' },
          ],
        }),
      ),
    ).toEqual({ read: ['/person/.agents/AGENTS.md', 'C:\\work (old)\\AGENTS.md'] });
  });

  it('and those left out, being too long', () => {
    const left = ['/person/.agents/AGENTS.md', '/work, old/AGENTS.md', 'C:\\work\\AGENTS.md', '\\\\server\\work\\AGENTS.md'];
    expect(toldFiles(here({ files: [{ path: '/work/shop/AGENTS.md', text: 'Use pnpm.' }], left }))).toEqual({ read: ['/work/shop/AGENTS.md'], left: { most: INSTRUCTIONS_CHARACTERS, files: left } });
  });
});
