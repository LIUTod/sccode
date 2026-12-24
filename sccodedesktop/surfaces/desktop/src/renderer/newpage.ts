/** What a new session's page offers (`newpage.tsx`): what the project's own state gives a reason for, three at most. */

import type { SessionSummary } from '@sccode/session/protocol';

import { phrase } from './i18n.ts';
import { entriesIn } from './projecttree.ts';

/** What a folder holds, as far as its first level tells: nothing yet, a program's source, or other files. */
export type FolderKind = 'empty' | 'code' | 'files';

/** What stands at the top of a program's folder: its lists of parts, its build, its usual folders. */
const MARKS = /^(package\.json|deno\.jsonc?|cargo\.toml|go\.mod|pyproject\.toml|requirements\.txt|setup\.py|pom\.xml|build\.gradle(\.kts)?|settings\.gradle(\.kts)?|cmakelists\.txt|makefile|dockerfile|composer\.json|gemfile|mix\.exs|pubspec\.yaml|tsconfig\.json|src|lib|\.git|\.github)$/i;
const SOURCE = /\.(m?[jt]sx?|cjs|py|rs|go|java|kt|swift|c|cc|cpp|h|hpp|cs|rb|php|vue|svelte|html?|css|scss|sh|ps1|sql|lua|dart|ex|scala|r|ipynb|sln|csproj|xcodeproj)$/i;
/** What the systems leave in a folder by themselves. */
const LEFT = /^(\.ds_store|thumbs\.db|desktop\.ini|\.localized)$/i;

/** From the names in it, as the window's own list of a project's folder gives them; `git`: it is under version control. */
export function kindOf(names: string, git = false): FolderKind {
  const its = entriesIn(names).filter((entry) => !LEFT.test(entry.name));
  if (its.length === 0) return 'empty';
  return git || its.some((entry) => MARKS.test(entry.name) || (!entry.folder && SOURCE.test(entry.name))) ? 'code' : 'files';
}

export interface Example {
  readonly name: string;
  readonly words: string;
}
/** Tasks to begin with, by what the folder holds: each can be done there as it is. */
export const EXAMPLES: Readonly<Record<FolderKind, readonly Example[]>> = {
  empty: [
    { name: phrase('创建网页'), words: phrase('在这个文件夹中创建一个网页，展示一份待办清单，并说明如何打开') },
    { name: phrase('编写脚本'), words: phrase('编写一个脚本，统计指定文件夹中各类文件的数量和大小，并说明如何运行') },
    { name: phrase('规划项目'), words: phrase('先询问要开发什么，再给出项目结构和实施步骤，暂不创建文件') },
  ],
  code: [
    { name: phrase('了解项目'), words: phrase('阅读这个项目，说明它的用途、目录结构和运行方式') },
    { name: phrase('检查代码'), words: phrase('检查最近的改动，列出其中的错误和风险，暂不修改') },
    { name: phrase('修复测试'), words: phrase('运行测试，找出失败的原因并修复') },
  ],
  files: [
    { name: phrase('了解文件夹'), words: phrase('阅读这个文件夹中的文件，概括每个文件的内容') },
    { name: phrase('整理文件'), words: phrase('检查这个文件夹中的文件，提出归类和命名建议，暂不移动') },
  ],
};

export type Offer =
  /** One to go on with instead. `unfinished`: its last turn failed or was cut off. */
  | { readonly what: 'session'; readonly summary: SessionSummary; readonly unfinished: boolean }
  /** So many files are not committed. */
  | { readonly what: 'changes'; readonly changed: number }
  /** Nothing was ever asked in this project: something to begin with. */
  | { readonly what: 'example'; readonly example: Example };

export interface Known {
  readonly id: string;
  readonly project: string;
  /** Every session, the latest first. */
  readonly summaries: readonly SessionSummary[];
  readonly tabs: readonly string[];
  /** Nothing where it is no repository, or git did not say in time. */
  readonly git?: { readonly branch: string; readonly ahead: number; readonly changed: number } | undefined;
  readonly kind: FolderKind;
}

/** How many there are at most. */
const MOST = 3;

/** How many of the latest are looked through for one that did not finish. */
const RECENT = 5;

export function offersOf({ id, project, summaries, tabs, git, kind }: Known): Offer[] {
  const here = summaries.filter((one) => one.id !== id && one.project === project && one.title !== '' && one.titleBy !== 'fork');
  // One that is open is a press away already; a schedule's is not the person's to go on with.
  const ones = here.filter((one) => !one.running && one.archived === undefined && one.titleBy !== 'schedule' && !tabs.includes(one.id)).slice(0, RECENT);
  const cut = ones.find((one) => one.last?.state === 'failed' || one.last?.state === 'lost');
  const summary = cut ?? ones[0];
  const known: Offer[] = [
    ...(summary === undefined ? [] : [{ what: 'session' as const, summary, unfinished: cut !== undefined }]),
    ...(git === undefined || git.changed === 0 ? [] : [{ what: 'changes' as const, changed: git.changed }]),
  ];
  const examples = here.length > 0 ? [] : EXAMPLES[kind].map((example) => ({ what: 'example' as const, example }));
  return [...known, ...examples].slice(0, MOST);
}
