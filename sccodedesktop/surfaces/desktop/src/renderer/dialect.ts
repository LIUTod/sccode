/**
 * Where a model's words are read otherwise than the letter of Markdown and of the plugins that draw them: those were
 * made for words with spaces between, and take a sentence without any into an address, or for a formula. Remark
 * plugins, each after the one whose reading it changes. No drawing here.
 */

/** What of the parser (`micromark`) is touched here. */
type Code = number | null;
type State = (code: Code) => State | undefined;
interface Point {
  readonly offset: number;
}
interface Context {
  /** The character before. */
  readonly previous: Code;
  readonly parser: { readonly constructs: { readonly insideSpan: { readonly null: readonly Construct[] } } };
  now(): Point;
  sliceSerialize(of: { readonly start: Point; readonly end: Point }): string;
}
/** What was read; of stars, whether they can begin and end what stands out. */
interface Token {
  readonly start: Point;
  readonly end: Point;
  _open?: boolean;
  _close?: boolean;
}
interface Effects {
  enter(type: string): Token;
  exit(type: string): Token;
  consume(code: Code): void;
  /** Goes on with `then` from where it stands now, whether `its` was read or only looked at. */
  readonly attempt: (its: Construct, then: State, otherwise: State) => State;
  readonly check: (its: Construct, then: State, otherwise: State) => State;
}
interface Construct {
  readonly name?: string;
  readonly partial?: true;
  readonly tokenize: (this: Context, effects: Effects, ok: State, nok: State) => State;
  readonly resolveAll?: (events: unknown, context: Context) => unknown;
}
interface Extension {
  readonly text?: Record<string, Construct | readonly Construct[]>;
}
interface Parser {
  data(): object;
}
interface Node {
  readonly type: string;
  value?: string;
  url?: string;
  position?: object | undefined;
  children?: Node[];
}

/** What the plugins have added to the parser. */
const extensionsOf = (parser: Parser): Extension[] => ((parser.data() as { micromarkExtensions?: Extension[] }).micromarkExtensions ??= []);

/** Reads what goes by these names in a line otherwise: `make` is given how the plugins before read it. */
function instead(parser: Parser, names: readonly string[], make: (its: Construct) => Construct): void {
  for (const { text = {} } of extensionsOf(parser))
    for (const [code, all] of Object.entries(text)) text[code] = [all].flat().map((its: Construct) => (names.includes(its.name ?? '') ? make(its) : its));
}

/** A character; a space for the ends of lines and of the words. */
const characterOf = (code: Code): string => (code === null || code < 0 ? ' ' : String.fromCharCode(code));

/** A letter of a writing that has no spaces between its words. */
export const LETTER = /[\p{scx=Han}\p{scx=Hira}\p{scx=Kana}\p{scx=Hang}]/u;

