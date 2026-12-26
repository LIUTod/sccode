/** A drawing put on the clipboard as a picture: at twice its size where that fits, else as large as a picture can be. */

/** The longest side and the area a canvas still gives a picture of. */
const SIDE = 65_535;
const AREA = 16_384 * 16_384;
/** Not made that large by this computer, or not taken: half of it, so many times. */
const HALVINGS = 3;

export const pictureScale = (width: number, height: number): number => Math.min(2, SIDE / Math.max(width, height), Math.sqrt(AREA / (width * height)));
/** The picture's sides, in whole pixels: none is cut off, and none is over. */
export const pictureSize = (width: number, height: number, scale: number): readonly [number, number] => {
  const side = (length: number): number => Math.max(1, scale === 2 ? Math.min(SIDE, Math.ceil(length * scale)) : Math.floor(length * scale));
  return [side(width), side(height)];
};

/** So long it is waited for; then it is said that it is not there, and it does not come any more. */
export const MOST_MS = 10_000;

let latest = 0;
/** Something is put on the clipboard now. What is copied last is what stays there: a picture still being made does not take its place. */
export const copiedAnew = (): void => void (latest += 1);

/**
 * Makes it and puts it there. `made`: the picture at that size, null when the page gives none; `over`: it is not waited
 * for any more. Gives whether it is there now.
 */
export async function putPicture(width: number, height: number, made: (width: number, height: number, over: AbortSignal) => Promise<Blob | null>, put: (picture: Blob) => Promise<void>, most = MOST_MS): Promise<boolean> {
  copiedAnew();
  const [mine, over] = [latest, new AbortController()];
  const wanted = (): boolean => mine === latest && !over.signal.aborted;
  const making = async (): Promise<boolean> => {
    let scale = pictureScale(width, height);
    for (let turn = 0; turn <= HALVINGS && wanted(); turn += 1, scale /= 2) {
      const picture = await made(...pictureSize(width, height, scale), over.signal);
      if (picture === null) continue;
      if (!wanted()) return false;
      try {
        await put(picture);
        return true;
      } catch (error) {
        // Refused to this page: a smaller one would be too.
        if (error instanceof Error && error.name === 'NotAllowedError') return false;
      }
    }
    return false;
  };
  // What the person copies by the keys meanwhile.
  const page = typeof document === 'undefined' ? undefined : document;
  for (const how of ['copy', 'cut'] as const) page?.addEventListener(how, copiedAnew, true);
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<boolean>((done) => {
    timer = setTimeout(() => {
      over.abort();
      done(false);
    }, most);
  });
  try {
    return await Promise.race([making(), late]);
  } finally {
    clearTimeout(timer);
    for (const how of ['copy', 'cut'] as const) page?.removeEventListener(how, copiedAnew, true);
  }
}
