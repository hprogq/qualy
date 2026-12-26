import { type ReactNode, useId, useState } from 'react'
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
  // as tall as what it holds, and none at all while it is folded: the way
  // between the two is a movement, so whoever opened it sees what went where
  room: {
    display: 'grid',
    gridTemplateRows: '0fr',
    visibility: 'hidden',
    transitionProperty: {
      default: 'grid-template-rows, visibility',
      '@media (prefers-reduced-motion: reduce)': 'none',
    },
    transitionDuration: '220ms',
    transitionTimingFunction: 'cubic-bezier(0.22, 0.61, 0.36, 1)',
  },
  roomOpen: { gridTemplateRows: '1fr', visibility: 'visible' },
  // the ring of a control at the edge is not cut off with it
  inner: { minHeight: 0, marginInline: -8, paddingInline: 8, overflow: 'hidden' },
  held: { paddingBlock: '2px 18px' },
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
  // what was never opened is not drawn; what was stays as it was left
  const [drawn, setDrawn] = useState(open)
  if (open && !drawn) setDrawn(true)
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
      <div id={id} inert={!open} {...stylex.props(styles.room, open && styles.roomOpen)}>
        <div {...stylex.props(styles.inner)}>
          {drawn && <div {...stylex.props(styles.held)}>{children}</div>}
        </div>
      </div>
    </section>
  )
}
