import * as stylex from '@stylexjs/stylex'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import * as m from '#messages'

// Said beside a file that came with another claim of the same person as
// well: it leads there, and where there are several to all of them.

const styles = stylex.create({
  key: {
    position: 'relative',
    padding: 0,
    fontSize: { default: 13, [breakpoints.phone]: 14.5 },
    lineHeight: '21px',
    textAlign: 'start',
    color: tokens.warningForeground,
    textDecorationLine: 'underline',
    textDecorationColor: `color-mix(in oklab, ${tokens.warningForeground} 35%, transparent)`,
    textUnderlineOffset: 3,
    borderRadius: 4,
    outline: 'none',
    boxShadow: { default: 'none', ':focus-visible': `0 0 0 2px ${tokens.focusRing}` },
    cursor: 'pointer',
    // as large as a finger to whoever reaches for it
    '::after': {
      content: '""',
      position: 'absolute',
      insetInline: -4,
      insetBlock: { default: 0, [breakpoints.phone]: -10 },
    },
  },
})

export function SharedNote({
  entries,
  onOpen,
  onAll,
}: {
  /** the others that came with it */
  entries: readonly string[]
  onOpen: (entryId: string) => void
  onAll: () => void
}) {
  const [one] = entries
  if (one === undefined) return null
  const several = entries.length > 1
  return (
    <button
      type="button"
      onClick={() => (several ? onAll() : onOpen(one))}
      {...stylex.props(styles.key)}
    >
      {several ? m.bench_filesUsed({ count: entries.length }) : m.bench_fileUsed()}
    </button>
  )
}
