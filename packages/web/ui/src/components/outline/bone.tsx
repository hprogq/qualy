'use client'

import { type ReactNode, useRef } from 'react'
import * as stylex from '@stylexjs/stylex'
import type { StyleXStyles } from '@stylexjs/stylex'
import { clsx } from 'clsx'

import { tokens } from '../../theme/tokens.stylex.ts'
import { useBegins, useStands } from './standing.ts'
import { useWithin } from './use-within.ts'
import { waveAt } from './wave.ts'

// The outline of something that is on its way.
//
// An outline is the thing's own shape: what is known without asking - its
// tabs, the names of its columns, its keys - stands there as it is, and only
// what is asked for is grey. So what arrives takes the place of what stood
// for it, and nothing moves. A chart waits as its own cells and rings, a list
// as its rows, fading out where nobody knows yet how many there are. There is
// no grey block for "something large goes here".
//
// The outline of a page is there from the first frame it stands in: whoever
// shows one has waited already as long as nothing could be shown, and one that
// let itself be waited for in turn was a blank place where a page had been. A
// part of a page that is there already waits a moment before it says so
// (`Waits`), or every quick answer would be a flash of grey first. The grey
// breathes, a wave from the top down, which is all that says anything is going
// on; the lines between the rows do not.

const REDUCE = '@media (prefers-reduced-motion: reduce)'

const breathe = stylex.keyframes({
  '0%': { opacity: 1 },
  '50%': { opacity: 0.42 },
  '100%': { opacity: 1 },
})
const appear = stylex.keyframes({ from: { opacity: 0 } })

const styles = stylex.create({
  bone: {
    display: 'block',
    flexShrink: 0,
    maxWidth: '100%',
    borderRadius: 5,
    backgroundColor: `color-mix(in oklab, ${tokens.foreground} 9%, transparent)`,
    animationName: { default: breathe, [REDUCE]: 'none' },
    animationDuration: '1900ms',
    animationDelay: 'var(--bone-at, 0ms)',
    animationTimingFunction: 'ease-in-out',
    animationIterationCount: 'infinite',
  },
  sized: (width: number | string, height: number) => ({ width, height }),
  round: { borderRadius: '50%' },
  end: { marginInlineStart: 'auto' },
  center: { marginInline: 'auto' },
  // as tall as the line of words it stands in, whatever that is
  words: {
    display: 'flex',
    minWidth: 0,
    maxWidth: '100%',
    alignItems: 'center',
  },
  wordsEnd: { justifyContent: 'flex-end' },
  outline: {
    display: 'flex',
    minWidth: 0,
    minHeight: 0,
    flexGrow: 1,
    flexShrink: 1,
    flexBasis: 'auto',
    flexDirection: 'column',
  },
  // it waits as long for a reader who asked for less motion, and is then there
  late: {
    animationName: appear,
    animationDuration: { default: '180ms', [REDUCE]: '1ms' },
    animationDelay: '130ms',
    animationTimingFunction: 'ease-out',
    animationFillMode: 'backwards',
  },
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

/**
 * Grey in a line of words: the line is as tall as with the words in it, so
 * nothing under it moves when they come.
 */
export function Words({
  w,
  h = 10,
  end = false,
  xstyle,
}: {
  w: number | string
  h?: number
  end?: boolean
  xstyle?: StyleXStyles
}) {
  return (
    // a line whatever the words it stands for are drawn in
    <span aria-hidden {...stylex.props(xstyle, styles.words, end && styles.wordsEnd)}>
      {'\u200b'}
      <Bone w={w} h={h} />
    </span>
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
  return <div {...stylex.props(waveAt(at), xstyle)}>{children}</div>
}

/**
 * A part of a page on its way: its outline, or a turning mark where nobody
 * knows its shape. An answer that is there within the blink of an eye is not
 * announced, so this is not seen before that.
 */
export function Waits({
  label,
  children,
  xstyle,
  className,
}: {
  label?: string
  children: ReactNode
  xstyle?: StyleXStyles
  /** legacy escape hatch for callers still speaking utilities */
  className?: string | undefined
}) {
  const begins = useBegins()
  const own = useRef<HTMLDivElement>(null)
  useStands()
  useWithin(own)
  const sx = stylex.props(begins && styles.late, xstyle)
  return (
    <div
      ref={own}
      data-slot="waits"
      {...(label === undefined ? {} : { role: 'status', 'aria-label': label })}
      {...sx}
      className={clsx(sx.className, className)}
    >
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
  useStands()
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
