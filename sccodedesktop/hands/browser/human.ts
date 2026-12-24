/**
 * Whether a page asks for proof that a person is there. Told from what the page is: what its frames and parts are
 * named, and what it says of itself with hardly anything else on it; not from which service made the check. A check
 * is never answered here and never gone around: the person is told, and what is asked of the page waits for them.
 *
 * Pure.
 */

/** What of a page is looked at for it (`reader.js`, `checks`). */
export interface Signs {
  readonly title: string;
  /** The address without what is asked of it: words looked for are not what the page is. */
  readonly address: string;
  /** What its own document says, from its beginning. */
  readonly words: string;
  /** How much there is to read on it. */
  readonly size: number;
  /** Fields to fill in outside of the parts below. */
  readonly fields: number;
  /** The frames and parts that are named as a check is, as large as they are seen. */
  readonly parts: readonly CheckPart[];
  /** A file, or a page this computer serves: made here, whatever it says; only a check opened over it is one. */
  readonly here?: boolean;
}

/** Whether a page is from this computer itself. */
export function fromHere(url: string): boolean {
  if (!URL.canParse(url)) return false;
  const { protocol, hostname } = new URL(url);
  return protocol === 'file:' || /^(?:(?:.+\.)?localhost|127(?:\.\d+){3}|0\.0\.0\.0|\[::1\])$/.test(hostname);
}
export interface CheckPart {
  readonly width: number;
  readonly height: number;
  /** A frame, or something laid over the page: not a piece of its text. */
  readonly over: boolean;
}

/** A page of a check says this and little else; one with more to read is about something else. */
const LITTLE = 1500;
/** By its address alone, it has hardly a sentence. */
const HARDLY = 500;
/** A part this large is the check itself, opened; the box that is ticked, and the badge in a corner, are smaller. */
const OPENED = { width: 240, height: 200 };
/** The badge that only says the site has such a check: nothing is asked. */
const BADGE = { width: 256, height: 60 };

/** What a check says, in the languages it is met in: that you are a person, that you are no program, what is to be moved. */
const SAYS = [
  /\b(?:you(?:'|’)?re|you are|are you|that you)(?: not)?(?: really)? (?:a |an )?(?:human|robot|bot|real person)\b/i,
  /\bnot a (?:ro)?bot\b|\bby a human\b|\bunusual traffic\b/i,
  /人[机機](?:验证|驗證|校验|校驗|识别|識別)|安全(?:验证|驗證)|(?:验证|驗證|确认|確認|证明|證明).{0,8}真人|不是(?:一个|一個)?(?:机器人|機器人)/,
  /(?:拖动|拖動|按住|滑动|滑動).{0,10}(?:滑块|滑塊|拼图|拼圖)/,
  /ロボットではありません|人間であることを|로봇이 아닙니다|사람인지 확인/,
  /\bkein Roboter\b|\bein Mensch (?:sind|bist)\b|\bpas un robot\b|\bêtes (?:bien )?(?:un )?humain|\bno (?:soy|eres|es) un robot\b|\bnão (?:sou|é) um robô\b|не робот/i,
];

export function asksForPerson({ title, address, words, size, fields, parts, here }: Signs): boolean {
  // Opened over whatever else is there.
  if (parts.some(({ width, height, over }) => over && width >= OPENED.width && height >= OPENED.height)) return true;
  if (here === true || size > LITTLE) return false;
  // With fields to fill in it is a form that has a check in it; one alone is what is looked for, or the check's own.
  if (fields > 1) return false;
  if (SAYS.some((says) => says.test(title) || says.test(words))) return true;
  return fields === 0 && ((size <= HARDLY && /captcha/i.test(address)) || parts.some(({ width, height }) => width > BADGE.width || height > BADGE.height));
}
