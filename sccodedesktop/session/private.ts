/**
 * A text to be handed on, without what is the person's alone: keys and passwords, links that sign someone in, addresses
 * of computers on the internet, the name of their account. What stands in the place of each says that something stood
 * there. This computer's own addresses and those of a local network stay: they tell a fault, and no one by them.
 *
 * All of it is told by its form, however it is written: in JSON, in an address, coloured, broken at the end of a line.
 * What has no such form is not told, so some may be missed. It is taken out before a text is cut short: half a key is
 * still half a key, and no form tells it any more.
 *
 * Every pattern here is bounded, or begins where no other of its kind can: how long a line takes grows with its length
 * alone (`private.test.ts`).
 */

import { isIPv6 } from 'node:net';

export interface Hidden {
  /** Keys, passwords and tokens. */
  readonly key: number;
  /** Links that sign someone in. */
  readonly link: number;
  /** Addresses of computers on the internet. */
  readonly ip: number;
  /** Names of accounts, in a folder's path or alone. */
  readonly name: number;
}

/** Whose text it is. */
export interface Person {
  /** Their own folder, whose name is theirs. */
  readonly folder?: string;
  /** What else they go by on this computer. */
  readonly names?: readonly string[];
  /** Keys of theirs that are known, as sccode's settings hold them: found whatever their form. */
  readonly keys?: readonly string[];
}

/** What stands in the place of each until the text is whole, and is counted there. These are no characters: no text has them. */
export const MARK = { key: '\uFDD0', link: '\uFDD1', ip: '\uFDD2', name: '\uFDD3', folder: '\uFDD4' } as const;
const KINDS: Readonly<Record<string, keyof Hidden>> = { [MARK.key]: 'key', [MARK.link]: 'link', [MARK.ip]: 'ip', [MARK.name]: 'name', [MARK.folder]: 'name' };

type Found = RegExpExecArray;
/** What is put in the place of a match: what is said there; where it begins and ends, when that is not where the match does. */
interface Put {
  readonly at?: number;
  readonly said: string;
  readonly end?: number;
}

/** The text with something else in the place of each match; `put` gives undefined for one that stays. */
function swap(text: string, form: RegExp, put: (found: Found, text: string) => Put | undefined): string {
  const out: string[] = [];
  let from = 0;
  form.lastIndex = 0;
  for (let found; (found = form.exec(text)) !== null; ) {
    const whole = found.index + found[0].length;
    const its = put(found, text);
    if (its === undefined) {
      if (whole === found.index) form.lastIndex += 1;
      continue;
    }
    const { at = found.index, said, end = whole } = its;
    out.push(text.slice(from, Math.max(from, at)), said);
    from = form.lastIndex = end;
  }
  return from === 0 && out.length === 0 ? text : out.join('') + text.slice(from);
}

const ESC = '\u001b';
/** A text as it ended up on the lines of a terminal: no colours and titles, and of a line written over what stayed. */
function settled(text: string): string {
  let out = text;
  if (out.includes(ESC)) out = out.replace(/\u001b[\]PX^_][^\u0007\u001b]*(?:\u0007|\u001b\\)?/g, '').replace(/\u001b\[[0-?]*[ -/]*[@-~]|\u001b[ -/]*[0-~]/g, '');
  if (out.includes('\r')) {
    out = out
      .split('\n')
      .map((line) => (line.includes('\r') ? (line.split('\r').findLast((part) => part !== '') ?? '') : line))
      .join('\n');
  }
  return out.replace(/[^\n]\u0008/g, '').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f\uFDD0-\uFDD4]/g, '');
}

/** Right after a character written as its code: the end of a line in JSON, a space in an address, a colour in JSON. */
const CODE = String.raw`(?<=\\[nrtbfv0]|%[\dA-Fa-f]{2}|\\[ux][\dA-Fa-f]{2,4}|\[[\d;]{0,15}m)`;
/** Where a word may begin. */
const START = String.raw`(?:(?<![A-Za-z0-9_])|${CODE})`;
/** A quote, as it is or in JSON, an address, a page. */
const QUOTE = String.raw`(?:\\{0,7}["'\`]|[“”「」]|%2[27]|%5[Cc]%22|&quot;|&#3[49];)`;

/** How often small letters, capitals and digits follow each other: at almost every place in what is random, once a word in a name. */
const changes = (letters: string): number => letters.match(/[a-z](?=[A-Z\d])|[A-Z](?=[a-z\d])|\d(?=[A-Za-z])/g)?.length ?? 0;
/** Letters and digits that say nothing: no words, no sum, no number. */
function random(run: string): boolean {
  const letters = run.replace(/%[\dA-Fa-f]{2}|\\u00[\dA-Fa-f]{2}|[^A-Za-z0-9]/g, '');
  if (letters.length < 28 || !/\d/.test(letters) || !/[a-z]/.test(letters) || !/[A-Z]/.test(letters)) return false;
  const inWords = (letters.match(/[a-z]{4,}/g) ?? []).join('').length;
  const share = changes(letters) / letters.length;
  return share >= 0.5 || (share >= 0.4 && inWords / letters.length <= 0.22);
}
/** The same in base64 with slashes in it: no part of it is a word, as one of a path is. */
function randomParts(run: string): boolean {
  const letters = run.replace(/[^A-Za-z0-9]/g, '');
  return run.length >= 40 && /\d/.test(run) && (run.match(/[A-Z]/g) ?? []).length >= 6 && changes(letters) >= 0.25 * letters.length && run.split('/').every((part) => !/^[A-Z]?[a-z]{3,}(?:[-_.]?[A-Za-z][a-z]+)*\d*\\?$/.test(part));
}
/** Not a word: letters and digits mixed. `most`: how long it is at least. */
const mixed = (text: string, most: number): boolean => text.length >= most && /\d/.test(text) && /[A-Za-z]/.test(text);
/** Holds a run no word is: long, with digits or capitals within; or longer than words are. */
const opaque = (text: string): boolean => (text.match(/[A-Za-z0-9]{12,}/g) ?? []).some((run) => run.length >= 16 || /\d/.test(run) || /[a-z][A-Z]/.test(run));

/**
 * Where a thing ends that was broken at the end of a line: after each next line that is nothing but more of it, also
 * as a string joined to the one before, or a command carried on.
 */
