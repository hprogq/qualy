import { amountOf, unitsOf, type ItemDto } from '../entry/model.ts'
import type { Placement, TreeGroup } from './paper.ts'
import { worthOf, type Worth } from '../../scoring/worth.ts'

// What is worked out over a round's groups and questions, away from the
// drawing of them: what may be done with one, where it may count, how much it
// comes to there, and the order they stand in.

/** what may be done to a question besides changing it */
export interface QuestionActs {
  /** another one like it, which takes nothing from this one */
  readonly copy: boolean
  readonly publish: boolean
  readonly void: boolean
  readonly restore: boolean
  readonly delete: boolean
}

/**
 * By where the question and its round stand. One never in use leaves
 * without a trace, and so does any question of a round nobody has been let
 * into yet; once the round has run, one in use keeps its record and can
 * only be withdrawn (§32.8). A round that is closed changes nothing.
 */
export const questionActs = (status: string | undefined, batchStatus: string): QuestionActs => {
  const open = batchStatus !== 'archived'
  const running = open && batchStatus !== 'draft'
  return {
    copy: open,
    publish: open && status === 'draft',
    void: running && status === 'active',
    restore: open && status === 'voided',
    delete: open && status !== undefined && (status === 'draft' || batchStatus === 'draft'),
  }
}

/** a group and every group above it, outermost first, short of the paper itself */
const pathTo = (
  groups: readonly TreeGroup[],
  groupId: string | null,
  paperId: string | null,
): readonly TreeGroup[] => {
  const path: TreeGroup[] = []
  const seen = new Set<string>()
  let at = groupId
  while (at !== null && at !== paperId && !seen.has(at)) {
    seen.add(at)
    const group = groups.find((one) => one.id === at)
    if (group === undefined) break
    path.unshift(group)
    at = group.parentGroupId
  }
  return path
}

/** a place a question can count in, as its form offers it */
export interface GroupChoice {
  readonly id: string
  readonly label: string
}

/**
 * Every place a question can count in, in the order the paper reads them.
 *
 * Two sections may well hold a group of the same name, so a group is offered
 * by the way to it. The paper itself is a place too - a question may count
 * straight into the total - and stands last, being the exception.
 */
export const groupChoicesOf = (
  groups: readonly TreeGroup[],
  paperId: string | null,
  words: { unnamed: string; paper: string },
): readonly GroupChoice[] => {
  const choices: GroupChoice[] = []
  const walk = (parentId: string, above: readonly string[]) => {
    const inside = groups
      .filter((one) => one.parentGroupId === parentId)
      .sort((a, b) => a.sortOrder - b.sortOrder)
    for (const group of inside) {
      const path = [...above, group.name.trim() === '' ? words.unnamed : group.name]
      choices.push({ id: group.id, label: path.join(' / ') })
      walk(group.id, path)
    }
  }
  if (paperId === null) return choices
  walk(paperId, [])
  return [...choices, { id: paperId, label: words.paper }]
}

const calculatorOf = (item: ItemDto) =>
  (
    item.currentRevision?.scoringConfig as
      | { calculator?: { ref?: string; config?: unknown } }
      | undefined
  )?.calculator

const eachOf = (item: ItemDto): Worth | undefined => worthOf(calculatorOf(item)) ?? undefined

/** which of a person's entries a question's rule can ever count */
export type Folding = { rule: 'sum' } | { rule: 'max' } | { rule: 'top-n'; n: number }

/**
 * How many entries the folding rule counts: everything a person may file for
 * 'sum', the highest one alone for 'max', the best n for 'top-n'. Null is a
 * count nothing bounds.
 *
 * Filing five and counting one is the ordinary shape of an office question,
 * so multiplying by the filing limit answers five times the amount the
 * scorer can ever grant, and a section cap sized against it is five times
 * too generous.
 */
export const countedEntries = (folding: Folding, maxEntries: number | null): number | null => {
  if (folding.rule === 'max') return 1
  if (folding.rule === 'top-n')
    return maxEntries === null ? folding.n : Math.min(folding.n, maxEntries)
  return maxEntries
}

const foldingOf = (item: ItemDto): Folding => {
  const aggregator = (
    item.currentRevision?.scoringConfig as
      | { aggregator?: { ref?: string; config?: { n?: number } } }
      | undefined
  )?.aggregator
  if (aggregator?.ref === 'max@1') return { rule: 'max' }
  if (aggregator?.ref === 'top-n-sum@1') return { rule: 'top-n', n: aggregator.config?.n ?? 1 }
  return { rule: 'sum' }
}

/**
 * What one question can contribute at most, in whole ten-thousandths: the most
 * a record is worth times the number of entries its folding rule counts. Counted rather
 * than floated, because 0.1 three times is not 0.3 in a float and this
 * number is printed.
 */
export const itemCeiling = (item: ItemDto): number | null => {
  const each = eachOf(item)
  if (each === undefined) return null
  // points everybody is given are given once
  const counted =
    item.itemType === 'constant' ? 1 : countedEntries(foldingOf(item), item.maxEntries)
  if (counted === null) return null
  return unitsOf(each.most) * counted
}

/** the limits one question's score passes through on its way to the total, nearest first */
export const placementOf = (
  groups: readonly TreeGroup[],
  items: readonly ItemDto[],
  groupId: string | null,
  paperId: string | null,
): Placement => {
  let subtotal: number | null = 0
  for (const item of items.filter((one) => one.scoreGroupId === groupId)) {
    const most = itemCeiling(item)
    if (most === null) subtotal = null
    else if (subtotal !== null) subtotal += most
  }
  return {
    sections: pathTo(groups, groupId, paperId)
      .toReversed()
      .map(({ id, name, cap }) => ({ id, name, cap })),
    subtotal: subtotal === null ? null : amountOf(subtotal),
    total: groups.find((one) => one.id === paperId)?.cap ?? null,
  }
}

/**
 * The places a group's questions take after a drop, as sort orders.
 *
 * `sequence` is the group in its new order. A voided question keeps the
 * place it had - nothing about it may be written, its sort order included -
 * so the live ones are numbered around it: each run of live questions
 * between two voided ones takes values strictly between theirs, and a run
 * whose values already read in order stays as it is. Numbering by position
 * instead gave a question dropped beside a voided one the voided one's own
 * value, and the tie went to whichever was older, so the drop did not take.
 *
 * Where two voided questions stand closer than the questions dropped
 * between them need, nothing that may be written can say the order; those
 * take the nearest values there are.
 */
export const sortOrdersAfterDrop = (
  sequence: readonly { id: string; sortOrder: number; voided: boolean }[],
): ReadonlyMap<string, number> => {
  const placed = new Map<string, number>()
  let run: { id: string; sortOrder: number }[] = []
  let below: number | null = null
  const settle = (above: number | null) => {
    const count = run.length
    if (count === 0) return
    const inOrder = run.every(
      (one, index) =>
        (index === 0 || one.sortOrder > run[index - 1]!.sortOrder) &&
        (below === null || one.sortOrder > below) &&
        (above === null || one.sortOrder < above),
    )
    const start = inOrder
      ? null
      : below !== null
        ? below + 1
        : above === null || above >= count
          ? 0
          : above - count
    run.forEach((one, index) => placed.set(one.id, start === null ? one.sortOrder : start + index))
    run = []
  }
  for (const one of sequence) {
    if (!one.voided) {
      run.push(one)
      continue
    }
    settle(one.sortOrder)
    below = below === null ? one.sortOrder : Math.max(below, one.sortOrder)
  }
  settle(null)
  return placed
}
