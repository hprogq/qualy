'use client'

import { type ReactNode, useState } from 'react'
import * as stylex from '@stylexjs/stylex'
import { ChevronDownIcon } from 'lucide-react'
import { breakpoints } from '../theme/breakpoints.stylex.ts'
import { tokens } from '../theme/tokens.stylex.ts'

// The first of many, and the rest at a press: a part of a page says what is in
// it, and a long one does not push the next out of sight.

const styles = stylex.create({
  key: {
    display: 'inline-flex',
    minHeight: { default: 32, [breakpoints.phone]: 44 },
    alignItems: 'center',
    gap: 5,
    marginBlockStart: { default: 6, [breakpoints.phone]: 0 },
    padding: 0,
    borderWidth: 0,
    borderRadius: 4,
    fontFamily: 'inherit',
    fontSize: { default: 13.5, [breakpoints.phone]: 15 },
    lineHeight: '20px',
    fontWeight: 500,
    color: { default: tokens.surfaceMutedForeground, ':hover': tokens.foreground },
    backgroundColor: 'transparent',
    outline: 'none',
    boxShadow: { default: 'none', ':focus-visible': `0 0 0 2px ${tokens.focusRing}` },
    cursor: 'pointer',
  },
  glyph: {
    width: 14,
    height: 14,
    transitionProperty: { default: 'transform', '@media (prefers-reduced-motion: reduce)': 'none' },
    transitionDuration: '160ms',
  },
  turned: { transform: 'rotate(180deg)' },
})

/** the key that shows the rest of something, and puts it away again */
export function UnfoldKey({
  open,
  onPress,
  children,
}: {
  readonly open: boolean
  readonly onPress: () => void
  readonly children: ReactNode
}) {
  return (
    <button type="button" aria-expanded={open} onClick={onPress} {...stylex.props(styles.key)}>
      {children}
      <ChevronDownIcon aria-hidden {...stylex.props(styles.glyph, open && styles.turned)} />
    </button>
  )
}

export function Few<One>({
  list,
  most,
  slack = 2,
  words,
  children,
}: {
  readonly list: readonly One[]
  /** as many as are shown before somebody asks for all */
  readonly most: number
  /** a few more than that are shown as well: a key for one more line is no less than the line */
  readonly slack?: number
  readonly words: { readonly all: (count: number) => string; readonly less: string }
  readonly children: (shown: readonly One[]) => ReactNode
}) {
  const [every, setEvery] = useState(false)
  const long = list.length > most + slack
  return (
    <>
      {children(every || !long ? list : list.slice(0, most))}
      {long && (
        <UnfoldKey open={every} onPress={() => setEvery(!every)}>
          {every ? words.less : words.all(list.length)}
        </UnfoldKey>
      )}
    </>
  )
}
