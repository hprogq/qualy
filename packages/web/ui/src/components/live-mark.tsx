'use client'

import type { ComponentProps, ReactNode } from 'react'
import * as stylex from '@stylexjs/stylex'

import { tokens } from '../theme/tokens.stylex.ts'
import { Tooltip, TooltipContent, TooltipTrigger } from './tooltip.tsx'
import { VisuallyHidden } from '../lib/visually-hidden.tsx'

// The mark that says a screen is keeping time with something that moves
// while it is read - a round being reviewed, an account being scored - and
// that it has lost the line when it has.
//
// That a line holds is how it should be, and takes no word and no colour:
// three small pieces, which rise once whenever something comes in. Only a
// line that is down says so in words.
//
// Only where the screen really follows along. A screen that polls, or whose
// subject no longer moves, draws no mark at all: saying "live" there, or
// "provisional" in its place, would promise changes nobody sends. A screen
// that will follow but has not been heard from yet is connecting, and says so
// only once that takes longer than it should: its place is kept from the
// first frame, and the word that it is live comes up in it. Said at once, the
// mark was a grey word on every page that opened, gone again before it could
// be read.
//
// Text-free like the rest of this package: the caller says the words for
// each state.

export type LiveState = 'connecting' | 'live' | 'reconnecting' | 'waiting'

/**
 * What a screen that follows a channel knows of its line, in the shape the
 * web runtime's `useLiveChannel` answers with.
 */
export interface LiveLine {
  /** a word has arrived on the connection open now */
  readonly live: boolean
  /**
   * the line is down for real, rather than between a connection that lasted
   * and its planned re-dial
   */
  readonly lost: boolean
  /** the line has carried a word since the screen opened it */
  readonly heard: boolean
  /** every seat on the server is taken, and the line is waiting for one */
  readonly waiting: boolean
}

/**
 * The state to show for a screen's line.
 *
 * Every rule is the channel's, since only it knows when it dialled, how long
 * a connection lived and whether anything ever arrived: a connection that
 * failed or ended before it proved steady, or a dial left unanswered past
 * its allowance, is lost; the planned renewal after one that lasted is not;
 * and a line that has never carried a word is not reconnecting, it was
 * never live: it is connecting while its first dial is out, and says
 * nothing once that dial failed - the screen goes on by asking. A line
 * waiting for a seat says so whether or not it was ever live: the reader
 * may be holding the others open in tabs of their own.
 * `null` in, nothing out: the screen does not follow, or its subject no
 * longer moves.
 */
export function liveStateOf(line: LiveLine | null): LiveState | null {
  if (line === null) return null
  if (line.waiting) return 'waiting'
  if (!line.heard) return line.lost ? null : 'connecting'
  return line.live || !line.lost ? 'live' : 'reconnecting'
}

const rise = stylex.keyframes({
  '0%, 100%': { transform: 'scaleY(1)' },
  '40%': { transform: 'scaleY(1.7)' },
})

/** back and forth while a line is sought */
const seek = stylex.keyframes({
  '0%, 60%, 100%': { opacity: 0.35 },
  '30%': { opacity: 1 },
})

const comeUp = stylex.keyframes({ from: { opacity: 0 } })

const REDUCE = '@media (prefers-reduced-motion: reduce)'

const styles = stylex.create({
  mark: {
    display: 'inline-flex',
    minWidth: 0,
    height: 28,
    flexShrink: 0,
    alignItems: 'center',
    gap: 8,
    paddingInline: 6,
    borderRadius: 7,
    fontSize: 13,
    whiteSpace: 'nowrap',
    color: tokens.surfaceMutedForeground,
    outline: 'none',
    boxShadow: { default: 'none', ':focus-visible': `0 0 0 2px ${tokens.focusRing}` },
    cursor: 'default',
  },
  // three of the small pieces everything here is counted in
  pieces: { display: 'flex', height: 12, flexShrink: 0, alignItems: 'center', gap: 2 },
  piece: {
    width: 3,
    borderRadius: 1,
    backgroundColor: tokens.mutedForeground,
    transitionProperty: { default: 'height, background-color', [REDUCE]: 'none' },
    transitionDuration: '260ms',
  },
  low: { height: 5 },
  high: { height: 11 },
  middle: { height: 7 },
  faint: { backgroundColor: `color-mix(in oklab, ${tokens.mutedForeground} 40%, transparent)` },
  flat: {
    height: 3,
    backgroundColor: tokens.warning,
    animationName: { default: seek, [REDUCE]: 'none' },
    animationDuration: '1.5s',
    animationIterationCount: 'infinite',
  },
  // something has just come in: they rise once, one after the other
  rises: {
    animationName: { default: rise, [REDUCE]: 'none' },
    animationDuration: '420ms',
    animationTimingFunction: 'ease-in-out',
  },
  after: (ms: number) => ({ animationDelay: `${String(ms)}ms` }),
  words: {
    minWidth: 0,
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    animationName: comeUp,
    animationDuration: { default: '240ms', [REDUCE]: '1ms' },
    animationFillMode: 'backwards',
  },
})

const HEIGHTS = ['low', 'high', 'middle'] as const

export function LiveMark({
  state,
  hint,
  beat = 0,
  side = 'top',
  children,
  ...props
}: Omit<ComponentProps<'span'>, 'className' | 'style' | 'children'> & {
  state: LiveState
  /** what the state is called; drawn only where the line is not what it should be */
  children: ReactNode
  /**
   * A line more about the state, for whoever looks closer: shown with its
   * name on hover and focus. Never a step the reader must take.
   */
  hint?: ReactNode
  /** another number each time something came in over the line */
  beat?: number
  /** where what it says of itself stands */
  side?: ComponentProps<typeof TooltipContent>['side']
}) {
  const live = state === 'live'
  const sought = state === 'reconnecting' || state === 'waiting'
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        {/* a status, so a reader who cannot see it hears the line come and go */}
        <span
          role="status"
          tabIndex={0}
          data-state={state}
          {...props}
          {...stylex.props(styles.mark)}
        >
          <span key={beat} aria-hidden {...stylex.props(styles.pieces)}>
            {HEIGHTS.map((height, at) => (
              <span
                key={height}
                {...stylex.props(
                  styles.piece,
                  styles[height],
                  state === 'connecting' && styles.faint,
                  sought && styles.flat,
                  live && beat > 0 && styles.rises,
                  (sought || beat > 0) && styles.after(at * (sought ? 180 : 90)),
                )}
              />
            ))}
          </span>
          {sought ? (
            <span {...stylex.props(styles.words)}>{children}</span>
          ) : (
            <VisuallyHidden>{children}</VisuallyHidden>
          )}
          {hint !== undefined && <VisuallyHidden>{hint}</VisuallyHidden>}
        </span>
      </TooltipTrigger>
      <TooltipContent side={side}>
        {children}
        {hint !== undefined && <div>{hint}</div>}
      </TooltipContent>
    </Tooltip>
  )
}
