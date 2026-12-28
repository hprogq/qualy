import type { ClauseRow } from '../charters/db.ts'

// What a clause is found by.
//
// An article is found whole where it is short. A long one, and one that is a
// list of things that have nothing to do with each other, is found by each
// of its parts, and every part says again what it is a part of: "aged over
// sixty" alone is about nobody.

export interface Passage {
  readonly clauseId: string
  readonly words: string
}

/** a clause with no more than this is found as it is */
const WHOLE_MOST = 320
/** what a part says of what it is a part of */
const HEAD_MOST = 80
/** a row of a table is said with its head beside it */
const isRow = (line: string) => line.startsWith('|')
const isRule = (line: string) => /^\|(?:\s*:?-{2,}:?\s*\|)+$/u.test(line)

export const cellsOf = (line: string): readonly string[] =>
  line
    .replace(/^\||\|$/gu, '')
    .split(/(?<!\\)\|/u)
    .map((cell) => cell.replaceAll('\\|', '|').replaceAll('<br>', ' ').trim())

/** the paragraphs and rows of a clause, each saying something by itself */
export const partsOf = (body: string): readonly string[] => {
  const lines = body.split('\n').filter((line) => line.trim() !== '')
  const parts: string[] = []
  let head: readonly string[] | null = null
  for (const [at, line] of lines.entries()) {
    if (!isRow(line)) {
      head = null
      parts.push(line)
      continue
    }
    if (isRule(line)) continue
    const cells = cellsOf(line)
    if (isRule(lines[at + 1] ?? '')) {
      head = cells
      continue
    }
    parts.push(
      cells
        .map((cell, n) => (head?.[n] && cell !== '' ? `${head[n]!}：${cell}` : cell))
        .filter((cell) => cell !== '')
        .join('；'),
    )
  }
  return parts
}

/** the clauses of an edition as what they are found by, in their order */
export const passagesOf = (title: string, clauses: readonly ClauseRow[]): readonly Passage[] => {
  const passages: Passage[] = []
  const above: string[] = []
  for (const { id, kind, depth, label, topic, body } of clauses) {
    above.length = Math.min(above.length, depth)
    const named = [label, topic].filter((one) => one !== '').join(' ')
    if (kind === 'section') {
      above[depth] = named
      continue
    }
    const where = [`《${title}》`, ...above.filter(Boolean), named].join(' ').trim()
    const parts = partsOf(body)
    const whole = parts.join(' ')
    if ([...whole].length <= WHOLE_MOST || parts.length === 1) {
      passages.push({ clauseId: id, words: `${where} ${whole}`.trim() })
      continue
    }
    const [first = ''] = parts
    const head = [...first].slice(0, HEAD_MOST).join('')
    // short things of a list stand together until they are enough to be found by
    let open = ''
    for (const [n, part] of parts.entries()) {
      open = open === '' ? part : `${open} ${part}`
      if ([...open].length < HEAD_MOST && n < parts.length - 1) continue
      passages.push({
        clauseId: id,
        words: `${where} ${open.startsWith(first) ? '' : `${head} `}${open}`.trim(),
      })
      open = ''
    }
  }
  return passages
}
