import { isTop, ownWords } from '../../charters/tree.ts'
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

/** what an article is about: as the file says it, as somebody or a model does, or by how it begins */
export const aboutOf = (row: Row): string =>
  (row.topic || ownWords(row).split('\n')[0] || '').replace(/[：:]\s*$/u, '')
