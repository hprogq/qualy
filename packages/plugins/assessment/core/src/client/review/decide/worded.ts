// The words a decision goes out with, and how many of them there may be.

/** the longest opinion or adjustment reason the decision endpoint takes */
export const WORDS_MAX = 2000

/** what both dialogs hand back: exactly the decision endpoint's payload */
export interface WordedDecision {
  /** the reason picked off the round's list, by its identity */
  reasonId?: string
  comment: string
  suggestedPayload?: unknown
  /** the determination this approval makes, where the contract asks for one */
  recognition?: { values: Record<string, unknown>; reason?: string }
}
