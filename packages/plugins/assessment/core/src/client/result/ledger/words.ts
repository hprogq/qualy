import { formatDateTime } from '@qualy/web-i18n'
import * as m from '#messages'
import type { LinePart } from '../../../entry/identity.ts'
import type { FilingShut, LedgerGroupView, LedgerItemView, LedgerLineView } from '../ledger.ts'
import { twoPlaces } from '../amounts.ts'

// How an account words itself: the tags beside a question, how a line came
// about, and the rule an amount was added up by.

export const two = twoPlaces

/** a configured amount as a rule says it: 6, not 6.0000 */
export const plain = (value: string): string =>
  value.includes('.') ? value.replace(/0+$/, '').replace(/\.$/, '') : value

/** the day something happened, on the batch's clock, the way a ledger dates a line */
export const dayOf = (
  at: string | null,
  locale: string,
  zone: string | undefined,
): string | null => {
  const moment = at === null ? Number.NaN : Date.parse(at)
  return Number.isNaN(moment)
    ? null
    : formatDateTime(new Date(moment), locale, 'short-month-day', zone)
}

/** a group's figure as its band says it: what it came to, over its limit */
export const scoreOf = (group: LedgerGroupView): string =>
  group.capCents === null ? two(group.cents) : `${two(group.cents)} / ${plain(two(group.capCents))}`

const FACT_ORDER = [
  'approved',
  'recorded',
  'notCounted',
  'reconsidering',
  'pending',
  'asked',
  'returned',
  'refused',
  'abandoned',
  'revoked',
  'excluded',
  'drafts',
] as const

/** a line that is on the account and not counted, which says so beside its name */
export const UNCOUNTED: ReadonlySet<LedgerLineView['standing']> = new Set([
  'notCounted',
  'refused',
  'abandoned',
  'revoked',
  'excluded',
])

/** the one thing about a question worth a mark beside its name */
interface Tag {
  readonly kind: 'todo' | 'drafts' | 'pending'
  readonly count: number
  readonly attention: boolean
}

/**
 * The line under a question's name: what it is made of, the words for it,
 * and - where it is one claim - what that claim says of itself, set apart
 * by the page rather than by a character in the words.
 */
interface Made {
  readonly kind: MadeKind
  readonly said: string
  readonly identity?: readonly LinePart[] | null
}

type MadeKind =
  | 'voided'
  | 'derived'
  | 'claim'
  | 'claims'
  | 'unsettled'
  | 'waits'
  | 'recorded'
  | 'unrecorded'
  | 'unopened'
  | 'ended'
  | 'shut'
  | 'none'

/** the counts a mark beside the name already says, so the line under it does not */
const TAG_SAYS: Record<Tag['kind'], readonly (typeof FACT_ORDER)[number][]> = {
  todo: ['asked', 'returned'],
  drafts: ['drafts'],
  pending: ['pending', 'reconsidering'],
}

/**
 * On an account that has stopped moving, the claims that never reached a
 * decision say where they stopped, not what they are waiting for: nothing
 * that would come of them can come any more.
 */
const STOPPED: Partial<Record<(typeof FACT_ORDER)[number], string>> = {
  pending: 'undecided',
  reconsidering: 'unconcluded',
  asked: 'unsupplied',
  returned: 'unrevised',
  drafts: 'unsent',
}

/**
 * Where a question's figure came from, in one line: which claim it was when
 * there is one, how its claims stand when there are several, and why it is
 * nothing when it is nothing. What the mark beside the name says is not said
 * again; where that leaves nothing, the line says what the figure waits for.
 * On a closed account nothing waits: the line says only what is so.
 */
export const madeOf = (
  item: LedgerItemView,
  tag: Tag | null,
  reader: 'owner' | 'staff',
  closed: boolean,
  /** why the stages keep the question shut to the reader, if they do */
  shut: FilingShut | null,
  list: (parts: readonly string[]) => string,
  dayOf: (at: string | null) => string | null,
): Made => {
  if (item.voided) return { kind: 'voided', said: m.result_made({ kind: 'voided' }) }
  if (item.derived) return { kind: 'derived', said: m.result_made({ kind: 'derived' }) }
  const { facts } = item
  const moving = facts.pending + facts.asked + facts.returned + facts.drafts + facts.reconsidering
  const only = item.lines.length === 1 ? item.lines[0] : undefined
  if (only !== undefined && moving === 0) {
    // a record says when the office made it; a filing's own date is on the
    // filing page, one press away
    const day = only.recorded ? dayOf(only.at) : null
    const said = m.result_word({ kind: only.standing })
    const word = day === null ? said : `${day} ${said}`
    return { kind: 'claim', said: word, identity: only.parts.length === 0 ? null : only.parts }
  }
  const told: readonly string[] = tag === null ? [] : TAG_SAYS[tag.kind]
  const parts = FACT_ORDER.filter((kind) => facts[kind] > 0 && !told.includes(kind)).map((kind) =>
    m.result_fact({
      kind: (closed ? STOPPED[kind] : undefined) ?? kind,
      count: facts[kind],
    }),
  )
  if (parts.length > 0) {
    return { kind: closed && moving > 0 ? 'unsettled' : 'claims', said: list(parts) }
  }
  if (tag !== null) {
    return { kind: 'waits', said: m.result_waitsFor({ kind: tag.kind, reader }) }
  }
  // the office's record is still to come only while the account is open;
  // nothing filed where the stages let nobody file is not a choice not to
  const nothing = item.recordedOnly
    ? closed
      ? 'unrecorded'
      : 'recorded'
    : shut === null
      ? 'none'
      : SHUT_MADE[shut]
  return { kind: nothing, said: m.result_made({ kind: nothing }) }
}

const SHUT_MADE = { before: 'unopened', after: 'ended', between: 'shut' } as const satisfies Record<
  FilingShut,
  MadeKind
>

export const tagOf = (item: LedgerItemView): Tag | null => {
  if (item.voided) return null
  const { facts } = item
  const todo = facts.asked + facts.returned
  if (todo > 0) return { kind: 'todo', count: todo, attention: true }
  const settled = facts.approved + facts.recorded
  if (facts.drafts > 0 && settled === 0) {
    return { kind: 'drafts', count: facts.drafts, attention: true }
  }
  const moving = facts.pending + facts.reconsidering
  if (moving > 0 && settled === 0) return { kind: 'pending', count: moving, attention: false }
  return null
}

/**
 * The question's rule, as briefly as a column can say it. A question the
 * office records says so on the line beside it, so the column stays empty
 * rather than saying it twice.
 */
export const ruleOf = (item: LedgerItemView): { kind: 'person' | 'each'; value: string } | null => {
  if (item.voided) return null
  if (item.perPerson !== null) return { kind: 'person', value: plain(item.perPerson) }
  if (item.each !== null) return { kind: 'each', value: plain(item.each) }
  return null
}
