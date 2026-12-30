import type { StyleXStyles } from '@stylexjs/stylex'
import { entrance } from '../lib/entrance.ts'
import { useArrival } from './use-arrival.ts'
import { useEnters } from './use-enters.ts'

/**
 * How the parts of a page come that is gone to: one after another, each at its
 * turn. Where an outline stood for them they take its place together, and on the
 * first screen of a document they are simply there.
 */
export function useComing(): (turn: number, after?: string) => StyleXStyles {
  const enters = useEnters()
  const arrival = useArrival()
  return (turn, after = '0ms') => arrival || (enters && entrance.rises(turn, after))
}
