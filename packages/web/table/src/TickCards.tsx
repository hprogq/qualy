import * as stylex from '@stylexjs/stylex'
import { CheckIcon } from 'lucide-react'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { waveAt, Words } from '@qualy/ui/outline'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import * as m from '#messages'

// One row of ticks as cards, on the page of the one thing the row is about:
// the same pairs, and a change is told apart the same way.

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
  fresh: { color: tokens.successForeground },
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

export function TickCards({
  label,
  cards,
  dense = false,
  onTurn,
}: {
  label: string
  cards: readonly TickCard[]
  /** in a small window, beside other fields */
  dense?: boolean
  /** without it they are read only, and only the ones that are ticked are shown */
  onTurn?: ((key: string) => void) | undefined
}) {
  const shown = onTurn === undefined ? cards.filter(({ on }) => on) : cards
  return (
    <div role="group" aria-label={label} {...stylex.props(styles.cards, dense && styles.dense)}>
      {shown.map((card) => {
        const drawn = (
          <>
            <span aria-hidden {...stylex.props(styles.seat, card.moved === true && styles.fresh)}>
              {card.on && <CheckIcon {...stylex.props(styles.tick)} />}
            </span>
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
            aria-pressed={card.on}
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
          <span {...stylex.props(styles.seat)} />
          <Words w={[54, 70, 46][at % 3]!} xstyle={styles.name} />
        </div>
      ))}
    </div>
  )
}
