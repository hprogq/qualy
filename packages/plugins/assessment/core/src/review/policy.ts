// A question's stored routes, read (§14, §32.62).
//
// Pure, and apart from what walks them: a round resolves the routes against
// one participant, while an editor, a neighbour plugin or a change of the
// question only has to know which steps there are and whom they ask.

export interface PolicyStage {
  /**
   * This step's permanent name. Kept across edits so an in-flight round can
   * be told whether the step it is standing at still exists in a newer
   * policy - which is what decides whether it can carry on from where it is
   * or has to start over. Positions cannot answer that: inserting a step
   * ahead of the current one would silently move every round back a level.
   */
  readonly id: string
  /**
   * What the administrator calls this step - "班委初审", "辅导员终审" - for
   * every screen that walks the route. Optional because policies written
   * before names existed stay readable; the unit-and-roles composite is the
   * fallback, never the preferred spelling.
   */
  readonly label?: string
  readonly selector:
    | { readonly kind: 'roleAt'; readonly nodeTypeId: string; readonly roleIds: readonly string[] }
    | { readonly kind: 'nearestRole'; readonly roleId: string }
  /**
   * How many of the step's holders one judgment takes: `any` is one person
   * answering for the step, `all` is a panel of everyone eligible when the
   * round arrives (escalation middle steps only - see the validator).
   * `atLeast` is named by the grammar and still refused.
   */
  readonly quorum: { readonly type: 'any' | 'all' | 'atLeast'; readonly count?: number }
}

export interface ReviewPolicy {
  /** what a submission walks: approval at the last step counts it */
  readonly normal: readonly PolicyStage[]
  /** where an escalation goes, and the only route an appeal ever walks */
  readonly escalation: readonly PolicyStage[]
}

/**
 * The name a step written before names had one answers to.
 *
 * Derived from its position in the single list that policy was: the one
 * thing that identified it then, and the same derivation the round rows were
 * backfilled with, so a round standing at step 2 of a legacy policy still
 * finds step 2 when the policy is read back.
 */
export const legacyStageId = (flatIndex: number): string => `legacy-${flatIndex}`

interface LegacyPolicy {
  /** the one list with a marker in it, before the routes were two */
  stages?: readonly (Omit<PolicyStage, 'id'> & { id?: string })[]
  normalTerminal?: number
  /** the escalation route while it was still called the doubt route */
  doubt?: { stages?: unknown }
}

/** whether a stored policy says "no review at all", explicitly */
export const policyModeOf = (stored: unknown): 'none' | 'workflow' =>
  typeof stored === 'object' && stored !== null && (stored as { mode?: unknown }).mode === 'none'
    ? 'none'
    : 'workflow'

/**
 * The stored configuration as two routes, whichever version wrote it.
 *
 * A policy written as one list with `normalTerminal` in it is read as the
 * split it always described: everything up to and including the marker is
 * the ordinary route, everything after it is the escalation route. One
 * written while that route was called `doubt` is read under its new name.
 * Nothing is rewritten - an item revision is immutable, and the reading is
 * stable, so the same stored bytes give the same two routes every time.
 */
export const readPolicy = (stored: unknown): ReviewPolicy => {
  if (typeof stored !== 'object' || stored === null) return { normal: [], escalation: [] }
  const held = stored as {
    normal?: { stages?: unknown }
    escalation?: { stages?: unknown }
  } & LegacyPolicy
  const other = held.escalation ?? held.doubt
  if (held.normal !== undefined || other !== undefined) {
    return {
      normal: Array.isArray(held.normal?.stages) ? (held.normal.stages as PolicyStage[]) : [],
      escalation: Array.isArray(other?.stages) ? (other.stages as PolicyStage[]) : [],
    }
  }
  const stages = Array.isArray(held.stages) ? held.stages : []
  const terminal = typeof held.normalTerminal === 'number' ? held.normalTerminal : 0
  const named = stages.map((stage, index) => ({ ...stage, id: stage.id ?? legacyStageId(index) }))
  return { normal: named.slice(0, terminal + 1), escalation: named.slice(terminal + 1) }
}
