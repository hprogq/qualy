import { FIXED_REF } from '../../../scoring/configuration.ts'
import { LOOKUP_REF } from '../../../scoring/score-table.ts'
import { type Worth, worthOf } from '../../../scoring/worth.ts'
import { type ItemDto, opensTo, trimAmount } from '../../entry/model.ts'
import { readPolicy } from '../../../review/policy.ts'
import { itemCeiling } from '../structure.ts'
import { amountOf } from '../../entry/model.ts'
import type { StandingDto } from './dto.ts'
import * as m from '#messages'

// A question told in a few words, for a line of a list and the head of its own
// page: how a claim to it is worth something, how many somebody may make, who
// files them and how they are reviewed. Each of them says what is set and
// nothing that would have to be guessed.

export type Listed = (names: readonly string[]) => string

export const isAutomatic = (item: ItemDto): boolean => item.itemType === 'constant'

const scoringOf = (item: ItemDto) =>
  item.currentRevision?.scoringConfig as
    | {
        readonly calculator?: { readonly ref?: string; readonly config?: unknown }
        readonly aggregator?: { readonly ref?: string; readonly config?: { readonly n?: number } }
      }
    | null
    | undefined

/** the arithmetic it is scored by, as its own plugin has to be asked about it */
export const calculatorOf = (item: ItemDto): { ref: string; config: unknown } | null => {
  const { ref, config } = scoringOf(item)?.calculator ?? {}
  return ref === undefined ? null : { ref, config }
}

export type Method = 'fixed' | 'table' | 'other'
export const methodOf = (item: ItemDto): Method => {
  const ref = calculatorOf(item)?.ref
  return ref === undefined || ref === FIXED_REF ? 'fixed' : ref === LOOKUP_REF ? 'table' : 'other'
}

/** one amount, or from the least to the most */
export const worthWords = ({ least, most }: Worth): string =>
  least === most
    ? m.paper_points({ amount: trimAmount(most) })
    : m.paper_pointsBetween({ least: trimAmount(least), most: trimAmount(most) })

/** what a claim comes to, where that can be read off the way it is scored */
export const eachWords = (item: ItemDto): string | null => {
  const worth = worthOf(calculatorOf(item))
  if (worth === null) return null
  if (methodOf(item) !== 'fixed') return worthWords(worth)
  const amount = trimAmount(worth.most)
  return isAutomatic(item) ? m.paper_eachPerson({ amount }) : m.paper_eachClaim({ amount })
}

/** the most it can give anybody, where that can be told */
export const ceilingWords = (item: ItemDto): string | null => {
  const most = itemCeiling(item)
  return most === null ? null : amountOf(most)
}

/** how many claims somebody may make; nothing for one nobody files */
export const mostWords = (item: ItemDto): string =>
  isAutomatic(item) ? '' : item.maxEntries === null ? m.paper_noLimit() : String(item.maxEntries)

export const countWords = (item: ItemDto): string =>
  item.maxEntries === null ? m.paper_countAny() : m.paper_countMost({ count: item.maxEntries })

/** how several claims add up, where there may be several */
export const foldWords = (item: ItemDto): string | null => {
  if (isAutomatic(item) || item.maxEntries === 1) return null
  const { ref, config } = scoringOf(item)?.aggregator ?? {}
  if (ref === 'max@1') return m.items_foldingMax()
  if (ref === 'top-n-sum@1') return m.paper_foldTop({ count: config?.n ?? 1 })
  return m.items_foldingSum()
}

type By = 'rule' | 'both' | 'office' | 'own'
const byOf = (item: ItemDto): By =>
  isAutomatic(item)
    ? 'rule'
    : !opensTo(item, 'administrative')
      ? 'own'
      : opensTo(item, 'participant')
        ? 'both'
        : 'office'
const BY: Readonly<Record<By, () => string>> = {
  rule: m.items_modeAutomatic,
  both: m.items_entrySourceBoth,
  office: m.items_entrySourceAdministrative,
  own: m.items_entrySourceStudent,
}
const BY_SHORT: Readonly<Record<By, () => string>> = {
  rule: m.paper_byRule,
  both: m.paper_byBoth,
  office: m.paper_byOffice,
  own: m.paper_byOwn,
}

/** who files it */
export const byWords = (item: ItemDto): string => BY[byOf(item)]()
/** and in a column that says already that it is about this */
export const byShort = (item: ItemDto): string => BY_SHORT[byOf(item)]()

/** whether a claim takes effect by itself */
export const isDirect = (item: ItemDto): boolean =>
  (item.currentRevision?.reviewPolicy as { readonly mode?: string } | null | undefined)?.mode ===
  'none'

/** how a claim is reviewed: by how many steps, and by how many once more */
export const stepsWords = (item: ItemDto): string => {
  if (isAutomatic(item)) return m.paper_noReview()
  if (isDirect(item)) return m.items_modeDirect()
  const { normal, escalation } = readPolicy(item.currentRevision?.reviewPolicy)
  const first = opensTo(item, 'participant')
    ? m.paper_steps({ count: normal.length })
    : m.paper_direct()
  return escalation.length === 0 ? first : m.paper_stepsAgain({ first, count: escalation.length })
}

/** what became of what it goes by since it was set up */
export const newsWords = (news: StandingDto['news'], listed: Listed): readonly string[] => {
  const named = (how: 'newer' | 'withdrawn') =>
    listed([...new Set(news.filter((one) => one.how === how).map(({ name }) => name))])
  const [newer, withdrawn] = [named('newer'), named('withdrawn')]
  return [
    ...(withdrawn === '' ? [] : [m.paper_newsWithdrawn({ names: withdrawn })]),
    ...(newer === '' ? [] : [m.paper_newsNewer({ names: newer })]),
  ]
}

export const nameOf = (title: string): string => (title.trim() === '' ? m.items_untitled() : title)
export const groupNameOf = (name: string): string =>
  name.trim() === '' ? m.items_groupUnnamed() : name
