import type { ClauseRow } from '../charters/db.ts'
import { endOf, isTop, wholeOf } from '../charters/tree.ts'

// What a clause is found by.
//
// An article is found whole where it is short. A long one is found by each
// line that stands under it, however deep, and by each paragraph and row of
// what one of them says at length; and every one of these says again what it
// is a part of: "aged over sixty" alone is about nobody.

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
        .map((cell, n) => (head?.[n] && cell !== '' ? `${head[n]}：${cell}` : cell))
        .filter((cell) => cell !== '')
        .join('；'),
    )
  }
  return parts
}

type Found = Pick<ClauseRow, 'id' | 'kind' | 'depth' | 'label' | 'topic' | 'topicDrafted' | 'body'>

const flat = (words: string) => words.replace(/\s*\n\s*/gu, ' ').trim()
const short = (words: string) => [...words].slice(0, HEAD_MOST).join('')

/** the clauses of an edition as what they are found by, in their order */
export const passagesOf = (title: string, clauses: readonly Found[]): readonly Passage[] => {
  const passages: Passage[] = []
  const above: string[] = []

  /** what one clause says by itself, as much of it at a time as is found by */
  const place = (clause: Found, where: string) => {
    const parts = partsOf(clause.body)
    const whole = parts.join(' ')
    if ([...whole].length <= WHOLE_MOST || parts.length === 1) {
      passages.push({ clauseId: clause.id, words: `${where} ${whole}`.trim() })
      return
    }
    const [first = ''] = parts
    const head = short(first)
    // short things of a list stand together until they are enough to be found by
    let open = ''
    for (const [n, part] of parts.entries()) {
      open = open === '' ? part : `${open} ${part}`
      if ([...open].length < HEAD_MOST && n < parts.length - 1) continue
      passages.push({
        clauseId: clause.id,
        words: `${where} ${open.startsWith(first) ? '' : `${head} `}${open}`.trim(),
      })
      open = ''
    }
  }

  /** one of them with everything under it: by itself where that is little, or else line by line */
  const visit = (at: number, where: string) => {
    const clause = clauses[at]!
    const end = endOf(clauses, at)
    const named = [clause.label, clause.topic].filter((one) => one !== '').join(' ')
    const here = `${where} ${named}`.trim()
    if (end === at + 1) return place(clause, here)
    const whole = partsOf(wholeOf(clauses, at)).join(' ')
    if ([...whole].length <= WHOLE_MOST) {
      passages.push({ clauseId: clause.id, words: `${here} ${whole}`.trim() })
      return
    }
    // words that only open what follows are said with each of the lines, and by nobody else
    const own = flat(clause.body)
    if ([...own].length > HEAD_MOST) place(clause, here)
    for (let next = at + 1; next < end; next = endOf(clauses, next)) {
      visit(next, `${here} ${short(own)}`.trim())
    }
  }

  for (const [at, clause] of clauses.entries()) {
    above.length = Math.min(above.length, clause.depth)
    if (clause.kind === 'section') {
      above[clause.depth] = [clause.label, clause.topic].filter((one) => one !== '').join(' ')
      continue
    }
    if (isTop(clauses, at)) visit(at, [`《${title}》`, ...above.filter(Boolean)].join(' '))
  }
  return passages
}
