import { opensTo, type ItemDto } from '../entry/model.ts'
import type { Standing } from '../entry/standing.ts'
import type { Claim, ClaimState, GroupDto } from '../claims/model.ts'
import { type Branch, questionsIn, questionTreeOf } from '../contents/question-tree.ts'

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
  const touched = new Set(input.claims.map((claim) => claim.item.id))
  const tree = questionTreeOf(
    // one withdrawn is of no concern to whoever never filed on it
    input.items.filter((item) => item.status !== 'voided' || touched.has(item.id)),
    input.groups,
  )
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
  const lineOf = (item: ItemDto, depth: number): TreeItem => ({
    kind: 'item',
    item,
    depth,
    claims: claimsOf.get(item.id) ?? [],
  })
  const linesOf = (branch: Branch<ItemDto>, depth: number): readonly TreeLine[] => [
    ...branch.items.filter(filedOn).map((item) => lineOf(item, depth)),
    ...branch.branches
      // one with nothing to file on has its questions among the others
      .filter((child) => questionsIn(child).some(filedOn))
      .flatMap((child): readonly TreeLine[] => [
        { kind: 'part', id: child.id, name: child.name, depth, ...scoreOf(child.id) },
        ...linesOf(child, depth + 1),
      ]),
  ]
  const othersOf = (items: readonly ItemDto[]) =>
    items.filter((item) => !filedOn(item)).map((item) => lineOf(item, 0))
  const loose: TreeSection = {
    id: null,
    name: '',
    got: null,
    cap: null,
    full: false,
    lines: tree.loose.filter(filedOn).map((item) => lineOf(item, 0)),
    others: othersOf(tree.loose),
  }
  return [
    ...(tree.loose.length === 0 ? [] : [loose]),
    ...tree.tops.map((top): TreeSection => ({
      id: top.id,
      name: top.name,
      ...scoreOf(top.id),
      lines: linesOf(top, 0),
      others: othersOf(questionsIn(top)),
    })),
  ]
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
