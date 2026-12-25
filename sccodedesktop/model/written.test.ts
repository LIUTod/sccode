/** A call that came as words: found where a model left one, and not where words only tell how a call is written. */

import { afterEach, describe, expect, it, vi } from 'vitest';

import { connect, forgetAnswered } from './connect.ts';
import { withoutWritten } from './written.ts';

const TOOLS = ['shell', 'read_file', 'files__read-text'];
const found = (text: string): { said: string; written: boolean } => {
  const { said, written } = withoutWritten([{ type: 'text', text }], TOOLS);
  return { said: said.flatMap((part) => (part.type === 'text' ? [part.text] : [])).join('|'), written };
};

/** As the models' own published formats have them, each calling `shell`. */
const FORMS = {
  'a token on every mark, a list of calls': '<｜DSML｜function_calls>\n<｜DSML｜invoke name="shell">\n<｜DSML｜parameter name="command" string="true">ls</｜DSML｜parameter>\n</｜DSML｜invoke>\n</｜DSML｜function_calls>',
  'the same under its later name': '<｜DSML｜tool_calls>\n<｜DSML｜invoke name="shell">\n<｜DSML｜parameter name="command" string="true">ls > a.txt</｜DSML｜parameter>\n</｜DSML｜invoke>\n</｜DSML｜tool_calls>',
  'the same with a space, and the list left out': '<｜DSML｜ invoke name="shell">\n<｜DSML｜ parameter name="command" string="true">ls</｜DSML｜ parameter>\n</｜DSML｜ invoke>',
  'tokens around the name': '<｜tool▁calls▁begin｜><｜tool▁call▁begin｜>shell<｜tool▁sep｜>{"command": "ls"}<｜tool▁call▁end｜><｜tool▁calls▁end｜>',
  'tokens, with the kind first and the arguments fenced': '<｜tool▁calls▁begin｜><｜tool▁call▁begin｜>function<｜tool▁sep｜>shell\n```json\n{"command": "ls"}\n```<｜tool▁call▁end｜><｜tool▁calls▁end｜>',
  'tokens, with an id': '<|tool_calls_section_begin|><|tool_call_begin|>functions.shell:0<|tool_call_argument_begin|>{"command": "ls"}<|tool_call_end|><|tool_calls_section_end|>',
  'a tag around json': '<tool_call>\n{"name": "shell", "arguments": {"command": "ls"}}\n</tool_call>',
  'a tag around a tag named by the function': '<tool_call>\n<function=shell>\n<parameter=command>\nls\n</parameter>\n</function>\n</tool_call>',
  'a tag before the name': '<tool_call>shell\n<arg_key>command</arg_key>\n<arg_value>ls</arg_value>\n</tool_call>',
  'a tag with a prefix': '<x-maker:tool_call>\n<invoke name="shell">\n<parameter name="command">ls</parameter>\n</invoke>\n</x-maker:tool_call>',
  'plain tags': '<function_calls>\n<invoke name="shell">\n<parameter name="command">ls</parameter>\n</invoke>\n</function_calls>',
} as const;

describe('a call written out', () => {
  it.each(Object.entries(FORMS))('%s: found and taken out, alone and after words', (_, form) => {
    expect(found(form)).toEqual({ said: '', written: true });
    expect(found(`Let me look.\n\n${form}\n`)).toEqual({ said: 'Let me look.', written: true });
    // Two of them.
    expect(found(`Let me look.\n${form}\n${form}`)).toEqual({ said: 'Let me look.', written: true });
  });

  it('tokens no person writes also right after the words, as the model has them', () => {
    expect(found(`Let me look.${FORMS['tokens around the name']}`)).toEqual({ said: 'Let me look.', written: true });
  });

  it('cut off, or with its last mark kept back by the service', () => {
    expect(found('Look:\n<｜DSML｜function_calls>\n<｜DSML｜invoke name="shell">\n<｜DSML｜parameter name="command" string="true">ls').written).toBe(true);
    expect(found('<tool_call>\n{"name": "shell", "arguments": {"command": "ls"}}')).toEqual({ said: '', written: true });
  });

  it('what it would write is not looked into: marks, fences and other tags in it', () => {
    expect(found('Now the page.\n<function_calls>\n<invoke name="shell">\n<parameter name="command">cat > a.md <<E\n```xml\n<tool_call>\n{"name": "shell"}\n</tool_call>\n```\n<b>x</b>\nE</parameter>\n</invoke>\n</function_calls>')).toEqual({ said: 'Now the page.', written: true });
  });

  it('of several, taken out from the first by a name there is', () => {
    const other = '<invoke name="nowhere">\n</invoke>';
    const known = '<invoke name="files__read-text">\n</invoke>';
    expect(found(`${known}\n${other}`)).toEqual({ said: '', written: true });
    expect(found(`${other}\n${known}`)).toEqual({ said: other, written: true });
  });
});

