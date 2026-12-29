import type { Doubt } from '../../api.ts'
import type { Row } from './state.ts'

// Where a place that was read in two ways stands among the words of a clause.

export interface DoubtAt {
  readonly doubt: Doubt
  readonly uid: string
  /** among its own words, or in what it is called */
  readonly on: 'body' | 'topic'
  /** the letters it is; the same twice where nothing stands there */
  readonly from: number
  readonly to: number
}

/** what a place reads as it stands in the text by now */
export const readsNow = ({ settled, readings }: Doubt): string => settled ?? readings[0] ?? ''

type Span = { readonly from: number; readonly to: number }

/**
 * The letters of a place: in its own line where that stands in the words as
 * it was read, or else by what stands around it. Null where it is not to be
 * found any more.
 */
export const spanOf = (words: string, doubt: Doubt, line?: string): Span | null => {
  const reads = readsNow(doubt)
  const within = line === undefined || line === '' ? -1 : words.indexOf(line)
  if (within !== -1 && words.indexOf(line!, within + 1) === -1) {
    const place = line!.lastIndexOf(doubt.before + reads + doubt.after)
    if (place !== -1) {
      const from = within + place + doubt.before.length
      return { from, to: from + reads.length }
    }
  }
  for (const around of [8, 4, 2, 0]) {
    const before = doubt.before.slice(Math.max(0, doubt.before.length - around))
    const whole = before + reads + doubt.after.slice(0, around)
    if (whole.trim() === '' || (around === 0 && reads === '')) continue
    const at = words.indexOf(whole)
    if (at === -1 || words.indexOf(whole, at + 1) !== -1) continue
    return { from: at + before.length, to: at + before.length + reads.length }
  }
  return null
}

/** the places that are asked about, each with the clause it stands in */
export const doubtsAt = (
  rows: readonly Row[],
  doubts: readonly Doubt[],
  /** what a line of the file says, as far as that is known */
  said: (line: string) => string | undefined = () => undefined,
): ReadonlyMap<string, readonly DoubtAt[]> => {
  const found = new Map<string, DoubtAt[]>()
  for (const doubt of doubts) {
    const row = rows.find(({ lines }) => lines.includes(doubt.line))
    if (row === undefined) continue
    const line = said(doubt.line)
    const body = spanOf(row.body, doubt, line)
    const topic = body === null ? spanOf(row.topic, doubt, line) : null
    const own: DoubtAt = {
      doubt,
      uid: row.uid,
      on: topic === null && (body !== null || row.body !== '') ? 'body' : 'topic',
      ...(body ?? topic ?? { from: 0, to: 0 }),
    }
    found.set(row.uid, [...(found.get(row.uid) ?? []), own])
  }
  return found
}
