/**
 * Which files, and which parts of them, the next commit takes. Everything that is not committed, unless the person
 * staged something by hand: then that. A file pressed is taken as it is, or left out; a part left out is kept by its
 * lines, and only while the file stays as it was looked at.
 */

import type { Chosen, FileChange, RepositoryView } from '@sccode/session/requests/changes';
import type { Stretch } from '@sccode/session/stretch';

/** A file not committed, and which state of it was listed (`session/projectfiles.ts`). */
export interface HeadFile extends FileChange {
  readonly stamp: string;
}
interface Mark {
  readonly in: boolean;
  /** Parts left out, and the state of the file they were seen in. */
  readonly without?: readonly Stretch[];
  readonly stamp?: string;
}
/** What the person pressed, by the file's name. */
export type Marks = Readonly<Record<string, Mark>>;
export type Staged = Pick<RepositoryView, 'staged' | 'partly'>;
/** `staged`: what they staged of it by hand, which is not all of it. */
export type Choice = 'all' | 'part' | 'staged' | 'none';

export function choiceOf(file: HeadFile, marks: Marks, { staged, partly }: Staged): Choice {
  const mark = marks[file.path];
  if (mark === undefined) return staged.length === 0 ? 'all' : partly.includes(file.path) ? 'staged' : staged.includes(file.path) || (file.from !== undefined && staged.includes(file.from)) ? 'all' : 'none';
  if (!mark.in) return 'none';
  return mark.without === undefined ? 'all' : mark.stamp === file.stamp ? 'part' : 'none';
}

/** These files pressed together: any of them left out, wholly or in part, and all come in; else all go out. */
export function toggled(files: readonly HeadFile[], marks: Marks, staged: Staged): Marks {
  const into = files.some((file) => choiceOf(file, marks, staged) !== 'all');
  return { ...marks, ...Object.fromEntries(files.map((file) => [file.path, { in: into } satisfies Mark])) };
}

const same = (a: Stretch, b: Stretch): boolean => a.at === b.at && a.now === b.now && a.was === b.was;

/** How much of these parts of a file is taken; of a file staged by hand that is not known part by part. */
export function partOf(file: HeadFile, parts: readonly Stretch[], marks: Marks, staged: Staged): Choice {
  const choice = choiceOf(file, marks, staged);
  if (choice !== 'part') return choice;
  const without = marks[file.path]?.without ?? [];
  const out = parts.filter((part) => without.some((one) => same(one, part))).length;
  return out === 0 ? 'all' : out === parts.length ? 'none' : 'part';
}

/** Some parts of a file pressed; `all`: every part it has. */
export function togglePart(file: HeadFile, parts: readonly Stretch[], all: readonly Stretch[], marks: Marks, staged: Staged): Marks {
  const choice = choiceOf(file, marks, staged);
  const before = choice === 'all' ? [] : choice === 'part' ? (marks[file.path]?.without ?? []) : all;
  const out = partOf(file, parts, marks, staged) === 'all';
  const without = out ? [...before, ...parts.filter((part) => !before.some((one) => same(one, part)))] : before.filter((one) => !parts.some((part) => same(one, part)));
  const mark: Mark = without.length === 0 ? { in: true } : without.length >= all.length ? { in: false } : { in: true, without, stamp: file.stamp };
  return { ...marks, [file.path]: mark };
}

/** What is asked to be committed. */
export function chosenOf(files: readonly HeadFile[], marks: Marks, staged: Staged): Chosen[] {
  return files.flatMap((file) => {
    const choice = choiceOf(file, marks, staged);
    if (choice === 'none') return [];
    const { without } = marks[file.path] ?? {};
    return [{ path: file.path, stamp: file.stamp, ...(file.from === undefined ? {} : { from: file.from }), ...(choice === 'part' && without !== undefined ? { without } : {}), ...(choice === 'staged' ? { staged: true as const } : {}) }];
  });
}
