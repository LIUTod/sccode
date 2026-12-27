/**
 * How an entry of the library is called, in words for the model: `sccode list` shows a line for
 * each entry with its arguments (`sccode list browser` for those that begin so), `sccode list <name>` the whole of
 * it, and a call whose arguments do not fit is answered with what is wrong and how it is called. Found on a real model: shown names and descriptions
 * only, it guessed at arguments seven times and then went looking for sccode's own source.
 */

import type { ToolDeclaration } from '@sccode/home/format';

interface Schema {
  readonly type?: string | readonly string[];
  readonly description?: string;
  readonly enum?: readonly unknown[];
  readonly const?: unknown;
  readonly anyOf?: readonly Schema[];
  readonly oneOf?: readonly Schema[];
  readonly items?: Schema;
  readonly properties?: Readonly<Record<string, Schema>>;
  readonly required?: readonly string[];
  readonly additionalProperties?: unknown;
}

const schemaOf = (entry: ToolDeclaration): Schema => (entry.parameters ?? {}) as Schema;
const argumentsOf = (schema: Schema): { readonly name: string; readonly schema: Schema; readonly needed: boolean }[] =>
  Object.entries(schema.properties ?? {}).map(([name, one]) => ({ name, schema: one, needed: schema.required?.includes(name) === true }));

function kindOf(schema: Schema): string {
  if (Array.isArray(schema.enum)) return schema.enum.map((value) => JSON.stringify(value)).join(' | ');
  if (schema.const !== undefined) return JSON.stringify(schema.const);
  const several = schema.anyOf ?? schema.oneOf;
  if (Array.isArray(several)) return several.map(kindOf).join(' | ');
  const type = typeof schema.type === 'string' ? schema.type : schema.type?.join(' or ');
  if (type === 'array') return schema.items === undefined ? 'list' : `list of ${kindOf(schema.items)}`;
  // An object with its own arguments named says them; one that explains itself in words does so in its description.
  if (type === 'object' && schema.properties !== undefined) return `{${argumentsOf(schema).map((one) => `${one.name}${one.needed ? '' : '?'}: ${kindOf(one.schema)}`).join(', ')}}`;
  return type ?? 'any';
}

/** `web.fetch {url, raw?}`: its name and its arguments' names; what may be left out has a question mark. */
export function signatureOf(entry: ToolDeclaration): string {
  const names = argumentsOf(schemaOf(entry)).map((one) => `${one.name}${one.needed ? '' : '?'}`);
  return names.length === 0 ? entry.name : `${entry.name} {${names.join(', ')}}`;
}

/** Not an entry but a word about some (`mcp.tracker.*`: an outside service that is not there, and why; or how it is used). */
const isWord = (entry: ToolDeclaration): boolean => entry.name.endsWith('.*');

const firstSentence = (text: string): string => {
  const end = /[.!?](?=\s|$)|[。！？]/.exec(text);
  return (end === null ? text : text.slice(0, end.index + 1)).replace(/\s+/g, ' ').trim();
};
/** One line: how it is called and its first sentence. */
export const lineOf = (entry: ToolDeclaration): string => `${signatureOf(entry)}: ${firstSentence(entry.description)}`;

/** A sentence longer than this ends with its first part in a list; one with no parts is cut, further on. */
const BRIEF = 100;
const CUT = 140;
/** Its line in a list, to be read at a glance. */
function listedAs(entry: ToolDeclaration): string {
  if (isWord(entry)) return lineOf(entry);
  const said = firstSentence(entry.description);
  const part = said.length > BRIEF ? /^((?:[^(（:;：；]|\([^)]*\)|（[^）]*）|[:;](?!\s)){12,})[:;：；]/.exec(said)?.[1] : undefined;
  const brief = part === undefined ? said : `${part}.`;
  return `${signatureOf(entry)}: ${brief.length > CUT ? `${brief.slice(0, CUT).trimEnd()}…` : brief}`;
}

/** The whole of it: a call to copy, what it does, each argument with its kind and what it means. */
export function usageOf(entry: ToolDeclaration): string {
  if (isWord(entry)) return `${entry.name}: ${entry.description}`;
  const all = argumentsOf(schemaOf(entry));
  const needed = all.filter((one) => one.needed);
  const call = `sccode call ${entry.name}${needed.length > 0 ? ` '{${needed.map((one) => `"${one.name}": …`).join(', ')}}'` : all.length > 0 ? " '{…}'" : ''}`;
  return [call, `    ${entry.description}`, ...all.map((one) => `    ${one.name}${one.needed ? '' : ' (optional)'}: ${kindOf(one.schema)}${one.schema.description === undefined ? '' : `. ${one.schema.description}`}`)].join('\n');
}

