/** Whose a connection is, in words. */

import type { SettingsView } from '@sccode/session/protocol';

import { phrase, t } from '../i18n.ts';
import { titleOf } from './known.ts';
import { hostOf } from './trouble.ts';

// The words in this table are keys, translated where they are shown.
const PROTOCOL_NAMES: Readonly<Record<string, string>> = { openai: phrase('聊天补全'), openai_responses: phrase('响应接口'), anthropic: phrase('消息接口'), 'google-genai': phrase('内容生成接口') };
export const protocolName = (id: string): string => (PROTOCOL_NAMES[id] === undefined ? id : t(PROTOCOL_NAMES[id]));
export const isLocal = (baseUrl: string | undefined): boolean => /^https?:\/\/(?:127\.|localhost|\[::1\])/.test(baseUrl ?? '');

/** Whose a connection is: its service, this computer, or the host it answers at. */
export const whereOf = (connection: SettingsView['models'][string]): string => (connection.service === undefined ? undefined : titleOf(connection.service)) ?? (isLocal(connection.baseUrl) ? t('本机 {host}', { host: hostOf(connection.baseUrl) }) : connection.baseUrl === undefined ? protocolName(connection.protocol) : hostOf(connection.baseUrl));
/** What is said of a model beside its name: whose it is, that it is the default (`usual`), and the service's name for it when it goes by another (its own name with the service after it is the same: `nameFor`). */
export const aboutModel = (name: string, connection: SettingsView['models'][string], usual?: string): string[] => [whereOf(connection), ...(usual === name ? [t('默认')] : []), ...(name === connection.model || name.startsWith(`${connection.model} · `) ? [] : [connection.model])];
