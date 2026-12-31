import { useLocation } from 'react-router'
import type { CameFrom } from './reads.ts'

/** what the claims are told where they are opened from another page, so that they can lead back to it as it was left */
export const useLead = (from: CameFrom): Readonly<Record<string, string>> => {
  const { search } = useLocation()
  const left = search.replace(/^\?/, '')
  return { from, ...(left === '' ? {} : { back: left }) }
}
