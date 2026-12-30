/** Why something on a server came to nothing, in the words of ssh. */

/** The words of ssh that say why, without what it says of itself. */
export const lastOf = (said: string): string => said.trim().split(/\r?\n/).filter((line) => line.trim() !== '' && !/^(?:debug\d|mux_client|ControlSocket|Warning: Permanently added|Connection to .* closed)/.test(line)).at(-1)?.trim() ?? '';

/** What went wrong with it, in a few words. */
export const farWhy = (error: unknown): string => {
  const said = error instanceof Error ? error.message : String(error);
  return lastOf(said) || said;
};
