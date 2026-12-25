import {
  type Account,
  type Evaluation,
  evaluationsOf,
  ledgerInputOf,
  type ScoredItem,
} from '../scoring/accounts.ts'
import { formatAmount, scaledAmount } from '../scoring/builtins.ts'
import {
  type Breakdown,
  type BreakdownLine,
  calcParticipant,
  type ScoringCatalogs,
} from '../scoring/calc.ts'
import type { ScoringPlan } from '../scoring/plan.ts'
import type { GroupState, ItemState } from './db.ts'
import type { MoveKind } from './move-kinds.ts'

// How one person's total came about: each operation on the round that moved
// it, or that settled a claim of theirs, and what it did.
//
// Told from the notes the round keeps of itself (db/baseline/0001), by going
// through them once: after every operation that could matter to this person
// their account is added up as it is today, by the rules in force then. So
// the last total is the one their page shows, and every step before it is one
// that was really shown at the time.

/** a claim as the notes have it */
export interface ClaimState {
  readonly item: string
  readonly participant: string
  readonly source: string
  readonly status: string
  readonly revision: string | null
  readonly submitted: string | null
  readonly recognition: string | null
}

/** one note of a part of the round that matters here; no state where the part is gone */
export type Note = {
  readonly position: string
  readonly at: number
  /** the instant to the microsecond: what one operation noted carries one and the same */
  readonly moment: string
  readonly subjectId: string
} & (
  | { readonly kind: 'group'; readonly state: GroupState | null }
  | { readonly kind: 'item'; readonly state: ItemState | null }
  | { readonly kind: 'entry'; readonly state: ClaimState | null }
  | { readonly kind: 'participant'; readonly state: { readonly status: string } | null }
)

/** what the notes name and do not say: the rules and the determinations themselves */
export interface Facts {
  readonly plans: ReadonlyMap<string, ScoringPlan>
  readonly determinations: ReadonlyMap<
    string,
    { readonly values: Record<string, unknown>; readonly source: string }
  >
  /** the types of question that grant everybody an amount */
  readonly granting: ReadonlySet<string>
}

export interface Move {
  readonly position: string
  readonly at: number
  readonly kind: MoveKind
  /** the claims, the questions or the groups it was about, as the kind says */
  readonly about: readonly string[]
  /** what it added to the total, or took from it */
  readonly by: string
  readonly total: string
  /** why it is not what the claims are worth: a limit, or a rule that counts only some of them */
  readonly held: 'limit' | 'not-counted' | null
}

/** everything of the round this person's total depends on, as it stood */
interface Standing {
  readonly groups: ReadonlyMap<string, GroupState>
  readonly items: ReadonlyMap<string, ItemState>
  readonly claims: ReadonlyMap<string, ClaimState>
  readonly here: boolean
}

interface Changed<State> {
  readonly id: string
  readonly was: State | undefined
  readonly is: State | undefined
}

/** one operation: everything it changed carries the same time */
interface Step {
  readonly position: string
  readonly at: number
  readonly standing: Standing
  readonly groups: readonly Changed<GroupState>[]
  readonly items: readonly Changed<ItemState>[]
  readonly claims: readonly Changed<ClaimState>[]
  readonly entered: boolean
}

const NOWHERE: Standing = { groups: new Map(), items: new Map(), claims: new Map(), here: false }

const APPROVED = 'approved'

/** the operations told by the notes, each with the round as it left it */
export const stepsOf = (notes: readonly Note[]): readonly Step[] => {
  const steps: Step[] = []
  let standing = NOWHERE
  for (let from = 0; from < notes.length;) {
    const { at, moment } = notes[from]!
    let to = from
    while (to < notes.length && notes[to]!.moment === moment) to += 1
    const groups = new Map(standing.groups)
    const items = new Map(standing.items)
    const claims = new Map(standing.claims)
    let here = standing.here
    const put = <State>(into: Map<string, State>, id: string, state: State | null) =>
      state === null ? into.delete(id) : into.set(id, state)
    for (const note of notes.slice(from, to)) {
      if (note.kind === 'group') put(groups, note.subjectId, note.state)
      else if (note.kind === 'item') put(items, note.subjectId, note.state)
      else if (note.kind === 'entry') put(claims, note.subjectId, note.state)
      // taken off the roster later, somebody still reads the account they had
      else here ||= note.state?.status === 'active'
    }
    const next: Standing = { groups, items, claims, here }
    const changed = <State>(
      was: ReadonlyMap<string, State>,
      is: ReadonlyMap<string, State>,
    ): readonly Changed<State>[] =>
      [...new Set([...was.keys(), ...is.keys()])].flatMap((id) =>
        was.get(id) === is.get(id) ? [] : [{ id, was: was.get(id), is: is.get(id) }],
      )
    steps.push({
      position: notes[to - 1]!.position,
      at,
      standing: next,
      groups: changed(standing.groups, groups),
      items: changed(standing.items, items),
      claims: changed(standing.claims, claims),
      entered: here && !standing.here,
    })
    standing = next
    from = to
  }
  return steps
}

