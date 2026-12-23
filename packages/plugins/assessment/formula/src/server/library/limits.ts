/**
 * What the examples of one draft may weigh, as the JSON they are kept as.
 *
 * Every save keeps the whole draft, so this is also what one revision may
 * add to its history. Examples illustrate a formula rather than feed it a
 * data set, and half the source's own ceiling leaves room for long texts.
 */
export const TESTS_LIMIT = 128 * 1024

/** the examples' own weight check, the same at every door a draft is written through */
export const testsTooLarge = (tests: readonly unknown[]): boolean =>
  Buffer.byteLength(JSON.stringify(tests), 'utf8') > TESTS_LIMIT
