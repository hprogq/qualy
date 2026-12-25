import type { LinePart } from '../../entry/identity.ts'
import { type ClaimState, OFF_ACCOUNT, type OffAccount } from '../claims/model.ts'
import { type ItemDto, recordedOnly } from '../entry/model.ts'
import type { Standing } from '../entry/standing.ts'
import { centsOf, onlyTakesAway } from '../result/amounts.ts'

// An account as a statement that can be checked line by line: the claims of a
// question add up to the question, its questions and the groups inside it to a
// group, and what went past a limit is a line of its own.
//
// Worked out here, away from the drawing. The figures are the scorer's alone;
// the questions and the claims only say what each of them is called and how it
// stands. The one group a round is held together by is lifted away: its limit
// is the round's full marks, and what it came to is the total.

/** a claim as a statement says it: whose it is, and who reads it, make no difference */
export interface StatedClaim {
  readonly id: string
  readonly itemId: string
  /** its question, by which it is called where nothing in it says more */
  readonly question: string
  readonly state: ClaimState
  readonly name: readonly LinePart[]
  /** how far its review has got; null where none was ever held */
  readonly course: { readonly done: number; readonly total: number } | null
  /** a result its owner has not opened yet */
  readonly fresh: boolean
  /** what it counts for, as the scorer has it; null while it counts for nothing */
  readonly worth: string | null
  /** the office put it on record, and nobody filed it */
  readonly office: boolean
  /** how it stands while it counts for nothing, as a count of such claims is told */
  readonly off: OffAccount | null
  /** the word at the end of its line while it counts for nothing */
  readonly says: string
  /** that word is said louder: somebody has to do something before anything else happens */
  readonly calls?: boolean
}

/** what a question's points come from */
export type ItemStanding = 'filed' | 'recorded' | 'granted' | 'withdrawn'

export interface GroupRow {
  readonly kind: 'group'
  readonly id: string
  readonly name: string
  readonly depth: number
  readonly cents: number
  readonly capCents: number | null
  /** what it came to before its limit was applied */
  readonly rawCents: number
}

export interface ItemRow {
  readonly kind: 'item'
  readonly id: string
  readonly title: string
  readonly depth: number
  readonly cents: number
  readonly standing: ItemStanding
  /** how many of its claims count */
  readonly counted: number
  readonly off: readonly { readonly as: OffAccount; readonly many: number }[]
  /** what is said under it: those that count first, then what may still */
  readonly claims: readonly StatedClaim[]
}

/** what a group's limit took away, or its minimum added */
export interface CutRow {
  readonly kind: 'cut'
  readonly id: string
  readonly depth: number
  readonly rule: 'cap' | 'floor'
  readonly cents: number
}

export type StatementRow = GroupRow | ItemRow | CutRow

export interface StatementSection {
  /** the top group it is; null for the questions that stand in none */
  readonly id: string | null
  readonly rows: readonly StatementRow[]
}

/** a top group in the bar over the statement, as wide as what it can hold */
export interface BandPart {
  readonly id: string
  readonly name: string
  readonly cents: number
  readonly capCents: number
}

export interface Statement {
  readonly totalCents: number
  /** the most the round can come to, where how it is set up says so */
  readonly fullCents: number | null
  readonly sections: readonly StatementSection[]
  /** the limit on everything together, where it was reached */
  readonly limit: CutRow | null
  readonly band: readonly BandPart[] | null
  /** more top groups than can be read at once: each is folded until it is asked for */
  readonly folds: boolean
  /** handed in and not decided yet, on questions that still count */
  readonly waiting: number
  readonly drafts: number
  /** the claims it lists, in its order: what a drawer goes through */
  readonly claims: readonly string[]
}

/** the id the lines of a top group stand under, for the bar over the statement to lead to */
export const placeOf = (groupId: string): string => `score-group-${groupId}`

/** past this many top groups a page holds only their names */
const MOST_OPEN = 8
/** past this many the parts of the band are too narrow for their names */
const MOST_BAND = 6

const ORDER: Readonly<Record<ClaimState, number>> = {
  settled: 0,
  todo: 1,
  review: 2,
  draft: 3,
  refused: 4,
  gone: 5,
}

type Group = Standing['groups'][number]

const push = <Key, Value>(into: Map<Key, Value[]>, key: Key, value: Value) => {
  const held = into.get(key)
  if (held === undefined) into.set(key, [value])
  else held.push(value)
}

