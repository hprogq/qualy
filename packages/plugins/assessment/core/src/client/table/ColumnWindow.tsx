import { useRef } from 'react'
import * as stylex from '@stylexjs/stylex'
import { Checkbox } from '@qualy/ui/checkbox'
import { PopoverContent } from '@qualy/ui/popover'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { isScaled, type TableOrder } from '../../claims-table/columns.ts'
import { Bits } from './Bits.tsx'
import type { Column, Facts } from './column.ts'
import { stripOf } from './drawing.ts'
import type { Stretch } from './place.ts'
import { RangeFields } from './RangeFields.tsx'
import type { ColumnWords } from './use-column-words.ts'
import type { TableMoves } from './use-place.ts'
import { kindWord } from './words.ts'
import * as m from '#messages'

// Everything one column can be asked: what it holds and how often, what lies
// where on its scale, only some of it, and the claims in its order.

const styles = stylex.create({
  window: { gap: 0, padding: 0, overflow: 'hidden' },
  top: { paddingBlockStart: 14, paddingBlockEnd: 6, paddingInline: 16 },
  title: { display: 'flex', alignItems: 'baseline', gap: 8 },
  name: { minWidth: 0, fontSize: 14, fontWeight: 600, overflowWrap: 'anywhere' },
  kind: { flexShrink: 0, fontSize: 12.5, color: tokens.mutedForeground },
  drawing: { marginBlockStart: 10, touchAction: 'none', userSelect: 'none' },
  ends: {
    display: 'flex',
    justifyContent: 'space-between',
    gap: 12,
    marginBlockStart: 2,
    fontSize: 12,
    lineHeight: '18px',
    color: tokens.mutedForeground,
  },
  facts: {
    display: 'grid',
    gridTemplateColumns: 'repeat(2, minmax(0, 1fr))',
    columnGap: 22,
    marginBlockStart: 6,
    marginBlockEnd: 10,
    fontSize: 13,
  },
  fact: { display: 'flex', minHeight: 26, alignItems: 'center', gap: 8 },
  factName: { flexShrink: 0, color: tokens.mutedForeground },
  factSays: {
    minWidth: 0,
    marginInlineStart: 'auto',
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
    fontWeight: 500,
    fontVariantNumeric: 'tabular-nums',
  },
  range: { paddingBlockEnd: 10 },
  values: {
    maxHeight: 272,
    overflowY: 'auto',
    overscrollBehavior: 'contain',
    paddingInline: 8,
    paddingBlockEnd: 6,
  },
  value: {
    display: 'flex',
    minHeight: 34,
    alignItems: 'center',
    gap: 10,
    paddingInline: 8,
    borderRadius: 7,
    fontSize: 14,
    backgroundColor: { default: 'transparent', ':hover': tokens.hoverSurface },
    cursor: 'pointer',
  },
  valueName: {
    minWidth: 0,
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
  },
  many: {
    marginInlineStart: 'auto',
    flexShrink: 0,
    fontSize: 13,
    color: tokens.mutedForeground,
    fontVariantNumeric: 'tabular-nums',
  },
  more: {
    margin: 0,
    paddingBlock: 6,
    paddingInline: 8,
    fontSize: 12.5,
    lineHeight: '18px',
    color: tokens.mutedForeground,
  },
  foot: {
    display: 'flex',
    gap: 4,
    padding: 8,
    borderBlockStartWidth: 1,
    borderBlockStartStyle: 'solid',
    borderBlockStartColor: tokens.divider,
  },
  act: {
    flexGrow: 1,
    flexShrink: 1,
    flexBasis: '0%',
    height: 34,
    borderRadius: 8,
    fontSize: 13,
    textAlign: 'center',
    color: tokens.foreground,
    backgroundColor: { default: 'transparent', ':hover': tokens.hoverSurface },
    outline: 'none',
    boxShadow: { default: 'none', ':focus-visible': `inset 0 0 0 2px ${tokens.focusRing}` },
    cursor: 'pointer',
  },
  actOn: { fontWeight: 600, backgroundColor: tokens.surfaceMuted },
})

/** a scale is drawn in as many pieces as it was counted in */
const PIECES = 48

function Fact({ name, says }: { name: string; says: string }) {
  return (
    <div {...stylex.props(styles.fact)}>
      <dt {...stylex.props(styles.factName)}>{name}</dt>
      <dd {...stylex.props(styles.factSays)}>{says}</dd>
    </div>
  )
}

