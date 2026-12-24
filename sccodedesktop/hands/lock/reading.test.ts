/** A command line read into the commands it runs (`reading.ts`): what the lock may say about a command rests on this. */

import { describe, expect, it } from 'vitest';

import { commandsIn } from './reading.ts';
import { random, written } from './testing.ts';

const texts = (line: string): string[][] | undefined => commandsIn(line)?.map((one) => one.words.map((word) => word.text));

const WORDS = ['git', 'push', 'rm', '-rf', 'a b', "it's", '$HOME', '`x`', 'src/a.ts', '--force', '中文 路径', '; rm -rf /', '&&', 'a"b', '*', '\\', '#', '(x)', 'line\nbreak', '~', '>', '', '{a,b}'];

describe('a command line, read', () => {
  it('its commands, each as its words', () => {
    expect(texts('git push origin main')).toEqual([['git', 'push', 'origin', 'main']]);
    expect(texts('cd web && pnpm test; echo "a; b" | wc -l || true &')).toEqual([['cd', 'web'], ['pnpm', 'test'], ['echo', 'a; b'], ['wc', '-l'], ['true']]);
    expect(commandsIn('a && b | c; d')?.map((one) => one.then)).toEqual(['&&', '|', ';', '']);
    expect(texts('git commit -m "drop the push; rm -rf /" # rm -rf x')).toEqual([['git', 'commit', '-m', 'drop the push; rm -rf /']]);
    expect(texts('')).toEqual([]);
  });

  it('redirections are not words of a command, nor the number before one', () => {
    expect(texts('make > out.log 2>&1 < in')).toEqual([['make']]);
    expect(texts('make &>/dev/null; echo 2 > two')).toEqual([['make'], ['echo', '2']]);
  });

  it('loops, conditions and subshells hold commands of their own', () => {
    expect(texts('if [ -f a ]; then rm a; fi')).toEqual([['[', '-f', 'a', ']'], ['rm', 'a']]);
    expect(texts('for f in *.log; do rm "$f"; done')).toEqual([['for', 'f', 'in', '*.log'], ['rm', '${f}']]);
    const inside = commandsIn('(cd web && rm x); rm y')!;
    expect(inside.map((one) => one.within.length)).toEqual([1, 1, 0]);
    expect(texts('echo $(git rev-parse HEAD) `date`')).toEqual([['echo', '', ''], ['git', 'rev-parse', 'HEAD'], ['date']]);
  });

  it('a here-document is the input of the command it is written after, not a command', () => {
    const [sql, after] = commandsIn("psql shop <<'SQL'\nDROP TABLE orders;\nSQL\necho done")!;
    expect(sql!.input).toBe('DROP TABLE orders;');
    expect(after!.words.map((word) => word.text)).toEqual(['echo', 'done']);
  });

  it('the commands in a here-document whose mark is written plain are run; with a quoted mark it is text', () => {
    const body = 'one $(rm -rf a) `rm b` \\$(rm c) it\'s ${X:-$(rm d)}';
    expect(texts(`cat <<EOF > out\n${body}\nEOF\necho done`)).toEqual([['cat'], ['rm', '-rf', 'a'], ['rm', 'b'], ['rm', 'd'], ['echo', 'done']]);
    for (const mark of ["'EOF'", '"EOF"', '\\EOF']) expect(texts(`cat <<${mark} > out\n${body}\nEOF\necho done`)).toEqual([['cat'], ['echo', 'done']]);
    // One that is not closed in the text does not take what comes after for its own, and the rest is still read.
    expect(texts('cat <<EOF\n$(rm a\nEOF\nrm b')).toEqual([['cat'], ['rm', 'b']]);
    expect(texts('cat <<EOF\nit`s\nEOF\nrm b')).toEqual([['cat'], ['rm', 'b']]);
  });

  it('a command that stands in for a value that is not there is found', () => {
    expect(texts('echo "${A:-$(rm a)}" ${B:=`rm b`} ${C:-${D}}')).toEqual([['echo', '${A:-$(rm a)}', '${B:=`rm b`}', '${C:-${D}}'], ['rm', 'a'], ['rm', 'b']]);
    expect(commandsIn('echo ${A')).toBeUndefined();
  });

  it('what only the shell knows is said to be open, with the variables named in it', () => {
    const [rm] = commandsIn('rm -rf "$DIR/x" ~/a *.log ${A:-b}')!;
    const [, , named, tilde, pattern, other] = rm!.words;
    expect(named).toMatchObject({ text: '${DIR}/x', open: true, only: true, names: ['DIR'] });
    expect(tilde).toMatchObject({ text: '~/a', tilde: true, open: false });
    expect(pattern).toMatchObject({ pattern: true, open: false });
    expect(other).toMatchObject({ open: true, only: false });
  });

  it('a quote that never closes cannot be read', () => {
    expect(commandsIn('echo "a')).toBeUndefined();
    expect(commandsIn("echo 'a")).toBeUndefined();
    expect(commandsIn('echo $(date')).toBeUndefined();
  });

  it('PowerShell keeps its backslashes: they are part of a path there', () => {
    expect(commandsIn('Remove-Item -Recurse C:\\data\\old', 'powershell')?.[0]?.words.at(-1)?.text).toBe('C:\\data\\old');
  });

  it('any words, written any way and joined any way, are read back as they are', () => {
    for (let seed = 1; seed <= 400; seed += 1) {
      const next = random(seed);
      const joins = [' && ', ' || ', '; ', ' | ', '\n', ' & '] as const;
      const commands = Array.from({ length: 1 + Math.floor(next() * 4) }, () => ['run', ...Array.from({ length: Math.floor(next() * 5) }, () => WORDS[Math.floor(next() * WORDS.length)]!)]);
      let line = '';
      const at: number[] = [];
      commands.forEach((words, index) => {
        if (index > 0) line += joins[Math.floor(next() * joins.length)]!;
        at.push(line.length);
        line += words.map((word, n) => (n === 0 ? word : written(word, next))).join(next() < 0.2 ? '  ' : ' ');
      });
      const read = commandsIn(line);
      expect(read?.map((one) => one.words.map((word) => word.text)), `seed ${String(seed)}: ${line}`).toEqual(commands);
      expect(read?.map((one) => one.start), `seed ${String(seed)}`).toEqual(at);
      expect(read?.every((one) => one.words.every((word) => !word.open)), `seed ${String(seed)}: nothing open in ${line}`).toBe(true);
    }
  });

  it('any text at all ends, and what it finds stands where it says', () => {
    const pieces = ['rm', ' ', '"', "'", '\\', '$(', ')', '`', '<<EOF', '\n', 'EOF', ';', '&&', '|', '(', '{', '}', '#', '~', '*', '$X', '${', '>', '2>&1', '中'];
    for (let seed = 1; seed <= 600; seed += 1) {
      const next = random(seed);
      const line = Array.from({ length: Math.floor(next() * 14) }, () => pieces[Math.floor(next() * pieces.length)]!).join('');
      const read = commandsIn(line);
      for (const one of read ?? []) {
        expect(one.start, `seed ${String(seed)}: ${line}`).toBeLessThanOrEqual(one.end);
        expect(one.end).toBeLessThanOrEqual(line.length);
        expect(one.words.length).toBeGreaterThan(0);
      }
    }
  });
});
