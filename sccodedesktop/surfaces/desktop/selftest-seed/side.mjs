// What the side area's walk needs in the project: a few files to change and a folder an undo does not bring back.
// All of it is ignored by git (`server/.gitignore`), so the project's git state is as the other steps expect it.
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const refresh = `import { request } from './http.ts';

/** Asks for a fresh token. */
export async function refresh(token: string): Promise<string> {
  const answer = await request('/api/refresh', { token });
  if (answer.status === 401) throw new Error('signed out');
  return answer.token;
}
`;

export default function seed({ project }) {
  const server = join(project, 'server');
  mkdirSync(join(server, 'uploads'), { recursive: true });
  writeFileSync(join(server, '.gitignore'), '*\n');
  writeFileSync(join(server, 'refresh.ts'), refresh);
  writeFileSync(join(server, 'config.ts'), 'export const config = {\n  retries: 3,\n};\n');
  writeFileSync(join(server, 'login.ts'), 'export const attempts = 5;\n');
  for (const name of ['avatar.png', 'invoice.pdf', 'scan.png']) writeFileSync(join(server, 'uploads', name), 'x');
}
