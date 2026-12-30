import { type ReactNode, useState } from 'react'
import * as stylex from '@stylexjs/stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { rounds as at } from './rounds.stylex.ts'

// Where the others stand: down a side of the page, or, while there are only a
// few of them, on a card in a corner of it, so that a page with one round in
// front and one long past is not half empty. Where there is no room for
// either they go under the round.

const styles = stylex.create({
  side: {
    // the names in it that lie over its lines do not lie over the sheet beside it
    isolation: 'isolate',
    display: 'flex',
    minWidth: 0,
    minHeight: 0,
    flexDirection: 'column',
    // under the round it is as long as it comes to, and in the middle of the sheet
    width: { default: null, [at.under]: '100%' },
    maxWidth: { default: null, [at.under]: 640 },
    marginInline: { default: null, [at.under]: 'auto' },
  },
  seek: {
    flexShrink: 0,
    paddingBlock: '18px 4px',
    paddingInline: { default: 26, [at.close]: 20, [at.under]: 26 },
  },
  goes: {
    position: 'relative',
    display: 'flex',
    minHeight: 0,
    flexGrow: 1,
    flexShrink: 1,
    flexBasis: { default: '0%', [at.under]: 'auto' },
    flexDirection: 'column',
    paddingInline: { default: 26, [at.close]: 20, [at.under]: 26 },
    overflowX: { default: 'hidden', [at.under]: 'visible' },
    overflowY: { default: 'auto', [at.under]: 'visible' },
    overscrollBehaviorY: 'contain',
    scrollbarWidth: 'thin',
    scrollbarColor: `${tokens.border} transparent`,
  },
  // what goes by has its room under it: a name stays at the very foot of what is seen
  whole: { paddingBlockEnd: 24 },
  // ---- a few of them ----
  corner: {
    position: { default: 'static', [at.corner]: 'absolute' },
    zIndex: 2,
    insetInlineEnd: 28,
    insetBlockEnd: 118,
    width: { default: null, [at.under]: '100%', [at.corner]: 376 },
    // as many as there are of them, each with a name of three lines, and no higher than the page
    maxHeight: { default: 'none', [at.corner]: 'calc(100% - 200px)' },
    paddingBlockStart: { default: 4, [at.corner]: 0 },
    borderRadius: { default: 0, [at.corner]: 14 },
    backgroundColor: { default: 'transparent', [at.corner]: tokens.surfaceElevated },
    boxShadow: {
      default: 'none',
      [at.corner]: `0 0 0 1px color-mix(in srgb, ${tokens.foreground} 10%, ${tokens.background}), 0 18px 40px -22px rgba(40, 34, 26, 0.26), 0 2px 6px -2px rgba(40, 34, 26, 0.05)`,
    },
  },
  cornerWhole: { paddingBlockEnd: { default: 24, [at.corner]: 8 } },
  cornerGoes: {
    paddingInline: { default: 26, [at.close]: 20, [at.under]: 26, [at.corner]: 1 },
    overflowY: { default: 'auto', [at.under]: 'visible' },
  },
})

export function Side({
  seek,
  label,
  children,
}: {
  seek: ReactNode
  label: string
  /** handed what they go by in */
  children: (scroller: HTMLElement | null) => ReactNode
}) {
  const [scroller, setScroller] = useState<HTMLElement | null>(null)
  return (
    <aside aria-label={label} data-testid="rounds-side" {...stylex.props(styles.side)}>
      <div {...stylex.props(styles.seek)}>{seek}</div>
      <div ref={setScroller} {...stylex.props(styles.goes)}>
        <div {...stylex.props(styles.whole)}>{children(scroller)}</div>
      </div>
    </aside>
  )
}

export function Corner({ label, children }: { label: string; children: ReactNode }) {
  return (
    <aside
      aria-label={label}
      data-testid="rounds-corner"
      {...stylex.props(styles.side, styles.corner)}
    >
      <div {...stylex.props(styles.goes, styles.cornerGoes)}>
        <div {...stylex.props(styles.whole, styles.cornerWhole)}>{children}</div>
      </div>
    </aside>
  )
}
