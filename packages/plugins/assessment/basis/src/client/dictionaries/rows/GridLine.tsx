import { memo, type ReactNode } from 'react'
import * as stylex from '@stylexjs/stylex'
import { Checkbox } from '@qualy/ui/checkbox'
import { marks } from '@qualy/ui/theme/marks.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { gridStyles as g } from '@qualy/web-table/grid-styles'
import type { DictionaryColumn, DictionaryRow } from '../../api.ts'
import { cellWords, KIND } from '../../words/dictionary-words.ts'
import { rowStyles as r } from './row-styles.ts'
import * as m from '#messages'

const styles = stylex.create({
  // the number of a row, and in its place the way to choose the row
  numbered: {
    '--no': { default: 'var(--line-no)', ':focus-within': 0 },
    '--pick': { default: 'var(--line-pick)', ':focus-within': 1 },
  },
  line: {
    '--line-no': { default: 1, ':hover': 0 },
    '--line-pick': { default: 0, ':hover': 1 },
  },
  picking: { '--line-no': 0, '--line-pick': 1 },
  picked: { '--ground': tokens.selectedSurface },
  no: { fontSize: 12.5, color: tokens.mutedForeground },
  gives: { opacity: 'var(--no)' },
  pick: {
    position: 'absolute',
    inset: 0,
    display: 'grid',
    placeItems: 'center',
    opacity: 'var(--pick)',
  },
  // what is new in it since it was published, at the very edge
  mark: { position: 'absolute', insetBlock: 0, insetInlineStart: 0, width: 3 },
  added: { backgroundColor: marks.settled },
  changed: { backgroundColor: tokens.foreground },
  strong: { fontWeight: 600 },
  quiet: { color: tokens.mutedForeground },
  odd: {
    backgroundColor: `color-mix(in oklab, ${tokens.warning} 13%, ${tokens.surface})`,
  },
})

const isPicked = ({ kind }: DictionaryColumn) => kind === 'choice' || kind === 'flag'

/** one row of a dictionary, a cell to each of its columns */
export const GridLine = memo(function GridLine({
  row,
  columns,
  here,
  editor,
  writable,
  picked,
  picking,
  onPick,
}: {
  readonly row: DictionaryRow
  readonly columns: readonly DictionaryColumn[]
  /** the column that is written in on this line */
  readonly here: string | null
  /** what it is written in with */
  readonly editor: ReactNode
  readonly writable: boolean
  readonly picked: boolean
  /** some rows are chosen, and every line shows whether it is one of them */
  readonly picking: boolean
  readonly onPick: ((key: string, on: boolean) => void) | undefined
}) {
  const { key, number, cells, odd, change } = row
  return (
    <tr
      data-row={key}
      data-testid="dictionary-row"
      data-change={change ?? undefined}
      {...stylex.props(g.row, styles.line, picking && styles.picking, picked && styles.picked)}
    >
      <td {...stylex.props(g.cell, r.cell, r.number, onPick !== undefined && styles.numbered)}>
        {change !== null && (
          <span
            role="img"
            aria-label={change === 'added' ? m.rows_added() : m.rows_changed()}
            title={change === 'added' ? m.rows_added() : m.rows_changed()}
            {...stylex.props(styles.mark, styles[change])}
          />
        )}
        <span {...stylex.props(styles.no, onPick !== undefined && styles.gives)}>
          {m.rail_many({ count: number })}
        </span>
        {onPick !== undefined && (
          <span {...stylex.props(styles.pick)}>
            <Checkbox
              aria-label={m.rows_pick({ number })}
              checked={picked}
              onCheckedChange={(on) => onPick(key, on)}
            />
          </span>
        )}
      </td>
      {columns.map((column) => {
        const words = cellWords(column, cells[column.key] ?? '')
        const strange = odd.includes(column.key)
        const named = column.role === 'name'
        const writing = here === column.key
        return (
          <td
            key={column.key}
            data-cell={column.key}
            data-of={column.key}
            data-odd={strange || undefined}
            title={
              writing
                ? undefined
                : strange
                  ? m.rows_odd({ words, kind: KIND[column.kind][0]() })
                  : words
            }
            {...stylex.props(
              g.cell,
              r.cell,
              named && [r.name, styles.strong],
              column.kind === 'number' && g.numeric,
              column.kind === 'flag' && cells[column.key] === 'false' && styles.quiet,
              writable && (isPicked(column) ? g.picked : g.written),
              strange && styles.odd,
              writing && (named ? g.hereStuck : g.here),
            )}
          >
            {words}
            {writing && editor}
          </td>
        )
      })}
      <td aria-hidden {...stylex.props(g.cell, r.cell, r.spare)} />
    </tr>
  )
})
