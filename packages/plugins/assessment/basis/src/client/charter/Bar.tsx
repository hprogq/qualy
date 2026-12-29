import type { ReactNode, Ref, UIEventHandler } from 'react'
import * as stylex from '@stylexjs/stylex'
import { bench } from '@qualy/ui/theme/bench.stylex'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import * as m from '#messages'

// The two halves of the sheet a charter is read on: the file as it came in,
// and what was made of it.

const styles = stylex.create({
  columns: { display: 'flex', minWidth: 0, minHeight: 0, flexGrow: 1 },
  work: {
    display: 'flex',
    minWidth: 0,
    minHeight: 0,
    flexGrow: 1,
    flexShrink: 1,
    flexBasis: 0,
    flexDirection: 'column',
    backgroundColor: { default: tokens.surface, [breakpoints.phone]: 'transparent' },
  },
  papers: {
    display: 'flex',
    width: { default: '46%', [bench.noSide]: '42%' },
    minWidth: 0,
    minHeight: 0,
    flexShrink: 0,
    flexDirection: 'column',
    borderInlineEndWidth: 1,
    borderInlineEndStyle: 'solid',
    borderInlineEndColor: bench.edge,
    backgroundColor: `color-mix(in oklab, ${tokens.foreground} 5%, ${tokens.background})`,
  },
  bar: {
    display: 'flex',
    boxSizing: 'border-box',
    minHeight: 52,
    flexShrink: 0,
    alignItems: 'center',
    flexWrap: { default: 'nowrap', [breakpoints.phone]: 'wrap' },
    gap: 8,
    paddingBlock: { default: 0, [breakpoints.phone]: 8 },
    paddingInline: { default: '22px 14px', [breakpoints.phone]: 16 },
    borderBlockEndWidth: 1,
    borderBlockEndStyle: 'solid',
    borderBlockEndColor: tokens.border,
  },
  // what it says takes a second line where one is not enough
  wraps: { flexWrap: 'wrap', paddingBlock: 8 },
  barWork: { paddingInlineStart: { default: 24, [breakpoints.phone]: 16 } },
  title: { margin: 0, flexShrink: 0, fontSize: 15, lineHeight: '24px', fontWeight: 600 },
  note: {
    minWidth: 0,
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
    fontSize: 13,
    color: tokens.mutedForeground,
    fontVariantNumeric: 'tabular-nums',
  },
  spring: { minWidth: 0, flexGrow: 1 },
  scroll: {
    minHeight: 0,
    flexGrow: 1,
    overflowY: 'auto',
    overscrollBehavior: 'contain',
    outline: 'none',
  },
  across: { overflowX: 'auto' },
})

export const Columns = ({ children }: { readonly children: ReactNode }) => (
  <div {...stylex.props(styles.columns)}>{children}</div>
)

export function Bar({
  title,
  note,
  beside,
  work = true,
  wraps = false,
  children,
}: {
  readonly title: ReactNode
  readonly note?: ReactNode
  /** keys that are about what the title says, and stand next to it */
  readonly beside?: ReactNode
  /** it stands over the work, and not over the file */
  readonly work?: boolean
  /** there may be more in it than one line holds */
  readonly wraps?: boolean
  readonly children?: ReactNode
}) {
  return (
    <header {...stylex.props(styles.bar, work && styles.barWork, wraps && styles.wraps)}>
      <h2 {...stylex.props(styles.title)}>{title}</h2>
      {note !== undefined && <span {...stylex.props(styles.note)}>{note}</span>}
      {beside}
      <span {...stylex.props(styles.spring)} />
      {children}
    </header>
  )
}

export function Work({
  bar,
  children,
  foot,
  label,
  still = false,
  onScroll,
}: {
  readonly bar: ReactNode
  readonly children: ReactNode
  readonly foot?: ReactNode
  readonly label: string
  /** what stands in it scrolls by itself */
  readonly still?: boolean
  readonly onScroll?: UIEventHandler<HTMLDivElement>
}) {
  return (
    <section aria-label={label} {...stylex.props(styles.work)}>
      {bar}
      {still ? (
        children
      ) : (
        <div data-work-scroll="" onScroll={onScroll} {...stylex.props(styles.scroll)}>
          {children}
        </div>
      )}
      {foot}
    </section>
  )
}

/** the file itself, on a ground of its own */
export function PaperSide({
  bar,
  children,
  across = false,
  ref,
  onScroll,
}: {
  readonly bar: ReactNode
  readonly children: ReactNode
  /** it is wider than there is room */
  readonly across?: boolean
  readonly ref?: Ref<HTMLDivElement>
  readonly onScroll?: UIEventHandler<HTMLDivElement>
}) {
  return (
    <section aria-label={m.paper_title()} {...stylex.props(styles.papers)}>
      {bar}
      <div
        ref={ref}
        tabIndex={0}
        onScroll={onScroll}
        {...stylex.props(styles.scroll, across && styles.across)}
      >
        {children}
      </div>
    </section>
  )
}
