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
    padding: 16,
  },
  blockCompact: {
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

/** nothing where the question names no clause */
export function Basis({ text, compact = false }: { text: string | null; compact?: boolean }) {
  if (text === null) return null
  return (
    <section
      data-testid="entry-basis"
      {...stylex.props(styles.block, compact && styles.blockCompact)}
    >
      <p {...stylex.props(styles.title)}>{m.entry_basis()}</p>
      <p {...stylex.props(styles.clause)}>{text}</p>
    </section>
  )
}
