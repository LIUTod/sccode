/**
 * Files a person opens in a program of their own — documents, tables, slides, pages, pictures — told by their endings,
 * and which of a turn's files are handed over as finished. No disk here: the window reads it as well.
 */

export type DocumentKind = 'document' | 'sheet' | 'slides' | 'page' | 'picture' | 'sound' | 'film' | 'archive' | 'note';

const ENDINGS: Readonly<Record<DocumentKind, readonly string[]>> = {
  document: ['docx', 'doc', 'docm', 'rtf', 'odt', 'pages', 'pdf', 'epub'],
  sheet: ['xlsx', 'xls', 'xlsm', 'ods', 'numbers', 'csv', 'tsv'],
  slides: ['pptx', 'ppt', 'pptm', 'odp', 'key'],
  page: ['html', 'htm'],
  picture: ['png', 'jpg', 'jpeg', 'gif', 'webp', 'svg', 'bmp', 'tif', 'tiff', 'heic', 'avif'],
  sound: ['mp3', 'wav', 'm4a', 'aac', 'flac', 'ogg'],
  film: ['mp4', 'mov', 'webm', 'mkv', 'avi'],
  archive: ['zip', '7z', 'tar', 'gz', 'tgz'],
  note: ['md', 'txt'],
};
const KINDS: ReadonlyMap<string, DocumentKind> = new Map((Object.entries(ENDINGS) as [DocumentKind, readonly string[]][]).flatMap(([kind, endings]) => endings.map((ending) => [ending, kind] as const)));
/** Every ending a document may have. */
export const DOCUMENT_ENDINGS: readonly string[] = [...KINDS.keys()];

const endingOf = (path: string): string => /[^\\/]\.([A-Za-z0-9]+)$/.exec(path)?.[1]?.toLowerCase() ?? '';
export const documentKind = (path: string): DocumentKind | undefined => KINDS.get(endingOf(path));

/** Also made on the way to something else, or part of a project's own sources: finished only when more says so. */
export const oftenPassing = (path: string): boolean => ['page', 'picture', 'note'].includes(documentKind(path) ?? '') || ['csv', 'tsv'].includes(endingOf(path));

/** Folders whose files are a project's own, whatever their kind. */
const SOURCES: ReadonlySet<string> = new Set(['src', 'lib', 'app', 'apps', 'packages', 'pkg', 'cmd', 'internal', 'server', 'client', 'components', 'pages', 'templates', 'views', 'public', 'static', 'assets', 'resources', 'test', 'tests', '__tests__', 'spec', 'fixtures', 'node_modules']);

/** Whether a file a turn changed is handed over as finished, not read as a change. `path`: within its project; `outside`: it is in none. */
export function handedOver(path: string, { fresh, outside }: { readonly fresh: boolean; readonly outside: boolean }): boolean {
  const kind = documentKind(path);
  if (kind === undefined || outside) return kind !== undefined;
  if (kind === 'note') return false;
  return !oftenPassing(path) || (fresh && !path.split(/[\\/]/).slice(0, -1).some((folder) => SOURCES.has(folder.toLowerCase())));
}