/** The marks that end or part a sentence there, or stand around words in it. */
const MARK = /[\u2014\u2018-\u201f\u2026\u3001\u3002\u3008-\u3011\u3014-\u301f\uff01-\uff0f\uff1a-\uff20\uff3b-\uff3d\uff5b-\uff65]/;
/** An address that is no further than its host, and ends in a Latin letter or a number. */
const HOST = /^(?:https?:\/\/)?[^/?#]*[a-z\d]$/i;

/** An address without the marks of the sentence at its end; a bracket stays that closes one within it. */
function trimmed(address: string): string {
  let its = address;
  while (/[!"'*,.:;?\]_~]$/.test(its) || (its.endsWith(')') && its.split(')').length > its.split('(').length)) its = its.slice(0, -1);
  return its;
}

/**
 * Whether an address written as itself ends before this character: at a mark of the sentence, and at a letter of it in
 * its host or after what closes something around it (`**http://localhost:5173**查看`). Elsewhere such letters may be
 * the address's own (`/wiki/人工智能`).
 */
const endsBefore = (one: string, address: string): boolean =>
  one > '\u007f' && (MARK.test(one) || (LETTER.test(one) && (HOST.test(address) || (/[!"'),;*\]]$/.test(address) && trimmed(address) !== address))));

/** What the plugin that finds addresses calls them. */
const ADDRESSES: Readonly<Record<string, string>> = { protocolAutolink: 'literalAutolinkHttp', wwwAutolink: 'literalAutolinkWww' };

/** An address written as itself ends where the sentence around it goes on without a space; what comes after it is read as any other words. */
export function remarkAddresses(this: Parser): (tree: unknown) => void {
  instead(this, Object.keys(ADDRESSES), (its) => ({
    ...its,
    tokenize(effects, ok, nok) {
      let address = '';
      /** The address up to the sentence; not when it ends by itself, and is read as before. */
      const upTo: Construct = {
        partial: true,
        tokenize: (_, found, whole) => {
          const on: State = (code) => {
            const one = characterOf(code);
            if (/[\s<]/.test(one)) return whole(code);
            if (endsBefore(one, address)) return found(code);
            address += one;
            effects.consume(code);
            return on;
          };
          return (code) => {
            effects.enter('data');
            return on(code);
          };
        },
      };
      const take: State = (code) => {
        let left = trimmed(address).length;
        const on: State = (now) => {
          if (left === 0) {
            effects.exit(ADDRESSES[its.name!]!);
            effects.exit('literalAutolink');
            return ok(now);
          }
          left -= 1;
          effects.consume(now);
          return on;
        };
        effects.enter('literalAutolink');
        effects.enter(ADDRESSES[its.name!]!);
        return on(code);
      };
      return effects.check(its, effects.check(upTo, take, effects.attempt(its, ok, nok)), nok);
    },
  }));
  // Those the plugin finds only in words that are read already (after a mark, in brackets) have no place in the text.
  const visit = (node: Node): void => {
    if (node.children === undefined) return;
    node.children = node.children.flatMap((child): Node[] => {
      const said = child.type === 'link' && child.position === undefined ? child.children?.[0]?.value : undefined;
      let at = 0;
      while (said !== undefined && at < said.length && !endsBefore(said[at]!, said.slice(0, at))) at += 1;
      if (said === undefined || at === said.length) {
        visit(child);
        return [child];
      }
      const its = trimmed(said.slice(0, at));
      return [{ ...child, url: child.url!.slice(0, child.url!.length - said.length + its.length), children: [{ type: 'text', value: its }] }, { type: 'text', value: said.slice(its.length) }];
    });
  };
  return (tree) => visit(tree as Node);
}

/** What only a formula has: a command, something raised, something lowered. */
const TEX = /\\[a-z]|\^|_\{/i;
/** Letters and marks of a sentence. */
const SENTENCE = /[\p{scx=Han}\p{scx=Hira}\p{scx=Kana}\p{scx=Hang}\uff01-\uff65]/u;

/**
 * Whether what stands between two dollar signs is a formula, and not a sentence between two amounts or two names
 * (`$5 to $10`, `$HOME 和 $PATH`, `${A}/${B}`). `after`: what follows the second.
 */
const isFormula = (words: string, after: string): boolean => TEX.test(words) || !(/^\s|\s$/.test(words) || SENTENCE.test(words) || /[\d{]/.test(after));

/** One dollar sign begins a formula only where the next one ends it. */
export function remarkFormulas(this: Parser): void {
  instead(this, ['mathText'], (its) => ({
    ...its,
    tokenize(effects, ok, nok) {
      const start = this.now();
      const ended: State = (code) => {
        const said = this.sliceSerialize({ start, end: this.now() });
        return (said.startsWith('$$') || isFormula(said.slice(1, -1), characterOf(code)) ? ok : nok)(code);
      };
      return its.tokenize.call(this, effects, ended, nok);
    },
  }));
}

/** The parser's own reading of stars and low lines. */
const starsOf = ({ parser }: Context): Construct => parser.constructs.insideSpan.null.find((one) => one.name === 'attention')!;

/**
 * Two stars or more begin and end bold also where a mark stands within them and a letter right outside
 * (`**注意：**请先备份`): Markdown asks for a space there, which such writing does not have. One star alone is left as it
 * is: it multiplies as often (`数量*（单价+税）*折扣`).
 */
export function remarkBold(this: Parser): void {
  const stars: Construct = {
    name: 'attention',
    tokenize(effects, ok, nok) {
      const before = characterOf(this.previous);
      let run: Token | undefined;
      const read: State = (code) => {
        const after = characterOf(code);
        if (run !== undefined && run.end.offset - run.start.offset > 1) {
          if (LETTER.test(before) && /\S/.test(after)) run._open = true;
          if (LETTER.test(after) && /\S/.test(before)) run._close = true;
        }
        return ok(code);
      };
      return starsOf(this).tokenize.call(this, { ...effects, exit: (type) => (run = effects.exit(type)) }, read, nok);
    },
    resolveAll: (events, context) => starsOf(context).resolveAll!(events, context),
  };
  extensionsOf(this).push({ text: { ['*'.charCodeAt(0)]: stars } });
}

/** What holds lines of its own, and not words that run on. */
const LINES: ReadonlySet<string> = new Set(['root', 'blockquote', 'listItem']);

/**
 * `<br>` breaks the line: in a cell of a table there is no other way to. What is written for no reader (`<!-- -->`) is
 * left out. Any other HTML stays the words it is.
 */
export function remarkBreaks(): (tree: unknown) => void {
  const visit = (node: Node): void => {
    if (node.children === undefined) return;
    node.children = node.children.flatMap((child): Node[] => {
      if (child.type !== 'html' || child.value === undefined) {
        visit(child);
        return [child];
      }
      const value = child.value.replace(/<!--[\s\S]*?-->/g, '');
      const breaks = value.replace(/<br\s*\/?>/gi, '').trim() === '';
      if (value.trim() === '' || (breaks && LINES.has(node.type))) return [];
      return [breaks ? { type: 'break' } : { ...child, value }];
    });
  };
  return (tree) => visit(tree as Node);
}
