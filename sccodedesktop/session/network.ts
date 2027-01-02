/**
 * How a process of this computer's reaches the network: through its proxy, trusting whom it trusts, a key staying at the site it is for. For the surfaces;
 * each calls it once, first thing, before anything is asked of the network.
 */

import { personsEnvironment } from '@sccode/hands/shell';
import { useOwnCertificates } from '@sccode/model/certificates';
import { keepConnections, useEnvironmentProxy } from '@sccode/model/proxy';
import { reachFar } from '@sccode/model/reaching';
import { keepKeysAtTheirSite } from '@sccode/model/redirects';

export function useThisNetwork({ env = process.env, said }: { readonly env?: NodeJS.ProcessEnv; readonly said?: (line: string) => void } = {}): void {
  keepConnections(useEnvironmentProxy(env) ? env : undefined);
  reachFar();
  keepKeysAtTheirSite();
  useOwnCertificates({ environment: () => personsEnvironment(), ...(said === undefined ? {} : { said }) });
}
