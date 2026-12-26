/** Terminals opened from the window: with the shell that was chosen for new ones. */

import { describe, expect, it } from 'vitest';

import { answers, attach, eachAlone, kept, settle, type Asked } from './storekit.ts';

eachAlone();

const SHELLS = [{ path: '/bin/zsh', name: 'zsh' }, { path: '/usr/bin/fish', name: 'fish' }];
/** What a window just opened asks for a first terminal with; `chosen`: the shell kept from before. */
const first = async (chosen: string | undefined, answer: { readonly shells?: readonly object[]; readonly wrong?: string }): Promise<{ readonly opened: Asked | undefined; readonly lists: number }> => {
  if (chosen !== undefined) kept.set('sccode.terminal', JSON.stringify({ size: 12.5, shell: chosen }));
  const { terminals } = await import('./terminals.ts');
  const port = attach();
  await answers(port);
  const asked: Asked[] = [];
  const done = terminals.open('s', '/work');
  await settle();
  await answers(port, {
    wrong: (request) => (asked.push(request), request.kind === 'terminal-shells' ? answer.wrong : undefined),
    said: { 'terminal-shells': { shells: answer.shells ?? [] }, 'terminal-open': { terminal: { id: 't1' } } },
  });
  await done;
  return { opened: asked.find((one) => one.kind === 'terminal-open'), lists: asked.filter((one) => one.kind === 'terminal-shells').length };
};

describe('a first terminal of a window just opened', () => {
  it('has the shell chosen for new ones', async () => {
    expect((await first('/usr/bin/fish', { shells: SHELLS })).opened).toMatchObject({ project: '/work', shell: '/usr/bin/fish' });
  });

  it('has the person\'s own where the chosen one is not there any more, or cannot be asked about', async () => {
    expect((await first('/usr/bin/gone', { shells: SHELLS })).opened).not.toHaveProperty('shell');
  });

  it('has the person\'s own where the shells cannot be read', async () => {
    expect((await first('/usr/bin/fish', { wrong: 'not now' })).opened).toMatchObject({ project: '/work' });
  });

  it('asks for no list where none was chosen', async () => {
    const { opened, lists } = await first(undefined, { shells: SHELLS });
    expect(opened).toMatchObject({ project: '/work' });
    expect(lists).toBe(0);
  });
});
