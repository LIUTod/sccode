/** The areas a walk was asked for by name, for what is made up before it: none for the whole walk, nor for a part of it (`part:1/4`), which has everything in it that the whole one has. */
export const areasAsked = () => (process.env.SCCODE_SELFTEST_AREAS ?? '').split(',').filter((area) => area !== '' && !area.startsWith('part:'));
