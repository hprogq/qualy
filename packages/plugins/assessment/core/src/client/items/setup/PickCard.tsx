import type { ReactNode } from 'react'
import * as stylex from '@stylexjs/stylex'
import { CheckIcon } from 'lucide-react'
import { a11yStyles } from '@qualy/ui/visually-hidden'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'

// One of a few ways something may be done: a card with a small picture of it
// at a desk, whose edge says that it is chosen, and a line of a list in the
// hand. The whole of it is what is pressed.

const LINE = `color-mix(in oklab, ${tokens.foreground} 22%, transparent)`

const styles = stylex.create({
  card: {
    position: 'relative',
    display: 'flex',
    boxSizing: 'border-box',
    minWidth: 0,
    borderRadius: { default: 18, [breakpoints.phone]: 0 },
    borderBlockEndWidth: { default: 0, [breakpoints.phone]: 1 },
    borderBlockEndStyle: 'solid',
    borderBlockEndColor: tokens.divider,
    backgroundColor: { default: tokens.surface, [breakpoints.phone]: 'transparent' },
    boxShadow: {
      default: `0 0 0 1px ${tokens.border}`,
      ':hover': `0 0 0 1px ${LINE}`,
      ':has(:focus-visible)': `0 0 0 2px ${tokens.surface}, 0 0 0 4px ${tokens.focusRing}`,
      [breakpoints.phone]: {
        default: 'none',
        ':hover': 'none',
        ':has(:focus-visible)': `0 0 0 2px ${tokens.focusRing}`,
      },
    },
    transitionProperty: 'box-shadow',
    transitionDuration: '180ms',
    cursor: 'pointer',
  },
  chosen: {
    boxShadow: {
      default: `0 0 0 1.75px ${tokens.foreground}`,
      ':hover': `0 0 0 1.75px ${tokens.foreground}`,
      ':has(:focus-visible)': `0 0 0 1.75px ${tokens.foreground}, 0 0 0 4px ${tokens.focusRing}`,
      [breakpoints.phone]: {
        default: 'none',
        ':hover': 'none',
        ':has(:focus-visible)': `0 0 0 2px ${tokens.focusRing}`,
      },
    },
  },
  // it cannot be chosen; the one that is stands as it does
  off: { cursor: 'default', opacity: 0.5 },
  tall: {
    flexDirection: { default: 'column', [breakpoints.phone]: 'row' },
    alignItems: { default: 'flex-start', [breakpoints.phone]: 'center' },
    gap: { default: 0, [breakpoints.phone]: 14 },
    paddingBlock: { default: '22px 20px', [breakpoints.phone]: '13px 14px' },
    paddingInline: { default: 20, [breakpoints.phone]: 0 },
  },
  low: {
    alignItems: 'center',
    gap: 14,
    paddingBlock: { default: 16, [breakpoints.phone]: '13px 14px' },
    paddingInline: { default: 18, [breakpoints.phone]: 0 },
  },
  picture: { display: { default: 'block', [breakpoints.phone]: 'none' }, flexShrink: 0 },
  words: { display: 'block', minWidth: 0, flexGrow: 1 },
  wordsTall: { marginBlockStart: { default: 18, [breakpoints.phone]: 0 } },
  name: {
    display: 'block',
    fontSize: { default: 15, [breakpoints.phone]: 16 },
    lineHeight: { default: '22px', [breakpoints.phone]: '23px' },
    fontWeight: 600,
  },
  says: {
    display: 'block',
    marginBlockStart: { default: 2, [breakpoints.phone]: 0 },
    fontSize: { default: 13, [breakpoints.phone]: 14 },
    lineHeight: '20px',
    color: tokens.mutedForeground,
    textWrap: 'pretty',
  },
  radio: {
    width: { default: 18, [breakpoints.phone]: 22 },
    height: { default: 18, [breakpoints.phone]: 22 },
    boxSizing: 'border-box',
    flexShrink: 0,
    borderRadius: '50%',
    boxShadow: `inset 0 0 0 1.5px ${LINE}`,
  },
  radioOn: {
    boxShadow: {
      default: `inset 0 0 0 5.5px ${tokens.foreground}`,
      [breakpoints.phone]: `inset 0 0 0 6.5px ${tokens.foreground}`,
    },
  },
  corner: {
    position: { default: 'absolute', [breakpoints.phone]: 'static' },
    insetInlineEnd: 16,
    insetBlockStart: 16,
  },
  box: {
    display: 'grid',
    width: { default: 18, [breakpoints.phone]: 22 },
    height: { default: 18, [breakpoints.phone]: 22 },
    boxSizing: 'border-box',
    flexShrink: 0,
    placeItems: 'center',
    borderRadius: 5.5,
    color: tokens.primaryForeground,
    boxShadow: `inset 0 0 0 1.5px ${LINE}`,
  },
  boxOn: { boxShadow: 'none', backgroundColor: tokens.foreground },
  check: { width: 12, height: 12, strokeWidth: 3.4 },
})

export function PickCard({
  type,
  group,
  value,
  chosen,
  disabled = false,
  picture,
  name,
  says,
  onPick,
}: {
  /** one of them, or as many of them as apply */
  type: 'radio' | 'checkbox'
  /** what those it is among are held together by */
  group: string
  value: string
  chosen: boolean
  disabled?: boolean
  picture: ReactNode
  name: string
  says: string
  onPick: (chosen: boolean) => void
}) {
  const tall = type === 'radio'
  return (
    <label
      data-enters=""
      data-pick={value}
      data-chosen={chosen || undefined}
      {...stylex.props(
        styles.card,
        tall ? styles.tall : styles.low,
        chosen && styles.chosen,
        disabled && !chosen && styles.off,
      )}
    >
      <input
        type={type}
        name={group}
        value={value}
        checked={chosen}
        disabled={disabled}
        onChange={(event) => onPick(event.currentTarget.checked)}
        {...stylex.props(a11yStyles.visuallyHidden)}
      />
      <span aria-hidden {...stylex.props(styles.picture)}>
        {picture}
      </span>
      <span {...stylex.props(styles.words, tall && styles.wordsTall)}>
        <span {...stylex.props(styles.name)}>{name}</span>
        <span {...stylex.props(styles.says)}>{says}</span>
      </span>
      {tall ? (
        <span
          aria-hidden
          {...stylex.props(styles.radio, styles.corner, chosen && styles.radioOn)}
        />
      ) : (
        <span aria-hidden {...stylex.props(styles.box, chosen && styles.boxOn)}>
          {chosen && <CheckIcon {...stylex.props(styles.check)} />}
        </span>
      )}
    </label>
  )
}
