import { useEffect, useMemo, useState } from 'react'
import {
  type Line,
  lineOf,
  peopleIn,
  placesOf,
  type Quota,
  reaching,
  type Spread,
} from '../../statistics/figures.ts'
import { quotaWord } from './reads.ts'
import type { StatisticsAt } from './use-place.ts'

/** how long the line rests before the rest of the page is asked about it */
const RESTS = 220

/**
 * How many get a place, as somebody moves the line of it. Where the line is
 * and what it comes to is read off the totals the page has, so it follows the
 * hand; the address, and whatever is asked by it, follows once it rests.
 */
export const useQuota = (spread: Spread, at: StatisticsAt) => {
  const { quota: settled, go } = at
  const [moved, setMoved] = useState<Quota | null>(null)
  const quota = moved ?? settled
  const word = moved === null ? null : quotaWord(moved)
  const settledWord = quotaWord(settled)
  useEffect(() => {
    if (moved === null) return
    if (word === settledWord) {
      setMoved(null)
      return
    }
    const timer = setTimeout(() => go({ quota: moved }), RESTS)
    return () => clearTimeout(timer)
  }, [moved, word, settledWord, go])
  const people = useMemo(() => peopleIn(spread), [spread])
  const places = placesOf(quota, people)
  const line: Line | null = useMemo(() => lineOf(spread, places), [spread, places])
  const share = people === 0 ? 0 : (places / people) * 100
  const toPlaces = (many: number) =>
    setMoved({ by: 'places', places: Math.max(1, Math.min(people, Math.round(many))) })
  const toShare = (part: number) =>
    setMoved({ by: 'share', share: Math.max(0.1, Math.min(100, Math.round(part * 10) / 10)) })
  const toWholeShare = (part: number) => toShare(Math.max(1, Math.min(99, Math.round(part))))
  return {
    quota,
    people,
    places,
    line,
    /** the places as a share of the people, in per cent */
    share,
    toPlaces,
    toShare,
    /** to whoever has this total: a whole per cent of the people, or as many as reach it */
    toTotal: (total: number) => {
      const many = reaching(spread, total)
      if (quota.by === 'places') toPlaces(many)
      else toWholeShare((many / Math.max(1, people)) * 100)
    },
    /** by so many places, or so many per cent */
    step: (by: number) =>
      quota.by === 'places' ? toPlaces(places + by) : toWholeShare(share + by),
    /** counted the other way, and as many as there were */
    toMode: (by: Quota['by']) => {
      if (by === quota.by) return
      if (by === 'places') toPlaces(places)
      else toWholeShare(share)
    },
  }
}

export type QuotaMoves = ReturnType<typeof useQuota>
