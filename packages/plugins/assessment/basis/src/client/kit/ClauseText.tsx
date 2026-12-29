import { Fragment, type ReactNode } from 'react'
import * as stylex from '@stylexjs/stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { figuresIn, partsOf, seenOf } from '../../charters/clause-parts.ts'

// What a clause says: a paragraph to a line, and its tables as tables. Words
// somebody looked for are lit where they stand.

const styles = stylex.create({
  text: { display: 'block', overflowWrap: 'anywhere', textWrap: 'pretty' },
  scroll: { display: 'block', maxWidth: '100%', marginBlock: '6px 4px', overflowX: 'auto' },
  table: {
    width: '100%',
    borderCollapse: 'collapse',
    fontSize: 13,
    lineHeight: '20px',
    fontVariantNumeric: 'tabular-nums',
    backgroundColor: tokens.surface,
  },
  cell: {
    minWidth: 54,
    paddingBlock: 5,
    paddingInline: 10,
    borderWidth: 1,
    borderStyle: 'solid',
    borderColor: tokens.border,
    fontWeight: 400,
    textAlign: 'start',
    verticalAlign: 'top',
  },
  head: { fontWeight: 500, backgroundColor: tokens.surfaceInset },
  figure: { textAlign: 'end' },
  found: { borderRadius: 2, color: 'inherit', backgroundColor: 'rgb(250 204 21 / 0.36)' },
})

/** some text with the words looked for lit in it */
export function Lit({ text, find }: { readonly text: string; readonly find: string }) {
  if (find === '') return text
  const pieces = text.split(find)
  if (pieces.length === 1) return text
  return pieces.map((piece, at) => (
    <Fragment key={at}>
      {at > 0 && <mark {...stylex.props(styles.found)}>{find}</mark>}
      {piece}
    </Fragment>
  ))
}

/** a table as it looked in the file: cells that are one drawn as one, and figures under one another */
export function TableText({
  rows,
  find = '',
  cell,
}: {
  readonly rows: readonly (readonly string[])[]
  readonly find?: string
  /** what stands in the place of what a cell says: whoever writes in it */
  readonly cell?: (row: number, column: number, text: string) => ReactNode
}): ReactNode {
  const figures = figuresIn(rows)
  return (
    <span {...stylex.props(styles.scroll)}>
      <table {...stylex.props(styles.table)}>
        <tbody>
          {seenOf(rows).map((row, at) => (
            <tr key={at}>
              {row.map((one, n) => {
                if (one === null) return null
                const { text, across, down } = one
                const spans = {
                  ...(across > 1 ? { colSpan: across } : {}),
                  ...(down > 1 ? { rowSpan: down } : {}),
                }
                const says = cell?.(at, n, text) ?? <Lit text={text} find={find} />
                const own = figures.has(n) && across === 1 && styles.figure
                return at === 0 ? (
                  <th
                    key={n}
                    scope="col"
                    {...spans}
                    {...stylex.props(styles.cell, styles.head, own)}
                  >
                    {says}
                  </th>
                ) : (
                  <td key={n} {...spans} {...stylex.props(styles.cell, own)}>
                    {says}
                  </td>
                )
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </span>
  )
}

export function ClauseText({ body, find = '' }: { readonly body: string; readonly find?: string }) {
  return partsOf(body).map((part, at) =>
    part.kind === 'text' ? (
      <span key={at} {...stylex.props(styles.text)}>
        <Lit text={part.text} find={find} />
      </span>
    ) : (
      <TableText key={at} rows={part.rows} find={find} />
    ),
  )
}