describe('words about calls', () => {
  const call = FORMS['plain tags'];
  it.each([
    ['in a code block', `It is written like this:\n\n\`\`\`xml\n${call}\n\`\`\``],
    ['in a code block not closed yet', `It is written like this:\n\n~~~\n${call}`],
    ['quoted', call.split('\n').map((line) => `> ${line}`).join('\n')],
    ['indented as code', call.split('\n').map((line) => `    ${line}`).join('\n')],
    ['within a line', 'The model writes `<｜DSML｜invoke name="shell">` and then `<tool_call>{"name": "shell"}</tool_call>`'],
    ['in quotation marks', 'It begins with "<｜tool▁calls▁begin｜><｜tool▁call▁begin｜>shell<｜tool▁sep｜>'],
    ['with more words after it', `${call}\n\nis how the shell is called.`],
    ['the mark and words after it', '<invoke name="shell"> is the mark for it.'],
    ['the mark and a word', '<tool_call>shell is the word after it.'],
    ['a name that is no tool of this question', call.replaceAll('shell', 'search_web')],
    ['no name at all', '<tool_call>\n</tool_call>'],
    ['json alone', '{"name": "shell", "arguments": {"command": "ls"}}'],
    ['other tags', '<div>\nshell\n</div>\n<shell>ls</shell>'],
  ])('%s: left as they are', (_, text) => {
    expect(found(text)).toEqual({ said: text, written: false });
  });

  it('only the answer’s last words are looked at; its thinking stays, and nothing is made of an answer without words', () => {
    const think = { type: 'think' as const, text: call };
    expect(withoutWritten([think, { type: 'text', text: 'Done.' }], TOOLS)).toEqual({ said: [think, { type: 'text', text: 'Done.' }], written: false });
    expect(withoutWritten([think, { type: 'text', text: call }], TOOLS)).toEqual({ said: [think], written: true });
    expect(withoutWritten([], TOOLS)).toEqual({ said: [], written: false });
  });

  it('a very long answer is gone through at once', () => {
    const long = `${'<tool_call>\n'.repeat(20_000)}${'<｜'.repeat(20_000)}${' '.repeat(50_000)}x`;
    const began = performance.now();
    expect(found(long).written).toBe(false);
    expect(performance.now() - began).toBeLessThan(1000);
  });
});

describe('through a connection', () => {
  afterEach(() => (forgetAnswered(), vi.unstubAllGlobals()));
  const ask = (pieces: readonly object[], finish: string | null) => {
    const events = [...pieces.map((delta) => ({ delta, finish_reason: null })), { delta: {}, finish_reason: finish }];
    vi.stubGlobal('fetch', async () => new Response(events.map((one) => `data: ${JSON.stringify({ id: 'c', choices: [{ index: 0, ...one }] })}\n\n`).join('') + 'data: [DONE]\n\n', { status: 200, headers: { 'content-type': 'text/event-stream' } }));
    return connect({ protocol: 'openai', model: 'm', key: 'k', baseUrl: 'https://service.example/v1' }, { retries: 0, sleep: async () => undefined }).model.ask(
      { system: 'S', tools: [{ name: 'shell', description: 'Runs.', parameters: { type: 'object' } }], messages: [{ role: 'user', who: 'person', parts: [{ type: 'text', text: 'Hi' }], source: { session: 's', line: 0 } }] },
      new AbortController().signal,
      () => undefined,
    );
  };
  const pieces = `Let me look.\n\n${FORMS['a token on every mark, a list of calls']}`.match(/[\s\S]{1,7}/g)!.map((content) => ({ content }));

  it('the answer says so, and keeps the words before it; no call is made of it', async () => {
    expect(await ask(pieces, 'stop')).toMatchObject({ finish: 'end', calls: [], said: [{ type: 'text', text: 'Let me look.' }], written: true });
    expect(await ask(pieces, 'length')).toMatchObject({ finish: 'cut', said: [{ type: 'text', text: 'Let me look.' }], written: true });
  });

  it('any other answer says nothing of it', async () => {
    expect(await ask([{ content: 'Done.' }], 'stop')).not.toHaveProperty('written');
    expect(await ask([{ tool_calls: [{ index: 0, id: 'a', type: 'function', function: { name: 'shell', arguments: '{}' } }] }], 'tool_calls')).not.toHaveProperty('written');
  });
});
