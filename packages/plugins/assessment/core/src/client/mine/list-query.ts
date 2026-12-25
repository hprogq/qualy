import { useState } from 'react'
import { usePageQueryState, usePageQueryUpdate } from '@qualy/web-runtime'
import { type Claim, LISTED, type ListedState } from '../claims/model.ts'
import type { OwnClaims } from '../claims/own/use-own-claims.ts'
import type { ItemDto } from '../entry/model.ts'

// What the list of claims is narrowed to, and the few things its page works
// out from the claims themselves.

/** the filters of the list, kept in the address */
export const useListQuery = () => {
  const [state, setState] = usePageQueryState('state')
  const [fresh, setFresh] = usePageQueryState('fresh')
  const update = usePageQueryUpdate()
  const [find, setFind] = useState('')
  const only = (LISTED as readonly string[]).includes(state) ? (state as ListedState) : null
  return {
    find,
    only,
    fresh: fresh === '1',
    setFind,
    // the two are ways of narrowing the same list, and one at a time says enough
    setOnly: (next: ListedState | null) => update({ state: next ?? '', fresh: '' }),
    setFresh: (next: boolean) => update({ fresh: next ? '1' : '', state: '' }),
    clear: () => {
      setFind('')
      setState('')
      setFresh('')
    },
  }
}
export type MineQuery = ReturnType<typeof useListQuery>

export const NONE: ReadonlySet<string> = new Set()

/**
 * What has been new since `on`, the claims read meanwhile included: opening
 * one reads it, and it stays where it was all the same, or the list would
 * change under whoever is going through it.
 */
export const useNewSince = (on: boolean, claims: readonly Claim[]): ReadonlySet<string> | null => {
  const [kept, setKept] = useState<ReadonlySet<string> | null>(null)
  if (!on) {
    if (kept !== null) setKept(null)
    return null
  }
  const more = claims.filter((claim) => claim.fresh && kept?.has(claim.id) !== true)
  if (kept !== null && more.length === 0) return kept
  const next = new Set([...(kept ?? []), ...more.map((claim) => claim.id)])
  setKept(next)
  return next
}

/** the claims of each state there is any of */
export const countedOf = (claims: readonly Claim[]) =>
  LISTED.flatMap((state) => {
    const held = claims.filter((claim) => claim.state === state)
    return held.length === 0 ? [] : [{ state, claims: held }]
  })

/** the group a question's claims count in */
export const groupOf = (own: OwnClaims, item: ItemDto): string | null =>
  own.groups.find((group) => group.id === item.scoreGroupId)?.name ?? null
