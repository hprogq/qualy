// What one evaluation may be asked to run - a draft, a published version or
// a candidate alike. Kept apart from the api and the service because both
// hold a caller to it: the api decodes a request against this number, and
// the service asks again of a caller that never passed through the api.

/** the cases one evaluation runs */
export const MAX_EVALUATION_CASES = 50
