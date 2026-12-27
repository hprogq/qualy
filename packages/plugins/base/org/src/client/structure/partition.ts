import { ranksOf } from '@qualy/web-table/layers'
import type { OrgNode, OrgShape } from '../shape.ts'

// The whole organization in one drawing: a column for each level a kind of
// unit can stand at, and every unit a block as tall as the people under it.
// How large one is beside another, which are empty and which hang in an unusual
// place is seen without opening anything.

export interface Block {
  readonly node: OrgNode
  readonly level: number
  /** where it begins and how tall it is, out of the whole */
  readonly from: number
  readonly tall: number
  /** the column after its parent's, where it stands further along than that */
  readonly wireFrom: number | null
  /** there is more under it than is drawn */
  readonly more: boolean
}

export interface Partition {
  readonly blocks: readonly Block[]
  /** the least height all of it is legible at */
  readonly room: number
  /** each column with the share of the width it takes, and what stands in it */
  readonly columns: readonly {
    readonly level: number
    readonly left: number
    readonly width: number
    readonly kinds: readonly { readonly typeId: string; readonly many: number }[]
  }[]
}

/** the least a block is drawn at: a line of small words */
export const LINE = 17
/** as many blocks as stand under one another; past that it stops a level earlier */
const MOST = 84
/** a block this tall has its name over its figure, and room for the name to wrap */
export const TALL = 44

/** about how wide words are drawn, without drawing them: a Chinese character is nearly twice a letter */
const wordsWide = (words: string) =>
  [...words].reduce((sum, one) => sum + (one > '⺀' ? 12.5 : 7.2), 0)

export const partitionOf = (
  shape: OrgShape,
  top: OrgNode,
  /** no less than this, however few units there are */
  least: number,
): Partition => {
  const ids = shape.types.map(({ id }) => id)
  const rank = ranksOf(
    ids,
    shape.rules.map((rule) => [rule.parentTypeId, rule.childTypeId] as const),
  )
  const kids = (node: OrgNode) => shape.childrenOf.get(node.id) ?? []
  const depthOf = (node: OrgNode): number =>
    1 + Math.max(0, ...kids(node).map((kid) => depthOf(kid)))
  // as deep as leaves every block room to be read; what is deeper is opened
  const endsAt = (depth: number) => {
    const count = (node: OrgNode, at: number): number =>
      at >= depth || kids(node).length === 0
        ? 1
        : kids(node).reduce((sum, kid) => sum + count(kid, at + 1), 0)
    return count(top, 1)
  }
  let cut = depthOf(top)
  while (cut > 2 && endsAt(cut) > MOST) cut -= 1

  const drawn: { node: OrgNode; level: number; parentLevel: number | null; leaf: boolean }[] = []
  const lay = (node: OrgNode, at: number, parentLevel: number | null) => {
    // as far along as its kind can stand at most, so that units of one kind
    // are in one column; never before the one it stands under
    const level = Math.max(rank.get(node.orgTypeId) ?? 0, (parentLevel ?? -1) + 1)
    const under = at >= cut ? [] : kids(node)
    drawn.push({ node, level, parentLevel, leaf: under.length === 0 })
    for (const kid of under) lay(kid, at + 1, level)
  }
  lay(top, 1, null)

  const leaves = drawn.filter(({ leaf }) => leaf)
  const people = (node: OrgNode) => shape.people?.all(node.id) ?? 0
  const total = leaves.reduce((sum, { node }) => sum + people(node), 0)
  // a part of the height is shared alike, so that the smallest is still a block
  const base = (total / leaves.length) * 0.7 || 1
  const weight = total + base * leaves.length
  const wanted = Math.max(least, leaves.length * LINE)
  const tallOf = new Map(
    leaves.map(({ node }) => [node.id, Math.max(LINE, ((people(node) + base) / weight) * wanted)]),
  )
  const spans = new Map<string, { from: number; tall: number }>()
  const shown = new Set(drawn.map(({ node }) => node.id))
  let room = 0
  const stack = (node: OrgNode) => {
    const from = room
    const under = kids(node).filter(({ id }) => shown.has(id))
    if (under.length === 0) room += tallOf.get(node.id)!
    else for (const kid of under) stack(kid)
    spans.set(node.id, { from, tall: room - from })
  }
  stack(top)

  const first = Math.min(...drawn.map(({ level }) => level))
  const last = Math.max(...drawn.map(({ level }) => level))
  const levels = Array.from({ length: last - first + 1 }, (_, at) => first + at)
  // a column is as wide as the names in it ask for
  const asks = levels.map((level) =>
    Math.max(
      76,
      ...drawn
        .filter((one) => one.level === level)
        .map(({ node }) =>
          spans.get(node.id)!.tall > TALL
            ? Math.min(112, wordsWide(node.name) + 20)
            : wordsWide(node.name) + 48,
        ),
    ),
  )
  const all = asks.reduce((sum, ask) => sum + ask, 0)
  return {
    room,
    blocks: drawn.map(({ node, level, parentLevel }) => ({
      node,
      level,
      from: spans.get(node.id)!.from / room,
      tall: spans.get(node.id)!.tall / room,
      wireFrom: parentLevel !== null && level - parentLevel > 1 ? parentLevel + 1 : null,
      more: kids(node).some(({ id }) => !shown.has(id)),
    })),
    columns: levels.map((level, at) => ({
      level,
      left: asks.slice(0, at).reduce((sum, ask) => sum + ask, 0) / all,
      width: asks[at]! / all,
      kinds: shape.types.flatMap(({ id }) => {
        const many = drawn.filter((one) => one.level === level && one.node.orgTypeId === id).length
        return many === 0 ? [] : [{ typeId: id, many }]
      }),
    })),
  }
}
