import { useState } from 'react'
import * as stylex from '@stylexjs/stylex'
import { ChevronDownIcon } from 'lucide-react'
import { Button } from '@qualy/ui/button'
import { Popover, PopoverContent, PopoverTrigger } from '@qualy/ui/popover'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import type { Column } from '../../../dictionaries/columns.ts'
import { KIND } from '../../words/dictionary-words.ts'
import { MenuLine } from './MenuLine.tsx'
import * as m from '#messages'

const styles = stylex.create({
  foot: {
    display: 'flex',
    boxSizing: 'border-box',
    height: 44,
    flexShrink: 0,
    alignItems: 'center',
    paddingInline: '18px 14px',
    borderBlockStartWidth: 1,
    borderBlockStartStyle: 'solid',
    borderBlockStartColor: tokens.border,
    fontSize: 13.5,
    color: tokens.surfaceMutedForeground,
    fontVariantNumeric: 'tabular-nums',
    backgroundColor: tokens.surface,
  },
  end: { marginInlineStart: 'auto' },
  list: { maxHeight: 340, gap: 0, padding: 6, overflowY: 'auto' },
})

/** where one is in a long list, and the way to a column that is out of sight */
export function LongFoot({
  first,
  last,
  total,
  grouped,
  coming,
  columns,
  onColumn,
}: {
  readonly first: number
  readonly last: number
  readonly total: number
  /** some of its lines say what the rows under them have in common, and are none */
  readonly grouped: boolean
  readonly coming: { readonly done: number; readonly total: number } | null
  readonly columns: readonly Column[]
  readonly onColumn: (key: string) => void
}) {
  const [open, setOpen] = useState(false)
  return (
    <footer {...stylex.props(styles.foot)}>
      <span role={coming === null ? undefined : 'status'}>
        {coming !== null
          ? m.rows_coming({ total: coming.total })
          : !grouped && m.rows_shown({ from: Math.min(first + 1, total), to: last + 1, total })}
      </span>
      <span {...stylex.props(styles.end)}>
        <Popover open={open} onOpenChange={setOpen}>
          <PopoverTrigger asChild>
            <Button size="sm" variant="ghost">
              {m.columns_many({ count: columns.length })}
              <ChevronDownIcon aria-hidden />
            </Button>
          </PopoverTrigger>
          <PopoverContent align="end" side="top" width={240} xstyle={styles.list}>
            {columns.map(({ key, name, kind }) => (
              <MenuLine
                key={key}
                icon={KIND[kind][1]}
                onAct={() => {
                  setOpen(false)
                  onColumn(key)
                }}
              >
                {name}
              </MenuLine>
            ))}
          </PopoverContent>
        </Popover>
      </span>
    </footer>
  )
}
