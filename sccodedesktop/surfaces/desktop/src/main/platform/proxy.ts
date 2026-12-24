import { session } from 'electron';

/**
 * The system's proxy, for this process's own network calls (an update, where the browser's network cannot reach it): an
 * app opened from the Dock or the Start menu does not get the variables a terminal has. Variables already set (opened
 * from a terminal) are kept. The service follows the system's proxy itself (`ways.ts`, `session/systemproxy.ts`).
 */
export async function proxyEnvironment(): Promise<Record<string, string>> {
  if (process.env['HTTPS_PROXY'] !== undefined || process.env['https_proxy'] !== undefined) return {};
  const resolved = await session.defaultSession.resolveProxy('https://example.com').catch(() => 'DIRECT');
  const found = /^(PROXY|HTTPS)\s+([^;\s]+)/.exec(resolved);
  if (found === null) return {};
  const url = `${found[1] === 'HTTPS' ? 'https' : 'http'}://${found[2]!}`;
  return { HTTPS_PROXY: url, HTTP_PROXY: url, NO_PROXY: 'localhost,127.0.0.1,::1' };
}
