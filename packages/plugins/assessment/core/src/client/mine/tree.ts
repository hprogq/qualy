import { opensTo, type ItemDto } from '../entry/model.ts'
import type { Standing } from '../entry/standing.ts'
import type { Claim, ClaimState, GroupDto } from '../claims/model.ts'

// The questions of a round as the contents of a page: under the groups they
// stand in, however deep those go, with what each group holds so far.
//
// Pure, and shared by the claims and the score, which list the same tree.

export interface TreeItem {
  readonly kind: 'item'
  readonly item: ItemDto
  readonly depth: number
  /** the claims on it that are not given up, the more they need their owner the further up */
  readonly claims: readonly Claim[]
}

export interface TreePart {
  readonly kind: 'part'
  readonly id: string
  readonly name: string
  readonly depth: number
  readonly got: string | null
  readonly cap: string | null
  /** it holds as much as it can */
  readonly full: boolean
}

export type TreeLine = TreeItem | TreePart

export interface TreeSection {
  /** null for the questions that stand in no group of their own */
  readonly id: string | null
  readonly name: string
  readonly got: string | null
  readonly cap: string | null
  readonly full: boolean
  readonly lines: readonly TreeLine[]
  /** the questions nobody files on: granted to all, recorded by the office, or withdrawn since */
  readonly others: readonly TreeItem[]
}

/** a question its participants file on themselves; one withdrawn is no longer that */
export const filedOn = (item: ItemDto): boolean =>
  item.status === 'active' && opensTo(item, 'participant') && item.itemType !== 'constant'

const ORDER: Readonly<Record<ClaimState, number>> = {
  todo: 0,
  draft: 1,
  review: 2,
  refused: 3,
  settled: 4,
  gone: 5,
}

const JOIN = ' / '

export const treeOf = (input: {
  readonly items: readonly ItemDto[]
  readonly groups: readonly GroupDto[]
  readonly claims: readonly Claim[]
  readonly standing: Standing | null
}): readonly TreeSection[] => {
  const claimsOf = new Map<string, Claim[]>()
  for (const claim of input.claims) {
    if (claim.state === 'gone') continue
    const held = claimsOf.get(claim.item.id)
    if (held === undefined) claimsOf.set(claim.item.id, [claim])
    else held.push(claim)
  }
  for (const held of claimsOf.values()) held.sort((a, b) => ORDER[a.state] - ORDER[b.state])
  const known = new Set(input.groups.map((group) => group.id))
  const touched = new Set(input.claims.map((claim) => claim.item.id))
  const itemsOf = new Map<string | null, ItemDto[]>()
  for (const item of input.items) {
    // one withdrawn is of no concern to whoever never filed on it
    if (item.status === 'voided' && !touched.has(item.id)) continue
    // a question whose group never arrived is still a question to answer
    const at = known.has(item.scoreGroupId) ? item.scoreGroupId : null
    const held = itemsOf.get(at)
    if (held === undefined) itemsOf.set(at, [item])
    else held.push(item)
  }
  const childrenOf = new Map<string | null, GroupDto[]>()
  for (const group of input.groups) {
    const held = childrenOf.get(group.parentGroupId)
    if (held === undefined) childrenOf.set(group.parentGroupId, [group])
    else held.push(group)
  }
  // a group earns a place by holding questions, or a group that does
  const holds = (group: GroupDto, depth = 0): boolean =>
    depth < 32 &&
    ((itemsOf.get(group.id)?.length ?? 0) > 0 ||
      (childrenOf.get(group.id) ?? []).some((child) => holds(child, depth + 1)))
  const under = (id: string | null) => (childrenOf.get(id) ?? []).filter((group) => holds(group))
  const scoreOf = (id: string) => {
    const score = input.standing?.groups.find((group) => group.groupId === id)
    const cap = score?.cap ?? null
    return {
      got: score?.final ?? null,
      cap,
      full:
        score !== undefined &&
        cap !== null &&
        Number(cap) > 0 &&
        Number(score.final) >= Number(cap),
    }
  }
  const itemLine = (item: ItemDto, depth: number): TreeItem => ({
    kind: 'item',
    item,
    depth,
    claims: claimsOf.get(item.id) ?? [],
  })
  const filed = (id: string | null, depth: number) =>
    (itemsOf.get(id) ?? []).filter(filedOn).map((item) => itemLine(item, depth))
  const unfiled = (id: string | null): readonly TreeItem[] => [
    ...(itemsOf.get(id) ?? []).filter((item) => !filedOn(item)).map((item) => itemLine(item, 0)),
    ...under(id).flatMap((child) => unfiled(child.id)),
  ]
  const anyFiled = (id: string): boolean =>
    (itemsOf.get(id) ?? []).some(filedOn) || under(id).some((child) => anyFiled(child.id))
  /**
   * A group that holds nothing but one other group is told together with it:
   * a list only steps in where there is something to choose between.
   */
  const joined = (group: GroupDto): GroupDto => {
    const children = under(group.id)
    return children.length === 1 && (itemsOf.get(group.id)?.length ?? 0) === 0
      ? joined({ ...children[0]!, name: `${group.name}${JOIN}${children[0]!.name}` })
      : group
  }
  const linesOf = (id: string, depth: number): readonly TreeLine[] => [
    ...filed(id, depth),
    ...under(id)
      // one with nothing to file on has its questions among the others
      .filter((child) => anyFiled(child.id))
      .map(joined)
      .flatMap((child): readonly TreeLine[] => [
        { kind: 'part', id: child.id, name: child.name, depth, ...scoreOf(child.id) },
        ...linesOf(child.id, depth + 1),
      ]),
  ]
  const sectionOf = (group: GroupDto): TreeSection => ({
    id: group.id,
    name: group.name,
    ...scoreOf(group.id),
    lines: linesOf(group.id, 0),
    others: unfiled(group.id),
  })
  const loose = (id: string | null): readonly TreeSection[] => {
    const lines = filed(id, 0)
    const others = (itemsOf.get(id) ?? [])
      .filter((item) => !filedOn(item))
      .map((item) => itemLine(item, 0))
    return lines.length + others.length === 0
      ? []
      : [{ id: null, name: '', got: null, cap: null, full: false, lines, others }]
  }
  const tops = under(null)
  // one group round the whole paper says nothing the page does not
  const [only] = tops
  return tops.length === 1 && only !== undefined && (itemsOf.get(null)?.length ?? 0) === 0
    ? [...loose(only.id), ...under(only.id).map(sectionOf)]
    : [...loose(null), ...tops.map(sectionOf)]
}

/** the groups a question stands in that hold it to a limit, the nearest first; the nearest always */
export const roomsOf = (
  item: ItemDto,
  groups: readonly GroupDto[],
  standing: Standing | null,
): readonly {
  readonly id: string
  readonly name: string
  readonly got: string | null
  readonly cap: string | null
}[] => {
  const byId = new Map(groups.map((group) => [group.id, group]))
  const path: GroupDto[] = []
  let at = byId.get(item.scoreGroupId)
  for (let depth = 0; at !== undefined && depth < 32; depth += 1) {
    path.push(at)
    at = at.parentGroupId === null ? undefined : byId.get(at.parentGroupId)
  }
  return path
    .map((group) => {
      const score = standing?.groups.find((one) => one.groupId === group.id)
      return { id: group.id, name: group.name, got: score?.final ?? null, cap: score?.cap ?? null }
    })
    .filter((group, index) => index === 0 || group.cap !== null)
    .slice(0, 2)
}
