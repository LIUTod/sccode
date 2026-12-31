/** What a new session's page has of a project (`newpage.tsx`): its latest sessions, or tasks to begin with. */

import type { SessionSummary } from '@sccode/session/protocol';

import { projectOf } from './belongs.ts';
import { hasFailed } from './historyrows.ts';
import { phrase } from './i18n.ts';
import type { Entry } from './projecttree.ts';

/** What a folder holds, as far as its first level tells: nothing yet, a program's source, or other files. */
export type FolderKind = 'empty' | 'code' | 'files';

/** What stands at the top of a program's folder: its lists of parts, its build, its usual folders. */
const MARKS = /^(package\.json|deno\.jsonc?|cargo\.toml|go\.mod|pyproject\.toml|requirements\.txt|setup\.py|pom\.xml|build\.gradle(\.kts)?|settings\.gradle(\.kts)?|cmakelists\.txt|makefile|dockerfile|composer\.json|gemfile|mix\.exs|pubspec\.yaml|tsconfig\.json|src|lib|\.git|\.github)$/i;
const SOURCE = /\.(m?[jt]sx?|cjs|py|rs|go|java|kt|swift|c|cc|cpp|h|hpp|cs|rb|php|vue|svelte|html?|css|scss|sh|ps1|sql|lua|dart|ex|scala|r|ipynb|sln|csproj|xcodeproj)$/i;
/** What the systems leave in a folder by themselves. */
const LEFT = /^(\.ds_store|thumbs\.db|desktop\.ini|\.localized)$/i;

/** From what is in it, as the window's own list of a project's folder gives it; `git`: it is under version control. */
export function kindOf(names: readonly Entry[], git = false): FolderKind {
  const its = names.filter((entry) => !LEFT.test(entry.name));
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

/** So many of the latest sessions stand there. */
const MOST = 3;
/** So many of them are looked through for one that did not finish: it has a place among those shown. */
const RECENT = 5;

/**
 * The latest sessions of a project, for a new one's page: those that can be gone on with there, a schedule's own, those
 * sccode learned in and those nothing was said in left out; and how many it has in all. `id`: the new one.
 */
export function lastOf({ id, project, summaries }: { readonly id: string; readonly project: string; /** Every session, the latest first. */ readonly summaries: readonly SessionSummary[] }): { readonly last: readonly SessionSummary[]; readonly all: number } {
  const here = summaries.filter((one) => one.id !== id && one.archived === undefined && projectOf(one) === project);
  const ones = here.filter((one) => one.title !== '' && one.titleBy !== 'fork' && one.titleBy !== 'schedule' && one.titleBy !== 'learning').slice(0, RECENT);
  const cut = ones.find(hasFailed);
  const last = cut === undefined || ones.indexOf(cut) < MOST ? ones.slice(0, MOST) : [...ones.slice(0, MOST - 1), cut];
  return { last, all: here.length };
}
