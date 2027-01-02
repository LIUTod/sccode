/**
 * What the person sent with their words, shown in the conversation: a kept picture is fetched from the host once and
 * remembered for the window's life, and one that cannot be fetched says so (it never waits for ever).
 */

const TYPES: Readonly<Record<string, string>> = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp' };

/** A kept picture as an address the page can show; undefined for what is not a picture. */
export function pictureSource(path: string, base64: string): string | undefined {
  const type = TYPES[path.split('.').at(-1)?.toLowerCase() ?? ''];
  return type === undefined ? undefined : `data:${type};base64,${base64}`;
}

/** How a kept file is asked for: the host's answer to `kept`. */
export type AskKept = (session: string, path: string) => Promise<{ readonly base64?: string }>;

/** How many pictures are remembered; the oldest goes first. */
const REMEMBERED = 64;

/** A picture's address by session and path, fetched once; undefined when it cannot be had. */
export function pictures(ask: AskKept): (session: string, path: string) => Promise<string | undefined> {
  const known = new Map<string, Promise<string | undefined>>();
  return (session, path) => {
    const key = `${session}\n${path}`;
    const had = known.get(key);
    if (had !== undefined) return had;
    if (known.size >= REMEMBERED) known.delete(known.keys().next().value ?? '');
    const fetched = ask(session, path).then(
      (answer) => (answer.base64 === undefined ? undefined : pictureSource(path, answer.base64)),
      () => undefined,
    );
    // A failure is not remembered: the next time the row is drawn, it is tried again.
    void fetched.then((source) => source === undefined && known.delete(key));
    known.set(key, fetched);
    return fetched;
  };
}

/** The longest side a picture goes with: the services make it no larger before the model sees it. */
export const PICTURE_LONGEST = 2000;
/** What a picture may weigh as it goes: it goes again with every question after, and each megabyte is a second or more before the answer begins. */
export const PICTURE_HEAVIEST = 1_000_000;

/** The size a picture is drawn at before it goes with words; undefined: it goes as it is. */
export function fitted(size: { readonly width?: number | undefined; readonly height?: number | undefined; readonly bytes: number }): { readonly width: number; readonly height: number } | undefined {
  const { width = 0, height = 0, bytes } = size;
  if (width <= 0 || height <= 0) return undefined;
  const scale = Math.min(1, PICTURE_LONGEST / Math.max(width, height));
  if (scale === 1 && bytes <= PICTURE_HEAVIEST) return undefined;
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) };
}

/** A file's kind as its card says it: its ending in capitals; '' when it has none that reads as one. */
export function kindOf(name: string): string {
  const ending = /[^.\\/]\.([A-Za-z0-9]{1,5})$/.exec(name)?.[1] ?? '';
  return ending.toUpperCase();
}
