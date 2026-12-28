import type { Opened, Piece } from '../document.ts'
import { even } from './office.ts'

// Plain words: a line is a line, and what more a file says of itself it says
// in signs. A number sign before a heading, strokes between the cells of a
// row, or the same separator all the way down are such signs, and a text
// that has none of them is taken as it stands.

/** as many rows have to agree for a separator to be one */
const ROWS_LEAST = 3

/**
 * The rows of a text by one separator, as long as every one of them has as
 * many cells. What stands in quotes is one cell, with whatever separators and
 * lines there are in it.
 */
const rowsBy = (text: string, by: string): string[][] | null => {
  const rows: string[][] = []
  let row: string[] = []
  let cell = ''
  let quoted = false
  /** ends a row, and says whether it still is a table */
  const ended = (): boolean => {
    row.push(cell.trim())
    cell = ''
    const own = row
    row = []
    if (own.length === 1 && own[0] === '') return true
    rows.push(own)
    return own.length > 1 && own.length === rows[0]!.length
  }
  for (let at = 0; at < text.length; at++) {
    const letter = text[at]!
    if (quoted) {
      if (letter !== '"') cell += letter
      else if (text[at + 1] === '"') {
        cell += '"'
        at += 1
      } else quoted = false
    } else if (letter === '"' && cell.trim() === '') {
      quoted = true
      cell = ''
    } else if (letter === by) {
      row.push(cell.trim())
      cell = ''
    } else if (letter === '\n') {
      if (!ended()) return null
    } else cell += letter
  }
  // one that is never closed is no such quote, and these are no such rows
  return !quoted && ended() ? rows : null
}

/** a file that is one table all the way down */
const separated = (text: string): string[][] | null => {
  for (const by of ['\t', ',', ';']) {
    const rows = rowsBy(text, by)
    if (rows !== null && rows.length >= ROWS_LEAST) return rows
  }
  return null
}

/** the signs that make words heavy or slanted, and what only a page can follow */
const plain = (text: string): string =>
  text
    .replace(/<!--[\s\S]*?-->/gu, '')
    .replace(/!\[([^\]]*)\]\([^)]*\)/gu, '$1')
    .replace(/\[([^\]]+)\]\([^)]*\)/gu, '$1')
    .replace(/(\*\*|__)(?=\S)(.+?)(?<=\S)\1/gu, '$2')
    .replace(/`([^`]+)`/gu, '$1')
    .trim()

const HEADING = /^ {0,3}(#{1,6})\s+(.+?)\s*#*$/u
const UNDERLINE = /^ {0,3}(=+|-{3,})\s*$/u
const DIVIDER = /^\s*\|?\s*:?-{2,}:?\s*(?:\|\s*:?-{2,}:?\s*)*\|?\s*$/u
const FENCE = /^ {0,3}(?:```|~~~)/u
/** what begins a line of its own whatever stands before it */
const OWN = /^\s*(?:[-*+•]\s|\d{1,3}[.)、]\s*|>|\||#)/u

const signed = (lines: readonly string[]): boolean =>
  lines.some((line) => HEADING.test(line)) ||
  lines.some((line, at) => at > 0 && line.includes('|') && DIVIDER.test(line)) ||
  lines.some((line, at) => /^={3,}\s*$/u.test(line) && (lines[at - 1] ?? '').trim() !== '')

const rowOf = (line: string) =>
  line
    .trim()
    .replace(/^\||\|$/gu, '')
    .split(/(?<!\\)\|/u)
    .map((cell) => plain(cell.replaceAll('\\|', '|').replace(/<br\s*\/?>/giu, '\n')))

export const openText = (words: string): Opened => {
  const text = words.replace(/^\ufeff/u, '').replace(/\r\n|[\r\f\u2028\u2029]/gu, '\n')
  const lines = text.split('\n')
  const pieces: Piece[] = []
  const add = (at: number, piece: Omit<Piece, 'part' | 'at'>) =>
    pieces.push({ part: 1, at: at + 1, ...piece })

  const table = separated(text)
  if (table !== null)
    return { _tag: 'flow', pieces: [{ part: 1, at: 1, text: '', rows: table }], remarks: [] }
  if (!signed(lines)) {
    for (const [at, line] of lines.entries()) if (line.trim() !== '') add(at, { text: line.trim() })
    return { _tag: 'flow', pieces, remarks: [] }
  }

  let open: { at: number; text: string } | null = null
  const close = () => {
    if (open !== null && plain(open.text) !== '') add(open.at, { text: plain(open.text) })
    open = null
  }
  let fenced = false
  for (let at = 0; at < lines.length; at++) {
    const line = lines[at]!
    if (FENCE.test(line)) {
      close()
      fenced = !fenced
      continue
    }
    if (fenced) {
      if (line.trim() !== '') add(at, { text: line.trimEnd() })
      continue
    }
    if (line.trim() === '') {
      close()
      continue
    }
    const heading = HEADING.exec(line)
    if (heading !== null) {
      close()
      add(at, { text: plain(heading[2]!), level: heading[1]!.length })
      continue
    }
    if (line.includes('|') && DIVIDER.test(lines[at + 1] ?? '')) {
      close()
      const rows = [rowOf(line)]
      const from = at
      for (at += 2; at < lines.length && lines[at]!.includes('|'); at++)
        rows.push(rowOf(lines[at]!))
      at -= 1
      add(from, { text: '', rows: even(rows) })
      continue
    }
    const under = UNDERLINE.exec(line)
    if (under !== null) {
      const title: { at: number; text: string } | null = open
      open = null
      // a stroke with nothing over it only parts what is above from what is below
      if (title !== null)
        add(title.at, { text: plain(title.text), level: under[1]!.startsWith('=') ? 1 : 2 })
      continue
    }
    const words = line.trim().replace(/^>\s?/u, '')
    // the lines of a paragraph are one, unless one of them was ended on purpose
    if (open !== null && !OWN.test(line)) {
      const wide = /[\p{sc=Han}\u3000-\u303f\uff00-\uffef]$/u.test(open.text)
      open = { at: open.at, text: `${open.text.replace(/\\$/u, '')}${wide ? '' : ' '}${words}` }
    } else {
      close()
      open = { at, text: words }
    }
    if (/ {2}$|\\$/u.test(line)) close()
  }
  close()
  return { _tag: 'flow', pieces, remarks: [] }
}
