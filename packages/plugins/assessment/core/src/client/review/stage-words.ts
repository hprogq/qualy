import * as m from '#messages'

// How a review step is put into words, shared by every surface that names one.

/**
 * Who a step is held by, as the configuration says it: the unit, then its
 * roles. How a route is staffed is the administrator's business, so outside
 * the configuration screens this stands only for a step nobody named.
 */
export const stagePlace = (
  stage: { readonly nodeName: string | null; readonly roleNames: readonly string[] },
  listed: (items: readonly string[]) => string,
): string =>
  stage.nodeName === null
    ? listed(stage.roleNames)
    : stage.roleNames.length === 0
      ? stage.nodeName
      : m.review_stagePlace({ node: stage.nodeName, roles: listed(stage.roleNames) })

/** why a step has nobody to act at it, or null when somebody can */
export const stageStaffingNote = (stage: {
  readonly reviewers: readonly unknown[]
  readonly blockedReason: string | null
}): string | null =>
  stage.reviewers.length > 0
    ? null
    : (stage.blockedReason === 'no-independent-reviewer'
        ? m.review_trackingConflict
        : m.review_stageNobody)()
