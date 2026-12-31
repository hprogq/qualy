import { amountOf, type ItemDto, unitsOf } from '../../entry/model.ts'
import { DRAFT, itemKey, type UnsavedQuestion } from '../question-keys.ts'
import type { TreeGroup } from '../paper.ts'
import { itemCeiling } from '../structure.ts'

// The paper of a round as a reader goes through it: every group with what lies
// in it, its questions first and then the groups inside it, however deep they
// go. The contents beside a page and the table on it are both made from this.

/** a question in a list of them: one of the round, or one that is composed and was never saved */
export interface PaperQuestion {
  /** what its changes are kept under, and a line of it is found by */
  readonly key: string
  /** its id, or the name it is composed under */
  readonly id: string
  readonly groupId: string
  readonly title: string
  /** null for one that was never saved */
  readonly item: ItemDto | null
  /** it holds changes nobody has saved */
  readonly unsaved: boolean
}

export interface PaperTree {
  /** the outermost group, which everything counts in; none before the round has one */
  readonly root: TreeGroup | undefined
  readonly questions: readonly PaperQuestion[]
  /** the groups inside a group, in the order of the paper */
  readonly kidsOf: (groupId: string) => readonly TreeGroup[]
  /** the questions that lie in a group itself */
  readonly ownOf: (groupId: string) => readonly PaperQuestion[]
  /** every question of a group, those of the groups inside it included */
  readonly inside: (groupId: string) => readonly PaperQuestion[]
  readonly groupOf: (groupId: string) => TreeGroup | undefined
  /** the outermost of the groups a group lies in, which figures are told by; none for the paper itself */
  readonly topOf: (groupId: string) => TreeGroup | undefined
}

/** a saved tree has no cycle; the bound keeps a bad one from hanging the page */
const DEEPEST = 32

/** what there is under each key, in the order it came */
const gathered = <K, T>(all: readonly T[], keyOf: (one: T) => K): ReadonlyMap<K, readonly T[]> => {
  const under = new Map<K, T[]>()
  for (const one of all) {
    const key = keyOf(one)
    const there = under.get(key)
    if (there === undefined) under.set(key, [one])
    else there.push(one)
  }
  return under
}

export const paperTreeOf = (
  groups: readonly TreeGroup[],
  items: readonly ItemDto[],
  unsaved: ReadonlyMap<string, UnsavedQuestion>,
): PaperTree => {
  const byId = new Map(groups.map((group) => [group.id, group]))
  const root = groups.find((group) => group.parentGroupId === null)
  const kids = gathered(
    groups.toSorted((a, b) => a.sortOrder - b.sortOrder),
    (group) => group.parentGroupId,
  )
  const composed = [...unsaved].flatMap(([key, { title, groupId }]): PaperQuestion[] =>
    key.startsWith(DRAFT)
      ? [
          {
            key,
            id: key.slice(DRAFT.length),
            groupId: byId.has(groupId) ? groupId : (root?.id ?? ''),
            title,
            item: null,
            unsaved: true,
          },
        ]
      : [],
  )
  const questions = [
    ...items.map((item): PaperQuestion => ({
      key: itemKey(item.id),
      id: item.id,
      groupId: item.scoreGroupId,
      title: item.title,
      item,
      unsaved: unsaved.has(itemKey(item.id)),
    })),
    ...composed,
  ]
  const own = gathered(questions, (question) => question.groupId)
  const kidsOf = (id: string) => kids.get(id) ?? []
  const ownOf = (id: string) => own.get(id) ?? []
  const inside = (id: string, depth = 0): readonly PaperQuestion[] =>
    depth > DEEPEST
      ? []
      : [...ownOf(id), ...kidsOf(id).flatMap((group) => inside(group.id, depth + 1))]
  const topOf = (id: string, depth = 0): TreeGroup | undefined => {
    const group = byId.get(id)
    if (group === undefined || group.parentGroupId === null || depth > DEEPEST) return undefined
    return group.parentGroupId === root?.id ? group : topOf(group.parentGroupId, depth + 1)
  }
  return {
    root,
    questions,
    kidsOf,
    ownOf,
    inside: (id) => inside(id),
    groupOf: (id) => byId.get(id),
    topOf: (id) => topOf(id),
  }
}