function brokenOn(text: string, end: number, more: (piece: string) => boolean): number {
  const next = /(?:["'`]?[ \t]{0,4}[+\\.,]?[ \t]{0,4}(?:\r?\n|(?:\\+r)?\\+n)[ \t]{0,40}(?:\+[ \t]{0,4})?["'`]?)([\w+/=.~%&?-]{1,300})(?=["'`]?[ \t]{0,4}(?:[+\\,;)]|\n|$))/y;
  let at = end;
  for (next.lastIndex = at; ; next.lastIndex = at) {
    const found = next.exec(text);
    if (found === null || !more(found[1]!)) return at;
    at = found.index + found[0].length;
  }
}
// ─── Keys ───

const GAP = String.raw`(?: |%20|\+)`;
const PRIVATE = `(?:[A-Z0-9]{1,12}${GAP}){0,4}PRIVATE${GAP}KEY(?:${GAP}BLOCK)?-----`;
/** Between two lines of a key, however they are written: the end of a line, quotes, what joins strings. */
const BREAK = String.raw`(?:\\+[nrt]|%(?:0[AaDd9]|2[0278Cc])|[\s"'\`,;|>\\]|\+(?=\s))`;
const BASE64 = String.raw`(?:[A-Za-z0-9+/=]|%(?:2[BbFf]|3[Dd])|\\/)`;
/** From its first line on: what is said of it, its lines, a shorter one last, and its end where that is there. */
const PRIVATE_KEY = new RegExp(
  `-----BEGIN${GAP}${PRIVATE}(?:${BREAK}{0,40}(?:Proc-Type|DEK-Info|Version|Comment|Hash):[^\\n\\\\%]{0,200}){0,6}(?:${BREAK}{0,40}${BASE64}{16,})+(?:${BREAK}{1,40}${BASE64}{1,15}(?=${BREAK}|-----|$))?(?:${BREAK}{0,40}-----END${GAP}${PRIVATE})?`,
  'g',
);
const ENDS = new RegExp(`-----END${GAP}${PRIVATE}`, 'g');
const BREAKS = new RegExp(`(${BREAK}+)`);
const WHOLE_LINE = new RegExp(`^${BASE64}{16,}$`);
const LAST_LINE = new RegExp(`^${BASE64}{1,15}$`);
const NEAR_END = new RegExp(`(?:^|${BREAK})${BASE64}+${BREAK}*$`);

/** Where the lines of a key begin that end at `end`: its first line, and more, was cut away. Undefined: there are none. */
function linesBefore(text: string, end: number): number | undefined {
  if (!NEAR_END.test(text.slice(Math.max(0, end - 120), end))) return undefined;
  const pieces = text.slice(Math.max(0, end - 16_000), end).split(BREAKS);
  let [at, whole] = [end, false];
  for (let n = pieces.length - 1; n >= 0; n -= 2) {
    const piece = pieces[n]!;
    if (!WHOLE_LINE.test(piece) && (whole || (piece !== '' && !LAST_LINE.test(piece)))) break;
    whole ||= WHOLE_LINE.test(piece);
    at -= piece.length + (whole ? 0 : (pieces[n - 1]?.length ?? 0));
    if (whole && n >= 2 && WHOLE_LINE.test(pieces[n - 2]!)) at -= pieces[n - 1]!.length;
    else if (whole) break;
  }
  return whole ? at : undefined;
}

/** Keys in the forms services give them; those that could begin a name as well are looked at (`opaque`). */
const FORMS = new RegExp(
  `${START}(?:(?:ghp|gho|ghu|ghs|ghr|github_pat|glpat|xox[abeoprs]|xapp|AKIA|ASIA|AKID|ALTAK|LTAI|AIza|ya29)[-_.]?[A-Za-z0-9][\\w.-]{14,}|eyJ[\\w-][\\w.+/=~-]{14,}|1//0[\\w-]{30,}|\\d{8,10}:AA[\\w-]{30,}|[\\da-f]{32}\\.[A-Za-z0-9]{16}(?![\\w.-])|SG\\.[\\w.-]{16,}|(?<named>(?:npm|hf|whsec|shp[a-z]{2}|dop_v1|sk|pk|rk)[-_][\\w.-]{15,}))`,
  'g',
);
/** Long runs of letters and digits, as they are or as an address and JSON write them; base64 has slashes as well. */
const IN_RUN = String.raw`[A-Za-z0-9+_-]|%2[Bb]|\\u00(?:2[Bb]|3[Dd])`;
/** Looked for where one begins: tried again at every letter, a word would take the square of its length. */
const RUNS = new RegExp(String.raw`(?:(?<![A-Za-z0-9+_/-])|(?<=%3[Dd]))(?:${IN_RUN}|\\?/|%2[Ff]|\\u002[Ff]){32,}(?:=|%3[Dd]){0,2}`, 'g');
const RUN = new RegExp(`(?:${IN_RUN}){32,}(?:=|%3[Dd]){0,2}`, 'g');
/** Before a run: that it is the sum of a file, or the bytes of one. */
const SUM = /(?:\bSHA-?\d{1,3}|\bMD5|\bh1)[:=-][ "']{0,2}$|base64,$/i;
/** How a run begins that opens nothing: a sum, the id of a request or a call, a name a compiler made. */
const ID = /^(?:(?:sha\d{1,3}|md5|req|request|msg|call|toolu|chatcmpl|resp|run|trace)[_-]|_+[RZ])/i;

const PASSWORD = 'pass(?:word|wd|phrase|code)|pwd|密码|密碼|口令|授权码|授權碼';
const PASSWORDS = `${PASSWORD}|pass`;
const TOKENS = '(?:api|app|access|private|secret|auth|encryption|signing|master|client|license|account|storage|deploy|session|shared|service)[ _-]?key|(?<=[?&])key|(?<![A-Za-z])[as]k|secret|token|credential|(?<=[_-])auth|密钥|密鑰|秘钥|令牌';
/** Names many things more, so what it is given is looked at as well: a key by its look, a user and a password as one. */
const ALSO = String.raw`(?<![\w$.-])(?:key|auth)`;
/** What stands between a name for a secret and the secret, also in Markdown: `:`, `=`, 是, "is:". */
const SET = String.raw`${QUOTE}?\]?\*{0,3}(?:[ \t]|%20){0,20}(?::=|[=-]>|→|={1,3}|[:：]|(?:就|改|设|设置|更新)?[是为為成]了?|is(?=[ \t]{0,4}[:：])|%3[AaDd]|\\u003[dD])(?:[ \t]{0,4}[:：])?\*{0,3}(?:[ \t]|%20){0,20}`;
const SET_QUOTED = new RegExp(`^${QUOTE}`);
/** Only a space, the line of a table, a bracket, or nothing after Chinese: what follows is looked at more closely. */
const BESIDE = String.raw`${QUOTE}?\*{0,3}[ \t]{0,20}\|[ \t]{0,20}|[ \t]{1,20}|\((?=\\{0,7}["'])|(?<=[码碼令钥鑰])(?=[A-Za-z0-9“「])`;
/** Whose it is. */
const FOR = '(?:[ \\t]{1,4}(?:for|of)[ \\t]{1,4}["\'`]?[\\w@.-]{1,40}["\'`]?)?';
const NAMED = new RegExp(`(?<name>${PASSWORDS}|${TOKENS}|${ALSO})(?:[_-]?(?:base|value|confirm(?:ation)?|\\d))?${FOR}(?:(?<set>${SET})|(?<says>[ \\t]{1,4}is[ \\t]{1,4})|(?<beside>${BESIDE})|(?<tag>>(?=[^<>\\s]{1,200}</)))(?<quote>${QUOTE})?`, 'gi');
/** A user and a password after the names of both: "账号密码：root/…", "user/password: …". */
const BOTH = /(?:账[号户]|用户名?|user(?:name)?|login|account)[ \t]{0,4}(?:[/／、和及与&+,-][ \t]{0,4})?(?:密码|password|passwd|pwd|pass)\*{0,3}[ \t]{0,4}(?:(?:分别)?[:：=是为]{1,2})?\*{0,3}[ \t]{0,4}["'`]?[\w.@+-]{1,64}["'`]?(?:[ \t]{0,4}[/／:：|、][ \t]{0,4}|[ \t]{1,4})/gi;
/** `--password …`; and how else programs are given one: by an option of one letter, in a sentence of their own, by what comes before them. */
const OPTIONS = new RegExp(String.raw`(?<![\w-])--(?!no-)(?:[a-z][a-z0-9]{0,20}-){0,3}(?<name>(?:(?:api|access|private|secret|auth|client|account)-?)?(?:password|passwd|passphrase|pass|secret|token|key))[ \t]{1,4}(?<quote>${QUOTE})?`, 'gi');
const GIVEN = [
  /\b(?:mysql|mysqldump|mysqladmin|mysqlimport|mariadb|mariadb-dump)\b(?:[^\n|;&]|\\\n){0,300}?\s-p(?=[^\s-])/g,
  /\bsshpass\s{1,4}-p[ \t]{0,4}/g,
  /\b(?:docker|podman|nerdctl|helm|buildah|skopeo)\s[^\n|;&]{0,40}?\blogin\b(?:[^\n|;&]|\\\n){0,200}?\s-p[ \t]{1,4}/g,
  /\bredis-cli\b[^\n|;&]{0,200}?\s-a[ \t]{1,4}/g,
  /\b(?:CREATE|ALTER|GRANT)\b[^\n;]{0,300}?\bIDENTIFIED[ \t]{1,4}(?:WITH[ \t]{1,4}\S{1,60}[ \t]{1,4})?BY[ \t]{1,4}(?=['"])/gi,
  /\bConvertTo-SecureString[ \t]{1,4}(?:-String[ \t]{1,4})?(?=["'])/gi,
  // Typed for a program or into a page that asks for it: `expect "password:"; send "…"`, `getByLabel("密码").fill("…")`, `fill('#password', '…')`.
  /(?:assword|asswd|assphrase|asscode|pwd|密码|密碼|口令)[^\n"'`]{0,20}["'`][^"'`]{0,60}?\b(?:send(?:line|_?keys)?|fill|type|write|press_?sequentially|set_?value|insert_?text)\b[ \t(]{0,4}(?:--[ \t]{1,4})?(?=\\{0,7}["'`])/gi,
  /\b(?:fill|type)\([^\n()]{0,100}?(?:password|passwd|pwd|密码|密碼)[^\n()]{0,20}?["'`][ \t]{0,4},[ \t]{0,4}(?=\\{0,7}["'`])/gi,
  // Handed to a program that asks for it.
  /\b(?:echo|printf)[ \t]{1,4}(?:-n[ \t]{1,4})?(?=[^\n|]{1,200}\|[^\n|;&]{0,200}?(?:\bsudo\b[^\n|;&]{0,60}?[ \t](?:-S|--stdin)\b|--password-stdin\b))/g,
];
const USER_AND = /\bcurl\b(?:[^\n]|\\\n){0,300}?\s(?:-u|--user|-U|--proxy-user)[ \t=]{0,4}["'`]?(?!\d{1,9}:\d{1,9}\b)[^\s:"'`]{1,100}:/g;
/** Its name on one line or in one field, and itself in the next. */
const PAIR = new RegExp(String.raw`\b(?:name|key|type)${QUOTE}?\s{0,4}[:=]\s{0,4}${QUOTE}?[\w.-]{0,60}?(?<name>authorization|${PASSWORDS}|${TOKENS})${QUOTE}?\s{0,4},?(?:\s{1,4}(?:name|id)="[^"\n]{0,60}")?\s{0,40}${QUOTE}?value${QUOTE}?\s{0,4}[:=][ \t]{0,4}(?<quote>${QUOTE})?`, 'gi');
/** What a request says who asks by. */
const HEADER = new RegExp(String.raw`(?:authorization${QUOTE}?[ \t]{0,4}[:=][ \t]{0,4}${QUOTE}?(?:(?<how>[A-Za-z][\w-]{1,24})[ \t]{1,4})?|${START}(?<alone>bearer|basic)(?:[ \t]{1,4}|%20|\+))(?<its>(?:[\w.~+/=:-]|%[\dA-Fa-f]{2}){4,})(?:,[ \t]{0,4}[\w-]{1,40}=[^\s,"'\`]{1,400}){0,12}`, 'gi');
const COOKIE = /\b(?:set-)?cookie["']?[ \t]{0,4}[:=][ \t]{0,4}["']?(?=[\w.%-]{1,80}=)/gi;
/** The user and the password before the host of an address; the password may hold what an address would not. */
const IN_ADDRESS = /(?<before>(?:\\?\/){2}[^\s/:@"'`<>[\\]{0,100}:)(?![<$*{])(?:(?<its>[^\s/"'`<>\\]{1,200})|(?!\d{1,5}[/?#])(?<odd>[^\s"'`<>\\]{1,200}))@(?=[\w[%\uFDD2])(?!sha\d)/g;
const IN_ADDRESS_CODED = /(?<before>%2F%2F[\w.~+-]{0,100}%3A)(?<its>(?:[\w.~!*+-]|%(?!40|2F|2[02]|0A)[\dA-F]{2}){1,200})(?=%40)/gi;
/** One that stands before the host alone. */
const ALONE_IN_ADDRESS = /(?<=(?:\\?\/){2})(?=[\w.~-]{0,200}\d)[\w.~-]{20,200}(?=@)/g;

/** Says no more of itself than that it is one: a type, a state, a word for it, or nothing yet. */
const NO_SECRET = /^(?:string|number|boolean|bool|str|int|integer|float|any|unknown|never|object|bytes?|char|varchar|text|symbol|null|nil|none|undefined|void|true|false|yes|no|on|off|required|optional|hidden|empty|missing|invalid|wrong|incorrect|expired|include|omit|same-origin|password|passwd|passphrase|passcode|pass|secret|tokens?|keys?|credentials?|value|default|new|await|async|function|self|this|return|input|env|config|process|bearer|basic|redacted|masked|removed|changeme)$/i;
/** A place left for it. */
const PLACE = /^(?:[*•.·_#-]+|x+|\.{3}.*|<.*|\{.*|\[.*|\$(?:$|[({].*|env:.*|[A-Z_][A-Z0-9_]*|[a-z_]+)|%\w+%?|(?:your|my|the|insert|enter|replace|put|example|some)[\W_]*(?:(?:own|new|real|secret|api|access|private|client|auth)[\W_]*)*(?:password|passwd|pass|pw|secret|token|key|here|value|credential)s?(?:[\W_]*(?:here|value))?)$/i;
/** What code reads it from: a call, a field of something, a function's parameters. */
const READ_FROM = /^(?:await|new|async|return|typeof)$|^[A-Za-z_$][\w$]*(?:[?!]?\.[A-Za-z_$][\w$]*)*[?!]?[([]|^[A-Za-z_$]+(?:[?!]?\.[A-Za-z_$]+)+[?!]?$|^(?:req|request|res|response|this|self|process|os|config|options|props|state|user|data|body|form|env|settings|credentials|auth|ctx|context|event|secrets|var|local|module)[?!]?\.|^\(/;
/** How passwords are kept, said after the word. */
const ALGORITHM = /^(?:sha|md|bcrypt|scrypt|argon|pbkdf|base|utf|aes|rsa|oauth|v)-?\d/i;
/** Words a sentence about a password has, and a password hardly. */
const SENTENCE = /\b(?:must|be|is|are|the|your|please|enter|required|at|not|and|or|for|with|cannot|invalid|incorrect|wrong|to|of|a|an|in|has|have|should|forgot|reset|confirm)\b/i;

/** A value that stands bare ends with the word, where code, JSON and an address end it, or where the next one is named. */
const BARE = /(?:(?![\\"'`%&<>;,])[\x21-\x7e]|[;,](?![A-Za-z_][\w .-]{0,40}[=:])|["'](?=\w)|\\(?![nrt"'`\\]|u00|x1b)|%(?!2[0267]|0[ADad9]|3[Bb])|&(?!&|(?:amp;)?[\w.%-]{1,40}=|quot;|#3[49];|[gl]t;)){1,400}/y;
/** As one service gives the passwords of programs: four times four letters. */
const IN_FOURS = /[a-z]{4}(?: [a-z]{4}){3}(?![\w ])/y;
const CLOSES: Readonly<Record<string, string>> = { '“': '”', '「': '」' };

interface Value {
  readonly text: string;
  readonly end: number;
  readonly quoted: boolean;
}
/** What stands at `from`: to the quote it was opened with, else to the end of the word. */
function valueAt(text: string, from: number, quote: string | undefined): Value {
  if (quote !== undefined) {
    const part = text.slice(from, from + 400);
    const [mark, before] = [quote.at(-1)!, /^\\*/.exec(quote)![0].length];
    if (!/["'`]/.test(mark)) {
      const at = part.indexOf(CLOSES[quote] ?? quote);
      if (at > 0 && !part.slice(0, at).includes('\n')) return { text: part.slice(0, at), end: from + at, quoted: true };
    } else {
      for (let at = 0; at < part.length && part[at] !== '\n'; at += 1) {
        if (part[at] !== mark) continue;
        const slashes = /\\*$/.exec(part.slice(Math.max(0, at - 16), at))![0].length;
        // One with more before it than the first has is within the value.
        if (slashes > before) continue;
        return { text: part.slice(0, at - slashes), end: from + at - slashes, quoted: true };
      }
    }
  }
  BARE.lastIndex = IN_FOURS.lastIndex = from;
  const bare = IN_FOURS.exec(text)?.[0] ?? (BARE.exec(text)?.[0] ?? '').replace(/[\\,;:.)\]}]+$/, '');
  return { text: bare, end: from + bare.length, quoted: false };
}

/** A character in each way it is written: itself, also after a \\, whole or as a letter and its mark; its code in an address, in JSON, in what git says. */
function spelled(char: string): string {
  if (/[\w-]/.test(char)) return char;
  const ways = [...new Set([char, char.normalize('NFD')])].flatMap((one) => {
    const bytes = [...Buffer.from(one, 'utf8')];
    const [address, json, git] = [bytes.map((byte) => `%${byte.toString(16).padStart(2, '0')}`), one.split('').map((unit) => `\\\\{1,4}u${unit.charCodeAt(0).toString(16).padStart(4, '0')}`), bytes.map((byte) => `\\\\{1,4}${byte.toString(8)}`)];
    return [`\\\\{0,4}${one.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&')}`, address.join(''), json.join(''), ...(bytes.length > 1 ? [git.join('')] : [])];
  });
  return `(?:${[...ways, ...(char === ' ' ? ['\\+'] : [])].join('|')})`;
}
const written = (text: string): string => [...text.normalize('NFC')].map(spelled).join('');

const ASCII = /^[\x20-\x7e]+$/;
const decoded = (text: string): string => text.replace(/%([\dA-Fa-f]{2})/g, (_all, code: string) => String.fromCharCode(Number.parseInt(code, 16)));
const IS_PASSWORD = new RegExp(`^(?:${PASSWORDS})$`, 'i');
/** Whether what stands after a name for a secret is one, and not a word about it. `sure`: it was given, not spoken of (an option, a program's environment). */
function secret(name: string, { text, end, quoted }: Value, whole: string, sure: boolean): boolean {
  if (text === '' || !ASCII.test(text) || NO_SECRET.test(text) || PLACE.test(text)) return false;
  if (/^(?:~|\/|[A-Za-z]:[\\/]|\.{1,2}\/)/.test(text) && /^pwd$/i.test(name)) return false;
  if (quoted ? text.includes('${') : !sure && READ_FROM.test(text)) return false;
  if (quoted && /\s/.test(text) && SENTENCE.test(text)) return false;
  if (IS_PASSWORD.test(name)) {
    // `allPass: 'every'`, `pass: 12`: more often a count or a way than a password.
    if (quoted || sure) return !/^pass$/i.test(name) || (!/^\d+$/.test(text) && (sure || /[^A-Za-z]/.test(text)));
    if (/[^A-Za-z]/.test(text)) return text.length >= 4;
    // Letters alone could be any word: one when nothing follows them, and it names nothing itself.
    return text.length >= 6 && /^\s*(?:$|[\n。，；、！])/.test(whole.slice(end, end + 8)) && !/pass|token|secret|key|value|input|hash|user|param/i.test(text);
  }
  if (/^[\w.-]+(?:\/[\w.-]+)+$/.test(text) && !random(text) && !mixed(text.split('/').at(-1)!, 16)) return false;
  if (mixed(text, quoted || sure ? 6 : 12)) return true;
  return sure && /[A-Za-z]/.test(text) && text.length >= 6;
}

/** A user and a password as one, as requests and settings files hold them. */
const isBoth = (text: string): boolean => text.length >= 6 && /^[\x20-\x7e]+:[\x20-\x7e]+$/.test(Buffer.from(decoded(text), 'base64').toString('latin1'));
/** Of what is no more than a `key`: long, letters and digits, and no word in it, as the name of a thing kept somewhere has. */
const isKey = (text: string): boolean => /^[\w-]{20,200}={0,2}$/.test(text) && mixed(text, 20) && opaque(text) && !text.split(/[-_]/).some((part) => /^(?![a-f]+$)[a-z]{3,}$/i.test(part));
/** Whether the quote at `at`, right after a name and its colon, closes what the name stands in ("password:"): it was opened before the name, and no value begins there. */
function closes(text: string, name: number, quote: string, at: number): boolean {
  if (/[”」]/.test(quote)) return true;
  if (!/^(?:[\s;,.:|)\]}]|\\+[nrt]|$)/.test(text.slice(at, at + 8))) return false;
  const line = text.slice(Math.max(0, name - 400), name);
  let open = false;
  for (let from = line.indexOf(quote, line.lastIndexOf('\n') + 1); from >= 0; from = line.indexOf(quote, from + quote.length)) if (line[from - 1] !== '\\') open = !open;
  return open;
}

/** What a password has and a word has not. */
const SPECIAL = /[\d@#$%^&*!]/;
/** `pass` is a word for many things: a password's name as a part of one (`db_pass`, `dbPass`), or with a value no count, file or version is; not in `bypass`. */
const isPass = (before: string, name: string, { text, quoted }: Value): boolean =>
  /[a-z]$/i.test(before) ? name === 'Pass' || (name === 'PASS' && !/(?:BY|COM|SUR|TRES)$/.test(before)) : quoted || /[_-]$/.test(before) || (mixed(text, 6) && !text.includes('/') && !ALGORITHM.test(text));
/** Whether what stands beside a name for a secret, with nothing that says so, is one: no word, and not how passwords are kept. */
const besideName = (name: string, { text, quoted }: Value, quote: string | undefined): boolean => {
  if (!IS_PASSWORD.test(name)) return opaque(text) && mixed(text, 12);
  if (!quoted) return mixed(text, 6) && !ALGORITHM.test(text);
  return !/\s/.test(text) && (/[^A-Za-z_.-]/.test(text) || (name === 'PASSWORD' && quote === "'"));
};

/** Is told again where nothing says what it is: no word, no place and no small number, which could stand there for themselves. */
const tells = (key: string): boolean => /^[\x21-\x7e]{6,200}$/.test(key) && (/^\d{8,}$/.test(key) || (/\d/.test(key) && /[^\d.,:/-]/.test(key)));
const ASKS_PASSWORD = new RegExp(`${PASSWORD}|验证码|驗證碼|verification code`, 'i');
const ASKS_KEY = new RegExp(String.raw`${TOKENS}|\bkey\b`, 'i');
/** Whether a question, a prompt or a field has to do with a password. */
export const asksPassword = (asked: string): boolean => ASKS_PASSWORD.test(asked);
/**
 * What was given to words that ask for a key or a password, where it has the look of one: nothing beside it says what
 * it is. Not a number of tokens, not the file a password is in.
 */
export function keyGiven(asked: string, answer: string): string | undefined {
  const key = answer.trim();
  if (!/^[\x21-\x7e]{6,200}$/.test(key) || NO_SECRET.test(key) || PLACE.test(key) || /[\\/]|\.[a-z]{1,5}$/i.test(key)) return undefined;
  if (asksPassword(asked)) return /[\d@#$%^&*]|!./.test(key) && !ALGORITHM.test(key) ? key : undefined;
  return ASKS_KEY.test(asked) && mixed(key, 16) && opaque(key) ? key : undefined;
}

/** As it is, where it was read in JSON or in an address. */
const plain = (key: string): string => decoded(key.replace(/\\+(["'`\\/])/g, '$1'));

const FORM_FIRST = new RegExp(`^(?:${FORMS.source})`);
/**
 * What may be the rest of a key, alone on its line: no word, version, number or sum, and none that begins as keys do.
 * `told`: the key says that it is one by its name or its form; else the next line may as well be another such.
 */
const moreOfKey =
  (told: boolean) =>
  (piece: string): boolean => {
    if (!/^[\w+/.-]+={0,2}$/.test(piece) || /^[\da-f]+$/.test(piece) || FORM_FIRST.test(piece) || (!told && random(piece))) return false;
    if (piece.endsWith('=')) return true;
    return piece.length >= 20 ? /\d/.test(piece) && /[A-Za-z]/.test(piece) : /^\w+$/.test(piece) && changes(piece) >= 0.4 * piece.length;
  };
const keyAt = (text: string, at: number, end: number, told = true): Put => ({ at, said: MARK.key, end: end - at >= 16 ? brokenOn(text, end, moreOfKey(told)) : end });

function withoutKeys(whole: string, known: Set<string>): string {
  let text = whole;
  /** Told by what stands around it. */
  const met = (key: string): void => {
    if (tells(plain(key))) known.add(plain(key));
  };
  if (/PRIVATE(?: |%20|\+)KEY/.test(text)) {
    text = swap(text, PRIVATE_KEY, () => ({ said: MARK.key }));
    text = swap(text, ENDS, ({ index }, its) => {
      const at = linesBefore(its, index);
      return at === undefined ? undefined : { at, said: MARK.key };
    });
  }
  if (/\/\\?\/|%2F%2F/i.test(text)) {
    for (const form of [IN_ADDRESS, IN_ADDRESS_CODED])
      text = swap(text, form, ({ index, groups }) => {
        const its = groups!['its'] ?? groups!['odd']!;
        const at = index + groups!['before']!.length;
        if (PLACE.test(its)) return undefined;
        met(its);
        return { at, said: MARK.key, end: at + its.length };
      });
    if (text.includes('@')) text = swap(text, ALONE_IN_ADDRESS, () => ({ said: MARK.key }));
  }
  text = swap(text, HEADER, ({ index, 0: all, groups }) => {
    const { how, alone, its } = groups! as Record<string, string | undefined>;
    if (PLACE.test(its!) || NO_SECRET.test(its!)) return undefined;
    // A user and a password as one; else no word: after the header's own name, a shorter one will do.
    const both = /^basic$/i.test(how ?? alone ?? '') && isBoth(its!);
    if (!both && !mixed(its!, alone === undefined ? 6 : 16)) return undefined;
    met(its!);
    return { at: index + all.indexOf(its!, all.toLowerCase().lastIndexOf((how ?? alone ?? '').toLowerCase()) + (how ?? alone ?? '').length), said: MARK.key };
  });
  text = swap(text, FORMS, ({ index, 0: all, groups }, its) => {
    const key = all.replace(/[.-]+$/, '');
    if (key.length < 16 || (groups!['named'] !== undefined && !opaque(key))) return undefined;
    return keyAt(its, index, index + key.length);
  });
  text = swap(text, COOKIE, ({ index, 0: all }, its) => {
    const from = index + all.length;
    const line = /^[^\n"'`]{1,8000}/.exec(its.slice(from, from + 8000))?.[0] ?? '';
    const said = line.replace(/([\w.%-]{1,80}=)([^\s;,]{8,})/g, (pair, name: string, value: string) => (/^(?:path|domain|expires|max-age|samesite|priority)=$/i.test(name) || !(mixed(value, 8) || opaque(value)) ? pair : `${name}${MARK.key}`));
    // Also when nothing in it was one: the rest of the line was looked at, whatever else it says.
    return { said: `${all}${said}`, end: from + line.length };
  });
  for (const form of [OPTIONS, ...GIVEN, USER_AND, PAIR])
    text = swap(text, form, ({ index, 0: all, groups }, its) => {
      const name = groups?.['name'] ?? 'password';
      const from = index + all.length;
      const quote = groups === undefined ? /^\\{0,7}["'`]/.exec(its.slice(from, from + 8))?.[0] : groups['quote'];
      const begin = groups === undefined ? from + (quote?.length ?? 0) : from;
      const value = valueAt(its, begin, quote);
      // Another option, or where its input comes from.
      if (/^(?:-|[<>|&])/.test(value.text) || !secret(name, value, its, true)) return undefined;
      // The key that ends a line is no part of it.
      const key = value.quoted ? value.text.replace(/(?:\\+[rn])+$/, '') : value.text;
      met(key);
      return { at: begin, said: MARK.key, end: value.end - (value.text.length - key.length) };
    });
  text = swap(text, BOTH, ({ index, 0: all }, its) => {
    const at = index + all.length;
    const { text: key, end } = valueAt(its, at, undefined);
    if (key.length < 4 || !SPECIAL.test(key) || !secret('password', { text: key, end, quoted: false }, its, true)) return undefined;
    met(key);
    return { at, said: MARK.key, end };
  });
  text = swap(text, NAMED, ({ index, 0: all, groups }, its) => {
    const { name, set, says, beside, tag, quote } = groups! as Record<string, string | undefined>;
    const before = its.slice(Math.max(0, index - 40), index);
    const from = index + all.length;
    if (quote !== undefined && set !== undefined && !SET_QUOTED.test(set) && closes(its, index, quote, from)) return undefined;
    const value = valueAt(its, from, quote);
    if (/^auth$/i.test(name!) && !(set !== undefined && isBoth(value.text)) && !(/=/.test(set ?? '') && /[_-]$/.test(before))) return undefined;
    if (/^key$/i.test(name!) && !/[?&]$/.test(before) && !((set ?? says) !== undefined && isKey(value.text))) return undefined;
    if (/^pass$/i.test(name!) && (beside !== undefined || !isPass(before, name!, value))) return undefined;
    // The rest of it is out already.
    if (its[value.end] === MARK.key) return undefined;
    if (says !== undefined && (value.text.length < 4 || !SPECIAL.test(value.text))) return undefined;
    if (beside !== undefined && !besideName(name!, value, quote)) return undefined;
    // As a program's environment is given: a name in capitals and the value right after it.
    const environment = set === '=' && /(?:^|[^A-Za-z0-9_])[A-Z0-9_]*$/.test(before) && /^[A-Z0-9_]+$/.test(name!);
    if (!secret(name!, value, its, environment || tag !== undefined)) return undefined;
    met(value.text);
    return keyAt(its, from, value.end);
  });
  return swap(text, RUNS, ({ index, 0: all }, its) => {
    if (SUM.test(its.slice(Math.max(0, index - 14), index)) || ID.test(all)) return undefined;
    if (all.includes('/') ? randomParts(all) : random(all)) return keyAt(its, index, index + all.length, false);
    // One part of a path may be one.
    const said = all.replace(RUN, (part) => (random(part) && !ID.test(part) ? MARK.key : part));
    return said === all ? undefined : { said };
  });
}

// ─── Links that sign someone in ───

/** What an address is made of, also as JSON writes it. */
const BODY = String.raw`(?:[!#-&*-;=?-Z_a-z~[(]|\\(?:/|u00[\dA-Fa-f]{2}))`;
const EQUALS = String.raw`(?:=|%3[Dd]|\\u003[dD])`;
const QUERY = new RegExp(String.raw`(?<mark>[?#]|%3[Ff]|%23|\\u003[fF])(?<its>(?:[\w.[\]-]|%5[BbDd]){1,60}${EQUALS}${BODY}*)`, 'g');
const BETWEEN = /\\u0026(?:amp;)?|&(?:amp;)?|%26|[?#;]|%3[Ff]|%23|\\u003[fF]/;
/** Fields that let someone in, by themselves; and those of a sign-in, of which one alone could be anything's. */
const LETS_IN = /^(?:(?:access|id|refresh|auth|login|session|reset|invite|verification|confirmation|magic|security)[_-]?token|token|sig|signature|code_challenge|code_verifier|client_secret|ticket|saml(?:request|response|art)|assertion|oauth_(?:token|verifier|signature)|otp|jwt|hmac|x-(?:amz|goog|oss)-(?:signature|credential|security-token)|awsaccesskeyid|ossaccesskeyid|auth_?key|user_code|device_code)$/i;
const OF_SIGNING_IN = /^(?:client_id|response_type|redirect_uri|code_challenge_method|grant_type)$/i;
const ONCE = /^(?:code|state|nonce|sid|session(?:_?id|_state)?|auth|hash)$/i;

function signsIn(query: string): boolean {
  let [signing, once] = [0, 0];
  for (const pair of query.split(BETWEEN)) {
    const [, name, value] = /^(.*?)(?:=|%3[Dd]|\\u003[dD])(.*)$/.exec(pair) ?? [];
    if (name === undefined || value === undefined || value === '' || PLACE.test(value) || NO_SECRET.test(value)) continue;
    if (LETS_IN.test(name) && !/^\d+$/.test(value)) return true;
    if (OF_SIGNING_IN.test(name)) signing += 1;
    else if (ONCE.test(name) && (mixed(value, 6) || value.length >= 16)) {
      if (mixed(value, 16)) return true;
      once += 1;
    }
  }
  return signing + once >= 2;
}

/** The part of a path that is good for one person, once: after what says so, or in the address of a hook. */
const PATHS = /(?<before>\/(?:magic(?:-?link)?s?|invit(?:e|es|ation|ations)|reset(?:-?password)?|password-?reset|verify|verification|confirm|confirmation|activate|activation|login|signin|sign-in|sso|join)\/)(?<its>[\w~.%=-]{16,400})/gi;
const HOOKS = new RegExp(String.raw`(?<=[A-Za-z]:)(?:\\?/){2}${BODY}+`, 'g');

const WINDOW = 60;
const moreOfLink = (piece: string): boolean => !/^https?:/i.test(piece) && (/[=&%]/.test(piece) || mixed(piece, 6));
function withoutLinks(whole: string): string {
  let text = whole;
  if (/[?#]|%3f|%23|\\u003f/i.test(text)) {
    text = swap(text, QUERY, ({ index, groups }, its) => {
      const { mark, its: query } = groups! as { mark: string; its: string };
      if (!signsIn(query)) return undefined;
      const link = query.replace(/[.,;:!(]+$/, '');
      const end = index + mark.length + link.length;
      // At the end of a line as wide as a window: what stands on the next is the rest of it.
      return { said: `${mark}${MARK.link}`, end: end >= WINDOW && !its.slice(end - WINDOW, end).includes('\n') ? brokenOn(its, end, moreOfLink) : end };
    });
  }
  if (!text.includes('/')) return text;
  text = swap(text, PATHS, ({ groups }) => {
    const { before, its } = groups! as { before: string; its: string };
    const token = its.replace(/[.]+$/, '');
    return mixed(token, 16) && opaque(token) ? { said: `${before}${MARK.link}${its.slice(token.length)}` } : undefined;
  });
  return swap(text, HOOKS, ({ 0: all }) => {
    if (!/hook/i.test(all)) return undefined;
    const said = all.replace(/(?<=\/)[\w-]{16,}/g, (part) => (mixed(part, 16) ? MARK.key : part));
    return said === all ? undefined : { said };
  });
}

// ─── Addresses of computers ───

const PART = '(?:25[0-5]|2[0-4]\\d|1\\d\\d|[1-9]?\\d)';
const IPV4 = new RegExp(String.raw`(?:(?<![\d.])|(?<=%[\dA-Fa-f]{2}))${PART}(?:\.${PART}){3}(?!\.?\d)`, 'g');
/** The same in a name a network gave it. */
const IN_HOST = new RegExp(`(?<=${START}(?:ec2|ip|host|static|dynamic|dsl|cpe|pool|customer|client|dhcp|node|vps|server)-)${PART}(?:-${PART}){3}(?=[.-][A-Za-z])`, 'gi');
const COLON = '(?::|%3[Aa])';
/** What follows is looked at before what stands before it: at most places there is nothing more to do. */
const IPV6 = new RegExp(`(?=[\\da-f]{1,4}${COLON})(?:(?<![\\w:.])|${CODE})[\\da-f]{1,4}(?:${COLON}[\\da-f]{0,4}){2,8}(?![\\w])`, 'gi');

/** Not of the internet: this computer, a local network, those kept for examples and for no one. */
function isLocal([a, b, c]: readonly number[]): boolean {
  if (a === 0 || a === 10 || a === 127 || a! >= 224) return true;
  if (a === 100) return b! >= 64 && b! <= 127;
  if (a === 169) return b === 254;
  if (a === 172) return b! >= 16 && b! <= 31;
  if (a === 192) return b === 168 || (b === 0 && (c === 0 || c === 2));
  if (a === 198) return b === 18 || b === 19 || (b === 51 && c === 100);
  return a === 203 && b === 0 && c === 113;
}
const RESOLVERS = new Set(['1.1.1.1', '1.0.0.1', '8.8.8.8', '8.8.4.4', '9.9.9.9']);
/** Before a number of four parts: that it is a version; or that it is the address of something. */
const OF_VERSION = /(?:\bv|(?:\bver\.?|version|版本号?|\bOID|\bbuild|\brelease|\brev)["']?[ \t]{0,4}[:：=]?[ \t]{0,4}["'`]?|(?:[=<>~!]=|[~^])[ \t]{0,4}["'`]?)$/i;
const OF_ADDRESS = /(?:\/\/|@)["'([]?$|(?:(?<![a-z])(?:ipv?4?(?:[ _-]?addr(?:ess)?)?|inet|host(?:name)?|server|addr(?:ess)?|remote|peer|dns|nameserver|ping|ssh|telnet|connect(?:ed|ing|ion)?(?:[ \t]+to)?|(?:E[A-Z]{4,}|bytes|login|connection|request|packets?)(?:[ \t]+from)?|listen(?:ing)?(?:[ \t]+on)?|gateway|traceroute|dig|nslookup)|地址|主机|服务器|公网|外网|出口)["']?[ \t]{0,4}[:：=(是为]{0,3}[ \t]{0,4}["'([]?$/i;

function isVersion(parts: readonly number[], at: number, end: number, text: string): boolean {
  const [before, after] = [text.slice(Math.max(0, at - 40), at), text.slice(end, end + 24)];
  if ((parts[1] === 0 && parts[2] === 0 && parts[3] === 0) || OF_VERSION.test(before) || /^-(?:node|rc|alpha|beta|pre|dev|snapshot)\b/i.test(after)) return true;
  // So small in all its parts, and nothing around it of a network; or first on its line and words after it, as the number of a heading.
  if (parts.some((part) => part > 30)) return false;
  if (/(?:^|\n)[ \t#>*/-]*$/.test(before) && /^[ \t]+[^\W\d]/.test(after)) return true;
  return !(/^(?::\d{2,5}\b|\/\d{1,2}\b|[ \t]+port\b)/i.test(after) || OF_ADDRESS.test(before) || RESOLVERS.has(parts.join('.')));
}

/** Of the internet: one of those given out (2000::/3), not of the two kept for examples. */
function isPublic(address: string): boolean {
  if (!isIPv6(address)) return false;
  const [first = '', second = ''] = address.split(':');
  const [a, b] = [Number.parseInt(first || '0', 16), Number.parseInt(second || '0', 16)];
  return a >= 0x2000 && a <= 0x3fff && !(a === 0x2001 && b === 0xdb8) && !(a === 0x3fff && b < 0x1000);
}

function withoutAddresses(whole: string): string {
  let text = whole;
  if (/\d\.\d/.test(text)) {
    text = swap(text, IPV4, ({ index, 0: all }, its) => {
      const parts = all.split('.').map(Number);
      return isLocal(parts) || isVersion(parts, index, index + all.length, its) ? undefined : { said: MARK.ip };
    });
  }
  if (/\d-\d/.test(text)) text = swap(text, IN_HOST, ({ 0: all }) => (isLocal(all.split('-').map(Number)) ? undefined : { said: MARK.ip }));
  if (!/[\da-f](?::|%3A)[\da-f:%]/i.test(text)) return text;
  return swap(text, IPV6, ({ index, 0: all }) => {
    // Whole; without what stands after a last colon, a port; without a colon that ends a phrase.
    for (const one of [all, all.replace(/(?::|%3[Aa])[\da-fA-F]{0,5}$/, '')]) if (isPublic(one.replace(/%3[Aa]/g, ':'))) return { said: MARK.ip, end: index + one.length };
    return undefined;
  });
}

// ─── Names ───

/** Names of accounts that are words like others: only taken out of the path of a folder. */
const COMMON = new Set(
  [
    'admin administrator root user users guest owner username name person people me you we my your account member host nobody everyone default public shared private common new old super system superuser',
    'home work office studio lab team school student teacher staff company family personal local localhost remote main master primary backup temp tmp demo test tester testing sample example hello world',
    'dev devel develop developer developers debug build builder ci runner jenkins deploy ops code coder data database web www app apps api server client service services daemon cloud git svn hub docker vagrant kube',
    'ubuntu debian fedora centos arch linux unix windows win mac macbook imac apple pc laptop desktop computer android node python java ruby php go rust pi raspberry box shop store bot robot agent assistant claude model',
    'mail email info support help sales game games music photo video media design art book note notes doc docs project projects download downloads document documents library software file files max min alpha beta gamma delta echo nova orange lemon tiger dragon panda cat dog fox wolf bear lion bird fish bee',
    'mark will bill rose grace may june jack frank dean chase king sky sun moon star joy hope faith dawn ray rob pat drew grant pierce miles summer autumn crystal amber jade pearl olive ivy lily daisy cliff glen heath lane penny sandy sunny rich guy an ann lee long song sing young',
  ].flatMap((some) => some.split(' ')),
);
/** Folders in the place of people's that are the system's own. */
const NO_ONES = /^(?:shared|public|default|default user|all users|guest)$/i;
/** After `/home/`, in the addresses of a site: pages. */
const PAGES = /^(?:index|main|about|contact|login|logout|signin|signup|dashboard|settings|profile|pages?|home|products?|orders?|lists?|details?|search|news|blog|posts?|banner|hero|header|footer|layout|components?|styles?|assets|images?|img|css|js|api|static)$|\.[a-z\d]{1,5}$/i;

const SLASH = String.raw`(?:[\\/]{1,8}|%2F|%5C)`;
const lastOf = (folder: string): string | undefined => folder.split(/[\\/]+/).findLast((part) => part !== '');
/** Letters of an alphabet and digits, of which a word is made; Chinese stands beside a path or a name without a space. */
const LATIN = String.raw`\p{Script=Latin}\p{N}`;
const BEFORE_PATH = String.raw`(?:(?<![${LATIN}_.~-])|${CODE})`;
/** After a folder: its path goes on, or something that is no part of a name follows. */
const ENDED = String.raw`(?![${LATIN}_-]|\.[${LATIN}])`;

/** A person's folder, however its slashes are and wherever Windows's drive is found by another system. */
function folderForm(folder: string): RegExp | undefined {
  const parts = folder.split(/[\\/]+/).filter((part) => part !== '');
  if (parts.length === 0) return undefined;
  const drive = /^([A-Za-z]):$/.exec(parts[0]!)?.[1];
  const begin = drive === undefined ? (folder.startsWith('\\') ? SLASH : String.raw`(?:\\{0,4}/|%2F)`) : `(?:${drive}(?::|%3A)|(?:${SLASH}(?:mnt|cygdrive))?${SLASH}${drive})${SLASH}`;
  return new RegExp(`${BEFORE_PATH}${begin}${(drive === undefined ? parts : parts.slice(1)).map(written).join(SLASH)}${new RegExp(`[${LATIN}]$`, 'u').test(folder) ? ENDED : ''}`, 'giu');
}
const inName = (letters: string): string => `(?:[${letters}_.~+@-]|%(?!2F|5C|20|22|USER)[\\da-f]{2})`;
/** Anyone's folder, by where the systems keep them. Its name ends where the letters of an alphabet do, unless a slash says that more is of it. */
const FOLDERS = [
  `(?<before>${BEFORE_PATH}(?:\\\\{0,4}/|%2F)(?:home|Users)${SLASH})(?<name>${inName('\\p{L}\\p{M}\\p{N}')}{1,60}(?=${SLASH})|`,
  // One of Windows may have spaces in it; the slash after it is of the kind of the one before.
  `(?<before>(?:${BEFORE_PATH}[a-z](?::|%3A)|(?<=[\\\\/][a-z]))${SLASH}(?:Users|Documents and Settings)(?<slash>${SLASH}))(?<name>(?:${inName('\\p{L}\\p{M}\\p{N}')}|(?: |%20)(?=[\\p{L}\\p{N}])){1,60}(?=\\k<slash>)|`,
].map((begin) => new RegExp(`${begin}${inName(LATIN)}{1,60}|${inName('\\p{L}\\p{M}\\p{N}')}{1,60})(?<more>${SLASH})?`, 'giu'));

/** At most so many keys are looked for again: a text of nothing but keys would take as long as their number and its length. */
const MOST_KNOWN = 200;

/**
 * Hides what is the person's in a text: one character stands for each, told and counted by `readable`. `known`: keys
 * told by their names in one text; they are looked for from then on in the others, where nothing may say what they are.
 */
export function hidingOf({ folder, names = [], keys: own = [] }: Person = {}, known = new Set<string>()): (text: string) => string {
  // Where a service asks for none a word was given, as a computer's own does.
  for (const key of own) if (key.length >= 12 && tells(key)) known.add(key);
  const theirs = folder === undefined ? undefined : folderForm(folder);
  const called = [...new Set([...(folder === undefined ? [] : [lastOf(folder) ?? '']), ...names].map((name) => name.trim()))]
    .filter((name) => [...name].length >= (/^[\x20-\x7e]*$/.test(name) ? 3 : 2) && !COMMON.has(name.toLowerCase()) && !/^\d+$/.test(name))
    // The longer first: one may be the beginning of another.
    .sort((a, b) => b.length - a.length);
  const alone = called.map((name) => {
    // Characters of no alphabet stand side by side: only a letter of the same kind makes a name a part of another word.
    if (!/^[\p{Script=Latin}\p{M}\p{N}\p{P}\p{S}\p{Zs}]+$/u.test(name)) return written(name);
    return `(?:(?<![${LATIN}])|${CODE})${written(name)}(?:(?![${LATIN}])|(?=(?:['’]?s|de)[-_ ]?(?:i?mac|pc|laptop|desktop|book)))`;
  });
  const alike = alone.length === 0 ? undefined : new RegExp(alone.join('|'), 'giu');
  let again: { readonly size: number; readonly form: RegExp } | undefined;
  const keys = (): RegExp | undefined => {
    if (known.size === 0 || again?.size === known.size) return again?.form;
    const form = [...known].slice(0, MOST_KNOWN).sort((a, b) => b.length - a.length).map((key) => `${/^\w/.test(key) ? START : ''}${written(key)}${/\w$/.test(key) ? '(?![A-Za-z0-9])' : ''}`);
    again = { size: known.size, form: new RegExp(form.join('|'), 'gu') };
    return again.form;
  };
  return (whole) => {
    let text = settled(whole);
    if (text === '') return text;
    const had = keys();
    if (had !== undefined) text = swap(text, had, () => ({ said: MARK.key }));
    text = withoutAddresses(withoutKeys(withoutLinks(text), known));
    if (theirs !== undefined) text = swap(text, theirs, () => ({ said: MARK.folder }));
    if (/users|home|settings/i.test(text))
      for (const form of FOLDERS)
        text = swap(text, form, ({ groups }) => {
          const { before, name, more } = groups! as { before: string; name: string; more?: string };
          if (NO_ONES.test(name) || PLACE.test(name) || (/home/i.test(before) && more === undefined && PAGES.test(name))) return undefined;
          return { said: `${before}${MARK.name}${more ?? ''}` };
        });
    return alike === undefined ? text : swap(text, alike, () => ({ said: MARK.name }));
  };
}

/** The whole text as it is read, and how many of each kind stood in it: several of one kind side by side are one. */
export function readable(text: string): { readonly text: string; readonly hidden: Hidden } {
  const hidden = { key: 0, link: 0, ip: 0, name: 0 };
  return {
    text: text.replace(/([\uFDD0-\uFDD4])\1*/g, (_all, one: string) => {
      hidden[KINDS[one]!] += 1;
      return one === MARK.folder ? '~' : '•••';
    }),
    hidden,
  };
}
