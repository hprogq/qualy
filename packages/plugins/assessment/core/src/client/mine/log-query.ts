import { usePageQueryState } from '@qualy/web-runtime'
import { localToInstant } from '@qualy/ui/instant'
import { dayKeyOf } from '@qualy/ui/instant'
import * as m from '#messages'

// What the record of claims is narrowed to: the kind of thing that was done,
// one question, and how long ago.

export const KINDS = ['all', 'result', 'asked', 'own'] as const
type LogKind = (typeof KINDS)[number]
export const KIND_WORD: Readonly<Record<LogKind, () => string>> = {
  all: m.mine_logAll,
  result: m.mine_logResults,
  asked: m.mine_logAsked,
  own: m.mine_logOwn,
}

/** how long ago, in days on the round's own calendar */
export const WITHIN = ['all', '0', '6', '29'] as const
type Within = (typeof WITHIN)[number]
export const WITHIN_WORD: Readonly<Record<Within, () => string>> = {
  all: m.mine_logEver,
  '0': m.overview_today,
  '6': m.mine_logWeek,
  '29': m.mine_logMonth,
}

export const oneOf = <T extends string>(among: readonly T[], value: string, otherwise: T): T =>
  among.includes(value as T) ? (value as T) : otherwise

/** the filters of the record, kept in the address */
export const useLogQuery = () => {
  const [kind, setKind] = usePageQueryState('kind')
  const [item, setItem] = usePageQueryState('item')
  const [within, setWithin] = usePageQueryState('within')
  return {
    kind: oneOf(KINDS, kind, 'all'),
    item,
    within: oneOf(WITHIN, within, 'all'),
    setKind: (next: LogKind) => setKind(next === 'all' ? '' : next),
    setItem: (next: string) => setItem(next),
    setWithin: (next: Within) => setWithin(next === 'all' ? '' : next),
  }
}
export type LogQuery = ReturnType<typeof useLogQuery>

/** the first moment of the day so many days back, on the round's calendar */
export const since = (
  within: Within,
  now: number,
  zone: string | undefined,
): string | undefined => {
  if (within === 'all') return undefined
  const today = new Date(`${dayKeyOf(now, zone)}T00:00:00Z`)
  today.setUTCDate(today.getUTCDate() - Number(within))
  return localToInstant(`${today.toISOString().slice(0, 10)} 00:00:00`, zone) ?? undefined
}