/** a claim that counted before the operation, or does after it, and not in the same way */
const settledClaims = (step: Step) =>
  step.claims.filter(
    ({ was, is }) =>
      (was?.status === APPROVED) !== (is?.status === APPROVED) ||
      (is?.status === APPROVED && was?.recognition !== is.recognition),
  )

/** the questions whose standing, rule or place it changed, of those this person is scored by */
const movedItems = (step: Step, facts: Facts) => {
  const held = new Set(
    [...step.standing.claims.values()].flatMap((claim) =>
      claim.status === APPROVED ? [claim.item] : [],
    ),
  )
  return step.items.filter(({ id, was, is }) => {
    const type = (is ?? was)!.type
    if (!held.has(id) && !facts.granting.has(type)) return false
    const scored = (state: ItemState | undefined) => state?.status === 'active'
    return (
      scored(was) !== scored(is) ||
      (scored(is) &&
        (was?.group !== is?.group || planOf(was, facts)?.planHash !== planOf(is, facts)?.planHash))
    )
  })
}

const planOf = (item: ItemState | undefined, facts: Facts): ScoringPlan | undefined =>
  item?.revision == null ? undefined : facts.plans.get(item.revision)

const movedGroups = (step: Step) =>
  step.groups.filter(
    ({ was, is }) => was?.cap !== is?.cap || was?.floor !== is?.floor || was?.parent !== is?.parent,
  )

/** whether the operation could have moved this person's total, or settled anything of theirs */
export const matters = (step: Step, facts: Facts): boolean =>
  step.standing.here &&
  (step.entered ||
    settledClaims(step).length > 0 ||
    movedItems(step, facts).length > 0 ||
    movedGroups(step).length > 0)

/** the account as it stood, of everything in it that counts */
export const accountAt = ({ groups, items, claims }: Step['standing'], facts: Facts): Account => {
  const counting = [...claims].filter(([, claim]) => claim.status === APPROVED)
  const held = new Set(counting.map(([, claim]) => claim.item))
  return {
    groups: [...groups].map(([id, group]) => ({
      id,
      parentGroupId: group.parent,
      name: group.name,
      cap: group.cap,
      floor: group.floor,
      sortOrder: group.order,
    })),
    items: new Map(
      [...items].flatMap(([id, item]): readonly (readonly [string, ScoredItem])[] => {
        const plan = planOf(item, facts)
        const derived = facts.granting.has(item.type)
        if (plan === undefined || (!derived && !held.has(id))) return []
        return [
          [
            id,
            {
              id,
              title: item.title,
              scoreGroupId: item.group,
              sortOrder: item.order,
              status: item.status,
              createdAt: 0,
              plan,
              derived,
            },
          ],
        ]
      }),
    ),
    entries: counting.map(([id, claim]) => ({
      id,
      participantId: claim.participant,
      itemId: claim.item,
      status: claim.status,
      revisionId: claim.revision,
      recognitionId: claim.recognition,
      recognition: facts.determinations.get(claim.recognition ?? '')?.values ?? {},
      wasSubmitted: claim.submitted !== null,
      voidedWithItem: false,
      source: claim.source,
      createdAt: 0,
    })),
  }
}

/**
 * What the arithmetic of an account is known by across versions of its
 * questions: by the rule it was done with, not only by the question.
 */
const pricedBy = (evaluation: Evaluation, key: string): string =>
  `${evaluation.item.plan.planHash}/${key}`

/** every piece of arithmetic these accounts wait for, each once */
export const pricesOf = (accounts: readonly Account[]): ReadonlyMap<string, Evaluation> =>
  new Map(
    accounts.flatMap((account) =>
      [...evaluationsOf(account)].map(([key, one]) => [pricedBy(one, key), one] as const),
    ),
  )

/** an account added up; null where one of its amounts never came to anything */
export const addedUp = (
  account: Account,
  prices: ReadonlyMap<string, bigint | 'unavailable'>,
  catalogs: ScoringCatalogs,
): Breakdown | null => {
  const amounts = new Map<string, bigint>()
  for (const [key, one] of evaluationsOf(account)) {
    const amount = prices.get(pricedBy(one, key))
    if (typeof amount !== 'bigint') return null
    amounts.set(key, amount)
  }
  return calcParticipant(catalogs, ledgerInputOf(account, amounts))
}

const claimKind = ({ was, is }: Changed<ClaimState>, facts: Facts): MoveKind => {
  if (is?.status === APPROVED) {
    if (was?.status === APPROVED) return 'redetermined'
    const { source } = facts.determinations.get(is.recognition ?? '') ?? { source: 'review' }
    if (source === 'record' || source === 'import') return 'recorded'
    if (source === 'system') return 'counted'
    return source === 'redetermination' ? 'redetermined' : 'approved'
  }
  if (is?.status === 'needs_revision') return 'returned'
  const office = was?.source === 'record' || was?.source === 'import'
  return is?.status === 'voided' && !office ? 'given-up' : 'revoked'
}

