/** A short name for a session, asked of a model once. */

import { describe, expect, it } from 'vitest';

import type { Answer, Model, Request } from '@sccode/kernel';

import { askTitle, greets, plainLine, titleIn } from './titles.ts';

const answering = (text: string, seen?: Request[]): Model => ({ ask: async (request): Promise<Answer> => (seen?.push(request), { said: [{ type: 'text', text }], calls: [], cost: { in: 60, out: 8 }, finish: 'end' }) });

describe('the name in an answer', () => {
  it('one line, without quotes, a label or a full stop', () => {
    expect(titleIn('修复登录超时')).toBe('修复登录超时');
    expect(titleIn('「修复登录超时。」\n\n說明：……')).toBe('修复登录超时');
    expect(titleIn('Title: "Fix the login timeout."')).toBe('Fix the login timeout');
    expect(titleIn('标题：**给列表加分页**')).toBe('给列表加分页');
    expect(titleIn('# Why does it fail?')).toBe('Why does it fail?');
    expect(titleIn('修复 `login.ts` 的超时')).toBe('修复 login.ts 的超时');
  });
  it('none, when there is nothing or it is not a name', () => {
    expect(titleIn('  \n ')).toBeUndefined();
    expect(titleIn('x'.repeat(200))).toBeUndefined();
    // What it answers when nothing says yet what it is about.
    for (const none of ['-', '—', '「-」', '…']) expect(titleIn(none)).toBeUndefined();
  });
});

describe('the start of an answer, as one line', () => {
  it('without its marks', () => {
    expect(plainLine('## Done\n\n- **Prices** are rounded in `cart.ts`\n- [x] see [the note](docs/a.md)', 120)).toBe('Done Prices are rounded in cart.ts see the note');
    expect(plainLine('> 首屏*脚本*拆成两份，体积减少 ~~40%~~ **41%**。\n1. 见 `a_b_c`', 120)).toBe('首屏脚本拆成两份，体积减少 40% 41%。 1. 见 a_b_c');
    expect(plainLine('2 * 3 * 4, snake_case and __init__.py', 120)).toBe('2 * 3 * 4, snake_case and __init__.py');
  });

  it('without code blocks, tables and pictures, one still open too', () => {
    expect(plainLine('Before\n```ts\nconst a = 1;\n```\nafter ![shot](a.png)\n| a | b |\n|---|---|\n---\nend', 120)).toBe('Before after end');
    expect(plainLine('Before\n~~~\nnever closed\nmore', 120)).toBe('Before');
    expect(plainLine('```\nonly code\n```', 120)).toBe('');
  });

  it('cut short', () => {
    expect(plainLine('一'.repeat(300), 10)).toBe(`${'一'.repeat(9)}…`);
    expect(plainLine('  \n ', 10)).toBe('');
  });
});

describe('words that only greet', () => {
  it('say nothing of what a session is about, in any of these languages', () => {
    for (const text of ['你好', '你好！', '您好呀～', '哈喽，在吗？', '嗨 👋', '大家早上好', '你好 sccode', '妳好，在嗎', 'Hi', 'hello there!', 'Hey, good morning', 'hi你好', 'こんにちは', 'おはようございます', '안녕하세요', '¡Hola!', 'Bonjour', 'Привет!']) expect([text, greets(text)]).toEqual([text, true]);
  });
  it('anything beside the greeting does, and so does a short request', () => {
    for (const text of ['', '👋', '你好，帮我修一下登录', '修复测试', '继续', '喂养记录怎么导出', '在不在线都要能用', 'fix the tests', 'hi-res icons', 'say hello', 'highlight', '1', '你是谁', `你好${'！'.repeat(300)}`]) expect([text, greets(text)]).toEqual([text, false]);
  });
});

describe('asking for one', () => {
  it('one question, no tools, only the beginning of each side; what it cost is given back', async () => {
    const seen: Request[] = [];
    const found = await askTitle(answering('修复登录超时', seen), { said: '登'.repeat(5000), answered: '好'.repeat(5000) }, new AbortController().signal);
    expect(found).toEqual({ title: '修复登录超时', cost: { in: 60, out: 8 } });
    expect(seen).toHaveLength(1);
    expect(seen[0]!.tools).toEqual([]);
    expect(JSON.stringify(seen[0]!.messages).length).toBeLessThan(1600);
  });
  it('a model that does not answer, or fails, gives none', async () => {
    const failing: Model = { ask: async () => ({ failure: 'other', message: 'no' }) };
    expect(await askTitle(failing, { said: 'a', answered: 'b' }, new AbortController().signal)).toEqual({ cost: {} });
    const throwing: Model = { ask: async () => Promise.reject(new Error('gone')) };
    expect(await askTitle(throwing, { said: 'a', answered: 'b' }, new AbortController().signal)).toEqual({ cost: {} });
  });
});
