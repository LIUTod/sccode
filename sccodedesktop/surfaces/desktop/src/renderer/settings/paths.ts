/** A path as it is shown: the person's own folder as `~` where their system writes it so. The whole of it is what is opened and copied. */

export function shortPath(path: string, platform: string): string {
  if (platform === 'win32') return path;
  return path.replace(platform === 'darwin' ? /^\/Users\/[^/]+(?=\/|$)/ : /^(?:\/home\/[^/]+|\/root)(?=\/|$)/, '~');
}

/** Something inside a folder, joined as that folder's own path is written. */
export const within = (folder: string, name: string): string => `${folder.replace(/[\\/]+$/, '')}${folder.includes('\\') ? '\\' : '/'}${name}`;
