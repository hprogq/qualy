/**
 * How far somebody's claims have got to whoever runs the round, by the one of
 * them that calls for the office the most: one nobody can judge, one that
 * waits for its owner, one that waits for a reviewer - or all of them
 * concluded, or none handed in at all.
 */
export const PROGRESS = ['stuck', 'owner', 'review', 'done', 'none'] as const
export type Progress = (typeof PROGRESS)[number]

/** the column of what somebody came to in a group nothing stands above */
export const groupColumn = (groupId: string): string => `g:${groupId}`
