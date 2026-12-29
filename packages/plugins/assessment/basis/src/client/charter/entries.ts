import { isTop } from '../../charters/tree.ts'
import type { Row } from './text/state.ts'

// What a charter is looked through by: its headings and its articles.

export interface Entry {
  readonly row: Row
  readonly heading: boolean
}

/**
 * The headings and the articles, as they are looked for. A paragraph nobody
 * numbered is none of them, unless there are no others.
 */
export const entriesOf = (rows: readonly Row[]): readonly Entry[] => {
  const tops = rows.flatMap((row, n) => (isTop(rows, n) ? [row.uid] : []))
  const numbered = rows.some(({ uid, label }) => label !== '' && tops.includes(uid))
  const known = new Set(tops)
  return rows.flatMap((row): readonly Entry[] => {
    if (row.kind === 'section') return [{ row, heading: true }]
    if (!known.has(row.uid)) return []
    const named = row.topic !== '' && (!row.topicDrafted || !numbered)
    return row.label !== '' || named ? [{ row, heading: false }] : []
  })
}

/** how many clauses an institution would count: its articles, or its paragraphs where nobody numbered any */
export const countOf = (rows: readonly Row[]): number => {
  const tops = rows.filter((_, n) => isTop(rows, n))
  const numbered = tops.filter(({ label }) => label !== '')
  return numbered.length > 0 ? numbered.length : tops.length
}
