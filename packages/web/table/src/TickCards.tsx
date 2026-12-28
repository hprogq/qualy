import type { KeyboardEvent } from 'react'
import * as stylex from '@stylexjs/stylex'
import { CheckIcon } from 'lucide-react'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { waveAt, Words } from '@qualy/ui/outline'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import * as m from '#messages'

// One row of ticks as cards, on the page of the one thing the row is about:
// the same pairs, and a change is told apart the same way.
//
// In the table a tick stands under the name of its column. A card has no such line
// to be read by, so the place of its tick is drawn while it is empty: with nothing
// ticked, the names looked set in from an edge that nobody saw. It is the product's
// own checkbox, or its radio where one of them is chosen and no more.

/** the edge of an empty one: to be seen, and not before the names */
const EMPTY = `color-mix(in srgb, ${tokens.foreground} 26%, ${tokens.surface})`

const styles = stylex.create({
  cards: {
    display: 'grid',
    gridTemplateColumns: {
      default: 'repeat(auto-fill, minmax(148px, 1fr))',
      [breakpoints.phone]: 'repeat(2, minmax(0, 1fr))',
    },
    gap: 8,
  },
  dense: { gridTemplateColumns: 'repeat(auto-fill, minmax(104px, 1fr))' },
  card: {
    display: 'flex',
    boxSizing: 'border-box',
    minWidth: 0,
    minHeight: 44,
    alignItems: 'center',
    gap: 9,
    paddingBlock: 6,
    paddingInline: 12,
    borderWidth: 0,
    borderRadius: 9,
    fontFamily: 'inherit',
    fontSize: 14,
    lineHeight: '20px',
    textAlign: 'start',
    color: 'inherit',
    backgroundColor: { default: 'transparent', ':hover': tokens.hoverSurface },
    boxShadow: {
      default: `inset 0 0 0 1px ${tokens.border}`,
      ':focus-visible': `0 0 0 2px ${tokens.focusRing}`,
    },
    outline: 'none',
    cursor: 'pointer',
  },
  cardDense: { minHeight: { default: 36, [breakpoints.phone]: 44 }, paddingInline: 10 },
  on: {
    fontWeight: 600,
    boxShadow: {
      default: `inset 0 0 0 1.5px ${tokens.foreground}`,
      ':focus-visible': `0 0 0 2px ${tokens.focusRing}`,
    },
  },
  off: {
    color: tokens.mutedForeground,
    backgroundColor: { default: 'transparent', ':hover': 'transparent' },
    cursor: 'default',
  },
  still: { cursor: 'default', backgroundColor: { default: null, ':hover': 'transparent' } },
  seat: { display: 'inline-flex', width: 16, height: 16, flexShrink: 0 },
  tick: { width: 16, height: 16, strokeWidth: 2.25 },
  box: {
    display: 'inline-grid',
    boxSizing: 'border-box',
    width: 16,
    height: 16,
    flexShrink: 0,
    placeItems: 'center',
    borderWidth: 1,
    borderStyle: 'solid',
    borderColor: EMPTY,
    borderRadius: 4,
    backgroundColor: tokens.surface,
  },
  round: { borderRadius: 8 },
  boxOn: {
    borderColor: tokens.primary,
    color: tokens.primaryForeground,
    backgroundColor: tokens.primary,
  },
  // what is not saved yet is told apart in the table by the same green
  boxFresh: {
    borderColor: tokens.successForeground,
    color: tokens.surface,
    backgroundColor: tokens.successForeground,
  },
  boxOff: { opacity: 0.5 },
  mark: { width: 12, height: 12, strokeWidth: 3 },
  dot: { width: 6, height: 6, borderRadius: 3, backgroundColor: 'currentColor' },
  name: {
    minWidth: 0,
    flexGrow: 1,
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
  },
  many: {
    flexShrink: 0,
    fontSize: 12.5,
    fontWeight: 400,
    fontVariantNumeric: 'tabular-nums',
    color: tokens.mutedForeground,
  },
  gone: { flexShrink: 0, fontSize: 12.5, fontWeight: 400, color: tokens.warningForeground },
})

