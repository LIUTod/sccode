/** The self-test's stand-in for a code host's command line tool: signed in at one host that is not there, where a request can be made, is checked, fails and is commented on. Nothing is run and nothing asked over a network. */

import type { HostSetup } from '@sccode/session';

const HOST = 'github.example.com';
const signedOut = { code: 4, said: 'To get started with GitHub CLI, please run:  gh auth login' };

/** The requests made, by branch; how often each was read since. */
const made = new Map<string, { readonly number: number; readonly title: string; reads: number }>();
const page = (number: number): string => `https://${HOST}/team/example/pull/${String(number)}`;
const flag = (args: readonly string[], name: string): string => args.find((arg) => arg.startsWith(`--${name}=`))?.slice(name.length + 3) ?? '';

function checks(over: boolean): readonly object[] {
  const one = (name: string, databaseId: number, conclusion: string | null) => ({
    __typename: 'CheckRun', name, databaseId, status: conclusion === null ? 'IN_PROGRESS' : 'COMPLETED', conclusion, startedAt: '2026-12-01T00:00:00Z', detailsUrl: `https://${HOST}/team/example/actions/runs/1/job/${String(databaseId)}`,
    checkSuite: { app: { slug: 'github-actions' }, workflowRun: { event: 'pull_request', workflow: { name: 'CI' } } },
  });
  return [one('lint', 1, 'SUCCESS'), one('test (macos)', 2, over ? 'SUCCESS' : null), one('test (windows)', 3, over ? 'FAILURE' : null), one('docs', 4, 'SKIPPED')];
}
const written = (id: string, login: string, body: string, minute: number) => ({ id, author: { login }, body, createdAt: `2026-12-01T00:${String(minute).padStart(2, '0')}:00Z`, url: `${page(12)}#${id}`, viewerDidAuthor: login === 'person', isMinimized: false });
const LOG = [
  '##[group]Run pnpm test',
  ' ✓ src/config.test.ts (4 tests) 12ms',
  ' ❯ src/auth/session.test.ts (3 tests | 1 failed) 5041ms',
  '   × renews within the time set',
  '     → Test timed out in 5000ms.',
  '##[error]Process completed with exit code 1.',
  'Post job cleanup.',
].map((line) => `2026-12-01T00:00:01.0000000Z ${line}`).join('\n');

async function gh(args: readonly string[], input: string): Promise<{ readonly code: number; readonly out?: string; readonly said?: string }> {
  await new Promise((done) => setTimeout(done, 200));
  const host = args[0] === 'auth' ? args[3] : args[0] === 'api' ? flag(args, 'hostname') : HOST;
  if (host !== HOST) return signedOut;
  if (args[0] === 'auth') return { code: 0 };
  if (args[0] === 'pr') {
    const number = 12 + made.size;
    made.set(flag(args, 'head'), { number, title: flag(args, 'title'), reads: 0 });
    return { code: 0, out: `${page(number)}\n` };
  }
  if (args.at(-1) !== 'graphql') return { code: 0, out: LOG };
  const { variables } = JSON.parse(input) as { readonly variables: { readonly branch?: string; readonly number?: number } };
  if (variables.branch !== undefined) {
    const its = made.get(variables.branch);
    return { code: 0, out: JSON.stringify({ data: { repository: { pullRequests: { nodes: its === undefined ? [] : [{ number: its.number, state: 'OPEN', headRefOid: '', headRepositoryOwner: { login: 'team' } }] }, parent: null } } }) };
  }
  const [branch, its] = [...made].find(([, one]) => one.number === variables.number)!;
  its.reads += 1;
  if (branch.includes('offline')) return { code: 1, said: `error connecting to ${HOST}\ncheck your internet connection` };
  // Its checks run when it is looked at first, and are over the next time.
  const over = its.reads > 1;
  const talk = (path: string, line: number, isOutdated: boolean, comments: readonly object[]) => ({ isResolved: false, isOutdated, path, line: isOutdated ? null : line, originalLine: line, comments: { nodes: comments } });
  const pullRequest = {
    title: its.title, state: 'OPEN', isDraft: false, headRefOid: 'c0ffee1'.padEnd(40, '0'),
    commits: { nodes: [{ commit: { statusCheckRollup: { contexts: { totalCount: 4, nodes: checks(over) } } } }] },
    comments: { nodes: over ? [written('c1', 'linxi', '默认 5 秒的依据是什么？请写进说明。', 3)] : [] },
    reviews: { nodes: [] },
    reviewThreads: { nodes: over ? [talk('src/auth/session.ts', 21, false, [written('n1', 'zhou', '超时之后没有取消原来的请求，连接会一直占用。', 5), written('n2', 'person', '收到，稍后处理。', 6)])] : [] },
  };
  return { code: 0, out: JSON.stringify({ data: { repository: { pullRequest } } }) };
}

export const standIns: NonNullable<HostSetup['tools']> = { gh, glab: async () => signedOut };
