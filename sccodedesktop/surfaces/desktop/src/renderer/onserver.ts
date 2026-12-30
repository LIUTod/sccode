/**
 * The person's servers as this window has them, and which of them a command runs on. It needs no window and no service:
 * the words for a step ask here too.
 */

import type { KnownHost, ServerComing, ServerView } from '@sccode/session/requests/servers';

import { t } from './i18n.ts';
import { live } from './live.ts';

interface Servers {
  readonly list: readonly ServerView[];
  readonly known: readonly KnownHost[];
  readonly coming?: ServerComing | undefined;
  /** The one whose page is open. */
  readonly open?: string | undefined;
  readonly adding: boolean;
  /** Why what was typed is no address, or is there already. */
  readonly notAdded?: string | undefined;
}
export const servers = live<Servers>({ list: [], known: [], adding: false });

/** Options of ssh that take what comes after them. */
const TAKES = 'BbcDEeFIiJLlmOoPpQRSWw';
/** The host and the rest of a line that is one call of ssh; undefined: it is another command, or more than that one. */
export function sshOf(line: string): { readonly host: string; readonly command: string } | undefined {
  let rest = /^ssh\s+([\s\S]+)$/.exec(line.trim())?.[1];
  while (rest?.startsWith('-') === true) {
    const [, option, after] = /^(\S+)\s+([\s\S]+)$/.exec(rest) ?? [];
    rest = option !== undefined && option.length === 2 && TAKES.includes(option[1]!) ? /^\S+\s+([\s\S]+)$/.exec(after!)?.[1] : after;
  }
  const [, host, there] = /^(\S+)\s+([\s\S]+)$/.exec(rest ?? '') ?? [];
  if (host === undefined || there === undefined) return undefined;
  // Cut short, a quote may have no end.
  const single = /^'((?:[^']|'\\'')*)'?$/.exec(there)?.[1];
  if (single !== undefined) return { host, command: single.replaceAll("'\\''", "'") };
  const double = /^"((?:[^"\\]|\\[\s\S])*)"?$/.exec(there)?.[1];
  if (double !== undefined) return { host, command: double.replace(/\\(["\\$`])/g, '$1') };
  return /['"|;&<>\n]/.test(there) ? undefined : { host, command: there };
}
const hostIn = (address: string): string => address.slice(address.lastIndexOf('@') + 1).replace(/^\[(.*)\](?::\d+)?$/, '$1').replace(/^([^:]*):\d+$/, '$1');
/** A command that runs on one of the servers: which, and what runs there. */
export function onServer(command: string): { readonly server: string; readonly command: string } | undefined {
  if (!command.trimStart().startsWith('ssh ')) return undefined;
  const found = sshOf(command);
  const host = found === undefined ? '' : hostIn(found.host);
  const one = found === undefined ? undefined : servers.get().list.find(({ name, address }) => name === found.host || (host !== '' && (host === name || host === hostIn(address))));
  return found === undefined || one === undefined ? undefined : { server: one.name, command: found.command };
}
/** A step in one line of words, `运行 pnpm test`: one that runs on a server says on which. */
export function stepLine({ verb, object }: { readonly verb: string; readonly object: string }): string {
  const far = onServer(object);
  return far === undefined ? `${verb} ${object}`.trim() : t('在 {name} 上{verb} {command}', { name: far.server, verb, command: far.command });
}
