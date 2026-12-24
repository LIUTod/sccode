import { describe, expect, it } from 'vitest';

import { withoutImage } from './image.ts';

describe('the environment without the AppImage', () => {
  it('its folders and names are gone, the person’s stay in their order', () => {
    const image = '/tmp/.mount_sccodeAb';
    expect(
      withoutImage({
        APPDIR: image,
        APPIMAGE: '/home/人/sccode.AppImage',
        OWD: '/home/人',
        HOME: '/home/人',
        PATH: `${image}:${image}/usr/sbin:/home/人/bin:/usr/bin`,
        LD_LIBRARY_PATH: `${image}/usr/lib`,
        XDG_DATA_DIRS: `${image}/usr/share/:/usr/share:/usr/share/gnome`,
      }),
    ).toEqual({ HOME: '/home/人', PATH: '/home/人/bin:/usr/bin', XDG_DATA_DIRS: '/usr/share:/usr/share/gnome' });
  });

  it('started any other way, nothing changes', () => {
    const env = { PATH: '/usr/bin', LD_LIBRARY_PATH: '/opt/lib' };
    expect(withoutImage(env)).toBe(env);
  });
});
