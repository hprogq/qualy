// The round of a publication in the order its paper reads.

interface Group {
  readonly id: string
  readonly parentId: string | null
  readonly order: number
}

const inOrder = (a: { order: number; id: string }, b: { order: number; id: string }) =>
  a.order - b.order || (a.id < b.id ? -1 : 1)

const inside = <G extends Group>(groups: readonly G[], parentId: string | null): readonly G[] =>
  groups.filter((group) => group.parentId === parentId).sort(inOrder)

/**
 * The groups a round is divided into: what stands directly under its one
 * sheet. None where the sheet holds its questions itself, since the sheet
 * comes to what the total is.
 */
export const mainGroups = <G extends Group>(groups: readonly G[]): readonly G[] =>
  inside(groups, null).flatMap((sheet) => inside(groups, sheet.id))

/** every question, a group's own before those of the groups inside it */
export const itemsInOrder = <I extends { id: string; groupId: string; order: number }>(
  groups: readonly Group[],
  items: readonly I[],
): readonly I[] => {
  const of = (group: Group): readonly I[] => [
    ...items.filter((item) => item.groupId === group.id).sort(inOrder),
    ...inside(groups, group.id).flatMap(of),
  ]
  return inside(groups, null).flatMap(of)
}

/** what decisions about a publication may name of it */
export const frameOf = <
  G extends Group,
  Round extends {
    readonly groups: readonly G[]
    readonly items: unknown
    readonly unitTypes: unknown
  },
>(
  round: Round,
) =>
  ({ groups: mainGroups(round.groups), items: round.items, unitTypes: round.unitTypes }) as Pick<
    Round,
    'groups' | 'items' | 'unitTypes'
  >

/** the main groups named to break a tie, by where they stand among them all */
export const tiesIn = (
  round: { readonly groups: readonly Group[] },
  { ties }: { readonly ties: readonly string[] },
): readonly number[] => {
  const groups = mainGroups(round.groups)
  return ties.flatMap((id) => {
    const at = groups.findIndex((group) => group.id === id)
    return at < 0 ? [] : [at]
  })
}
