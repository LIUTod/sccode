/** A model's name as it is shown (`settings/whose.ts`), wherever a part of the window writes one. */

import { modelTitle } from './settings/whose.ts';
import { useStore } from './store.ts';

export function useModelTitle(): (name: string) => string {
  const models = useStore((state) => state.settings?.models);
  return (name) => modelTitle(name, models);
}
