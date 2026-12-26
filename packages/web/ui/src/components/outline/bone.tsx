'use client'

import type { ReactNode } from 'react'
import * as stylex from '@stylexjs/stylex'
import type { StyleXStyles } from '@stylexjs/stylex'

import { tokens } from '../../theme/tokens.stylex.ts'

// The outline of something that is on its way.
//
// An outline is the thing's own shape: what is known without asking - its
// tabs, the names of its columns, its keys - stands there as it is, and only
// what is asked for is grey. So what arrives takes the place of what stood
// for it, and nothing moves. A chart waits as its own cells and rings, a list
// as its rows, fading out where nobody knows yet how many there are. There is
// no grey block for "something large goes here".
//
// It is there from the first frame it stands in: whoever shows one has waited
// already as long as nothing could be shown, and an outline that let itself be
// waited for in turn was a blank place where a page had been. The grey
// breathes, a wave from the top down, which is all that says anything is going
// on.

const REDUCE = '@media (prefers-reduced-motion: reduce)'

const breathe = stylex.keyframes({
  '0%': { opacity: 1 },
  '50%': { opacity: 0.42 },
  '100%': { opacity: 1 },
})

const styles = stylex.create({
  bone: {
    display: 'block',
    flexShrink: 0,
    maxWidth: '100%',
    borderRadius: 5,
    backgroundColor: `color-mix(in oklab, ${tokens.foreground} 9%, transparent)`,
  },
  sized: (width: number | string, height: number) => ({ width, height }),
  round: { borderRadius: '50%' },
  end: { marginInlineStart: 'auto' },
  center: { marginInline: 'auto' },
  outline: {
    display: 'flex',
    minWidth: 0,
    minHeight: 0,
    flexGrow: 1,
    flexShrink: 1,
    flexBasis: 'auto',
    flexDirection: 'column',
  },
  wave: {
    animationName: { default: breathe, [REDUCE]: 'none' },
    animationDuration: '1900ms',
    animationTimingFunction: 'ease-in-out',
    animationIterationCount: 'infinite',
  },
  waveAt: (delay: string) => ({ animationDelay: delay }),
})

/** grey in place of a word, a figure or a mark; a line of text is 12 tall */
export function Bone({
  w,
  h = 12,
  round = false,
  end = false,
  center = false,
  xstyle,
}: {
  w: number | string
  h?: number
  /** a mark or a face */
  round?: boolean
  /** at the end of its room, as a figure is */
  end?: boolean
  center?: boolean
  xstyle?: StyleXStyles
}) {
  return (
    <span
      data-slot="skeleton"
      {...stylex.props(
        styles.bone,
        styles.sized(w, h),
        round && styles.round,
        end && styles.end,
        center && styles.center,
        xstyle,
      )}
    />
  )
}

/** one part of an outline, breathing in its turn: the further down, the later */
export function Wave({
  at,
  children,
  xstyle,
}: {
  at: number
  children: ReactNode
  xstyle?: StyleXStyles
}) {
  return (
    <div {...stylex.props(styles.wave, styles.waveAt(`${String(at * 80)}ms`), xstyle)}>
      {children}
    </div>
  )
}

/** the whole of it, named for whoever cannot see that something is on its way */
export function Outline({
  label,
  children,
  xstyle,
}: {
  /** said once for the outermost; a part inside another says nothing */
  label?: string
  children: ReactNode
  xstyle?: StyleXStyles
}) {
  return (
    <div
      data-slot="outline"
      {...(label === undefined ? {} : { role: 'status', 'aria-label': label })}
      {...stylex.props(styles.outline, xstyle)}
    >
      {children}
    </div>
  )
}
