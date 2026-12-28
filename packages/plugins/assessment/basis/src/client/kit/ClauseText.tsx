import { Fragment, type ReactNode } from 'react'
import * as stylex from '@stylexjs/stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { cellsSeen, partsOf } from '../../charters/clause-parts.ts'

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

const TableOf = ({
  rows,
  find,
}: {
  readonly rows: readonly (readonly string[])[]
  readonly find: string
}): ReactNode => (
  <span {...stylex.props(styles.scroll)}>
    <table {...stylex.props(styles.table)}>
      <tbody>
        {rows.map((row, at) => {
          const seen = cellsSeen(row)
          const across = seen.length < row.length ? { colSpan: row.length } : {}
          return (
            <tr key={at}>
              {seen.map((cell, n) =>
                at === 0 ? (
                  <th key={n} scope="col" {...across} {...stylex.props(styles.cell, styles.head)}>
                    <Lit text={cell} find={find} />
                  </th>
                ) : (
                  <td key={n} {...across} {...stylex.props(styles.cell)}>
                    <Lit text={cell} find={find} />
                  </td>
                ),
              )}
            </tr>
          )
        })}
      </tbody>
    </table>
  </span>
)

export function ClauseText({ body, find = '' }: { readonly body: string; readonly find?: string }) {
  return partsOf(body).map((part, at) =>
    part.kind === 'text' ? (
      <span key={at} {...stylex.props(styles.text)}>
        <Lit text={part.text} find={find} />
      </span>
    ) : (
      <TableOf key={at} rows={part.rows} find={find} />
    ),
  )
}
