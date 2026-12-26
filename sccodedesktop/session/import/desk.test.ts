/** Bringing conversations in without the catalogue of other agents, and with many and large files; nothing there is changed. */

import { appendFileSync, chmodSync, existsSync, mkdirSync, mkdtempSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterAll, describe, expect, it } from 'vitest';

import { openElsewhere } from './ask.ts';
import { openDesk } from './desk.ts';

const root = mkdtempSync(join(tmpdir(), 'sccode-desk-'));
afterAll(() => rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }));
/** A catalogue of one agent made up. */
const agents = join(root, 'agents');
mkdirSync(agents);
writeFileSync(join(agents, 'agents.json'), JSON.stringify({ agents: [{ id: 'made-up', name: 'Made up', format: 'projects', home: ['.made-up'], sessions: ['projects'] }] }));
const said = (text: string, by = 'user'): string => `${JSON.stringify({ type: by, cwd: root, timestamp: '2026-12-01T10:00:00.000Z', message: { content: text } })}\n`;
const person = (name: string, files: Readonly<Record<string, string>>): string => {
  const folder = join(root, name, '.made-up', 'projects', 'shop');
  mkdirSync(folder, { recursive: true });
  for (const [file, text] of Object.entries(files)) writeFileSync(join(folder, file), text);
  return join(root, name);
};

describe('the desk', () => {
  it('without the catalogue, or without a person, offers no other agent', () => {
    const one = person('without', { 'a.jsonl': said('hello') });
    expect(openDesk({ old: join(root, 'none'), person: one, copies: join(root, 'c'), agents: join(root, 'nowhere') }).sources()).toEqual([]);
    expect(openDesk({ old: join(root, 'none'), copies: join(root, 'c'), agents }).sources()).toEqual([]);
  });

  it('leaves out and counts what cannot be read, gives nothing outside the list, changes nothing', async () => {
    const one = person('some', { 'good.jsonl': said('Fix the rounding\nof the cart') + said('Done.', 'assistant'), 'broken.jsonl': 'not a record\n', 'helper.jsonl': `${JSON.stringify({ type: 'user', isSidechain: true, message: { content: 'x' } })}\n` });
    const file = join(one, '.made-up', 'projects', 'shop', 'good.jsonl');
    const before = statSync(file);
    const desk = openDesk({ old: join(root, 'none'), person: one, copies: join(root, 'c'), agents });
    const { entries, unread } = await desk.list('made-up');
    expect(entries).toEqual([{ key: 'projects/shop/good.jsonl', source: 'made-up:good', title: 'Fix the rounding', project: root, there: true, updated: '2026-12-01T10:00:00.000Z' }]);
    expect(unread).toBe(1);
    await expect(desk.whole('made-up', '../../outside.jsonl')).rejects.toThrow('no longer there');
    expect((await desk.whole('made-up', 'projects/shop/good.jsonl')).markdown).toContain('**Agent:** Done.');
    expect(statSync(file)).toMatchObject({ mtimeMs: before.mtimeMs, size: before.size, ino: before.ino });
  });

  // On Windows a file that was open a moment ago; here, one in a folder nothing may be taken from.
  it.skipIf(process.platform === 'win32' || process.getuid?.() === 0)('its copies, where they cannot be taken away just now, stop nothing: they go the next time', async () => {
    const one = person('held', { 'good.jsonl': said('A request') + said('Done.', 'assistant') });
    const copies = join(root, 'held-copies');
    const shut = join(copies, '1', 'shut');
    const open = (): ReturnType<typeof openElsewhere> => openElsewhere({ old: join(root, 'none'), person: one, copies, agents });
    const hold = (): void => {
      mkdirSync(shut, { recursive: true });
      writeFileSync(join(shut, 'copy.db'), '');
      chmodSync(shut, 0o500);
    };
    const first = open();
    await first.sources();
    hold();
    try {
      await first.close();
      expect(existsSync(shut)).toBe(true);
      const second = open();
      expect((await second.list('made-up')).entries).toHaveLength(1);
      chmodSync(shut, 0o700);
      await second.close();
    } finally {
      if (existsSync(shut)) chmodSync(shut, 0o700);
    }
    const third = open();
    await third.sources();
    expect(existsSync(shut)).toBe(false);
    await third.close();
  });

  it('5,000 files and one of 64 MB are read by a thread of their own: the service is not held up', async () => {
    const one = person('many', Object.fromEntries(Array.from({ length: 5000 }, (_, n) => [`s${String(n)}.jsonl`, said(`Request ${String(n)}`) + said('Done.', 'assistant')])));
    const large = join(one, '.made-up', 'projects', 'shop', 'large.jsonl');
    writeFileSync(large, said('The large one'));
    const printed = `${JSON.stringify({ type: 'assistant', message: { content: [{ type: 'tool_use', id: 't', name: 'Read', input: { path: 'a' } }] } })}\n${JSON.stringify({ type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: 't', content: 'x'.repeat(1 << 20) }] } })}\n`;
    for (let n = 0; n < 64; n += 1) appendFileSync(large, printed);
    const elsewhere = openElsewhere({ old: join(root, 'none'), person: one, copies: join(root, 'many-copies'), agents });
    let longest = 0;
    let last = performance.now();
    const timer = setInterval(() => { const now = performance.now(); longest = Math.max(longest, now - last); last = now; }, 5);
    const began = performance.now();
    const { entries, older } = await elsewhere.list('made-up');
    const listed = performance.now() - began;
    const { markdown } = await elsewhere.whole('made-up', 'projects/shop/large.jsonl');
    clearInterval(timer);
    console.log(`listed in ${String(Math.round(listed))} ms, the large one read in ${String(Math.round(performance.now() - began - listed))} ms, held up for ${String(Math.round(longest))} ms at most`);
    await elsewhere.close();
    expect([entries.length, older]).toEqual([5000, 1]);
    expect(markdown.length).toBeLessThan(200_000);
    expect(longest).toBeLessThan(250);
  }, 60_000);
});
