import { describe, expect, it } from 'vitest';

import { gitStateOf } from './gitstate.ts';

describe('a project’s git state for the title bar (prototype 1.2)', () => {
  it('the branch, how far ahead of its upstream, how many paths are not committed', () => {
    expect(gitStateOf('## main...origin/main [ahead 2]\n M src/a.ts\n?? new.ts\nA  added.ts\n')).toEqual({ branch: 'main', ahead: 2, changed: 3 });
    expect(gitStateOf('## feature/login\n')).toEqual({ branch: 'feature/login', ahead: 0, changed: 0 });
    expect(gitStateOf('## main...origin/main [ahead 1, behind 3]\n')).toEqual({ branch: 'main', ahead: 1, changed: 0 });
  });

  it('a repository with no commits yet, and a detached head', () => {
    expect(gitStateOf('## No commits yet on main\n?? a\n')).toEqual({ branch: 'main', ahead: 0, changed: 1 });
    expect(gitStateOf('## HEAD (no branch)\n')).toEqual({ branch: 'HEAD', ahead: 0, changed: 0 });
  });

  it('a repository inside the project is not a file of it', () => {
    expect(gitStateOf('## main\n?? inner/\n?? "\\350\\257\\264/"\n?? new/a.ts\n')).toMatchObject({ changed: 1 });
  });

  it('nothing it can read is not a state', () => {
    expect(gitStateOf('')).toBeUndefined();
  });
});
