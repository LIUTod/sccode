/**
 * A canvas on screen when the system's drawing process ends under it, as when a graphics driver starts again: what was
 * drawn on it is gone, and it is shown as a white sheet until it can be drawn on again. It is out of sight meanwhile, and
 * `draw` is called once it is back.
 */
export function drawnAgain(canvas: HTMLCanvasElement, draw: () => void): () => void {
  const lost = (): void => void (canvas.style.visibility = 'hidden');
  const back = (): void => {
    canvas.style.visibility = '';
    draw();
  };
  canvas.addEventListener('contextlost', lost);
  canvas.addEventListener('contextrestored', back);
  return () => {
    canvas.removeEventListener('contextlost', lost);
    canvas.removeEventListener('contextrestored', back);
  };
}
