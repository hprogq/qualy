/** a score group as the pages of a round's questions read it */
export interface TreeGroup {
  id: string
  parentGroupId: string | null
  name: string
  cap: string | null
  floor: string | null
  sortOrder: number
}

/**
 * Where one question's score ends up.
 *
 * A value on a question is never the whole story: the group it sits in has an
 * upper limit, so does the group above that, and the paper itself. This is
 * that run of limits, innermost first, so a screen can say what the question
 * can actually contribute rather than only what it is worth on paper.
 */
export interface Placement {
  /** the question's own group, then each group above it, short of the paper */
  sections: readonly { id: string; name: string; cap: string | null }[]
  /** what the questions in the innermost group add up to, null when unbounded */
  subtotal: string | null
  /** what the whole round is worth, null when the paper has no upper limit */
  total: string | null
}
