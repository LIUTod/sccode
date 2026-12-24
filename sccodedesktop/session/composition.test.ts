import { describe, expect, it } from 'vitest';

import type { Message } from '@sccode/home/format';

import { compositionOf, toldIn } from './composition.ts';
import { PICTURE_TOKENS } from './tokens.ts';

const source = { session: 's', line: 0 };
const length = (text: string): number => text.length;
const system = ['The floor.', '# How you work\n\nBriefly.', '# What you know\n\n## About the person\n\n- one\n- two', '# Where you are\n\n- Today', '# Skills\n\nA skill is a folder.\n- docs: writes documents', '# Instructions for agents (/p/AGENTS.md)\n\n# Skills of ours\n\n- three\n- four'].join('\n\n');

describe('what the context is made of', () => {
  it('tells the notes and skills from the rest of what the model is told', () => {
    const made = compositionOf({ system, here: '', tools: [], messages: [] }, length);
    expect(made.count).toEqual({ tools: 0, notes: 2, skills: 1, files: 0 });
    expect(made.system + made.known).toBe(system.length);
    // Of someone's instructions, a heading that begins like one of ours is theirs.
    expect(made.known).toBe('\n\n# What you know\n\n## About the person\n\n- one\n- two\n\n# Skills\n\nA skill is a folder.\n- docs: writes documents'.length);
  });

  it('counts what is told of the project before the conversation with it, not as talk', () => {
    const here = ['# Instructions for agents (/p/AGENTS.md)\n\n# This project\n\n- three\n- four', '# What you know about this project\n\n- uses pnpm', '# Skills of this project\n\nA skill is a folder.\n- style: how code is written', '# This project\n\n- The project: /p', '# Now\n\n- Today'].join('\n\n');
    const made = compositionOf({ system: 'The floor.', here, tools: [], messages: [] }, length);
    expect(made.count).toEqual({ tools: 0, notes: 1, skills: 1, files: 0 });
    expect(made.talk).toBe(0);
    expect(made.system + made.known).toBe('The floor.'.length + here.length);
    expect(made.known).toBe('# What you know about this project\n\n- uses pnpm\n\n# Skills of this project\n\nA skill is a folder.\n- style: how code is written\n\n'.length);
  });

  it('counts words, calls and results as the conversation, and pictures and pasted text apart', () => {
    const messages: Message[] = [
      { role: 'user', who: 'person', parts: [{ type: 'text', text: 'hello' }, { type: 'image', path: 'files/a.png' }, { type: 'text', text: 'long paste', name: 'paste.txt' }], source },
      { role: 'assistant', parts: [{ type: 'think', text: 'hm', opaque: 'signed' }, { type: 'text', text: 'ok' }], calls: [{ id: '1', tool: 'read', args: { path: 'a' } }], source },
      { role: 'tool', call: '1', ok: true, parts: [{ type: 'text', text: 'contents' }], source },
    ];
    const made = compositionOf({ system: '', here: '', tools: [{ name: 'read', description: 'Reads.', parameters: {} }], messages }, length);
    expect(made.talk).toBe('hello'.length + 'signed'.length + 'ok'.length + '{"path":"a"}'.length + 'read'.length + 'contents'.length);
    expect(made.files).toBe(PICTURE_TOKENS + 'long paste'.length);
    expect(made.count).toEqual({ tools: 1, notes: 0, skills: 0, files: 2 });
    expect(made.tools).toBeGreaterThan(20);
  });
});

describe('what the model is told, word for word', () => {
  it('the system text, what comes before the conversation, the tools, and the words of the program', () => {
    const here = '# What you know about this project\n\n- uses pnpm\n\n# This project\n\n- The project: /p';
    const tools = [{ name: 'read', description: 'Reads.', parameters: { type: 'object' } }];
    const messages: Message[] = [
      { role: 'user', who: 'person', parts: [{ type: 'text', text: 'hello' }], source },
      { role: 'user', who: 'app', parts: [{ type: 'text', text: 'Budget: 10 of 100 tokens left.' }], source },
      { role: 'user', who: 'lead', parts: [{ type: 'text', text: 'a task' }], source },
    ];
    expect(toldIn({ system, here, tools, messages })).toEqual({
      system,
      here,
      tools,
      known: '# What you know\n\n## About the person\n\n- one\n- two\n\n# What you know about this project\n\n- uses pnpm\n\n# Skills\n\nA skill is a folder.\n- docs: writes documents',
      words: ['Budget: 10 of 100 tokens left.'],
    });
  });
});
