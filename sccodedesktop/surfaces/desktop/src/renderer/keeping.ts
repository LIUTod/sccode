/** What is typed and not sent or saved, written down in the page's storage; said once where it cannot be: till then it lives as long as the window. */

/** Why it could not be written; undefined: it was. */
export const write = (key: string, value: unknown): string | undefined => {
  try {
    localStorage.setItem(key, JSON.stringify(value));
    return undefined;
  } catch (error) {
    return error instanceof Error ? error.message : String(error);
  }
};

let tellKept: (why: string | undefined) => void = () => {};
/** Told once why drafts cannot be written down, and once that all of them are again. */
export const onDraftsKept = (tell: typeof tellKept): void => void (tellKept = tell);
/** Those that are not written down as they stand. */
const unkept = new Set<string>();
export function writeDrafts(key: string, value: unknown): void {
  const [why, before] = [write(key, value), unkept.size > 0];
  if (why === undefined) unkept.delete(key);
  else unkept.add(key);
  if (before !== unkept.size > 0) tellKept(why);
}
