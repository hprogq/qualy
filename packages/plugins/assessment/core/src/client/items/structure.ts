import { amountOf, unitsOf, type ItemDto } from '../entry/model.ts'
import type { Placement, TreeDraft, TreeGroup } from './paper.ts'
import { FIXED_REF } from '../../scoring/configuration.ts'
import { worthOf, type Worth } from '../../scoring/worth.ts'

// The paper as rows: what the table draws, worked out away from the drawing.
//
// Kept out of the component file so that file exports components and nothing
// else - a module that mixes the two cannot be hot-replaced, and the editor
// reloads the whole page every time one of these is touched.

export interface StructureRow {
  key: string
  depth: number
  ordinal: string
  kind: 'group' | 'item' | 'draft'
  id: string
  name: string
  /** what one approved entry is worth, for a question: one amount, or from the least to the most */
  each?: Worth | undefined
  /** how many entries one person may file, for a question */
  most?: string | undefined
  /** the doors open on a question: who files it */
  channels?: readonly ('participant' | 'administrative')[] | undefined
  /** how a question's records are settled: its two routes' lengths, or no review at all */
  review?: ReviewShape | undefined
  /** the way a question is scored, where no amount can be read off it */
  method?: string | undefined
  status?: 'draft' | 'active' | 'voided' | 'composing' | undefined
  cap?: string | null
  /** what the questions inside a group add up to at most, for a group */
  subtotal?: string | undefined
  /** how many questions a group holds, at any depth */
  count?: number | undefined
}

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
export const pathTo = (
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

/** how a question's records are settled, read off its stored policy */
export type ReviewShape =
  | { kind: 'steps'; normal: number; escalation: number }
  | { kind: 'direct' }
  | { kind: 'automatic' }

// The stored policy holds two routes. This once read a single list off it,
// which no policy has had since the routes were split, so the column that
// says how a question is reviewed stood empty on every row.
const reviewOf = (item: ItemDto): ReviewShape | undefined => {
  if (item.itemType === 'constant') return { kind: 'automatic' }
  const policy = item.currentRevision?.reviewPolicy as
    | {
        mode?: string
        normal?: { stages?: unknown[] }
        escalation?: { stages?: unknown[] }
        stages?: unknown[]
      }
    | undefined
  if (policy === undefined || policy === null) return undefined
  if (policy.mode === 'none') return { kind: 'direct' }
  if (Array.isArray(policy.normal?.stages) || Array.isArray(policy.escalation?.stages)) {
    return {
      kind: 'steps',
      normal: policy.normal?.stages?.length ?? 0,
      escalation: policy.escalation?.stages?.length ?? 0,
    }
  }
  // a policy written as one list before the routes were split
  return Array.isArray(policy.stages)
    ? { kind: 'steps', normal: policy.stages.length, escalation: 0 }
    : undefined
}

const methodOf = (item: ItemDto): string | undefined => {
  const ref = calculatorOf(item)?.ref
  return ref === FIXED_REF || eachOf(item) !== undefined ? undefined : ref
}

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
  const counted = countedEntries(foldingOf(item), item.maxEntries)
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

/** the paper walked into rows, numbered the way a reader would number it */
export const structureRows = (
  groups: readonly TreeGroup[],
  items: readonly ItemDto[],
  drafts: readonly TreeDraft[],
  paperId: string | null,
): readonly StructureRow[] => {
  const childrenOf = new Map<string | null, TreeGroup[]>()
  for (const group of [...groups].sort((a, b) => a.sortOrder - b.sortOrder)) {
    const bucket = childrenOf.get(group.parentGroupId)
    if (bucket === undefined) childrenOf.set(group.parentGroupId, [group])
    else bucket.push(group)
  }
  const rows: StructureRow[] = []

  /** what a group holds, counting everything nested inside it */
  const held = (groupId: string): { count: number; ceiling: number | null } => {
    let count = 0
    let ceiling: number | null = 0
    for (const item of items.filter((one) => one.scoreGroupId === groupId)) {
      count += 1
      const most = itemCeiling(item)
      if (most === null) ceiling = null
      else if (ceiling !== null) ceiling += most
    }
    for (const child of childrenOf.get(groupId) ?? []) {
      const inside = held(child.id)
      count += inside.count
      if (inside.ceiling === null) ceiling = null
      else if (ceiling !== null) ceiling += inside.ceiling
    }
    return { count, ceiling }
  }

  // Only sections are numbered, so only sections count. A question sharing a
  // level with them used to take a number nothing showed, and the section
  // after it appeared to start at two.
  const walk = (parentId: string, prefix: string, depth: number) => {
    let counter = 0
    for (const item of items.filter((one) => one.scoreGroupId === parentId)) {
      rows.push({
        key: `i:${item.id}`,
        depth,
        ordinal: '',
        kind: 'item',
        id: item.id,
        name: item.title,
        each: eachOf(item),
        most: item.maxEntries === null ? undefined : String(item.maxEntries),
        channels: item.currentRevision?.entryChannels,
        review: reviewOf(item),
        method: methodOf(item),
        status: item.status as StructureRow['status'],
      })
    }
    for (const draft of drafts.filter((one) => one.groupId === parentId)) {
      rows.push({
        key: `d:${draft.localId}`,
        depth,
        ordinal: '',
        kind: 'draft',
        id: draft.localId,
        name: draft.title,
        status: 'composing',
      })
    }
    for (const group of childrenOf.get(parentId) ?? []) {
      counter += 1
      const ordinal = prefix === '' ? String(counter) : `${prefix}.${counter}`
      const inside = held(group.id)
      rows.push({
        key: `g:${group.id}`,
        depth,
        ordinal,
        kind: 'group',
        id: group.id,
        name: group.name,
        cap: group.cap,
        subtotal: inside.ceiling === null ? undefined : amountOf(inside.ceiling),
        count: inside.count,
      })
      walk(group.id, ordinal, depth + 1)
    }
  }

  if (paperId !== null) walk(paperId, '', 0)
  return rows
}

/** the route that finds some of the roster nowhere, and how many of them */
export interface Reach {
  readonly route: 'normal' | 'escalation'
  readonly count: number
}

/** a question that is saved and not in use yet */
export interface UnpublishedQuestion {
  readonly id: string
  readonly title: string
  /** it holds changes nobody has saved, which putting it to use would leave out */
  readonly unsaved: boolean
  readonly reach?: Reach | undefined
}

/** a section of the paper and the questions directly inside it that wait to be put to use */
export interface UnpublishedSection {
  readonly id: string
  readonly title: string
  readonly questions: readonly UnpublishedQuestion[]
}

/**
 * What could be put to use now, section by section in the order the paper
 * reads and under the numbers it gives them.
 */
export const unpublishedOf = (
  rows: readonly StructureRow[],
  said: {
    /** what the questions that count straight into the total stand under */
    readonly paper: string
    readonly unnamed: string
    readonly unsaved: (itemId: string) => boolean
    readonly reach: (itemId: string) => Reach | undefined
  },
): readonly UnpublishedSection[] => {
  const sections = new Map<string, { title: string; questions: UnpublishedQuestion[] }>()
  const above: StructureRow[] = []
  for (const row of rows) {
    while (above.length > 0 && above[above.length - 1]!.depth >= row.depth) above.pop()
    if (row.kind === 'group') {
      above.push(row)
      continue
    }
    if (row.kind !== 'item' || row.status !== 'draft') continue
    const group = above[above.length - 1]
    const id = group?.id ?? ''
    const section = sections.get(id) ?? {
      title:
        group === undefined ? said.paper : `${group.ordinal} ${group.name.trim() || said.unnamed}`,
      questions: [],
    }
    section.questions.push({
      id: row.id,
      title: row.name,
      unsaved: said.unsaved(row.id),
      reach: said.reach(row.id),
    })
    sections.set(id, section)
  }
  return [...sections].map(([id, section]) => ({ id, ...section }))
}

/** a row as the table shows it, and whether it is there only to hold a match */
export interface ShownRow {
  readonly row: StructureRow
  /** a group shown because something inside it matched, not because it did */
  readonly context: boolean
  /** a group whose rows are folded away */
  readonly folded: boolean
  /** a group with anything under it, which is what a fold control is for */
  readonly holds: boolean
}

/**
 * The rows the table draws: what matches, every group a match sits in, and
 * nothing under a folded group.
 *
 * A match keeps the groups above it, so a question found by name is still
 * read where it lives; lifted out of its group it was a name with nothing to
 * say which section it counts in. A group found by name brings what is in
 * it, still held to the state filter: shown alone, it was a heading with its
 * questions out of reach, and a search leaves no way to unfold one. A search
 * or a filter shows everything it found, folded or not.
 */
export const shownRows = (
  rows: readonly StructureRow[],
  filter: {
    term: string
    status: 'all' | 'draft' | 'active' | 'voided'
    folded: ReadonlySet<string>
  },
): readonly ShownRow[] => {
  const term = filter.term.trim().toLowerCase()
  const filtering = term !== '' || filter.status !== 'all'
  const holds = new Set<string>()
  rows.forEach((row, index) => {
    const next = rows[index + 1]
    if (row.kind === 'group' && next !== undefined && next.depth > row.depth) holds.add(row.key)
  })
  const named = (row: StructureRow) => term === '' || row.name.toLowerCase().includes(term)
  // a question never saved is not in use either, and is found with the rest
  const stands = (row: StructureRow) =>
    filter.status === 'all' ||
    (row.kind === 'item' && row.status === filter.status) ||
    (row.kind === 'draft' && filter.status === 'draft')
  const shown: ShownRow[] = []
  // the groups above the row being read, outermost first, and whether the
  // search found each by its own name
  const above: { row: StructureRow; placed: boolean; found: boolean }[] = []
  let foldedAt: number | null = null
  for (const row of rows) {
    while (above.length > 0 && above[above.length - 1]!.row.depth >= row.depth) above.pop()
    if (!filtering) {
      if (foldedAt !== null && row.depth > foldedAt) continue
      foldedAt = null
      const folded = row.kind === 'group' && filter.folded.has(row.id) && holds.has(row.key)
      if (folded) foldedAt = row.depth
      shown.push({ row, context: false, folded, holds: holds.has(row.key) })
      continue
    }
    const inFound = term !== '' && above.some((group) => group.found)
    const hit = stands(row) && (named(row) || inFound)
    if (hit) {
      for (const group of above) {
        if (group.placed) continue
        group.placed = true
        shown.push({ row: group.row, context: true, folded: false, holds: true })
      }
    }
    if (row.kind === 'group') {
      above.push({ row, placed: hit, found: term !== '' && named(row) })
    }
    if (hit) shown.push({ row, context: false, folded: false, holds: holds.has(row.key) })
  }
  return shown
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
