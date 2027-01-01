import type { ReactNode } from 'react'
import * as stylex from '@stylexjs/stylex'
import { ArrowRightIcon } from 'lucide-react'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import * as m from '#messages'

const styles = stylex.create({
  row: {
    display: 'flex',
    boxSizing: 'border-box',
    width: '100%',
    minHeight: 52,
    flexWrap: { default: 'nowrap', [breakpoints.phone]: 'wrap' },
    alignItems: 'center',
    columnGap: 16,
    rowGap: 4,
    paddingBlock: 8,
    paddingInline: 14,
    borderBlockEndWidth: 1,
    borderBlockEndStyle: 'solid',
    borderBlockEndColor: tokens.divider,
    fontSize: { default: 14, [breakpoints.phone]: 15 },
    lineHeight: '22px',
    textAlign: 'start',
    backgroundColor: { default: 'transparent', ':hover': tokens.hoverSurface },
    outline: 'none',
    boxShadow: { default: 'none', ':focus-visible': `inset 0 0 0 2px ${tokens.focusRing}` },
    cursor: 'pointer',
  },
  whose: {
    minWidth: 0,
    flexGrow: 0,
    flexShrink: 0,
    flexBasis: { default: 150, [breakpoints.phone]: 'auto' },
  },
  who: { display: 'block', fontWeight: 500 },
  small: {
    display: 'block',
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
    fontSize: 12.5,
    lineHeight: '18px',
    color: tokens.mutedForeground,
  },
  value: {
    minWidth: 0,
    flexGrow: 0,
    flexShrink: 0,
    flexBasis: { default: 128, [breakpoints.phone]: 'auto' },
    marginInlineStart: { default: 0, [breakpoints.phone]: 'auto' },
  },
  was: { color: tokens.mutedForeground },
  arrow: {
    display: 'inline',
    width: 14,
    height: 14,
    marginInline: 5,
    verticalAlign: -2,
    color: tokens.mutedForeground,
  },
  now: { fontWeight: 600 },
  odd: { color: tokens.warningForeground },
  why: {
    minWidth: 0,
    flexGrow: 1,
    flexShrink: 1,
    flexBasis: { default: 120, [breakpoints.phone]: '100%' },
    fontSize: 13,
    lineHeight: '19px',
    color: tokens.surfaceMutedForeground,
    overflowWrap: 'anywhere',
    textWrap: 'var(--q-tidy-wrap)',
  },
  by: {
    display: { default: 'block', [breakpoints.phone]: 'flex' },
    flexShrink: 0,
    flexBasis: { default: 'auto', [breakpoints.phone]: '100%' },
    gap: 8,
    fontSize: 12.5,
    lineHeight: '18px',
    textAlign: { default: 'end', [breakpoints.phone]: 'start' },
    whiteSpace: 'nowrap',
    color: tokens.mutedForeground,
    fontVariantNumeric: 'tabular-nums',
  },
  byLine: { display: 'block' },
})

/** one of the claims something was found in, which opens it */
export function FoundRow({
  who,
  under,
  was,
  now,
  odd = false,
  why,
  by,
  at,
  onOpen,
}: {
  who: string
  /** where they stand, or which claim of theirs it is */
  under: ReactNode
  /** what was filed where it was determined as something else */
  was?: string | null
  now: string
  /** what it says is not what most of the others say */
  odd?: boolean
  why?: ReactNode
  by?: string | null
  at?: string | null
  onOpen: () => void
}) {
  return (
    <button type="button" data-testid="found-claim" onClick={onOpen} {...stylex.props(styles.row)}>
      <span {...stylex.props(styles.whose)}>
        <span {...stylex.props(styles.who)}>{who}</span>
        <span {...stylex.props(styles.small)}>{under}</span>
      </span>
      <span {...stylex.props(styles.value)}>
        {was != null && (
          <>
            <span {...stylex.props(styles.was)}>{was}</span>
            <ArrowRightIcon
              role="img"
              aria-label={m.claims_determined()}
              {...stylex.props(styles.arrow)}
            />
          </>
        )}
        <span {...stylex.props(styles.now, odd && styles.odd)}>{now}</span>
      </span>
      <span {...stylex.props(styles.why)}>{why}</span>
      <span {...stylex.props(styles.by)}>
        {by != null && <span {...stylex.props(styles.byLine)}>{by}</span>}
        {at}
      </span>
    </button>
  )
}
