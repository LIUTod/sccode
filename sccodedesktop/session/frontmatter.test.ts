/** The front matter of a SKILL.md, as other agents' skills write it. */

import { describe, expect, it } from 'vitest';

import { frontMatter } from './frontmatter.ts';

const fields = (text: string): Readonly<Record<string, string>> => {
  const read = frontMatter(text);
  if ('problem' in read) throw new Error(read.problem);
  return read.fields;
};

describe('front matter', () => {
  it('plain values, comments, an empty line; the body after it', () => {
    const read = frontMatter('---\n# about\nname: deploy # its name\n\ndescription: Ship the site: production only.\n---\n\nSteps…\n');
    expect(read).toEqual({ fields: { name: 'deploy', description: 'Ship the site: production only.' }, body: 'Steps…' });
  });

  it('quoted values, with their escapes, over several lines', () => {
    expect(fields('---\nname: "de\\"ploy\\u4e2d"\ndescription: \'It\'\'s\n  here\'\n---\n')).toEqual({ name: 'de"ploy中', description: "It's here" });
    // A path of Windows in quotation marks as it is: its backslashes are its own, unless each is written twice.
    expect(fields('---\nproject: "C:\\Users\\ann\\repos\\app\\"\nname: "C:\\\\new\\\\tools"\n---\n')).toEqual({ project: 'C:\\Users\\ann\\repos\\app\\', name: 'C:\\new\\tools' });
    expect(fields('---\ndescription: "One\n  two\\\n  three\n\n  four"\n---\n')['description']).toBe('One twothree\nfour');
  });

  it('plain values that go on over the next lines', () => {
    expect(fields('---\ndescription: Use this skill\n  whenever a page\n  is built.\nname: x\n---\n')).toEqual({ description: 'Use this skill whenever a page is built.', name: 'x' });
    expect(fields('---\ndescription:\n  Begins below: here.\n---\n')['description']).toBe('Begins below: here.');
  });

  it('block values: kept as written (|), or joined (>), with their endings', () => {
    expect(fields('---\ndescription: |\n  One.\n    Two.\n\n  Three.\nname: x\n---\n')).toEqual({ description: 'One.\n  Two.\n\nThree.', name: 'x' });
    expect(fields('---\ndescription: >-  # folded\n  One\n  two.\n\n  Three.\n---\n')['description']).toBe('One two.\nThree.');
    expect(fields('---\ndescription: |2-\n    in\n---\n')['description']).toBe('  in');
  });

  it('fields that hold more than text are passed over, whatever is in them', () => {
    expect(
      fields('---\nname: x\nallowed-tools:\n  - Bash(git:*)\n  - Read\nmetadata:\n  version: "1.0"\n  tags: [a, b]\nhooks: { a: [1, 2] }\nlist:\n- one\n- two\ndescription: Does it.\n---\n'),
    ).toMatchObject({ name: 'x', description: 'Does it.' });
  });

  it('a file from Windows: a byte order mark, CRLF; an end line of dots; spaces after the marks', () => {
    expect(frontMatter('﻿---\r\nname: 部署\r\ndescription: >\r\n  上线\r\n  网站\r\n--- \r\nSteps\r\n')).toEqual({ fields: { name: '部署', description: '上线 网站' }, body: 'Steps' });
    expect(fields('---\nname: x\n...\nbody')).toEqual({ name: 'x' });
  });

  it('what cannot be read says why', () => {
    expect(frontMatter('just text')).toEqual({ problem: 'it does not begin with a line of three dashes (---)' });
    expect(frontMatter('')).toEqual({ problem: 'it is empty' });
    expect(frontMatter('---\nname: x\ndescription: y\n')).toEqual({ problem: 'the line of three dashes (---) that ends its front matter is missing' });
    expect(frontMatter('---\nname: x\ndescription: "no end\n---\n')).toEqual({ problem: 'the quotation mark that begins "description" is not closed' });
  });
});
