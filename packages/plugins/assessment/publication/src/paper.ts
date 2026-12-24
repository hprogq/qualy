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
