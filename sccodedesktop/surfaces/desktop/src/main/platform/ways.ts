/**
 * The system's proxy for each address the service uses, as the system answers it (a list of rules may have one for some
 * addresses only): asked when the service wants to know, and looked at again when it may have changed.
 */

/** Stands for every address that is not one of the model services'. */
const OTHER = 'https://example.com';

export interface FollowedWays {
  /** The service asks, for these addresses: it is answered, whatever it was told before. */
  asked(of: unknown): Promise<void>;
  /** The window came to the front, or the network back: said only when it is not what was said last. */
  look(): Promise<void>;
}

export function followWays(resolve: (url: string) => Promise<string>, say: (ways: Readonly<Record<string, string>>) => void): FollowedWays {
  let addresses: readonly string[] | undefined;
  let last = '';
  let asking = 0;
  /** The service asked and is not answered yet: whichever answer comes first is said to it. */
  let owed = false;
  const answer = async (always: boolean): Promise<void> => {
    if (addresses === undefined) return;
    owed ||= always;
    asking += 1;
    const mine = asking;
    const answers = await Promise.all([...addresses, '*'].map((one) => resolve(one === '*' ? OTHER : one).then((said) => [[one, said] as const], () => [])));
    // Asked again meanwhile: that answer is the newer one.
    if (mine !== asking) return;
    const ways = Object.fromEntries(answers.flat());
    const said = JSON.stringify(ways);
    if (!owed && said === last) return;
    owed = false;
    last = said;
    say(ways);
  };
  return {
    async asked(of) {
      if (!Array.isArray(of)) return;
      addresses = of.filter((one): one is string => typeof one === 'string' && URL.canParse(one));
      await answer(true);
    },
    look: () => answer(false),
  };
}
