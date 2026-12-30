// Which stages of a round take a claim on a question from whoever reads its
// timetable. Said once, for the page that tells until when a draft may be
// handed in and for the server that counts the drafts still worth finishing.

/** a stage of the timetable, with whom and what it takes claims from */
export interface TakingStage {
  readonly status: 'ended' | 'current' | 'future'
  readonly submitting?: boolean | undefined
  readonly scope: {
    readonly items: readonly { readonly id: string }[] | null
    readonly participantsLimited: boolean
    readonly includesReader: boolean | null
  }
}

/** whether a stage takes a claim on this question from its reader */
export const takes = (stage: TakingStage, itemId: string): boolean =>
  stage.submitting === true &&
  (!stage.scope.participantsLimited || stage.scope.includesReader === true) &&
  (stage.scope.items === null || stage.scope.items.some((item) => item.id === itemId))

/** the first stage that takes one, from the present on; -1 where none does any more */
export const nextTaking = (stages: readonly TakingStage[], itemId: string): number => {
  const here = stages.findIndex((stage) => stage.status === 'current')
  const from = here === -1 ? stages.findIndex((stage) => stage.status === 'future') : here
  return from === -1 ? -1 : stages.findIndex((stage, at) => at >= from && takes(stage, itemId))
}
