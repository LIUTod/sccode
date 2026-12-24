/** What in the input is a command of the person's own, and what Escape stops. */

import { describe, expect, it } from 'vitest';

import { stopsFirst, typedOwn } from './ownrun.ts';
import type { Line } from './store.ts';

describe('a command typed in the input', () => {
  it('begins with ! at the very start, the command right after it', () => {
    expect(typedOwn('!npm test')).toBe('npm test');
    expect(typedOwn('!./脚本.sh 参数 ')).toBe('./脚本.sh 参数');
    expect(typedOwn('!cat <<END\n一\nEND')).toBe('cat <<END\n一\nEND');
    expect(typedOwn('!$EDITOR a')).toBe('$EDITOR a');
    expect(typedOwn('!(cd a && ls)')).toBe('(cd a && ls)');
  });

  it('the sign an input method writes is the same one', () => {
    expect(typedOwn('！git status')).toBe('git status');
  });

  it('is text with a space after the sign, inside a sentence, alone, or where no command begins', () => {
    for (const text of ['! npm test', '！ 注意', 'run !npm', ' !npm test', '!', '!!', '!!!', '！！', '!重要：先别发布', '！好的', '', '!\nls']) expect(typedOwn(text), text).toBeUndefined();
  });
});

describe('what Escape stops', () => {
  const at = '2026-12-23T00:00:00.000Z';
  const lines = (...all: object[]): Line[] => all.map((fact, line) => ({ at, line, ...fact }) as Line);
  const turn = { kind: 'turn-start', n: 1, after: 0, by: 'person' };
  const command = (id: string): object => ({ kind: 'command', id, command: 'sleep 9', cwd: '/p', by: 'person' });
  const end = (id: string): object => ({ kind: 'command-end', id, ok: true });

  it('what was begun last, of the turn and the commands that run', () => {
    expect(stopsFirst(lines(turn), true)).toBe('turn');
    expect(stopsFirst(lines(turn, command('p1')), true)).toEqual({ command: 'p1' });
    expect(stopsFirst(lines(command('p1'), turn), true)).toBe('turn');
    expect(stopsFirst(lines(command('p1'), command('p2')), false)).toEqual({ command: 'p2' });
    expect(stopsFirst(lines(command('p1'), command('p2'), end('p2')), false)).toEqual({ command: 'p1' });
    expect(stopsFirst(lines(turn, command('p1'), end('p1')), true)).toBe('turn');
    expect(stopsFirst(lines(command('p1'), end('p1')), false)).toBeUndefined();
    expect(stopsFirst([], false)).toBeUndefined();
  });
});