export const statementOf = (input: {
  readonly account: Standing
  readonly items: readonly ItemDto[]
  /** null for a reader who reads the account and none of the claims behind it */
  readonly claims: readonly StatedClaim[] | null
}): Statement => {
  const { account } = input
  const claimsOf = new Map<string, StatedClaim[]>()
  /** the claims the account speaks of: one given up before it was handed in is in none of its lines */
  const spokenOf = new Set(
    account.lines.flatMap((line) =>
      line.provenance?.entryId === undefined ? [] : [line.provenance.entryId],
    ),
  )
  for (const claim of input.claims ?? [])
    if (claim.state !== 'gone' || spokenOf.has(claim.id)) push(claimsOf, claim.itemId, claim)
  for (const held of claimsOf.values()) held.sort((a, b) => ORDER[a.state] - ORDER[b.state])
  const centsBy = new Map<string, number>()
  const granted = new Set<string>()
  for (const line of account.lines) {
    if (line.itemId === undefined) continue
    centsBy.set(line.itemId, (centsBy.get(line.itemId) ?? 0) + centsOf(line.value))
    if (line.kind === 'derived') granted.add(line.itemId)
  }

  const known = new Set(account.groups.map((group) => group.groupId))
  const itemsOf = new Map<string | null, ItemDto[]>()
  for (const item of input.items) {
    // one withdrawn is of no concern to whoever never filed on it
    if (item.status === 'voided' && !claimsOf.has(item.id)) continue
    push(itemsOf, known.has(item.scoreGroupId) ? item.scoreGroupId : null, item)
  }
  // a line about a question that was not handed over still adds up
  const handed = new Set(input.items.map((item) => item.id))
  const strangers = new Map<string, string>()
  for (const line of account.lines)
    if (line.itemId !== undefined && !handed.has(line.itemId))
      strangers.set(line.itemId, line.label)

  const childrenOf = new Map<string | null, Group[]>()
  for (const group of account.groups)
    push(
      childrenOf,
      group.parentGroupId !== null && known.has(group.parentGroupId) ? group.parentGroupId : null,
      group,
    )
  // a group earns a place by holding questions, or a group that does
  const holds = (group: Group): boolean =>
    itemsOf.has(group.groupId) || (childrenOf.get(group.groupId) ?? []).some(holds)
  const under = (id: string | null) => (childrenOf.get(id) ?? []).filter(holds)

  const itemRow = (item: ItemDto, depth: number): ItemRow | null => {
    const claims = claimsOf.get(item.id) ?? []
    const standing: ItemStanding =
      item.status === 'voided'
        ? 'withdrawn'
        : granted.has(item.id) || item.itemType === 'constant'
          ? 'granted'
          : recordedOnly(item) || (claims.length > 0 && claims.every((one) => one.office))
            ? 'recorded'
            : 'filed'
    // a question nothing was filed on, and nothing granted by, adds nothing
    if (
      claims.length === 0 &&
      !granted.has(item.id) &&
      (input.claims !== null || !centsBy.has(item.id))
    )
      return null
    const off = OFF_ACCOUNT.flatMap((as) => {
      const many = claims.filter((claim) => claim.off === as).length
      return many === 0 ? [] : [{ as, many }]
    })
    return {
      kind: 'item',
      id: item.id,
      title: item.title,
      depth,
      cents: centsBy.get(item.id) ?? 0,
      standing,
      counted: claims.filter((claim) => claim.state === 'settled' && claim.worth !== null).length,
      off,
      claims,
    }
  }
  const itemRows = (id: string | null, depth: number): readonly ItemRow[] =>
    (itemsOf.get(id) ?? []).flatMap((item) => itemRow(item, depth) ?? [])
  const cutOf = (group: Group, depth: number): CutRow | null => {
    const cents = centsOf(group.final) - centsOf(group.raw)
    return cents === 0
      ? null
      : { kind: 'cut', id: group.groupId, depth, rule: cents < 0 ? 'cap' : 'floor', cents }
  }
  const groupRows = (group: Group, depth: number): readonly StatementRow[] => {
    const cut = cutOf(group, depth + 1)
    return [
      {
        kind: 'group',
        id: group.groupId,
        name: group.name,
        depth,
        cents: centsOf(group.final),
        capCents: group.cap === null ? null : centsOf(group.cap),
        rawCents: centsOf(group.raw),
      },
      ...itemRows(group.groupId, depth + 1),
      ...under(group.groupId).flatMap((child) => groupRows(child, depth + 1)),
      ...(cut === null ? [] : [cut]),
    ]
  }

  const roots = under(null)
  const outside = itemsOf.has(null) || strangers.size > 0
  const [only] = roots
  const paper = roots.length === 1 && only !== undefined && !itemsOf.has(null) ? only : null
  const tops = paper === null ? roots : under(paper.groupId)
  const own = [
    ...(paper === null ? [] : itemRows(paper.groupId, 0)),
    ...itemRows(null, 0),
    ...[...strangers].map(([id, title]): ItemRow => ({
      kind: 'item',
      id,
      title,
      depth: 0,
      cents: centsBy.get(id) ?? 0,
      standing: granted.has(id) ? 'granted' : 'filed',
      counted: 0,
      off: [],
      claims: claimsOf.get(id) ?? [],
    })),
  ]

  // The most a group can come to, read off how the round is set up and never
  // off how far anyone has got: a limit says it outright; with none, the
  // groups inside it and a minimum say it, provided every question it holds
  // itself can only take away. Anything else has no full marks to add.
  const mostOf = (group: Group): number | null => {
    if (group.cap !== null) return centsOf(group.cap)
    if (!(itemsOf.get(group.groupId) ?? []).every(onlyTakesAway)) return null
    let most = 0
    for (const child of under(group.groupId)) {
      const reach = mostOf(child)
      if (reach === null) return null
      most += reach
    }
    return group.floor === null ? most : Math.max(most, centsOf(group.floor))
  }
  const reaches = tops.map(mostOf)
  const summed = reaches.every((one) => one !== null)
    ? reaches.reduce<number>((sum, one) => sum + (one ?? 0), 0)
    : null
  const most =
    paper === null
      ? outside || roots.length === 0
        ? null
        : summed
      : paper.cap === null && outside
        ? null
        : mostOf(paper)
  const limited = tops.filter((group) => group.cap !== null && centsOf(group.cap) > 0)
  const adds = (id: string | null) => (itemsOf.get(id) ?? []).some((item) => !onlyTakesAway(item))
  const band =
    limited.length >= 2 &&
    limited.length <= MOST_BAND &&
    tops.every((group) => group.cap !== null) &&
    strangers.size === 0 &&
    // a question outside the groups that may add is a part the band leaves out
    !adds(paper === null ? null : paper.groupId)
      ? limited.map((group) => ({
          id: group.groupId,
          name: group.name,
          cents: centsOf(group.final),
          capCents: centsOf(group.cap),
        }))
      : null

  const sections: readonly StatementSection[] = [
    ...(own.length === 0 ? [] : [{ id: null, rows: own }]),
    ...tops.map((group) => ({ id: group.groupId, rows: groupRows(group, 0) })),
  ]
  const voided = new Set(input.items.flatMap((item) => (item.status === 'voided' ? [item.id] : [])))
  const live = (input.claims ?? []).filter((claim) => !voided.has(claim.itemId))
  return {
    totalCents: centsOf(account.total),
    // a round nothing can add to has no full marks worth printing
    fullCents: most !== null && most > 0 ? most : null,
    sections,
    limit: paper === null ? null : cutOf(paper, 0),
    band,
    folds: tops.length > MOST_OPEN,
    waiting: live.filter((claim) => claim.state === 'review' || claim.state === 'todo').length,
    drafts: live.filter((claim) => claim.state === 'draft').length,
    claims: sections.flatMap((section) =>
      section.rows.flatMap((row) => (row.kind === 'item' ? row.claims.map(({ id }) => id) : [])),
    ),
  }
}

/** a bar for what a group holds: how much of it is within the limit, and how full that is */
export interface GroupBar {
  readonly within: number
  readonly full: number
  /** the part that went past the limit, as large as it was */
  readonly beyond: number
}

/** nothing under this share of the bar could be seen at all */
const LEAST_BEYOND = 0.06

export const barOf = ({ cents, capCents, rawCents }: GroupRow): GroupBar | null => {
  if (capCents === null || capCents <= 0) return null
  if (rawCents <= capCents)
    return { within: 1, full: Math.min(1, Math.max(0, cents) / capCents), beyond: 0 }
  const beyond = Math.max(LEAST_BEYOND, (rawCents - capCents) / rawCents)
  return { within: 1 - beyond, full: 1, beyond }
}
