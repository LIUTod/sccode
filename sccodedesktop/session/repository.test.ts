/** The person's own git acts on this computer (`repositorycases.ts`). */

import { stampOf } from './fileside.ts';
import { repositories } from './repository.ts';
import { repositoryCases } from './repositorycases.ts';

repositoryCases({ acts: (_root, env) => repositories({ env: async () => env }), stampOf });
