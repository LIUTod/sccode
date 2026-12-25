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

/** Makes it and puts it there. `made`: the picture at that size, null when the page gives none. Gives whether it is there now. */
export async function putPicture(width: number, height: number, made: (width: number, height: number) => Promise<Blob | null>, put: (picture: Blob) => Promise<void>): Promise<boolean> {
  let scale = pictureScale(width, height);
  for (let turn = 0; turn <= HALVINGS; turn += 1, scale /= 2) {
    const picture = await made(...pictureSize(width, height, scale));
    if (picture === null) continue;
    try {
      await put(picture);
      return true;
    } catch (error) {
      // Refused to this page: a smaller one would be too.
      if (error instanceof Error && error.name === 'NotAllowedError') return false;
    }
  }
  return false;
}
