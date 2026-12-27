/** The person's rule that lets all the tools of one MCP server run without asking: what it is called in, and which of the rules it is. */

import type { Response, ServiceView } from '@sccode/session/protocol';

export type Rule = Extract<Response, { rules: unknown }>['rules'][number];

/** What the rules call a server: its name; of a project's, its name and which project's (`session/services.ts`). */
export async function ruleNameOf(service: Pick<ServiceView, 'name' | 'project'>, path: string | undefined): Promise<string> {
  if (service.project !== true || path === undefined) return service.name;
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(path)));
  const mark = [...digest.slice(0, 2)].map((byte) => byte.toString(16).padStart(2, '0')).join('');
  const folder = path.split(path.startsWith('/') ? '/' : /[\\/]/).at(-2) ?? '';
  return `${service.name}@${folder}-${mark}`;
}

/** Where among the rules the one stands that lets the whole of a server run; -1: there is none. */
export const wholeAt = (rules: readonly Rule[], name: string): number => rules.findIndex((rule) => rule.allow === 'service' && rule.tool === name);
