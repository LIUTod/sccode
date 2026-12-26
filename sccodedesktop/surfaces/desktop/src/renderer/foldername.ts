/** The last part of a path, on any system: what a project is called. */
export const folderName = (path: string): string => path.split(/[\\/]/).filter((part) => part !== '').at(-1) ?? path;
