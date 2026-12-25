/**
 * What sort of round a claim comes to its reviewer in. Each claim is told by
 * the first of these that is true of it: that it is contested says more than
 * that it was filed twice.
 */
export const ROUND_SORTS = ['appeal', 'reopened', 'raised', 'added', 'again', 'first'] as const
export type RoundSort = (typeof ROUND_SORTS)[number]
