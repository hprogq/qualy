import { useRef } from 'react'
import type { Tried } from '../language/use-outcomes.ts'
import { settled } from '../language/use-outcomes.ts'

const RANK: Readonly<Partial<Record<Tried['verdict'], number>>> = {
  failed: 0,
  fix: 1,
  unexpected: 1,
}

const rankOf = (tried: Tried | undefined): number => RANK[tried?.verdict ?? 'passed'] ?? 2

/**
 * The examples as they are listed: those that fail first, and then those
 * nobody finished. The order only follows what became of them while nobody is
 * at the table and everything has been worked out: a row must not run from
 * under the hand that writes in it.
 */
export const useRowOrder = (
  keys: readonly string[],
  tried: ReadonlyMap<string, Tried>,
  held: boolean,
): readonly string[] => {
  const last = useRef<readonly string[]>([])
  const kept = last.current.filter((key) => keys.includes(key))
  const still = held || !settled(tried)
  const order = still
    ? placed(kept, keys)
    : keys
        .map((key, at) => ({ key, at, rank: rankOf(tried.get(key)) }))
        .toSorted((one, other) => one.rank - other.rank || one.at - other.at)
        .map(({ key }) => key)
  last.current = order
  return order
}

/** what is new goes in after the one it follows in the set, and last where that is not listed */
const placed = (listed: readonly string[], keys: readonly string[]): readonly string[] => {
  const order = [...listed]
  keys.forEach((key, at) => {
    if (order.includes(key)) return
    const before = at === 0 ? -1 : order.indexOf(keys[at - 1]!)
    // the last of the set stays last, whatever was brought before it
    order.splice(at === keys.length - 1 || before < 0 ? order.length : before + 1, 0, key)
  })
  return order
}
