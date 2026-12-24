// For the walk of answers: pictures the project has (a chart, one too large to show, a link that leads out of the
// project). All of it is ignored by git (`out/.gitignore`), so the project's git state is as the other steps expect it.
import { mkdirSync, symlinkSync, truncateSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const BARS = [['/api/login', 5003], ['/api/orders', 1840], ['/api/list', 420], ['/api/me', 96]];
const chart = `<svg xmlns="http://www.w3.org/2000/svg" width="720" height="300" viewBox="0 0 720 300" font-family="system-ui, sans-serif" font-size="14"><rect width="720" height="300" fill="#ffffff"/><text x="24" y="38" font-size="16" font-weight="600" fill="#1c2430">各接口的 P99 用时（毫秒）</text>${BARS.map(([name, ms], n) => `<text x="24" y="${90 + n * 52}" fill="#4a5568">${name}</text><rect x="130" y="${72 + n * 52}" width="${Math.max(4, Math.round(ms / 10))}" height="26" rx="4" fill="${n === 0 ? '#e5484d' : '#5b8def'}"/><text x="${142 + Math.round(ms / 10)}" y="${90 + n * 52}" fill="#4a5568">${ms}</text>`).join('')}</svg>`;

export default function seed({ home, project }) {
  const out = join(project, 'out');
  mkdirSync(out, { recursive: true });
  writeFileSync(join(out, '.gitignore'), '*\n');
  writeFileSync(join(out, '用时 分布.svg'), chart);
  writeFileSync(join(out, 'recording.png'), '');
  truncateSync(join(out, 'recording.png'), 13 * 1024 * 1024);
  writeFileSync(join(home, 'inside.png'), 'x');
  try {
    symlinkSync(join(home, 'inside.png'), join(out, 'elsewhere.png'));
  } catch {
    // Windows without the right to make links: the name is there for none.
  }
}
