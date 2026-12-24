import { escalationOpen, isRouteEnd, type ResolvedPolicy, type ResolvedStage } from './chain.ts'
import type { ReviewDecision } from './views.ts'

// What may be said of a round from where it stands, and which words end it.

/**
 * What may be said from where the round stands. One function, asked by the
 * reader and by the writer, so a button that shows available is a button
 * that works.
 */
export const decisionsAt = (
  policy: ResolvedPolicy,
  here: ResolvedStage,
  gates: { mayEscalate: boolean },
): readonly ReviewDecision[] => {
  const said: ReviewDecision[] = ['approve', 'reject']
  if (here.route === 'normal') {
    if (gates.mayEscalate && escalationOpen(policy)) said.push('escalate')
  } else if (!isRouteEnd(policy, here)) {
    said.push('escalate')
  }
  return said
}

/**
 * Whether this word, said here, ends the round rather than moving it.
 *
 * An approval ends a round only at the last live step of its route, on
 * either route. A refusal ends an ordinary round wherever it is said, and an
 * escalation round only at its end: a middle step's no is an opinion for
 * the step above.
 */
export const wordEnds = (
  policy: ResolvedPolicy,
  here: ResolvedStage,
  action: ReviewDecision,
): boolean =>
  action === 'approve'
    ? isRouteEnd(policy, here)
    : action === 'reject'
      ? here.route === 'normal' || isRouteEnd(policy, here)
      : false