/** the scale drawn large: a piece pressed, or a run of them drawn over, is what the column is narrowed to */
function Scale({
  column,
  facts,
  stretch,
  words,
  onChange,
}: {
  column: Column
  facts: Facts
  stretch: Stretch | null
  words: ColumnWords
  onChange: (next: Stretch | null) => void
}) {
  const { scale } = facts
  const from = useRef<number | null>(null)
  if (scale === null) return null
  const bits = stripOf(column, facts, PIECES, stretch)
  const at = (target: EventTarget | null) => {
    const piece = target instanceof Element ? target.closest('[data-bit]') : null
    return piece === null ? null : Number(piece.getAttribute('data-bit'))
  }
  const run = (a: number, b: number): Stretch | null => {
    const [first, last] = [bits[Math.min(a, b)]?.of, bits[Math.max(a, b)]?.of]
    return first?.kind === 'stretch' && last?.kind === 'stretch'
      ? { from: first.from, to: last.to }
      : null
  }
  return (
    <>
      <div
        {...stylex.props(styles.drawing)}
        onPointerDown={(event) => {
          if (event.button !== 0) return
          from.current = at(event.target)
        }}
        onPointerUp={(event) => {
          const began = from.current
          from.current = null
          // the pointer may have left the piece it is over; the page knows which that is
          const ended = at(document.elementFromPoint(event.clientX, event.clientY)) ?? began
          if (began === null || ended === null) return
          const next = run(began, ended)
          const same = next?.from === stretch?.from && next?.to === stretch?.to
          onChange(same ? null : next)
        }}
      >
        <Bits bits={bits} size="large" titleOf={(of) => words.piece(column, facts, of)} />
      </div>
      <div {...stylex.props(styles.ends)}>
        <span>{words.amount(column, scale.least)}</span>
        <span>{words.amount(column, scale.most)}</span>
      </div>
      <dl {...stylex.props(styles.facts)}>
        {column.kind !== 'moment' && (
          <Fact name={m.table_middle()} says={words.amount(column, scale.middle)} />
        )}
        {column.field === true && facts.blank > 0 && (
          <Fact name={m.table_blank()} says={words.count(facts.blank)} />
        )}
      </dl>
    </>
  )
}

export function ColumnWindow({
  column,
  facts,
  order,
  moves,
  words,
  onHide,
  onDone,
}: {
  column: Column
  facts: Facts
  order: TableOrder
  moves: TableMoves
  words: ColumnWords
  onHide?: (() => void) | undefined
  onDone: () => void
}) {
  const chosen = moves.place.filter[column.key] ?? null
  const values = Array.isArray(chosen) ? (chosen as readonly string[]) : []
  const stretch = chosen !== null && !Array.isArray(chosen) ? (chosen as Stretch) : null
  // one chosen before that the other columns no longer let through still stands, to be let go of
  const gone = values.filter((value) => !facts.values.some((one) => one.key === value))
  const listed = [...gone.map((key) => ({ key, many: 0 })), ...facts.values]
  const scaled = isScaled(column.kind)
  const put = (down: boolean) => {
    moves.go({ sort: { column: column.key, down } })
    onDone()
  }
  const here = (down: boolean) => order.column === column.key && order.down === down
  return (
    <PopoverContent
      aria-label={column.name}
      align="start"
      width={332}
      fitViewport
      xstyle={styles.window}
    >
      <div {...stylex.props(styles.top)}>
        <div {...stylex.props(styles.title)}>
          <span {...stylex.props(styles.name)}>{column.name}</span>
          {column.field === true && (
            <span {...stylex.props(styles.kind)}>{kindWord(column.kind)}</span>
          )}
        </div>
        {scaled && (
          <>
            <Scale
              column={column}
              facts={facts}
              stretch={stretch}
              words={words}
              onChange={(next) =>
                next === null ? moves.clear(column.key) : moves.narrow(column.key, next)
              }
            />
            <div {...stylex.props(styles.range)}>
              <RangeFields
                column={column}
                stretch={stretch}
                onChange={(next) =>
                  next === null ? moves.clear(column.key) : moves.narrow(column.key, next)
                }
              />
            </div>
          </>
        )}
      </div>
      {!scaled && (
        <div role="group" aria-label={column.name} {...stylex.props(styles.values)}>
          {listed.map(({ key, many }) => (
            <label key={key} data-value={key} {...stylex.props(styles.value)}>
              <Checkbox
                checked={values.includes(key)}
                onCheckedChange={() => moves.toggle(column.key, key)}
              />
              <span {...stylex.props(styles.valueName)}>{words.value(column, key)}</span>
              <span {...stylex.props(styles.many)}>{words.count(many)}</span>
            </label>
          ))}
          {facts.kinds > facts.values.length && (
            <p {...stylex.props(styles.more)}>
              {m.table_moreValues({ count: facts.kinds - facts.values.length })}
            </p>
          )}
          {listed.length === 0 && <p {...stylex.props(styles.more)}>{m.table_nothing()}</p>}
          {facts.blank > 0 && (
            <p {...stylex.props(styles.more)}>{m.table_blankMany({ count: facts.blank })}</p>
          )}
        </div>
      )}
      <div {...stylex.props(styles.foot)}>
        {[false, true].map((down) => (
          <button
            key={String(down)}
            type="button"
            aria-pressed={here(down)}
            onClick={() => put(down)}
            {...stylex.props(styles.act, here(down) && styles.actOn)}
          >
            {(down ? m.table_descending : m.table_ascending)()}
          </button>
        ))}
        {onHide !== undefined && (
          <button
            type="button"
            onClick={() => {
              onHide()
              onDone()
            }}
            {...stylex.props(styles.act)}
          >
            {m.table_hide()}
          </button>
        )}
      </div>
    </PopoverContent>
  )
}
