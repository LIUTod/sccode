import { afterEach, describe, expect, it } from 'vitest';

import { alike, askedFor, commandPieces, consequence, countOf, follows, keptIn, keptParts, placed, type Danger } from './approving.ts';
import { setPrefs } from './prefs.ts';
import type { Question } from './store.ts';

afterEach(() => setPrefs({ language: 'zh' }));

const danger = (kind: Danger['kind'], what: readonly string[], why?: Danger['why']): Danger => ({ kind, start: 0, end: 1, what, ...(why === undefined ? {} : { why }) });
const ask = (question: number, text: string, more: Partial<Question> = {}): Question => ({ question, session: 's', kind: 'key', text, ...more });

describe('what is asked for, as the card shows it', () => {
  it('what is typed into a program names its terminal, in the window’s language; the rest stays as the lock says it', () => {
    expect(askedFor('type into a program: review-bot (terminal 2): y')).toEqual({ what: 'type', subject: '2 号终端 · review-bot：y' });
    expect(askedFor('run: pnpm test')).toEqual({ what: 'run', subject: 'pnpm test' });
    expect(askedFor('act on a page: click e12 (button "开始") on page 1, file:///p/index.html')).toMatchObject({ what: 'page', subject: '点击按钮「开始」' });
    expect(askedFor('act on a page: click e12 (generic "") on page 1, file:///p/index.html').subject).toBe('点击元素 e12');
    expect(askedFor('act on a page: something new')).toEqual({ what: 'page', subject: 'something new' });
    setPrefs({ language: 'en' });
    expect(askedFor('type into a program: review-bot (terminal 2): y').subject).toBe('Terminal 2 · review-bot: y');
  });
});

describe('what a command that cannot be taken back does, in one sentence', () => {
  it('names what goes, and for a delete why an undo does not bring it back', () => {
    expect(consequence(danger('delete', ['data/'], 'ignored'))).toEqual({ said: '将删除 data/，无法撤销', why: '在 .gitignore 中，撤销时不会还原' });
    expect(consequence(danger('delete', ['~/notes/', '~/a.txt'], 'outside'))).toEqual({ said: '将删除 ~/notes/、~/a.txt，无法撤销', why: '在项目之外，撤销时不会还原' });
    expect(consequence(danger('delete', ['a', 'b', 'c', 'd', 'e'], 'not-kept')).said).toBe('将删除 a、b、c 等 5 项，无法撤销');
    expect(consequence(danger('delete', [], 'ignored')).said).toBe('将删除文件，无法撤销；命令中未写明是哪些');
  });

  it('every kind has a sentence, with and without a name, in both languages', () => {
    const kinds: readonly Danger['kind'][] = ['delete', 'force-push', 'remote', 'history', 'stash', 'database', 'volume', 'publish', 'disk'];
    for (const language of ['zh', 'en'] as const) {
      setPrefs({ language });
      for (const kind of kinds) {
        for (const what of [['x'], []]) {
          const { said } = consequence(danger(kind, what));
          expect(said.length, kind).toBeGreaterThan(6);
          expect(said, kind).not.toContain('{');
        }
      }
    }
  });
});

describe('the command with its parts told apart', () => {
  it('what cannot be taken back over what made it ask, the rest as it is; every character once', () => {
    const line = 'cd x && rm -rf data && git push';
    const pieces = commandPieces(line, [{ start: 23, end: 31 }], [{ start: 8, end: 19 }]);
    expect(pieces).toEqual([{ text: 'cd x && ' }, { text: 'rm -rf data', as: 'danger' }, { text: ' && ' }, { text: 'git push', as: 'asked' }]);
    expect(commandPieces(line, [{ start: 0, end: 31 }], [{ start: 8, end: 19 }]).map((one) => one.text).join('')).toBe(line);
    expect(commandPieces('ls', undefined, undefined)).toEqual([{ text: 'ls' }]);
    // Places outside the line change nothing.
    expect(commandPieces('ls', [{ start: 5, end: 9 }], [])).toEqual([{ text: 'ls' }]);
  });

  it('what a rule would keep of it, the whole and within one of its parts', () => {
    const line = 'git commit -am x && git push';
    const kept = keptIn(line, 'commands beginning "git commit"\ncommands beginning "git push"');
    expect(kept).toEqual([{ start: 0, end: 10 }, { start: 20, end: 28 }]);
    expect(keptParts(line, 0, kept)).toEqual([{ text: 'git commit', kept: true }, { text: ' -am x && ', kept: false }, { text: 'git push', kept: true }]);
    expect(keptParts('x && git', 15, kept)).toEqual([{ text: 'x && ', kept: false }, { text: 'git', kept: true }]);
    // Whole words only, and nothing where the line has them otherwise or the rule is for no command.
    expect(keptIn('scp a b && cp a b', 'commands beginning "cp"')).toEqual([{ start: 11, end: 13 }]);
    expect(keptIn('git -C x push', 'commands beginning "git push"')).toEqual([]);
    expect(keptIn('a (b', 'commands beginning "a (b", run without the lock')).toEqual([{ start: 0, end: 4 }]);
    expect(keptIn('x', 'writing in /x')).toEqual([]);
    expect(keptIn('x', undefined)).toEqual([]);
  });
});

describe('several waiting', () => {
  it('are counted from the first of the row to the last, those answered with them', () => {
    let row = countOf(undefined, [1, 2, 3]);
    expect([row.at, row.of]).toEqual([1, 3]);
    row = countOf(row, [2, 3]);
    expect([row.at, row.of]).toEqual([2, 3]);
    row = countOf(row, [2, 3, 4]);
    expect([row.at, row.of]).toEqual([2, 4]);
    expect(placed(row, [2, 3, 4], 4)).toMatchObject({ at: 4, of: 4 });
    expect(placed(row, [2, 3, 4], 9)).toMatchObject({ at: 2, of: 4 });
    row = countOf(row, []);
    row = countOf(row, [5]);
    expect([row.at, row.of]).toEqual([1, 1]);
  });

  it('one answered, the one under it is next; the last one answered, the one over it', () => {
    expect(follows([1, 2, 3], 2, [1, 3])).toBe(3);
    expect(follows([1, 2, 3], 3, [1, 2])).toBe(2);
    expect(follows([1, 2, 3], 1, [3])).toBe(3);
    expect(follows([1, 2, 3], 1, [3, 4])).toBe(3);
    // None of that list is left, or it was not in it: whatever stands first.
    expect(follows([1, 2, 3], 2, [7])).toBeUndefined();
    expect(follows([4, 5], 2, [4, 5])).toBeUndefined();
  });

  it('together only with those of the same kind, and never what cannot be taken back', () => {
    const run = ask(1, 'run: pnpm test');
    const waiting = [run, ask(2, 'run: pnpm lint'), ask(3, 'write: /p/a.ts'), ask(4, 'cannot be taken back: rm -rf data', { dangers: [danger('delete', ['data'])] }), ask(5, 'which one?', { kind: 'answer' }), ask(6, 'reaches beyond this computer: git push')];
    expect(alike(waiting, run).map((one) => one.question)).toEqual([1, 2]);
    expect(alike(waiting, waiting[3]!)).toEqual([]);
    expect(alike(waiting, waiting[2]!).map((one) => one.question)).toEqual([3]);
  });
});