const itemKind = ({ was, is }: Changed<ItemState>): MoveKind => {
  if (is?.status !== 'active') return 'item-stopped'
  if (was?.status === 'voided') return 'item-restored'
  if (was?.status !== 'active') return 'item-granted'
  return was.group !== is.group && was.revision === is.revision ? 'item-moved' : 'item-rescored'
}

/** what an operation was about, in one word: the paper before the claims it carried along */
const causeOf = (step: Step, facts: Facts): { kind: MoveKind; about: readonly string[] } | null => {
  const items = movedItems(step, facts)
  const [item] = items
  if (item !== undefined) return { kind: itemKind(item), about: items.map(({ id }) => id) }
  const claims = settledClaims(step)
  const [claim] = claims
  if (claim !== undefined)
    return { kind: claimKind(claim, facts), about: claims.map(({ id }) => id) }
  const groups = movedGroups(step)
  const [group] = groups
  if (group === undefined) return null
  const limited = group.was?.cap !== group.is?.cap || group.was?.floor !== group.is?.floor
  return { kind: limited ? 'group-limited' : 'group-moved', about: groups.map(({ id }) => id) }
}

/** the kinds that are about claims, and told even where they left the total as it was */
const ABOUT_CLAIMS: ReadonlySet<MoveKind> = new Set([
  'approved',
  'recorded',
  'counted',
  'redetermined',
  'revoked',
  'given-up',
  'returned',
])

/**
 * Why the total moved by something else than these claims are worth. Either a
 * rule counts only some of the claims on their question, and others give way
 * for them or they for others, or a group they add up into is at a limit.
 */
const heldBack = (
  about: readonly string[],
  by: bigint,
  before: Breakdown | null,
  after: Breakdown,
): Move['held'] => {
  const worth = (account: Breakdown | null, counts: (line: BreakdownLine) => boolean) =>
    (account?.lines ?? []).reduce(
      (sum, line) => (counts(line) ? sum + scaledAmount(line.value) : sum),
      0n,
    )
  const own = (line: BreakdownLine) => about.includes(line.provenance?.entryId ?? '')
  const items = new Set(
    [...(before?.lines ?? []), ...after.lines].flatMap((line) =>
      own(line) && line.itemId !== undefined ? [line.itemId] : [],
    ),
  )
  const beside = (line: BreakdownLine) =>
    line.provenance?.entryId !== undefined && items.has(line.itemId ?? '')
  const mine = worth(after, own) - worth(before, own)
  const all = worth(after, beside) - worth(before, beside)
  if (after.lines.filter(own).some((line) => line.kind === 'entry-not-counted'))
    return 'not-counted'
  if (by !== all) return 'limit'
  return all === mine ? null : 'not-counted'
}

export interface Told {
  readonly moves: readonly Move[]
  /** the total when it began, and after each operation that changed it */
  readonly points: readonly {
    readonly position: string
    readonly at: number
    readonly total: string
  }[]
}

/** the round's own beginning, before the first of its notes */
const BEGINNING = '0'

/**
 * The moves of a total, the earliest first. `opening` is the account they had
 * when the round began, null for somebody who was not in it then.
 */
export const movesOf = (
  opening: { readonly at: number; readonly account: Breakdown } | null,
  steps: readonly { readonly step: Step; readonly account: Breakdown | null }[],
  facts: Facts,
): Told => {
  const moves: Move[] = []
  const points: { position: string; at: number; total: string }[] = []
  let before: Breakdown | null = null
  if (opening !== null) {
    before = opening.account
    const { total } = before
    points.push({ position: BEGINNING, at: opening.at, total })
    if (scaledAmount(total) !== 0n)
      moves.push({
        position: BEGINNING,
        at: opening.at,
        kind: 'begun',
        about: [],
        by: total,
        total,
        held: null,
      })
  }
  for (const { step, account } of steps) {
    // an account that could not be added up then is not known now either:
    // the next that could says what both of them did
    if (account === null) continue
    const by = scaledAmount(account.total) - scaledAmount(before?.total ?? '0')
    // somebody added later begins with what everybody is granted
    const cause = before === null ? { kind: 'joined' as const, about: [] } : causeOf(step, facts)
    if (cause !== null && (by !== 0n || ABOUT_CLAIMS.has(cause.kind)))
      moves.push({
        position: step.position,
        at: step.at,
        ...cause,
        by: formatAmount(by),
        total: account.total,
        held: ABOUT_CLAIMS.has(cause.kind) ? heldBack(cause.about, by, before, account) : null,
      })
    if (by !== 0n || before === null)
      points.push({ position: step.position, at: step.at, total: account.total })
    before = account
  }
  return { moves, points }
}
