import { type ReactNode, useState } from 'react'
import * as stylex from '@stylexjs/stylex'
import { ArrowDownIcon, ArrowUpIcon, ChevronDownIcon, FunnelIcon, XIcon } from 'lucide-react'
import { Popover, PopoverContent, PopoverTrigger } from '@qualy/ui/popover'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { movedColumn, type TableOrder } from '../../claims-table/columns.ts'
import { Bits } from './Bits.tsx'
import type { Column, Facts } from './column.ts'
import { ColumnWindow } from './ColumnWindow.tsx'
import { piecesFor, stripOf } from './drawing.ts'
import type { Stretch } from './place.ts'
import type { TableMoves } from './use-place.ts'
import type { ColumnWords } from './use-column-words.ts'
import * as m from '#messages'

// The head of a column: its name, which opens everything that can be done
// with it, a strip of what it holds, and the same in a few words - or what it
// was narrowed to, with the way back beside it.

const styles = stylex.create({
  window: { gap: 0, padding: 0, overflow: 'hidden' },
  top: { display: 'flex', minWidth: 0, alignItems: 'center', gap: 12 },
  key: {
    display: 'flex',
    minWidth: 0,
    maxWidth: 'calc(100% + 8px)',
    height: 24,
    alignItems: 'center',
    gap: 2,
    marginInlineStart: -4,
    paddingInline: 4,
    borderRadius: 6,
    fontSize: 13,
    fontWeight: 500,
    color: tokens.foreground,
    backgroundColor: { default: 'transparent', ':hover': tokens.hoverSurface },
    outline: 'none',
    boxShadow: { default: 'none', ':focus-visible': `0 0 0 2px ${tokens.focusRing}` },
    cursor: 'pointer',
  },
  keyOpen: { backgroundColor: tokens.surfaceMuted },
  name: {
    minWidth: 0,
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
  },
  // it holds back some of the rows, or gives them their order
  keyOn: { fontWeight: 600 },
  arrow: { width: 12, height: 12, flexShrink: 0, color: tokens.mutedForeground },
  arrowOn: { width: 14, height: 14, strokeWidth: 2.5, color: tokens.foreground },
  funnel: {
    width: 12,
    height: 12,
    flexShrink: 0,
    marginInlineStart: 3,
    fill: 'currentColor',
    color: tokens.foreground,
  },
  strip: { marginBlockStart: 2 },
  sum: {
    display: 'flex',
    height: 18,
    alignItems: 'center',
    fontSize: 12,
    lineHeight: '18px',
    fontWeight: 400,
    color: tokens.mutedForeground,
  },
  sumOn: { fontWeight: 600, color: tokens.foreground },
  clear: {
    display: 'grid',
    placeItems: 'center',
    flexShrink: 0,
    width: 20,
    height: 18,
    borderRadius: 4,
    color: tokens.foreground,
    outline: 'none',
    boxShadow: { default: 'none', ':focus-visible': `0 0 0 2px ${tokens.focusRing}` },
    cursor: 'pointer',
  },
  clearGlyph: { width: 11, height: 11 },
})

export function ColumnHead({
  column,
  facts,
  moved,
  people,
  order,
  moves,
  words,
  onHide,
  onReset,
  lead,
}: {
  column: Column
  facts: Facts
  /** how many of the claims were determined as something else than was filed */
  moved?: number | undefined
  /** how many people the claims are of */
  people: number
  order: TableOrder
  moves: TableMoves
  words: ColumnWords
  /** leaves the column out; none for one every row needs */
  onHide?: (() => void) | undefined
  /** lets the columns share the room again; none where nobody moved any */
  onReset?: (() => void) | undefined
  /** what stands before the name: the box that takes every row at once */
  lead?: ReactNode
}) {
  const [open, setOpen] = useState(false)
  const chosen = moves.place.filter[column.key] ?? null
  // only the claims determined as something else than was filed
  const changed = moves.place.filter[movedColumn(column.key)] !== undefined
  const narrowed = chosen !== null || changed
  const sorted = order.column === column.key
  const Arrow = sorted ? (order.down ? ArrowDownIcon : ArrowUpIcon) : ChevronDownIcon
  return (
    <>
      <div {...stylex.props(styles.top)}>
        {lead}
        <Popover open={open} onOpenChange={setOpen}>
          <PopoverTrigger asChild>
            <button
              type="button"
              data-testid="column-key"
              {...stylex.props(
                styles.key,
                (narrowed || sorted) && styles.keyOn,
                open && styles.keyOpen,
              )}
            >
              <span {...stylex.props(styles.name)}>{column.name}</span>
              {narrowed && (
                <FunnelIcon
                  role="img"
                  aria-label={m.table_narrowed()}
                  {...stylex.props(styles.funnel)}
                />
              )}
              {(sorted || !narrowed) && (
                <Arrow aria-hidden {...stylex.props(styles.arrow, sorted && styles.arrowOn)} />
              )}
            </button>
          </PopoverTrigger>
          <PopoverContent
            aria-label={column.name}
            align="start"
            width={332}
            fitViewport
            xstyle={styles.window}
          >
            <ColumnWindow
              column={column}
              facts={facts}
              moved={moved}
              order={order}
              moves={moves}
              words={words}
              onHide={onHide}
              onReset={onReset}
              onDone={() => setOpen(false)}
            />
          </PopoverContent>
        </Popover>
      </div>
      <div {...stylex.props(styles.strip)}>
        <Bits
          bits={stripOf(column, facts, piecesFor(column.width), chosen)}
          titleOf={(of) => words.piece(column, facts, of)}
          onPick={(of) => {
            if (of.kind === 'value') moves.toggle(column.key, of.key)
            else if (of.kind === 'stretch') {
              const same =
                chosen !== null &&
                !Array.isArray(chosen) &&
                (chosen as Stretch).from === of.from &&
                (chosen as Stretch).to === of.to
              if (same) moves.clear(column.key)
              else moves.narrow(column.key, { from: of.from, to: of.to })
            }
          }}
        />
      </div>
      <div
        data-testid="column-sum"
        data-chosen={narrowed || undefined}
        {...stylex.props(styles.sum, narrowed && styles.sumOn)}
      >
        <span {...stylex.props(styles.name)}>
          {chosen !== null
            ? words.chosen(column, chosen)
            : changed
              ? m.claims_adjusted()
              : (column.sum?.(facts) ?? words.sum(column, facts, people))}
        </span>
        {narrowed && (
          <button
            type="button"
            aria-label={m.table_clearColumn({ name: column.name })}
            onClick={() => moves.clear(column.key)}
            {...stylex.props(styles.clear)}
          >
            <XIcon aria-hidden {...stylex.props(styles.clearGlyph)} />
          </button>
        )}
      </div>
    </>
  )
}
