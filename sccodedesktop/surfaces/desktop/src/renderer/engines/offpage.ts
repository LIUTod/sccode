/** The page's worker (`offpage.ts`): takes one piece of work at a time and gives back what came of it. */

import { answer } from '../offwork.ts';

interface Scope {
  onmessage: ((event: { readonly data: { readonly id: number; readonly kind: 'colour'; readonly ask: never } }) => void) | null;
  postMessage(message: unknown): void;
}
const scope = self as unknown as Scope;

scope.onmessage = ({ data }) => {
  // What fails at once is heard by the page as this worker's error, and done there.
  const given: unknown = answer(data.kind, data.ask);
  if (given instanceof Promise) void given.then((made: unknown) => scope.postMessage({ id: data.id, given: made }));
  else scope.postMessage({ id: data.id, given });
};
