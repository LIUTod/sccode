import { describe, expect, it } from 'vitest';

import { fitted, kindOf, pictureSource, pictures } from './attachments.ts';

describe('what the person sent, shown in the conversation', () => {
  it('a kept picture becomes a data address of its own type', () => {
    expect(pictureSource('files/ab.png', 'AAAA')).toBe('data:image/png;base64,AAAA');
    expect(pictureSource('files/ab.jpg', 'AAAA')).toBe('data:image/jpeg;base64,AAAA');
    expect(pictureSource('files/ab.webp', 'AAAA')).toBe('data:image/webp;base64,AAAA');
    expect(pictureSource('files/ab.txt', 'AAAA')).toBeUndefined();
  });

  it('a picture that cannot be fetched says so instead of waiting for ever', async () => {
    const shown = pictures(async () => {
      throw new Error('files/ab.png is not something a session keeps');
    });
    await expect(shown('s1', 'files/ab.png')).resolves.toBeUndefined();
  });

  it('a picture is fetched once, however often its row is drawn again', async () => {
    let asked = 0;
    const shown = pictures(async () => {
      asked += 1;
      return { base64: 'AAAA' };
    });
    const first = await shown('s1', 'files/ab.png');
    const again = await shown('s1', 'files/ab.png');
    expect(first).toBe('data:image/png;base64,AAAA');
    expect(again).toBe(first);
    expect(asked).toBe(1);
  });
});

describe('a picture on its way', () => {
  it('goes as it is while the services take it', () => {
    expect(fitted({ width: 1600, height: 2000, bytes: 900_000 })).toBeUndefined();
    // Not known how large it is: the service says what is wrong with it.
    expect(fitted({ bytes: 9_000_000 })).toBeUndefined();
  });

  it('is drawn with its longest side at the limit, or again where only its weight is too much', () => {
    expect(fitted({ width: 2600, height: 1800, bytes: 900_000 })).toEqual({ width: 2000, height: 1385 });
    expect(fitted({ width: 900, height: 12_000, bytes: 900_000 })).toEqual({ width: 150, height: 2000 });
    expect(fitted({ width: 1, height: 30_000, bytes: 10 })).toEqual({ width: 1, height: 2000 });
    expect(fitted({ width: 1800, height: 1200, bytes: 6_000_000 })).toEqual({ width: 1800, height: 1200 });
  });

  it('a card says the kind by the ending', () => {
    expect(['server.log', '接口说明.pdf', 'archive.tar.gz', 'Makefile', '.env', 'v1.2 final version', 'a.verylong'].map(kindOf)).toEqual(['LOG', 'PDF', 'GZ', '', '', '', '']);
  });
});
