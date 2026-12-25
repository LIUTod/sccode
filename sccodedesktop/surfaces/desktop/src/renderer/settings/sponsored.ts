/** The sponsor's service (`sponsor.tsx`). */

/** An address that is known: what it is called, and where. */
export interface Preset {
  readonly name: string;
  readonly baseUrl: string;
}
export const SPONSOR: Preset = { name: 'todapi', baseUrl: 'https://todapi.work/v1' };
