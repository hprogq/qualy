import { Fragment } from 'react'
import * as stylex from '@stylexjs/stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import type { LinePart } from '../../entry/identity.ts'
import { partWord } from './words.ts'
import * as m from '#messages'

// What a claim is called, on one line: the first of its answers as its name,
// the others after it in a quieter hand - two claims of one contest at two
// levels are told apart by the second - and the mark of a result nobody has
// opened yet.

const styles = stylex.create({
  line: {
    display: 'block',
    minWidth: 0,
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
  },
  wraps: { overflow: 'visible', whiteSpace: 'normal', textWrap: 'pretty' },
  more: { marginInlineStart: 5, fontWeight: 400, color: tokens.mutedForeground },
  // under a heading the others are no part of it
  moreUnder: { fontSize: 14, letterSpacing: 'normal', whiteSpace: 'nowrap' },
  fresh: {
    display: 'inline-block',
    width: 6,
    height: 6,
    marginInlineStart: 7,
    borderRadius: 3,
    verticalAlign: 2,
    backgroundColor: tokens.danger,
  },
})

/** a result somebody has not looked at yet */
export function FreshDot({ label }: { label?: string }) {
  return (
    <span
      role="img"
      aria-label={label ?? m.claims_fresh()}
      data-slot="fresh"
      {...stylex.props(styles.fresh)}
    />
  )
}

export function ClaimName({
  name,
  question,
  fresh = false,
  short = false,
  wraps = false,
  xstyle,
}: {
  name: readonly LinePart[]
  /** what it is called where it says nothing about itself yet */
  question: string
  fresh?: boolean
  /** the name alone, where the rest is said elsewhere */
  short?: boolean
  /** as a heading: over several lines where one is not enough, the rest of it small */
  wraps?: boolean
  xstyle?: stylex.StyleXStyles
}) {
  const [first, ...rest] = name
  return (
    <span {...stylex.props(styles.line, wraps && styles.wraps, xstyle)}>
      {first === undefined ? question : partWord(first)}
      {!short &&
        rest.map((part, index) => (
          // a space of its own, for whoever hears the line rather than sees it
          <Fragment key={index}>
            {' '}
            <span {...stylex.props(styles.more, wraps && styles.moreUnder)}>{partWord(part)}</span>
          </Fragment>
        ))}
      {fresh && <FreshDot />}
    </span>
  )
}
