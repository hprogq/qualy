import { use, useState } from 'react'

import { Fresh, useArrives } from '../components/outline/standing.ts'
import { useEnters } from './use-enters.ts'

/**
 * Whether something is added to a page that was there already: the lines a
 * press unfolds, a bar that says something is not saved, what is opened in the
 * place of something else. What a page comes with is part of the page, however
 * it was gone to, and what takes the place of an outline has its own way in
 * (use-arrival.ts).
 */
export function useJoins(): boolean {
  const enters = useEnters()
  const arrives = useArrives()
  const fresh = use(Fresh)
  const [joins] = useState(() => enters && !arrives && !fresh.current)
  return joins
}
