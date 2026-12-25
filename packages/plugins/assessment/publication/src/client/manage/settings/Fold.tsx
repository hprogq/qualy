import { type ReactNode, useId } from 'react'
import * as stylex from '@stylexjs/stylex'
import { ChevronDownIcon } from 'lucide-react'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'

// One part of the settings: its name with what is decided in it while it is
// folded, and the decisions themselves once it is open.

const styles = stylex.create({
  part: { minWidth: 0 },
  ruled: {
    borderBlockStartWidth: 1,
    borderBlockStartStyle: 'solid',
    borderBlockStartColor: tokens.divider,
  },
  heading: { margin: 0, font: 'inherit' },
  key: {
    display: 'flex',
    width: '100%',
    minHeight: { default: 50, [breakpoints.phone]: 56 },
    alignItems: 'center',
    gap: 12,
    padding: 0,
    font: 'inherit',
    textAlign: 'start',
    backgroundColor: 'transparent',
    borderRadius: 6,
    outline: 'none',
    boxShadow: { default: 'none', ':focus-visible': `0 0 0 2px ${tokens.focusRing}` },
    cursor: 'pointer',
  },
  name: { flexShrink: 0, fontWeight: 600 },
  says: {
    minWidth: 0,
    flexGrow: 1,
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
    fontSize: 13,
    textAlign: 'end',
    color: tokens.mutedForeground,
  },
  glyph: {
    width: 16,
    height: 16,
    flexShrink: 0,
    color: tokens.mutedForeground,
    transitionProperty: 'transform',
    transitionDuration: '180ms',
  },
  turned: { transform: 'rotate(180deg)' },
  held: { paddingBlockEnd: 18 },
})

export function Fold({
  name,
  says,
  open,
  first = false,
  onTurn,
  children,
}: {
  name: string
  /** what is decided in it, for whoever does not open it */
  says: string
  open: boolean
  first?: boolean
  onTurn: () => void
  children: ReactNode
}) {
  const id = useId()
  return (
    <section {...stylex.props(styles.part, !first && styles.ruled)}>
      <h3 {...stylex.props(styles.heading)}>
        <button
          type="button"
          aria-expanded={open}
          aria-controls={id}
          onClick={onTurn}
          {...stylex.props(styles.key)}
        >
          <span {...stylex.props(styles.name)}>{name}</span>
          <span {...stylex.props(styles.says)}>{says}</span>
          <ChevronDownIcon aria-hidden {...stylex.props(styles.glyph, open && styles.turned)} />
        </button>
      </h3>
      <div id={id}>{open && <div {...stylex.props(styles.held)}>{children}</div>}</div>
    </section>
  )
}
