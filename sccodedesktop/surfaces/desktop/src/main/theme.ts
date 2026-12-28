/** Which of its themes the window has in front, from the settings as the page sends them (`renderer/prefs.ts`). */

export function sourceOf(prefs: Readonly<Record<string, unknown>>): 'light' | 'dark' | 'system' {
  const theme = prefs['theme'];
  if (theme === 'light' || theme === 'dark') return theme;
  // By the person's own picture, a light one. Over a dark one the page has light words in either theme, and the web pages, menus and the small window go on as the system is.
  const own = prefs['backApart'] !== true && (prefs['backLight'] as { readonly kind?: unknown } | null | undefined)?.kind === 'own';
  return theme === 'wall' && own && prefs['brightPicture'] === true ? 'light' : 'system';
}
