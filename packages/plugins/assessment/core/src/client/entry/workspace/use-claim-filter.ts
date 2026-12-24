import { useMemo, useState } from 'react'
import type { EntryDto, ItemDto } from '../model.ts'
import { type ChipKey, chipsFor, type Viewer } from './model.ts'

/** the filters of claims that ended without counting, which "all" leaves out */
const ENDED: ReadonlySet<ChipKey> = new Set<ChipKey>(['abandoned', 'voided', 'revoked'])

/** which of a question's claims are listed, and the filters that offer it */
export const useClaimFilter = ({
  viewer,
  item,
  entries,
  unread,
}: {
  viewer: Viewer
  item: ItemDto
  entries: readonly EntryDto[]
  /** the owner's claims holding news they have not read */
  unread: ReadonlySet<string> | undefined
}) => {
  const chips = useMemo(() => chipsFor(viewer, item), [viewer, item])
  const counts = new Map(
    chips.map((one) => [one.key, entries.filter((entry) => one.test(entry)).length] as const),
  )
  const live = counts.get('all') ?? 0
  // Where nothing live is left under a question, what it holds is the
  // claims that ended - one that went with the question, one given up, a
  // record taken back - and the list opens on them rather than on an empty
  // "all" with its one claim behind a filter: the one holding news first.
  const ended = chips.filter((one) => ENDED.has(one.key) && (counts.get(one.key) ?? 0) > 0)
  const landing =
    live > 0
      ? 'all'
      : (ended.find((one) =>
          entries.some((entry) => unread?.has(entry.id) === true && one.test(entry)),
        )?.key ??
        ended[0]?.key ??
        'all')
  // Where the list opened is held for as long as nothing live comes under
  // the question: reading the news that chose it must not move the list
  // under the drawer the reader opened it in, but a claim that starts - the
  // reader's own new draft, a record the office adds - takes the list back
  // to "all", where it is.
  const [landed] = useState<ChipKey>(landing)
  // The filter the reader picked, and the claims there were when they
  // picked it. It holds until nothing is left under it, or until a claim
  // new since then would be kept out of sight by it: a claim just filed is
  // never hidden behind a filter chosen before it existed.
  const [chosen, setChosen] = useState<{
    readonly key: ChipKey
    readonly among: ReadonlySet<string>
  } | null>(null)
  const testOf = (key: ChipKey) => chips.find((one) => one.key === key)?.test ?? (() => true)
  const nonEmpty = (key: ChipKey) => (counts.get(key) ?? 0) > 0
  const kept =
    chosen !== null &&
    nonEmpty(chosen.key) &&
    !entries.some((entry) => !chosen.among.has(entry.id) && !testOf(chosen.key)(entry))
  const active: ChipKey = kept ? chosen.key : live > 0 ? 'all' : nonEmpty(landed) ? landed : landing
  const test = testOf(active)
  // "all" counts the live claims: with none left it is not offered, and the
  // filters of how the rest ended are all there is
  const offered = chips
    .filter((one) =>
      one.key === 'all' ? live > 0 || ended.length === 0 : (counts.get(one.key) ?? 0) > 0,
    )
    .map((one) => ({
      ...one,
      count: counts.get(one.key) ?? 0,
      // a filter holding news the list in view leaves out says so, so the
      // news under a filter the reader is not in is never out of sight
      news:
        one.key !== active &&
        unread !== undefined &&
        entries.some((entry) => unread.has(entry.id) && one.test(entry) && !test(entry)),
    }))
  return {
    /** how many claims still count for something */
    live,
    offered,
    active,
    /** whether a claim is in the list in view */
    test,
    choose: (key: ChipKey) => setChosen({ key, among: new Set(entries.map((entry) => entry.id)) }),
    clear: () => setChosen(null),
  }
}

export type ClaimFilter = ReturnType<typeof useClaimFilter>
