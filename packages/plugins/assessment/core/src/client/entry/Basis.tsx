import type { ReactNode } from 'react'
import * as stylex from '@stylexjs/stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import * as m from '#messages'

// The clause of the rules a question is scored by, quoted beside the form
// that asks for it.

const styles = stylex.create({
  block: {
    display: 'flex',
    flexDirection: 'column',
    gap: 8,
    borderRadius: `calc(${tokens.radiusLg} + 4px)`,
    backgroundColor: `color-mix(in oklab, ${tokens.surfaceMuted} 60%, transparent)`,
    padding: 14,
  },
  title: {
    fontSize: 14,
    fontWeight: 600,
  },
  clause: {
    borderLeftWidth: 2,
    borderLeftStyle: 'solid',
    borderLeftColor: `color-mix(in oklab, ${tokens.mutedForeground} 30%, transparent)`,
    paddingLeft: 12,
    fontSize: 14,
    lineHeight: 1.625,
    textWrap: 'pretty',
    // a clause keeps the lines it was written in
    whiteSpace: 'pre-line',
    overflowWrap: 'anywhere',
    color: tokens.mutedForeground,
  },
})

/** the rule a question is scored by, or nothing where it names none */
export function Basis({ text }: { text: string | null }) {
  if (text === null) return null
  return (
    <section data-testid="entry-basis" {...stylex.props(styles.block)}>
      <p {...stylex.props(styles.title)}>{m.entry_basis()}</p>
      <p {...stylex.props(styles.clause)}>{text}</p>
    </section>
  )
}

/** what else there is to know of it, in a block like the one over it */
export function AlsoKnown({ name, children }: { name: string; children: ReactNode }) {
  return (
    <section {...stylex.props(styles.block)}>
      <p {...stylex.props(styles.title)}>{name}</p>
      {children}
    </section>
  )
}
