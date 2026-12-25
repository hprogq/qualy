// The kinds of thing somebody's story in a round is told in, by who reads it
// and whose doing it was. The wire contract names them too, so this imports
// nothing.

export type Perspective = 'participant' | 'reviewer'

/** whose doing a row tells: the reader's own, an ask of them, or what became of a claim */
export type ActivityAbout = 'own' | 'asked' | 'result'

/** every kind of row there is, by who reads it and whose doing it tells */
export const ACTIVITY_KINDS = {
  participant: {
    own: [
      'entry-created',
      'entry-revised',
      'entry-submitted',
      'entry-withdrawn',
      'entry-abandoned',
      'appeal-filed',
      'supplement-submitted',
    ],
    asked: ['supplement-requested', 'supplement-cancelled', 'revision-required'],
    result: [
      'review-approved',
      'review-rejected',
      'review-escalated',
      'review-reopened',
      'recognition-corrected',
      'approval-revoked',
      'rejection-overturned',
      'entry-recorded',
      'entry-voided',
      'entry-voided-with-item',
    ],
  },
  reviewer: {
    own: [
      'review-approved',
      'review-stage-approved',
      'review-rejected',
      'review-escalated',
      'review-opinion-rejected',
      'review-vote-approved',
      'review-vote-rejected',
      'supplement-requested',
      'supplement-cancelled',
    ],
    asked: ['supplement-answered'],
    result: [],
  },
} as const satisfies Record<Perspective, Record<ActivityAbout, readonly string[]>>

type KindsOf<P extends Perspective> = (typeof ACTIVITY_KINDS)[P][ActivityAbout][number]
export type ActivityKind = KindsOf<'participant'> | KindsOf<'reviewer'>

/** every kind once, for the contract to name */
export const EVERY_ACTIVITY_KIND: readonly ActivityKind[] = [
  ...new Set(
    Object.values(ACTIVITY_KINDS).flatMap((of) => Object.values(of).flatMap((kinds) => [...kinds])),
  ),
]
