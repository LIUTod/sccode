/** Folders that hold more than a project are known by where they are. */

import { mkdirSync, mkdtempSync, rmSync, symlinkSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { dirname, join, parse } from 'node:path';

import { afterAll, describe, expect, it } from 'vitest';

import { wideOf } from './wide.ts';

const root = mkdtempSync(join(tmpdir(), 'sccode-wide-'));
afterAll(() => rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }));

describe('a folder that is no project', () => {
  it('a whole disk; the person\'s own folder and those it is in, also through a link; not a folder in it', () => {
    const [person, project, link] = [join(root, 'users', 'someone'), join(root, 'users', 'someone', 'code'), join(root, 'link')];
    mkdirSync(project, { recursive: true });
    symlinkSync(person, link, 'junction');
    expect([parse(process.cwd()).root, person, join(root, 'users'), root, link].map((path) => wideOf(path, person))).toEqual(['root', 'person', 'person', 'person', 'person']);
    expect([project, join(link, 'code'), join(root, 'users', 'other')].map((path) => wideOf(path, person))).toEqual([undefined, undefined, undefined]);
  });

  it('without a word of whose, the one who runs this', () => {
    expect([wideOf(homedir()), wideOf(dirname(homedir()))]).toEqual(['person', 'person']);
  });
});