/** a line of the paper as the table has it */
export type PaperRow =
  | {
      readonly kind: 'group'
      readonly group: TreeGroup
      readonly depth: number
      /** something lies in it, which can be folded away */
      readonly holds: boolean
      /** how many questions it has, those of the groups inside it included */
      readonly count: number
      /** what they come to together, where that is more than the group counts */
      readonly over: string | null
    }
  | { readonly kind: 'question'; readonly question: PaperQuestion; readonly depth: number }

/** the most the questions of a group could give, where every one of them says so */
const sumOf = (questions: readonly PaperQuestion[]): number | null => {
  let sum = 0
  for (const { item } of questions) {
    if (item === null) return null
    if (item.status === 'voided') continue
    const most = itemCeiling(item)
    if (most === null) return null
    sum += most
  }
  return sum
}

const overOf = ({ cap }: TreeGroup, questions: readonly PaperQuestion[]): string | null => {
  const sum = cap === null ? null : sumOf(questions)
  return sum === null || cap === null || sum <= unitsOf(cap) ? null : amountOf(sum)
}

const named = (name: string, find: string) => name.toLowerCase().includes(find)

/**
 * The lines of a part of the paper, from a group downwards.
 *
 * What is looked for keeps the groups it lies in, so a question is still read
 * where it counts, and a group that is found brings all it holds. A search
 * shows everything it found, folded or not.
 */
export const paperRows = (
  tree: PaperTree,
  from: string,
  { find = '', folded = new Set() }: { find?: string; folded?: ReadonlySet<string> } = {},
): readonly PaperRow[] => {
  const word = find.trim().toLowerCase()
  const rows: PaperRow[] = []
  const holdsFound = (group: TreeGroup, depth: number): boolean =>
    named(group.name, word) ||
    tree.ownOf(group.id).some(({ title }) => named(title, word)) ||
    (depth < DEEPEST && tree.kidsOf(group.id).some((kid) => holdsFound(kid, depth + 1)))
  const walk = (groupId: string, depth: number, found: boolean) => {
    for (const question of tree.ownOf(groupId))
      if (word === '' || found || named(question.title, word))
        rows.push({ kind: 'question', question, depth })
    if (depth > DEEPEST) return
    for (const group of tree.kidsOf(groupId)) {
      if (word !== '' && !found && !holdsFound(group, depth)) continue
      const all = tree.inside(group.id)
      const holds = all.length > 0 || tree.kidsOf(group.id).length > 0
      const over = overOf(group, all)
      rows.push({ kind: 'group', group, depth, holds, count: all.length, over })
      if (word !== '' || !folded.has(group.id))
        walk(group.id, depth + 1, found || (word !== '' && named(group.name, word)))
    }
  }
  walk(from, 0, false)
  return rows
}

/** how much of the total the groups of the first level have been given */
export interface Shared {
  readonly total: string | null
  readonly sum: string
  /** what is left of the total, less than nothing where they come to more; null where there is none */
  readonly left: string | null
  /** how many of them count as much as there is in them */
  readonly open: number
}

export const sharedOf = ({ root, kidsOf }: PaperTree): Shared | null => {
  if (root === undefined) return null
  const groups = kidsOf(root.id)
  if (groups.length === 0) return null
  const sum = groups.reduce((all, { cap }) => all + (cap === null ? 0 : unitsOf(cap)), 0)
  const total = root.cap === null ? null : unitsOf(root.cap)
  return {
    total: root.cap,
    sum: amountOf(sum),
    left: total === null ? null : amountOf(total - sum),
    open: groups.filter(({ cap }) => cap === null).length,
  }
}
