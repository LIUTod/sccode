// Conversations of other agents, made up in every format of the catalogue, for the walk that brings some in. Without
// the catalogue (`session/agents/`) there are none. And one brought in some time ago
// that is about as long as they get, for reading it where it is carried on.
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';

import { homeAt } from '../../../home/store/index.ts';
import { otherAgents } from '../../../session/import/catalog.ts';
import { madeUpElsewhere, madeUpSetup } from '../../../session/import/madeup.ts';
import { markdown } from '../../../session/import/said.ts';
import { importConversation } from '../../../session/importing.ts';

export const LONG = '迁移到新的支付接口';

export default function seed({ home, project, person, first }) {
  madeUpElsewhere(otherAgents(), person, project);
  if (first) return;
  // Two services and a skill, of two of them. The first one's skills are used where they are.
  madeUpSetup(otherAgents().filter((one) => ['projects', 'rollout'].includes(one.id)), person);
  const said = Array.from({ length: 2400 }, (_, n) => [
    { who: 'person', text: `第 ${n + 1} 步：把 \`pay/v1\` 的调用换成新的接口，保留原来的错误提示。` },
    { who: 'tool', text: `Read \`src/pay/step-${n + 1}.ts\``, output: `export function pay${n + 1}(order) {\n  return client.post('/v1/pay', order);\n}\n`.repeat(4).trim() },
    { who: 'tool', text: `shell \`pnpm test pay-${n + 1}\``, output: n % 7 === 0 ? '1 failed' : '12 passed', ...(n % 7 === 0 ? { failed: true } : {}) },
    { who: 'agent', text: `已改完第 ${n + 1} 处：\n\n- 请求发往 \`/v2/payments\`，金额以分为单位\n- 超时后重试一次，仍失败时给出原来的提示\n\n\`\`\`ts\nexport async function pay${n + 1}(order: Order): Promise<Receipt> {\n  const made = await client.post('/v2/payments', { amount: Math.round(order.total * 100) });\n  return receiptOf(made);\n}\n\`\`\`\n\n${'旧接口在月底停用，这一处已经不再经过它。'.repeat(8)}` },
  ]).flat();
  const at = new Date(Date.now() - 40 * 86_400_000);
  mkdirSync(join(home, 'sessions'), { recursive: true });
  importConversation(homeAt(home), { from: 'scream-code', title: LONG, project, at: at.toISOString(), markdown: markdown({ from: 'scream-code', title: LONG, project }, said) }, at);
}
