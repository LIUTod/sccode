/** What the page is told of a file chosen in the dialog. */

import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterAll, describe, expect, it } from 'vitest';

import { look } from './areas/side.ts';

const root = mkdtempSync(join(tmpdir(), 'sccode-看-'));
afterAll(() => rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }));

describe('a chosen file', () => {
  it('its size, and its bytes only when it is a picture', async () => {
    writeFileSync(join(root, '截图.PNG'), 'png!');
    writeFileSync(join(root, 'keys.env'), 'secret');
    await expect(look(join(root, '截图.PNG'), true)).resolves.toEqual({ bytes: 4, picture: new Uint8Array(Buffer.from('png!')) });
    await expect(look(join(root, '截图.PNG'), false)).resolves.toEqual({ bytes: 4 });
    await expect(look(join(root, 'keys.env'), true)).resolves.toEqual({ bytes: 6 });
  });

  it('a folder, one that is gone, and what is no path: nothing', async () => {
    mkdirSync(join(root, 'dir.png'));
    await expect(look(join(root, 'dir.png'), true)).resolves.toBeUndefined();
    await expect(look(join(root, 'gone.png'), true)).resolves.toBeUndefined();
    await expect(look({ path: root }, true)).resolves.toBeUndefined();
  });
});
