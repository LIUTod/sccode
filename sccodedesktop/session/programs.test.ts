/** What a repository on this computer would have git run (`programscases.ts`). */

import { programsCases } from './programscases.ts';
import { groundHere } from './repositoryground.ts';

programsCases((_root, env) => groundHere({ env: async () => env }));
