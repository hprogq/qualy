// Things that lead to one another, by how far along each is: kinds that stand
// under others, roles that appoint others. A list of them is read in that
// order, and a picture of them is drawn in it.

export type Link = readonly [from: string, to: string]

/** as far along as the longest way to it; a circle, which there should not be, ends where it began */
export const ranksOf = (ids: readonly string[], links: readonly Link[]) => {
  const rank = new Map(ids.map((id) => [id, 0]))
  for (let turn = 0; turn < ids.length; turn += 1) {
    let moved = false
    for (const [from, to] of links) {
      const next = rank.get(from)! + 1
      if (next <= rank.get(to)! || next >= ids.length) continue
      rank.set(to, next)
      moved = true
    }
    if (!moved) break
  }
  return rank
}

/**
 * Things in the order they lead to one another. Beside each other, what leads
 * on stands before what ends there, and otherwise they keep the order they
 * came in.
 */
export const inRanks = <T extends { readonly id: string }>(
  things: readonly T[],
  links: readonly Link[],
): readonly T[] => {
  const known = new Set(things.map(({ id }) => id))
  const among = links.filter(([from, to]) => known.has(from) && known.has(to))
  const rank = ranksOf([...known], among)
  const leads = new Set(among.map(([from]) => from))
  return things.toSorted(
    (a, b) =>
      rank.get(a.id)! - rank.get(b.id)! || Number(leads.has(b.id)) - Number(leads.has(a.id)),
  )
}
