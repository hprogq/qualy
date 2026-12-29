import { type ReactNode, useCallback, useState } from 'react'
import * as stylex from '@stylexjs/stylex'
import { ArrowDownToLineIcon, Trash2Icon } from 'lucide-react'
import { Button } from '@qualy/ui/button'
import { Kbd } from '@qualy/ui/kbd'
import { Popover, PopoverContent, PopoverTrigger } from '@qualy/ui/popover'
import type { Cells, Column } from '../../../dictionaries/columns.ts'
import { Bar } from '../../charter/Bar.tsx'
import type { Row } from '../sheet/state.ts'
import { FillForm } from './FillForm.tsx'
import { onMac } from './on-mac.ts'
import * as m from '#messages'

const styles = stylex.create({ window: { padding: 6 } })

/** what may be done to the cells that are chosen, in place of what may be done to the list */
export function ChosenBar({
  rows,
  columns,
  whole,
  onFillDown,
  onFill,
  onClear,
  onRemove,
  onTry,
  onDrop,
}: {
  readonly rows: readonly Row[]
  readonly columns: readonly Column[]
  /** they are whole rows */
  readonly whole: boolean
  readonly onFillDown: () => void
  readonly onFill: (word: string) => void
  readonly onClear: () => void
  readonly onRemove: () => void
  readonly onTry: (cells: ReadonlyMap<string, Cells> | null) => void
  readonly onDrop: () => void
}): ReactNode {
  const [filling, setFilling] = useState(false)
  const many = rows.length * columns.length
  const look = useCallback(
    (word: string | null) =>
      onTry(
        word === null
          ? null
          : new Map(
              rows.map(({ key }) => [
                key,
                Object.fromEntries(columns.map((column) => [column.key, word])),
              ]),
            ),
      ),
    [onTry, rows, columns],
  )
  return (
    <Bar
      title={whole ? m.rows_picked({ count: rows.length }) : m.rows_chosen({ count: many })}
      beside={
        <>
          {whole ? (
            <Button size="sm" variant="outline" onClick={onRemove} data-testid="chosen-remove">
              <Trash2Icon aria-hidden />
              {m.rows_remove()}
            </Button>
          ) : (
            rows.length > 1 && (
              <Button size="sm" onClick={onFillDown} data-testid="chosen-down">
                <ArrowDownToLineIcon aria-hidden />
                {m.rows_fillDown()}
                <Kbd>{onMac() ? '⌘D' : 'Ctrl D'}</Kbd>
              </Button>
            )
          )}
          {!whole && (
            <Popover open={filling} onOpenChange={setFilling}>
              <PopoverTrigger asChild>
                <Button size="sm" variant="outline" data-testid="chosen-fill">
                  {m.rows_fillAll()}
                </Button>
              </PopoverTrigger>
              <PopoverContent align="start" width={316} xstyle={styles.window}>
                <FillForm
                  title={m.rows_fillCells({ count: many })}
                  column={columns.length === 1 ? columns[0]! : null}
                  onTry={look}
                  onFill={(word) => {
                    setFilling(false)
                    onFill(word)
                  }}
                  onClose={() => setFilling(false)}
                />
              </PopoverContent>
            </Popover>
          )}
          <Button size="sm" variant="outline" onClick={onClear} data-testid="chosen-clear">
            {m.rows_clear()}
          </Button>
        </>
      }
    >
      <Button size="sm" variant="ghost" onClick={onDrop}>
        {m.rows_unchoose()}
      </Button>
    </Bar>
  )
}
