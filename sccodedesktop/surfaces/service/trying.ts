/**
 * What the service is given to be tried without a model service (`SCCODE_FAKE_MODEL=1`): a model that answers from a
 * script, services read from it, stand-ins for the code hosts' tools, no network for the model catalogue, a program that
 * stands for ssh and connects to nothing, with a made-up person's settings for it, and terminals that read nothing
 * of the person's and leave nothing in their shell's history. A build that goes out has none of this (`main.ts`,
 * `CHECKS`).
 */

import { fakeConnect } from './fake.ts';
import { madeUpServers } from './scripts/servers.ts';
import { standIns } from './scripts/requests.ts';
import { fakeFetchJson, fakePlanQuota } from './scripts/settings.ts';

export const trying = {
  connect: fakeConnect,
  fetchJson: fakeFetchJson,
  planQuota: fakePlanQuota,
  // Nothing of the person's is started, nor their plan used.
  draws: false as const,
  plainShells: true as const,
  tools: standIns,
  servers: madeUpServers(),
  places: 8,
  // The catalogue that comes with the program, or the one the home was given: nothing is fetched.
  pullCatalog: (): Promise<unknown> => Promise.reject(new Error('no network here')),
};
