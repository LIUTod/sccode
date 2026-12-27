/** The person's rule that lets all the tools of one MCP server run without asking: what it is called in, and which of the rules it is. */

import type { Response, ServiceView } from '@sccode/session/protocol';

export type Rule = Extract<Response, { rules: unknown }>['rules'][number];

/** What the rules call a server, as the host says it; undefined of a project's when the host, from before this version and still running, does not. */
export const ruleNameOf = (service: Pick<ServiceView, 'name' | 'project'> & { readonly ruled?: string }): string | undefined => service.ruled ?? (service.project === true ? undefined : service.name);

/** Where among the rules the one stands that lets the whole of a server run; -1: there is none. */
export const wholeAt = (rules: readonly Rule[], name: string): number => rules.findIndex((rule) => rule.allow === 'service' && rule.tool === name);
