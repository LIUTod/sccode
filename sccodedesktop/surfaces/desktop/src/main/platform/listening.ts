/**
 * Whether the window's page listens for the port to the service. It does from when it has loaded until another takes its
 * place (it is loaded again). That something in it loads says nothing of that: a frame inside it, a link that is
 * refused and one to a place in the page all start the window's loading, and no page finishes one after it.
 */

export interface Loads {
  on(event: 'did-navigate' | 'did-finish-load', listener: () => void): unknown;
}

/** Gives back whether it listens; `begins`: from now on. */
export function listening(page: Loads, begins: () => void): () => boolean {
  let there = false;
  page.on('did-navigate', () => (there = false));
  page.on('did-finish-load', () => {
    there = true;
    begins();
  });
  return () => there;
}
