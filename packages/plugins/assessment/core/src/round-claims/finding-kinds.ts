/**
 * What is worth another look among the claims of a round, and can be noted as
 * looked at: claims named alike and determined differently, one person's
 * claims that say the same, and one file handed in with several.
 */
export const FINDING_KINDS = ['differ', 'again', 'files'] as const
export type FindingKind = (typeof FINDING_KINDS)[number]

/** as many of a kind as are listed until somebody asks for more, and as many as may be */
export const FINDINGS_LISTED = 100
export const FINDINGS_MOST = 5000
