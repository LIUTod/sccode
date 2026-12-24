/**
 * The pages' pictures, on their way to where they are drawn. The next one comes only once this one is said to be drawn,
 * so one that nobody draws is let go of here: a page just come to the front sends its first before the window has a
 * place for it. The last of those is kept for that place; a page that keeps still sends no other.
 */

export interface Pictured {
  readonly session: string;
  readonly page: number;
  readonly frame: number;
}

/** `let go`: said of a picture that nobody draws now. */
export function pictures<P extends Pictured>(letGo: (picture: P) => void): { give(picture: P): void; take(draw: (picture: P) => boolean | void): () => void } {
  const drawing = new Set<(picture: P) => boolean | void>();
  /** By session: pages of one session come to the front one after another. */
  const left = new Map<string, P>();
  return {
    give(picture) {
      let taken = false;
      for (const draw of drawing) if (draw(picture) === true) taken = true;
      if (taken) return void left.delete(picture.session);
      left.set(picture.session, picture);
      letGo(picture);
    },
    /** `draw` says whether the picture is one it draws. */
    take(draw) {
      drawing.add(draw);
      for (const [session, picture] of left) if (draw(picture) === true) left.delete(session);
      return () => drawing.delete(draw);
    },
  };
}
