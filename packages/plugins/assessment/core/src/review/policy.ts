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
   * every screen that walks the route. The editor asks for one on every step;
   * a step without one is spelled by its unit and roles, or by its number.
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

/** whether a stored policy says "no review at all", explicitly */
export const policyModeOf = (stored: unknown): 'none' | 'workflow' =>
  typeof stored === 'object' && stored !== null && (stored as { mode?: unknown }).mode === 'none'
    ? 'none'
    : 'workflow'

const stagesOf = (route: unknown): readonly PolicyStage[] => {
  const stages = (route as { stages?: unknown } | undefined)?.stages
  return Array.isArray(stages) ? (stages as PolicyStage[]) : []
}

/** the stored configuration as its two routes; a question without review has neither */
export const readPolicy = (stored: unknown): ReviewPolicy => {
  const held = (stored ?? {}) as { normal?: unknown; escalation?: unknown }
  return { normal: stagesOf(held.normal), escalation: stagesOf(held.escalation) }
}