/** Those called so, or whose names begin so (`browser`, `mcp.tracker.*`). */
export function matching<T extends ToolDeclaration>(entries: readonly T[], which: string): readonly T[] {
  const found = entries.filter((entry) => entry.name === which);
  return found.length > 0 ? found : entries.filter((entry) => entry.name.startsWith(which.replace(/[.*]+$/, '')));
}

/** What `sccode list` prints: every entry a line, or those whose names begin so (`browser`); one by its name, whole. */
export function listed(entries: readonly ToolDeclaration[], which?: string): string {
  const all = which === undefined || which === '';
  const named = all ? entries : matching(entries, which);
  if (!all && named.length === 0) return `There is nothing called ${which}; there is: ${entries.map((entry) => entry.name).join(', ')}.`;
  if (!all && named.length === 1) return usageOf(named[0]!);
  // Asked for some by name, what is said of them is said whole.
  return [...named.map((entry) => (!all && isWord(entry) ? usageOf(entry) : listedAs(entry))), '', `sccode list <one of these names> says how to call it${all ? "; sccode call <name> '<json arguments>' calls it" : ''}.`].join('\n');
}

const kindOfValue = (value: unknown): string => (value === null ? 'null' : Array.isArray(value) ? 'array' : typeof value);
const A: Readonly<Record<string, string>> = { object: 'an object', array: 'a list', string: 'a string', number: 'a number', integer: 'a whole number', boolean: 'true or false', null: 'null' };

const typesOf = (schema: Schema): readonly string[] => (schema.type === undefined ? [] : typeof schema.type === 'string' ? [schema.type] : schema.type);

/** `value` as one of `types`, when it can only have been meant as that; otherwise itself. */
function meantAs(types: readonly string[], value: unknown): unknown {
  if (types.length === 0 || types.includes(kindOfValue(value))) return value;
  if (typeof value === 'number' && types.includes('string')) return String(value);
  if (typeof value !== 'string') return value;
  const words = value.trim();
  if ((types.includes('number') || types.includes('integer')) && /^-?\d+(?:\.\d+)?$/.test(words)) return Number(words);
  if (types.includes('boolean') && /^(?:true|false)$/.test(words)) return words === 'true';
  if ((types.includes('array') && words.startsWith('[')) || (types.includes('object') && words.startsWith('{'))) {
    try {
      const read: unknown = JSON.parse(words);
      if (types.includes(kindOfValue(read))) return read;
    } catch {
      // Not what it looks like: left as given, and said to be wrong.
    }
  }
  return value;
}

/**
 * The arguments as the entry takes them, where they were written in another way that can only mean the same: a number
 * or a yes in quotes, a list as the words of its JSON, null for one that may be left out. Some models write them so;
 * taken as they are, a line to start from was passed over in silence and the file read from its beginning.
 */
export function fitted(entry: ToolDeclaration, args: unknown): unknown {
  if (kindOfValue(args) !== 'object') return args;
  const takes = new Map(argumentsOf(schemaOf(entry)).map((one) => [one.name, one]));
  return Object.fromEntries(
    Object.entries(args as Readonly<Record<string, unknown>>).flatMap(([name, value]) => {
      const one = takes.get(name);
      if (one === undefined) return [[name, value]];
      const types = typesOf(one.schema);
      if (value === null && !one.needed && !types.includes('null')) return [];
      return [[name, meantAs(types, value)]];
    }),
  );
}

/**
 * Why these arguments cannot be what the entry takes, or undefined when they can: its own checks still follow.
 * `onlyGiven`: nothing of what is missing, for a tool that says itself what it is missing.
 */
export function badArguments(entry: ToolDeclaration, args: unknown, onlyGiven = false): string | undefined {
  if (kindOfValue(args) !== 'object') return 'the arguments are a JSON object';
  const schema = schemaOf(entry);
  const given = args as Readonly<Record<string, unknown>>;
  const wrong: string[] = [];
  for (const { name, schema: wanted, needed } of argumentsOf(schema)) {
    const value = given[name];
    if (value === undefined) {
      if (needed && !onlyGiven) wrong.push(`${name} is missing`);
      continue;
    }
    const kind = kindOfValue(value);
    const types = typesOf(wanted);
    if (types.length > 0 && !types.some((type) => type === kind || (type === 'integer' && Number.isInteger(value)))) wrong.push(`${name} is ${types.map((type) => A[type] ?? type).join(' or ')}, not ${A[kind] ?? kind}`);
    else if (wanted.enum !== undefined && !wanted.enum.includes(value)) wrong.push(`${name} is one of ${wanted.enum.map((one) => JSON.stringify(one)).join(', ')}`);
  }
  if (schema.additionalProperties === false) for (const name of Object.keys(given)) if (schema.properties?.[name] === undefined) wrong.push(`there is no argument ${name}`);
  return wrong.length === 0 ? undefined : wrong.join(', ');
}
