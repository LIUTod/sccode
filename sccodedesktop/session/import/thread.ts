/** The thread that reads what was had elsewhere (`desk.ts`): it is asked by `ask.ts`, and answers each question when it has read. */

import { parentPort, workerData } from 'node:worker_threads';

import { openDesk, type DeskSetup } from './desk.ts';

/** One of the desk's functions, and what it is given. */
export interface Asked {
  readonly id: number;
  readonly what: 'sources' | 'list' | 'whole' | 'offers';
  readonly source?: string | undefined;
  readonly key?: string | undefined;
}
export type Told = { readonly id: number; readonly answer: unknown } | { readonly id: number; readonly error: string };

const desk = openDesk(workerData as DeskSetup);
const answer = async ({ what, source = '', key = '' }: Asked): Promise<unknown> => {
  if (what === 'sources') return desk.sources();
  if (what === 'offers') return desk.offers(source);
  return what === 'list' ? desk.list(source) : desk.whole(source, key);
};
parentPort?.on('message', (asked: Asked) => {
  answer(asked).then(
    (given) => parentPort?.postMessage({ id: asked.id, answer: given } satisfies Told),
    (error: unknown) => parentPort?.postMessage({ id: asked.id, error: error instanceof Error ? error.message : String(error) } satisfies Told),
  );
});
