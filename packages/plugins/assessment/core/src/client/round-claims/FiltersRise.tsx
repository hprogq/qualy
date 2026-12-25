import { useState } from 'react'
import * as stylex from '@stylexjs/stylex'
import { ChevronLeftIcon, ChevronRightIcon } from 'lucide-react'
import { Button } from '@qualy/ui/button'
import { FolioRise } from '@qualy/ui/folio'
import { layout } from '@qualy/ui/theme/layout.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { movedColumn } from '../../claims-table/columns.ts'
import { Bits } from '../table/Bits.tsx'
import { type Column, type Facts, factsOf } from '../table/column.ts'
import { ColumnChoices } from '../table/ColumnChoices.tsx'
import { stripOf } from '../table/drawing.ts'
import type { ColumnWords } from '../table/use-column-words.ts'
import type { TableMoves } from '../table/use-place.ts'
import * as m from '#messages'

// What a table's heads are at a desk, in the hand: every column with what it
// holds, and one of them at a time to narrow the list by.

const styles = stylex.create({
  list: { marginInline: `calc(-1 * ${layout.pageGutter})`, marginBlockStart: -16 },
  line: {
    display: 'flex',
    width: '100%',
    minHeight: 64,
    alignItems: 'center',
    gap: 14,
    paddingBlock: 8,
    paddingInlineStart: layout.pageGutter,
    paddingInlineEnd: 12,
    borderBlockEndWidth: 1,
    borderBlockEndStyle: 'solid',
    borderBlockEndColor: tokens.divider,
    textAlign: 'start',
    outline: 'none',
    boxShadow: { default: 'none', ':focus-visible': `inset 0 0 0 2px ${tokens.focusRing}` },
  },
  words: { minWidth: 0, flexGrow: 1 },
  name: { display: 'block', fontWeight: 500 },
  says: {
    display: 'block',
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
    fontSize: 13,
    lineHeight: '19px',
    color: tokens.mutedForeground,
  },
  saysOn: { fontWeight: 600, color: tokens.foreground },
  bits: { width: 126, flexShrink: 0 },
  chevron: { width: 17, height: 17, flexShrink: 0, color: tokens.mutedForeground },
  back: { width: 44, height: 44, marginInlineStart: -14 },
  heading: { display: 'inline-flex', alignItems: 'center' },
  glyph: { width: 20, height: 20 },
  done: { height: 46, width: '100%' },
})

const PIECES = 16

export function FiltersRise({
  open,
  onClose,
  columns,
  facts,
  people,
  total,
  moves,
  words,
}: {
  open: boolean
  onClose: () => void
  columns: readonly Column[]
  facts: readonly Facts[]
  people: number
  /** how many rows are left, said on the key that goes back to them */
  total: number
  moves: TableMoves
  words: ColumnWords
}) {
  const [key, setKey] = useState<string | null>(null)
  const column = columns.find((one) => one.key === key)
  const movedOf = (one: Column) =>
    one.judged === true ? factsOf(facts, movedColumn(one.key)).filled : undefined
  const shut = () => {
    onClose()
    setKey(null)
  }
  return (
    <FolioRise
      open={open}
      title={
        column === undefined ? (
          m.records_filter()
        ) : (
          <span {...stylex.props(styles.heading)}>
            <Button
              variant="ghost"
              size="icon"
              aria-label={m.records_everyColumn()}
              onClick={() => setKey(null)}
              className={stylex.props(styles.back).className}
            >
              <ChevronLeftIcon aria-hidden {...stylex.props(styles.glyph)} />
            </Button>
            {column.name}
          </span>
        )
      }
      onClose={shut}
      foot={
        <Button onClick={shut} className={stylex.props(styles.done).className}>
          {m.records_showMany({ count: total })}
        </Button>
      }
    >
      {column === undefined ? (
        <div {...stylex.props(styles.list)}>
          {columns.map((one) => {
            const held = factsOf(facts, one.key)
            const chosen = moves.place.filter[one.key] ?? null
            const changed = moves.place.filter[movedColumn(one.key)] !== undefined
            return (
              <button
                key={one.key}
                type="button"
                data-column={one.key}
                onClick={() => setKey(one.key)}
                {...stylex.props(styles.line)}
              >
                <span {...stylex.props(styles.words)}>
                  <span {...stylex.props(styles.name)}>{one.name}</span>
                  <span
                    {...stylex.props(styles.says, (chosen !== null || changed) && styles.saysOn)}
                  >
                    {chosen !== null
                      ? words.chosen(one, chosen)
                      : changed
                        ? m.claims_adjusted()
                        : (one.sum?.(held) ?? words.sum(one, held, people))}
                  </span>
                </span>
                <span {...stylex.props(styles.bits)}>
                  <Bits
                    bits={stripOf(one, held, PIECES, chosen)}
                    titleOf={(of) => words.piece(one, held, of)}
                  />
                </span>
                <ChevronRightIcon aria-hidden {...stylex.props(styles.chevron)} />
              </button>
            )
          })}
        </div>
      ) : (
        <ColumnChoices
          column={column}
          facts={factsOf(facts, column.key)}
          moved={movedOf(column)}
          moves={moves}
          words={words}
          titled={false}
        />
      )}
    </FolioRise>
  )
}
