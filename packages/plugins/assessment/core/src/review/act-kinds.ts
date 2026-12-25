/** what a reviewer may do with a claim: judge it one way or the other, ask for more, or hand it on */
export const REVIEW_ACTS = ['pass', 'refuse', 'ask', 'raise'] as const
export type ReviewAct = (typeof REVIEW_ACTS)[number]

/**
 * What has become of an ask: it is out, was answered, was taken back, went
 * with its round when somebody else ended that, or ran out of time.
 */
export const ASK_STATES = ['open', 'answered', 'cancelled', 'superseded', 'overdue'] as const
export type AskState = (typeof ASK_STATES)[number]
