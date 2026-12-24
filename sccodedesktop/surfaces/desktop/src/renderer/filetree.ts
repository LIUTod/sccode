/** Files named by their paths, laid out as a tree for a list to draw: one row a folder, one a file. */

export type TreeRow<T> =
  | { readonly kind: 'folder'; readonly path: string; readonly name: string; readonly depth: number; readonly open: boolean; /** Files in it, however deep. */ readonly files: number }
  | { readonly kind: 'file'; readonly path: string; readonly name: string; readonly depth: number; readonly file: T };

interface Folder<T> {
  readonly folders: Map<string, Folder<T>>;
  readonly files: { readonly name: string; readonly path: string; readonly file: T }[];
  count: number;
}

export const byName = new Intl.Collator('en', { numeric: true, sensitivity: 'base' });

/** `closed`: the folders (by path, no slash at the end) whose rows are not drawn. */
export function treeRows<T>(files: readonly T[], pathOf: (file: T) => string, closed: ReadonlySet<string>): TreeRow<T>[] {
  const root: Folder<T> = { folders: new Map(), files: [], count: 0 };
  for (const file of files) {
    const path = pathOf(file);
    const parts = path.split('/');
    let at = root;
    at.count += 1;
    for (const part of parts.slice(0, -1)) {
      const next: Folder<T> = at.folders.get(part) ?? { folders: new Map(), files: [], count: 0 };
      at.folders.set(part, next);
      at = next;
      at.count += 1;
    }
    at.files.push({ name: parts.at(-1)!, path, file });
  }
  const rows: TreeRow<T>[] = [];
  const add = (folder: Folder<T>, path: string, depth: number): void => {
    for (const [first, inner] of [...folder.folders].sort(([a], [b]) => byName.compare(a, b))) {
      let [name, at] = [first, inner];
      // Folders that hold one folder and nothing else are one step.
      while (at.files.length === 0 && at.folders.size === 1) {
        const [[next, deeper]] = [...at.folders] as [[string, Folder<T>]];
        name = `${name}/${next}`;
        at = deeper;
      }
      const its = path === '' ? name : `${path}/${name}`;
      const open = !closed.has(its);
      rows.push({ kind: 'folder', path: its, name, depth, open, files: at.count });
      if (open) add(at, its, depth + 1);
    }
    for (const { name, path: its, file } of folder.files.sort((a, b) => byName.compare(a.name, b.name))) rows.push({ kind: 'file', path: its, name, depth, file });
  };
  add(root, '', 0);
  return rows;
}
