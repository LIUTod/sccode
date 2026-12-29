/** Wallpapers for the walks: one sccode draws, or a light picture of the person's own; hung, and the window dressed as each asks. */

import { isDark } from '../dress.ts';
import { NO_BACKING, setPrefs, type Backing, type Prefs } from '../prefs.ts';
import { takePicture } from '../settings/picture.ts';
import { wallState } from '../settings/wall.ts';
import { pause, until } from './kit.ts';

/** All of them are dark: the words over them are light. */
export const painted = (id: string): Backing => ({ ...NO_BACKING, kind: 'drawn', id });

let day: Promise<Backing> | undefined;
/** A pale sky over hills in a haze, with some darker trees: the words over it are dark. */
export function daylight(): Promise<Backing> {
  return (day ??= (async (): Promise<Backing> => {
    const canvas = document.createElement('canvas');
    [canvas.width, canvas.height] = [1600, 1000];
    const context = canvas.getContext('2d')!;
    const sky = context.createLinearGradient(0, 0, 0, 1000);
    for (const [at, colour] of [[0, '#cfe0f3'], [0.6, '#f4efe4'], [1, '#e9dfc8']] as const) sky.addColorStop(at, colour);
    context.fillStyle = sky;
    context.fillRect(0, 0, 1600, 1000);
    for (const [k, colour] of ['#c9d3d6', '#b4c3bd', '#9cb09f'].entries()) {
      context.fillStyle = colour;
      context.beginPath();
      context.moveTo(0, 1000);
      for (let x = 0; x <= 1600; x += 20) context.lineTo(x, 620 + k * 110 + Math.sin(x / (170 + k * 40) + k * 2) * 46);
      context.lineTo(1600, 1000);
      context.fill();
    }
    context.fillStyle = '#5f7a66';
    for (let n = 0; n < 24; n += 1) context.fillRect(40 + n * 66, 850 + ((n * 37) % 60), 10, 46);
    const blob = await new Promise<Blob>((done) => canvas.toBlob((its) => done(its!), 'image/png'));
    const taken = await takePicture(new File([blob], '白天.png', { type: 'image/png' }));
    if ('why' in taken) throw new Error(`the light picture was not kept: ${taken.why}`);
    return { ...NO_BACKING, kind: 'own', id: taken.id };
  })());
}

/** Says whether it is there, with the words it asks for. Taken off again, a plain theme is chosen. */
export async function hang(back: Backing, besides: Partial<Prefs> = {}): Promise<boolean> {
  const before = wallState.get().covers;
  setPrefs({ ...besides, theme: 'wall', back });
  await until(() => wallState.get().covers !== before, 3000);
  const there = await until(() => wallState.get().shown && document.documentElement.hasAttribute('data-wall') && wallState.get().covers?.dark === isDark(), 6000);
  await pause(300);
  return there;
}
