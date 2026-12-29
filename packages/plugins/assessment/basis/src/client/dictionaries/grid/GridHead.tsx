import { memo, type RefObject } from 'react'
import * as stylex from '@stylexjs/stylex'
import { ArrowDownIcon, ArrowUpIcon, ChevronDownIcon, KeyIcon, PlusIcon } from 'lucide-react'
import { ColumnEdge } from '@qualy/ui/column-edge'
import { IconKey } from '@qualy/ui/icon-key'
import type { Column } from '../../../dictionaries/columns.ts'
import { KIND } from '../../words/dictionary-words.ts'
import { sheetStyles as g } from './styles.ts'
import * as m from '#messages'

const styles = stylex.create({
  key: { width: 24, height: 26, marginInlineEnd: 2 },
  add: { width: '100%', height: '100%', borderRadius: 0 },
  acts: { paddingInline: 12 },
})

/** the names of the columns, which stay while the rows go by */
export const GridHead = memo(function GridHead({
  table,
  own,
  columns,
  main,
  widths,
  sort,
  from,
  to,
  writable,
  removes,
  onMenu,
  onAdd,
}: {
  readonly table: string
  readonly own: RefObject<HTMLTableElement | null>
  readonly columns: readonly Column[]
  readonly main: string
  /** how wide each is, as a length; missing for the one that takes what is left */
  readonly widths: ReadonlyMap<string, string>
  readonly sort: { readonly column: string; readonly down: boolean } | null
  /** the columns the choice runs over, by their places */
  readonly from: number
  readonly to: number
  readonly writable: boolean
  /** the last column takes rows away instead of adding columns */
  readonly removes: boolean
  readonly onMenu: ((column: string) => void) | undefined
  readonly onAdd: (() => void) | undefined
}) {
  return (
    <thead>
      <tr role="row" aria-rowindex={1}>
        <th
          role="columnheader"
          aria-label={m.rows_number()}
          data-corner=""
          {...stylex.props(g.head, g.number, g.headStuck, g.sized('52px'))}
        />
        {columns.map((column, place) => {
          const [word, Glyph] = KIND[column.kind]
          const width = widths.get(column.key)
          const sorted = sort?.column === column.key
          const Way = sort?.down === true ? ArrowDownIcon : ArrowUpIcon
          return (
            <th
              key={column.key}
              scope="col"
              role="columnheader"
              aria-colindex={place + 2}
              {...(sorted ? { 'aria-sort': sort.down ? 'descending' : 'ascending' } : {})}
              data-column={column.key}
              data-head={place}
              {...stylex.props(
                g.head,
                column.key === main && [g.main, g.headStuck],
                place >= from && place <= to && g.headOn,
                width !== undefined && g.sized(width),
              )}
            >
              <span title={column.name} {...stylex.props(g.headIn)}>
                <Glyph role="img" aria-label={word()} {...stylex.props(g.headGlyph)} />
                <span {...stylex.props(g.headName)}>{column.name}</span>
                {column.prime && (
                  <KeyIcon role="img" aria-label={m.fields_key()} {...stylex.props(g.headGlyph)} />
                )}
                {sorted && <Way aria-hidden {...stylex.props(g.headGlyph)} />}
                {onMenu !== undefined && (
                  <IconKey
                    label={m.fields_menuOf({ name: column.name })}
                    aria-haspopup="menu"
                    onClick={() => onMenu(column.key)}
                    xstyle={[g.headKey, styles.key]}
                  >
                    <ChevronDownIcon aria-hidden {...stylex.props(g.headGlyph)} />
                  </IconKey>
                )}
              </span>
              {column.key !== main && (
                <ColumnEdge
                  table={table}
                  own={own}
                  column={column.key}
                  side="end"
                  alone
                  label={m.rows_widthOf({ name: column.name })}
                  hint={m.rows_widthHint()}
                />
              )}
            </th>
          )
        })}
        <th
          role="columnheader"
          {...stylex.props(
            g.head,
            g.spare,
            removes && styles.acts,
            g.sized(removes ? '96px' : '47px'),
          )}
        >
          {removes ? (
            m.rows_acts()
          ) : writable && onAdd !== undefined ? (
            <IconKey label={m.fields_add()} onClick={onAdd} xstyle={styles.add}>
              <PlusIcon aria-hidden {...stylex.props(g.plus)} />
            </IconKey>
          ) : null}
        </th>
      </tr>
    </thead>
  )
})
