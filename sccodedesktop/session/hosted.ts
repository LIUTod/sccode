/**
 * The search of a model's service, for `web.search` when no search page can be read (`hands/search.ts`): whose is asked,
 * and what it used counted with the rest of what sccode asks on its own, and in the budget of the session it was for.
 */

import { homeModels, type Home, type ModelSettings } from '@sccode/home/store';
import type { SearchSetup } from '@sccode/hands';
import { webSearchOf, type Connection } from '@sccode/model';

import { isNear } from './connecting.ts';
import { noteSpent } from './usage.ts';

export interface HostedSetup {
  readonly home: Home;
  /** The model the session is at now, by its name in the settings. */
  readonly model: () => string;
  readonly project: string;
  readonly day: () => string;
  /** The session it is for; a member's is its lead's, whose budget it spends from. */
  readonly session?: () => string;
  readonly now?: () => Date;
  /** The network; the global fetch by default. */
  readonly fetch?: typeof fetch;
}

const connectionOf = ({ protocol, model, baseUrl, key }: ModelSettings): Connection => ({ protocol: protocol as Connection['protocol'], model, ...(baseUrl === undefined ? {} : { baseUrl }), ...(key === undefined ? {} : { key }) });

/**
 * The session's own service; where that has no search, the one that does the small work, then the default. What is said
 * to a model at hand goes to no service the person did not say it to.
 */
export function hostedSearch({ home, model, project, day, session, now = () => new Date(), fetch }: HostedSetup): NonNullable<SearchSetup['hosted']> {
  return () => {
    try {
      const { models, background, default: usual } = homeModels(home);
      const own = model();
      for (const name of new Set(isNear(models[own]?.baseUrl) ? [] : [own, background ?? usual, usual])) {
        const settings = models[name];
        // A plan's models are asked with its sign-in, and nothing is written on searching with that.
        const search = settings === undefined || settings.plan !== undefined ? undefined : webSearchOf(connectionOf(settings), fetch);
        if (search === undefined) continue;
        return {
          name: `The model service (${search.host})`,
          url: search.url,
          async ask(query, signal) {
            const { cost, ...came } = await search.ask(query, signal);
            if (cost !== undefined) noteSpent(home, { day: day(), what: 'search', ...(session === undefined ? {} : { session: session(), at: now().toISOString() }), model: name, project, cost });
            return came;
          },
        };
      }
    } catch {
      // Settings that cannot be read name none.
    }
    return undefined;
  };
}
