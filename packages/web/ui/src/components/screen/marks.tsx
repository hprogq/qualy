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
  // ---- a row of words with a rule between them -------------------------
  metaLine: {
    display: 'flex',
    minWidth: 0,
    flexWrap: 'wrap',
    alignItems: 'center',
    columnGap: 8,
    rowGap: 2,
    fontSize: 12,
    fontVariantNumeric: 'tabular-nums',
    color: tokens.mutedForeground,
  },
  metaItem: { display: 'contents' },
  metaRule: {
    width: 1,
    height: 10,
    flexShrink: 0,
    backgroundColor: `color-mix(in oklab, ${tokens.foreground} 12%, transparent)`,
  },
})

export type DotTone = 'ok' | 'warn' | 'bad'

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
      )}
    />
  )
}

/**
 * A state, as a word with a dot before it.
 *
 * Nothing is marked while nothing is wrong: `plain` is the word alone, so a
 * column of "enabled" stays quiet and the one "disabled" in it is what is
 * seen. Amber is for what wants attention, red for what is off or failed.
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

/** a few quiet words with a hairline between them, under a name */
export function MetaLine({ items }: { items: readonly ReactNode[] }) {
  const said = items.filter((item) => item !== null && item !== undefined && item !== '')
  return (
    <span {...stylex.props(styles.metaLine)}>
      {said.map((item, index) => (
        <span key={index} {...stylex.props(styles.metaItem)}>
          {index > 0 && <span aria-hidden {...stylex.props(styles.metaRule)} />}
          <span>{item}</span>
        </span>
      ))}
    </span>
  )
}