export interface TickCard {
  readonly key: string
  readonly name: string
  readonly on: boolean
  /** it is not saved yet */
  readonly moved?: boolean
  /** there cannot be such a pair */
  readonly disabled?: boolean
  /** why there cannot, or what the number counts */
  readonly why?: string | undefined
  readonly many?: number
}

/** the place of a tick, whether or not it is in it */
function Box({ on, fresh, off, one }: Record<'on' | 'fresh' | 'off' | 'one', boolean>) {
  return (
    <span
      aria-hidden
      data-slot="tick-box"
      {...stylex.props(
        styles.box,
        one && styles.round,
        on && styles.boxOn,
        on && fresh && styles.boxFresh,
        off && styles.boxOff,
      )}
    >
      {on &&
        (one ? <i {...stylex.props(styles.dot)} /> : <CheckIcon {...stylex.props(styles.mark)} />)}
    </span>
  )
}

export function TickCards({
  label,
  cards,
  one = false,
  dense = false,
  onTurn,
}: {
  label: string
  cards: readonly TickCard[]
  /** one of them is chosen, and no more */
  one?: boolean
  /** in a small window, beside other fields */
  dense?: boolean
  /** without it they are read only, and only the ones that are ticked are shown */
  onTurn?: ((key: string) => void) | undefined
}) {
  const shown = onTurn === undefined ? cards.filter(({ on }) => on) : cards
  // the arrows go from one to the next where one is chosen, and Tab to the group
  const free = shown.filter(({ disabled }) => disabled !== true)
  const stop = free.find(({ on }) => on) ?? free[0]
  const step = (event: KeyboardEvent<HTMLElement>) => {
    const by = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[event.key]
    const at = free.findIndex(({ key }) => key === (event.target as HTMLElement).dataset['card'])
    if (by === undefined || at < 0) return
    event.preventDefault()
    const next = free[(at + by + free.length) % free.length]!
    event.currentTarget.querySelector<HTMLElement>(`[data-card="${next.key}"]`)?.focus()
    if (!next.on) onTurn?.(next.key)
  }
  return (
    <div
      role={one ? 'radiogroup' : 'group'}
      aria-label={label}
      {...(one ? { onKeyDown: step } : {})}
      {...stylex.props(styles.cards, dense && styles.dense)}
    >
      {shown.map((card) => {
        const drawn = (
          <>
            {onTurn === undefined ? (
              <CheckIcon aria-hidden {...stylex.props(styles.seat, styles.tick)} />
            ) : (
              <Box
                on={card.on}
                fresh={card.moved === true}
                off={card.disabled === true}
                one={one}
              />
            )}
            <span {...stylex.props(styles.name)}>{card.name}</span>
            {card.moved === true && !card.on ? (
              <span {...stylex.props(styles.gone)}>{m.tickGone()}</span>
            ) : (
              card.many !== undefined &&
              card.many > 0 && (
                <span {...stylex.props(styles.many)}>{m.many({ count: card.many })}</span>
              )
            )}
          </>
        )
        return onTurn === undefined ? (
          <div key={card.key} title={card.why} {...stylex.props(styles.card, styles.still)}>
            {drawn}
          </div>
        ) : (
          <button
            key={card.key}
            type="button"
            data-card={card.key}
            {...(one
              ? { role: 'radio', 'aria-checked': card.on, tabIndex: card === stop ? 0 : -1 }
              : { 'aria-pressed': card.on })}
            aria-label={card.name}
            title={card.why}
            disabled={card.disabled === true}
            onClick={() => onTurn(card.key)}
            {...stylex.props(
              styles.card,
              dense && styles.cardDense,
              card.on && styles.on,
              card.disabled === true && styles.off,
            )}
          >
            {drawn}
          </button>
        )
      })}
    </div>
  )
}

/** as many of them before anybody knows what they are of */
export function TickCardsWait({ cards = 6 }: { cards?: number }) {
  return (
    <div aria-hidden {...stylex.props(styles.cards)}>
      {Array.from({ length: cards }, (_, at) => (
        <div key={at} {...stylex.props(styles.card, styles.still, waveAt(at))}>
          <span {...stylex.props(styles.box, styles.boxOff)} />
          <Words w={[54, 70, 46][at % 3]!} xstyle={styles.name} />
        </div>
      ))}
    </div>
  )
}
