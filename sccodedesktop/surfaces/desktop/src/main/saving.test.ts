/** Several files written into one folder the person chose: named by what they are, none written over. */

import { mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { fileName, pictureIn, writeBeside } from './saving.ts';

describe('the name of a file', () => {
  it('has nothing a system refuses, and is not too long', () => {
    expect(fileName('修复 a/b: "登录"?\n超时', 'md')).toBe('修复 a b 登录 超时.md');
    expect(fileName('  ', 'md')).toBe('session.md');
    expect(fileName('../..', 'md')).toBe('session.md');
    expect(fileName('CON', 'md')).toBe('CON_.md');
    expect(fileName('nul.txt', 'md')).toBe('nul_.txt.md');
    expect(fileName('a'.repeat(300), 'md').length).toBeLessThanOrEqual(120);
    // Cut between letters, not inside one.
    expect(fileName('🙂'.repeat(200), 'md')).not.toMatch(/[\ud800-\udbff]\.md$/u);
  });
});

describe('writing into the folder', () => {
  it('the second of a name has a number, one there before stays as it is', () => {
    const folder = mkdtempSync(join(tmpdir(), 'saving-'));
    writeFileSync(join(folder, 'A.md'), 'old');
    expect(writeBeside(folder, 'A', 'md', '1')).toBe(join(folder, 'A 2.md'));
    expect(writeBeside(folder, 'A', 'md', '2')).toBe(join(folder, 'A 3.md'));
    expect(writeBeside(folder, 'B', 'md', '3')).toBe(join(folder, 'B.md'));
    expect(readdirSync(folder).sort()).toEqual(['A 2.md', 'A 3.md', 'A.md', 'B.md']);
    expect(readFileSync(join(folder, 'A.md'), 'utf8')).toBe('old');
  });
});

describe('a picture in the page', () => {
  it('is the file it was made from, whatever its kind; nothing else is one', () => {
    expect(pictureIn('data:image/png;base64,iVBORw0=')).toEqual({ ending: 'png', bytes: Buffer.from('iVBORw0=', 'base64') });
    expect(pictureIn('data:image/jpeg;base64,/9j/')?.ending).toBe('jpg');
    expect(pictureIn('data:image/svg+xml;charset=utf-8,%3Csvg%2F%3E')).toEqual({ ending: 'svg', bytes: Buffer.from('<svg/>') });
    for (const address of ['data:text/html;base64,AAAA', 'https://example.com/a.png', 'file:///etc/passwd', '']) expect(pictureIn(address), address).toBeUndefined();
  });
});
