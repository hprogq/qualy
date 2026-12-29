import type { ReactNode } from 'react'
import * as stylex from '@stylexjs/stylex'
import { cellsSeen } from '../../charters/clause-parts.ts'

// A file that has no pages, as the flow of words it is: a line to each
// paragraph, on a sheet of paper.

const styles = stylex.create({
  // paper is light whatever the reader's scheme is
  sheet: {
    boxSizing: 'border-box',
    minHeight: '100%',
    paddingBlock: '30px 40px',
    paddingInline: '18px 34px',
    borderRadius: 2,
    color: '#201e1a',
    backgroundColor: '#ffffff',
    boxShadow: '0 0 0 1px rgb(0 0 0 / 0.08), 0 8px 22px -10px rgb(0 0 0 / 0.28)',
    fontFamily: `'Songti SC','STSong','Noto Serif SC','Source Han Serif SC','SimSun',serif`,
    fontSize: 14.5,
    lineHeight: '25px',
    colorScheme: 'light',
  },
  line: {
    display: 'grid',
    gridTemplateColumns: '26px minmax(0, 1fr)',
    columnGap: 6,
    margin: 0,
    paddingBlock: 4,
    borderRadius: 4,
  },
  on: { backgroundColor: 'rgb(28 27 24 / 0.055)' },
  off: { color: '#76736d' },
  number: {
    paddingInlineEnd: 6,
    fontFamily: `'Inter Variable',Inter,sans-serif`,
    fontSize: 12,
    textAlign: 'end',
    color: '#76736d',
  },
  words: { overflowWrap: 'anywhere' },
  heading: { fontFamily: `'PingFang SC','Noto Sans SC',sans-serif`, fontWeight: 600 },
  cells: { display: 'grid', gridAutoColumns: 'minmax(0, 1fr)', gridAutoFlow: 'column' },
  cell: { paddingInline: 6, borderInlineStartWidth: 1, borderInlineStartStyle: 'solid' },
})

export interface Paragraph {
  readonly key: string
  readonly text: string
  readonly level?: number | undefined
  readonly cells?: readonly string[] | undefined
  /** it is of what is spoken about */
  readonly on: boolean
  /** it is in none of the clauses */
  readonly off?: boolean | undefined
  /** what it is referred to by, where it is */
  readonly number?: number | undefined
}

export function PaperLines({
  lines,
  draw,
}: {
  readonly lines: readonly Paragraph[]
  /** how the words of a paragraph are drawn; as they are, where nobody says */
  readonly draw?: (text: string) => ReactNode
}) {
  return (
    <div data-sheet="" {...stylex.props(styles.sheet)}>
      {lines.map(({ key, text, level, cells, on, off, number }) => (
        <p
          key={key}
          data-line={key}
          data-on={on || undefined}
          data-off={off || undefined}
          {...stylex.props(styles.line, on && styles.on, off === true && styles.off)}
        >
          <span {...stylex.props(styles.number)}>{number}</span>
          {cells === undefined ? (
            <span {...stylex.props(styles.words, level !== undefined && styles.heading)}>
              {draw === undefined ? text : draw(text)}
            </span>
          ) : (
            <span {...stylex.props(styles.cells)}>
              {cellsSeen(cells).map((cell, n) => (
                <span key={n} {...stylex.props(styles.cell)}>
                  {cell}
                </span>
              ))}
            </span>
          )}
        </p>
      ))}
    </div>
  )
}
