import { useEffect, useState } from 'react'
import * as stylex from '@stylexjs/stylex'
import { Button } from '@qualy/ui/button'
import { FactList, FolioRise } from '@qualy/ui/folio'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { useLingering } from '@qualy/ui/use-lingering'
import { type Cells, type Column, fit } from '../../../dictionaries/columns.ts'
import { cellWords } from '../../words/dictionary-words.ts'
import { oddIn } from '../sheet/findings.ts'
import type { Row } from '../sheet/state.ts'
import { RowForm } from './RowForm.tsx'
import * as m from '#messages'

const styles = stylex.create({
  keys: { display: 'flex', gap: 8 },
  key: { height: 44, flexGrow: 1, flexShrink: 1, flexBasis: '0%' },
  odd: { color: tokens.warningForeground },
})

/** the row that is open: one there is, with its number, or one that is only being written */
export type OpenRow = { readonly row: Row; readonly number: number } | 'fresh'

/** one row of a dictionary, brought up from below: what it says, and what it is to say instead */
export function RowRise({
  open,
  columns,
  main,
  writable,
  onWrite,
  onAdd,
  onRemove,
  onClose,
}: {
  readonly open: OpenRow | null
  readonly columns: readonly Column[]
  /** the column it is known by */
  readonly main: string
  readonly writable: boolean
  readonly onWrite: (row: Row, cells: Cells) => void
  readonly onAdd: (cells: Cells) => void
  readonly onRemove: (row: Row) => void
  readonly onClose: () => void
}) {
  // what it was stays in it while it goes away
  const shown = useLingering(open)
  const row = shown === null || shown === 'fresh' ? shown : shown.row
  const [writing, setWriting] = useState<Cells | null>(null)
  const id = open === null ? null : open === 'fresh' ? open : open.row.key
  useEffect(() => setWriting(id === 'fresh' ? {} : null), [id])

  const save = () => {
    if (row === null || writing === null) return
    if (row === 'fresh') {
      const said = Object.entries(writing)
        .map(([key, cell]) => [key, cell.trim()] as const)
        .filter(([, cell]) => cell !== '')
      onAdd(Object.fromEntries(said))
      return onClose()
    }
    // only what is otherwise goes, so that a change somebody else made to the rest stays
    const changed = Object.entries(writing).filter(
      ([key, cell]) => cell.trim() !== (row.cells[key] ?? ''),
    )
    if (changed.length > 0) onWrite(row, Object.fromEntries(changed))
    setWriting(null)
  }
  const named = writing !== null && (writing[main] ?? '').trim() !== ''
  const key = stylex.props(styles.key).className
  return (
    <FolioRise
      open={open !== null}
      title={
        row === null
          ? ''
          : row === 'fresh'
            ? m.rows_add()
            : (row.cells[main] ?? '') || m.rows_unnamed()
      }
      note={shown === null || shown === 'fresh' ? undefined : m.rows_at({ number: shown.number })}
      onClose={onClose}
      footActing={writing !== null}
      foot={
        writable &&
        (writing !== null ? (
          <span {...stylex.props(styles.keys)}>
            <Button
              variant="outline"
              onClick={() => (row === 'fresh' ? onClose() : setWriting(null))}
              className={key}
            >
              {m.common_cancel()}
            </Button>
            <Button disabled={!named} onClick={save} className={key} data-testid="row-save">
              {m.common_save()}
            </Button>
          </span>
        ) : (
          row !== null &&
          row !== 'fresh' && (
            <span {...stylex.props(styles.keys)}>
              <Button
                variant="outline"
                onClick={() => {
                  onRemove(row)
                  onClose()
                }}
                className={key}
              >
                {m.rows_remove()}
              </Button>
              <Button
                variant="outline"
                onClick={() => setWriting(row.cells)}
                className={key}
                data-testid="row-write"
              >
                {m.rows_write()}
              </Button>
            </span>
          )
        ))
      }
    >
      {writing !== null ? (
        <RowForm columns={columns} main={main} cells={writing} onWrite={setWriting} />
      ) : (
        row !== null &&
        row !== 'fresh' && (
          <FactList
            of={columns.flatMap((column) => {
              if (column.key === main) return []
              const cell = row.cells[column.key] ?? ''
              const words = cellWords(column, fit(column.kind, cell, column.options).value)
              const said = oddIn(columns, row).has(column.key) ? (
                <span {...stylex.props(styles.odd)}>{words}</span>
              ) : (
                words || m.rows_empty()
              )
              return [[column.name, said] as const]
            })}
          />
        )
      )}
    </FolioRise>
  )
}
