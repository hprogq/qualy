import * as stylex from '@stylexjs/stylex'
import { tokens } from '../theme/tokens.stylex.ts'

// Something somebody wrote, line for line as they did, with the tables in it
// drawn as tables.
//
// A rule that is quoted keeps its amounts in a table, a row to a line with a
// stroke around every cell. That is how it is carried from one place to
// another, and nobody should have to read it that way.

const styles = stylex.create({
  // a text keeps the lines it was written in
  words: { display: 'block', whiteSpace: 'pre-line', overflowWrap: 'anywhere' },
  scroll: { display: 'block', maxWidth: '100%', marginBlock: 6, overflowX: 'auto' },
  table: {
    width: '100%',
    borderCollapse: 'collapse',
    fontSize: '0.93em',
    fontVariantNumeric: 'tabular-nums',
  },
  cell: {
    minWidth: 48,
    paddingBlock: 4,
    paddingInline: 8,
    borderWidth: 1,
    borderStyle: 'solid',
    borderColor: tokens.border,
    fontWeight: 400,
    textAlign: 'start',
    verticalAlign: 'top',
    // where a word may break it does so between its letters last of all
    overflowWrap: 'break-word',
  },
  head: { fontWeight: 500 },
  // in a narrow place a wide table is looked along rather than broken into letters
  long: { width: 'max-content', minWidth: '100%' },
  longCell: { maxWidth: 168 },
})

type Rows = readonly (readonly string[])[]
type Piece =
  | { readonly kind: 'words'; readonly text: string }
  | { readonly kind: 'table'; readonly head: readonly string[] | null; readonly rows: Rows }

/** a row of a table: a stroke at both of its ends, and at least one between its cells */
const ROW = /^\s*\|.*\|.*\|\s*$/u
/** what parts the head of a table from the rest */
const RULE = /^\s*\|(?:\s*:?-{3,}:?\s*\|)+\s*$/u

const cellsOf = (line: string): readonly string[] =>
  line
    .trim()
    .slice(1, -1)
    .split(/(?<!\\)\|/u)
    .map((cell) => cell.trim().replaceAll('\\|', '|').replaceAll('<br>', '\n'))

const piecesOf = (text: string): readonly Piece[] => {
  const stretches: { row: boolean; lines: string[] }[] = []
  for (const line of text.split('\n')) {
    const row = ROW.test(line)
    const last = stretches.at(-1)
    if (last?.row === row) last.lines.push(line)
    else stretches.push({ row, lines: [line] })
  }
  return stretches.flatMap(({ row, lines }): readonly Piece[] => {
    if (!row) {
      const said = lines.join('\n').trim()
      return said === '' ? [] : [{ kind: 'words', text: said }]
    }
    const headed = lines[1] !== undefined && RULE.test(lines[1])
    const rows = lines.filter((line) => !RULE.test(line)).map(cellsOf)
    if (rows.length === 0) return []
    const wide = Math.max(...rows.map((cells) => cells.length))
    const full = rows.map((cells) => [...cells, ...Array<string>(wide - cells.length).fill('')])
    return [{ kind: 'table', head: headed ? full[0]! : null, rows: headed ? full.slice(1) : full }]
  })
}

/** whether there is a table in it, which takes more room than its lines do */
export const hasTable = (text: string): boolean =>
  piecesOf(text).some(({ kind }) => kind === 'table')

/** the same as lines of words, for where there is no room to draw a table */
export const linesOf = (text: string): string =>
  piecesOf(text)
    .flatMap((piece) =>
      piece.kind === 'words'
        ? [piece.text]
        : [...(piece.head === null ? [] : [piece.head]), ...piece.rows].map((cells) =>
            cells
              .filter((cell) => cell !== '')
              .join('　')
              .replaceAll('\n', ' '),
          ),
    )
    .join('\n')

/** stands wherever words may, but in no paragraph: a table can be in none */
export function Passage({
  text,
  narrow = false,
}: {
  readonly text: string
  readonly narrow?: boolean
}) {
  return piecesOf(text).map((piece, at) =>
    piece.kind === 'words' ? (
      <span key={at} {...stylex.props(styles.words)}>
        {piece.text}
      </span>
    ) : (
      <span key={at} {...stylex.props(styles.scroll)}>
        <table {...stylex.props(styles.table, narrow && styles.long)}>
          {piece.head !== null && (
            <thead>
              <tr>
                {piece.head.map((cell, n) => (
                  <th
                    key={n}
                    scope="col"
                    {...stylex.props(styles.cell, styles.head, narrow && styles.longCell)}
                  >
                    {cell}
                  </th>
                ))}
              </tr>
            </thead>
          )}
          <tbody>
            {piece.rows.map((cells, row) => (
              <tr key={row}>
                {cells.map((cell, n) => (
                  <td key={n} {...stylex.props(styles.cell, narrow && styles.longCell)}>
                    {cell}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </span>
    ),
  )
}
