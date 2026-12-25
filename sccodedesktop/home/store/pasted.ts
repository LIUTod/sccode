/**
 * Outside services as people have them: copied from a page or another agent's file, whole or a piece of it, with the
 * comments and the commas people leave in. And a command line as one text, the way people write one.
 */

import { serviceFrom, servicesFrom, type Services, type ServiceSettings } from './services.ts';

const QUOTED = String.raw`("(?:[^"\\]|\\[^])*")`;
const LEFT_IN = new RegExp(String.raw`${QUOTED}|'((?:[^'\\]|\\[^])*)'|//[^\n]*|/\*[^]*?\*/`, 'g');
const LOOSE = new RegExp(String.raw`${QUOTED}|,(\s*[}\]])|([{,]\s*)([A-Za-z_$][\w$]*)(?=\s*:)`, 'g');
/** The text as JSON has it: comments and trailing commas gone, single quotes made double, names in them. What is inside quotes is left as it is. */
export const plainJson = (text: string): string =>
  text
    .replace(LEFT_IN, (_whole, quoted: string | undefined, single: string | undefined) => quoted ?? (single === undefined ? '' : `"${single.replace(/\\([^])|"/g, (part, after: string | undefined) => (after === "'" ? "'" : after === undefined ? '\\"' : part))}"`))
    .replace(LOOSE, (_whole, quoted: string | undefined, end: string | undefined, before: string | undefined, name: string | undefined) => quoted ?? end ?? `${before!}"${name!}"`);

const parsed = (text: string): unknown => {
  for (const one of [text, `{${text}}`]) {
    try {
      return JSON.parse(plainJson(one)) as unknown;
    } catch {
      // As the next reads it.
    }
  }
  return undefined;
};

const isMap = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);

/** The words of a package's name or an address that say nothing of whose service it is. */
const COMMON = /^(?:mcp|server|servers|api|www|app|com|remote|latest|the)$/i;
/** What code would call a service that has no name: from the package it runs, or the site it is at. */
function nameFor(settings: ServiceSettings): string {
  if ('url' in settings) {
    try {
      const hosts = new URL(settings.url).hostname.split('.');
      return hosts.slice(0, -1).find((part) => !COMMON.test(part)) ?? hosts[0]!;
    } catch {
      return 'service';
    }
  }
  const words = [...(settings.args ?? []), settings.command].filter((word) => !word.startsWith('-') && !/^(?:run|exec|dlx|x|tool|start)$/.test(word));
  const packaged = words.find((word) => /mcp|server/i.test(word)) ?? words[0] ?? settings.command;
  const last = packaged.replace(/[@:](?:[\w.]*)$/, '').split(/[\\/]/).at(-1)!.replace(/\.\w+$/, '');
  return last.split(/[-_.]/).filter((part) => part !== '' && !COMMON.test(part)).join('-') || last;
}
/** Only what code can write as a name (`mcp.<name>.<tool>`). */
const callable = (name: string): string => name.replace(/[^A-Za-z0-9_-]+/g, '_').replace(/^_+|_+$/g, '');

/** The services in a pasted text, each by a name code can call; what is wrong with the text when there are none. */
export function pastedServices(text: string): Services | 'empty' | 'not-json' | 'nothing' {
  const given = text.replace(/^\uFEFF/, '').trim().replace(/^```\w*\s*\n([\s\S]*?)\n?```$/, '$1').trim();
  if (given === '') return 'empty';
  if (/^https?:\/\/\S+$/.test(given)) {
    const settings = { url: given };
    return { services: { [callable(nameFor(settings)) || 'service']: settings }, problems: {} };
  }
  let raw = parsed(given);
  if (raw === undefined) return 'not-json';
  if (isMap(raw) && isMap(raw['mcp'])) raw = raw['mcp'];
  let found = servicesFrom(raw);
  if (found === undefined && isMap(raw)) {
    const alone = serviceFrom(raw);
    if (typeof alone !== 'string') found = { services: { '': alone }, problems: {} };
    // Entries by their names, without what holds them.
    else if (Object.values(raw).some((entry) => isMap(entry) && typeof serviceFrom(entry) !== 'string')) found = servicesFrom({ servers: raw });
  }
  if (found === undefined || Object.keys(found.services).length + Object.keys(found.problems).length === 0) return 'nothing';
  const services: Record<string, ServiceSettings> = {};
  for (const [name, settings] of Object.entries(found.services)) {
    const base = callable(name) || callable(nameFor(settings)) || 'service';
    let free = base;
    for (let more = 2; free in services; more += 1) free = `${base}_${String(more)}`;
    services[free] = settings;
  }
  return { services, problems: found.problems };
}

/** The words of a command line. Quotes hold a word together; a backslash is only itself, except before a quote in double quotes. */
export function splitLine(line: string): string[] {
  return [...line.matchAll(/(?:[^\s"']+|"(?:[^"\\]|\\"|\\(?!"))*"|'[^']*'|["'])+/g)].map(([word]) =>
    word.replace(/"((?:[^"\\]|\\"|\\(?!"))*)"|'([^']*)'/g, (_whole, double: string | undefined, single: string | undefined) => (double === undefined ? (single ?? '') : double.replaceAll('\\"', '"'))),
  );
}

/** The words as one line that is split into the same words again. */
export function joinLine(words: readonly string[]): string {
  return words
    .map((word) => {
      if (word !== '' && !/[\s"']/.test(word)) return word;
      // A backslash at the end would hold the closing quote.
      if (!word.includes("'") && /["]|\\$/.test(word)) return `'${word}'`;
      return `"${word.replaceAll('"', '\\"')}"`;
    })
    .join(' ');
}
