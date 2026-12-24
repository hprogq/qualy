// How much one formula may be. Every saved state of a draft is kept whole, so
// these are also what one save can add to its history.

/** bytes of the source, which the character count of a request says too little about */
export const SOURCE_LIMIT = 256 * 1024

/**
 * Bytes of the parameters as the JSON they are kept as, their words included:
 * with names, descriptions and options in several languages it is the words
 * that weigh.
 */
export const PARAMETERS_LIMIT = 128 * 1024

/**
 * Bytes of the examples as the JSON they are kept as. Examples illustrate a
 * formula rather than feed it a data set.
 */
export const EXAMPLES_LIMIT_BYTES = 128 * 1024

/** as many examples as one formula has, and as many as are ever run in one go */
export const EXAMPLES_LIMIT = 50
