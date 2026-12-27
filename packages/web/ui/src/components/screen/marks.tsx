import * as stylex from '@stylexjs/stylex'
import type { ComponentProps, ReactNode } from 'react'
import { tokens } from '../../theme/tokens.stylex.ts'

// Small things said beside others: where something stands, and what it is.

const styles = stylex.create({
  // ---- states and tags -------------------------------------------------
  status: {
    display: 'inline-flex',
    minWidth: 0,
    alignItems: 'center',
    gap: 6,
    fontSize: 12.5,
    color: tokens.mutedForeground,
  },
  statusWord: {
    // the word is what a state is set by beside other words: left to the
    // first thing in it, the line was the foot of the dot
    alignSelf: 'baseline',
    minWidth: 0,
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
  },
  statusWarn: { color: tokens.warningForeground },
  statusBad: { color: tokens.danger },
  dot: { width: 6, height: 6, flexShrink: 0, borderRadius: '9999px' },
  dotOk: { backgroundColor: tokens.success },
  dotWarn: { backgroundColor: tokens.warning },
  dotBad: { backgroundColor: tokens.danger },
  // not on, and nothing wrong with that: a place kept for it
  dotOff: {
    boxShadow: `inset 0 0 0 1.5px color-mix(in oklab, ${tokens.foreground} 38%, transparent)`,
  },
  tag: {
    display: 'inline-flex',
    flexShrink: 0,
    alignItems: 'center',
    height: 20,
    paddingInline: 7,
    borderRadius: 5,
    backgroundColor: tokens.surfaceMuted,
    fontSize: 11,
    fontWeight: 400,
    whiteSpace: 'nowrap',
    color: tokens.surfaceMutedForeground,
  },
  tagOutline: {
    backgroundColor: 'transparent',
    boxShadow: `inset 0 0 0 1px ${tokens.border}`,
    color: tokens.mutedForeground,
  },
})

export type DotTone = 'ok' | 'warn' | 'bad' | 'off'

/** the dot of a state by itself, where the word for it is said elsewhere */
export function Dot({ tone, label }: { tone: DotTone; label?: string }) {
  return (
    <span
      data-tone={tone}
      {...(label === undefined ? { 'aria-hidden': true } : { role: 'img', 'aria-label': label })}
      {...stylex.props(
        styles.dot,
        tone === 'ok' && styles.dotOk,
        tone === 'warn' && styles.dotWarn,
        tone === 'bad' && styles.dotBad,
        tone === 'off' && styles.dotOff,
      )}
    />
  )
}

/**
 * A state, as a word with a dot before it.
 *
 * Nothing is marked while nothing is wrong: `plain` is the word alone, so a
 * column of "enabled" stays quiet and the one "disabled" in it is what is
 * seen. Amber is for what wants attention, red for what is off or failed,
 * and an empty ring for what has simply not been turned on.
 */
export function Status({
  tone = 'plain',
  children,
  ...rest
}: {
  tone?: 'plain' | DotTone
  children: ReactNode
} & Omit<ComponentProps<'span'>, 'className' | 'style' | 'children'>) {
  return (
    <span
      {...rest}
      data-tone={tone}
      {...stylex.props(
        styles.status,
        tone === 'warn' && styles.statusWarn,
        tone === 'bad' && styles.statusBad,
      )}
    >
      {tone !== 'plain' && <Dot tone={tone} />}
      <span {...stylex.props(styles.statusWord)}>{children}</span>
    </span>
  )
}

/** a small word in a box: a kind, a provenance - never a state, which is a dot */
export function Tag({ outline = false, children }: { outline?: boolean; children: ReactNode }) {
  return <span {...stylex.props(styles.tag, outline && styles.tagOutline)}>{children}</span>
}
