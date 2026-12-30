/** Whose a connection is, in words. */

import type { SettingsView } from '@sccode/session/protocol';

import { phrase, t } from '../i18n.ts';
import { titleOf } from './known.ts';
import { tokens } from '../meters.ts';
import { hostOf } from './trouble.ts';

type Models = SettingsView['models'];
type Connection = Models[string];

// The words in this table are keys, translated where they are shown.
/** What each interface is called by those who made it: the same in every language. */
const PROTOCOLS: Readonly<Record<string, string>> = { openai: 'OpenAI Chat Completions', openai_responses: 'OpenAI Responses', anthropic: 'Anthropic Messages', 'google-genai': 'Google Gemini generateContent' };
export const protocolName = (id: string): string => PROTOCOLS[id] ?? id;
/** What it is, in the person's own language. */
const PROTOCOL_NAMES: Readonly<Record<string, string>> = { openai: phrase('Chat Completions'), openai_responses: phrase('Responses'), anthropic: phrase('Messages'), 'google-genai': phrase('generateContent') };
export const protocolSaid = (id: string): string => (PROTOCOL_NAMES[id] === undefined ? id : t(PROTOCOL_NAMES[id]));
export const isLocal = (baseUrl: string | undefined): boolean => /^https?:\/\/(?:127\.|localhost|\[::1\])/.test(baseUrl ?? '');

/** Whose a connection is: its service, this computer, or the host it answers at. */
export const whereOf = (connection: Connection): string => (connection.service === undefined ? undefined : titleOf(connection.service)) ?? (isLocal(connection.baseUrl) ? t('本机 {host}', { host: hostOf(connection.baseUrl) }) : connection.baseUrl === undefined ? protocolName(connection.protocol) : hostOf(connection.baseUrl));
/** Its own name with the service after it is the same (`nameFor`); and so is one with the service before it, as an earlier version and a file of settings name them. */
const ownName = (name: string, connection: Connection): boolean => name !== connection.model && !name.startsWith(`${connection.model} · `) && !name.endsWith(`/${connection.model}`);
function bare(name: string, connection: Connection): string {
  if (name.endsWith(`/${connection.model}`)) return connection.model;
  const after = [whereOf(connection), connection.service].map((its) => ` · ${its ?? ''}`).find((its) => its !== ' · ' && name.length > its.length && name.endsWith(its));
  return after === undefined ? name : name.slice(0, -after.length);
}
const alike = (name: string, title: string, models: Models): readonly Connection[] => Object.entries(models).flatMap(([other, its]) => (other !== name && bare(other, its) === title ? [its] : []));
/**
 * A model as it is shown where its service is said beside it: without the service before or after it. A name of the
 * person's own stands, and so does one that nothing else would tell apart from another of the same service. What is kept,
 * asked for and searched is the connection's name, whatever is shown.
 */
export function titleIn(name: string, connection: Connection | undefined, models: Models = {}): string {
  const title = connection === undefined ? name : bare(name, connection);
  return title !== name && alike(name, title, models).some((its) => whereOf(its) === whereOf(connection!)) ? name : title;
}
/** The same where nothing beside it says whose it is: with its service after it, when another is shown alike. */
export function modelTitle(name: string, models: Models = {}): string {
  const connection = models[name];
  const title = titleIn(name, connection, models);
  return title === name || alike(name, title, models).length === 0 ? title : `${title} · ${whereOf(connection!)}`;
}

/** What a model is known to read and do. */
export function factsOf(facts: { readonly window?: number | undefined; readonly output?: number | undefined; readonly pictures?: boolean | undefined; readonly thinks?: boolean | undefined }): string[] {
  return [
    facts.window === undefined ? undefined : t('上下文 {n}', { n: tokens(facts.window) }),
    facts.output === undefined ? undefined : t('输出 {n}', { n: tokens(facts.output) }),
    facts.pictures === true ? t('读取图片') : undefined,
    facts.thinks === true ? t('思考') : undefined,
  ].filter((fact) => fact !== undefined);
}
export const factsIn = (connection: Connection): string[] => factsOf({ window: connection.window, pictures: connection.sees, thinks: (connection.levels?.length ?? 0) > 0 });

/** What is said of a model under its name: whose it is, that it is the default (`usual`), the service's name for it when it goes by one of the person's own, and what it is known to do. */
export const aboutModel = (name: string, connection: Connection, usual?: string): string[] => [whereOf(connection), ...(usual === name ? [t('默认')] : []), ...(ownName(name, connection) ? [connection.model] : []), ...factsIn(connection)];
