import { useState, type ReactNode } from 'react'
import * as stylex from '@stylexjs/stylex'
import { ChevronDownIcon } from 'lucide-react'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@qualy/ui/collapsible'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { workbenchColumn } from './workbench.stylex.ts'

// One part of a workbench column: a heading that folds it, a line that says
// what is inside while it is folded, and the part itself.
//
// Every column is read as a run of these, so a reader finds the same thing
// in the same place in all three: the name on the left, what it comes to and
// the folding chevron on the right, a hairline under each. The name and what
// it holds start at one edge, the column's own: a chevron in front of the
// name set every part in by its width, and three columns of that gutter
// read as room taken from the content. The hairlines and the heading's
// weight are what tell one part from the next. They open expanded; folding
// is for the reader who has already read a part and wants the next one in
// view.

const lg = '@media (min-width: 1024px)'
const REDUCE = '@media (prefers-reduced-motion: reduce)'

const styles = stylex.create({
  // The hairline under the last part stays while there is room under it.
  // A column that runs past its height ends on that line instead, flush with
  // the decision bar's own, and the two drew a double rule at rest and a
  // loose line floating over the bar whenever the scroll bounced at the end.
  section: {
    borderBottomWidth: 1,
    borderBottomStyle: 'solid',
    borderBottomColor: {
      default: tokens.border,
      ':last-of-type': {
        default: tokens.border,
        [stylex.when.ancestor('[data-overflows]', workbenchColumn)]: 'transparent',
      },
    },
  },
  headRow: {
    display: 'flex',
    alignItems: 'center',
    gap: 8,
  },
  heading: {
    display: 'flex',
    minWidth: 0,
    flexGrow: 1,
    flexShrink: 1,
    flexBasis: '0%',
    margin: 0,
    fontSize: 'inherit',
    fontWeight: 'inherit',
  },
  trigger: {
    display: 'flex',
    minWidth: 0,
    minHeight: 44,
    flexGrow: 1,
    flexShrink: 1,
    flexBasis: '0%',
    alignItems: 'center',
    gap: 8,
    paddingInline: { default: 16, [lg]: 20 },
    textAlign: 'left',
    cursor: 'pointer',
    outline: 'none',
    boxShadow: {
      default: 'none',
      ':focus-visible': `inset 0 0 0 2px ${tokens.focusRing}`,
    },
  },
  chevron: {
    width: 14,
    height: 14,
    flexShrink: 0,
    color: tokens.mutedForeground,
    transitionProperty: { default: 'transform', [REDUCE]: 'none' },
    transitionDuration: '160ms',
  },
  // folded, it points along the row, at what is no longer shown
  chevronShut: { transform: 'rotate(-90deg)' },
  title: {
    flexShrink: 0,
    fontSize: 14,
    fontWeight: 600,
    whiteSpace: 'nowrap',
  },
  spacer: { flexGrow: 1, flexShrink: 1, flexBasis: '0%' },
  summary: {
    minWidth: 0,
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
    fontSize: 12,
    color: tokens.mutedForeground,
    fontVariantNumeric: 'tabular-nums',
  },
  // the column's own name over its parts, outside what scrolls
  columnHead: {
    display: 'flex',
    flexShrink: 0,
    flexWrap: 'wrap',
    alignItems: 'center',
    columnGap: 10,
    rowGap: 6,
    minHeight: 52,
    boxSizing: 'border-box',
    paddingInline: { default: 16, [lg]: 20 },
    paddingBlock: 8,
    borderBottomWidth: 1,
    borderBottomStyle: 'solid',
    borderBottomColor: tokens.border,
  },
  // stacked, the strip over the pager names the part and this has nothing
  // of its own left to say
  deskOnly: { display: { default: 'none', [lg]: 'flex' } },
  // at the heading's own edge: the part is told from the next by the
  // hairlines and the heading's weight, not by an indent
  body: {
    display: 'flex',
    flexDirection: 'column',
    gap: 12,
    paddingInline: { default: 16, [lg]: 20 },
    paddingBottom: 16,
  },
  aside: { paddingInlineEnd: { default: 16, [lg]: 20 } },
})

/**
 * The name a column stands under, and whatever the column offers as a whole.
 * `everywhere` where the row carries controls the stacked page needs too.
 */
export function ColumnHead({
  everywhere = false,
  children,
}: {
  everywhere?: boolean
  children: ReactNode
}) {
  return (
    <div
      data-testid="column-head"
      {...stylex.props(styles.columnHead, !everywhere && styles.deskOnly)}
    >
      {children}
    </div>
  )
}

export function WorkbenchSection({
  title,
  summary,
  aside,
  testId,
  children,
}: {
  title: string
  /** what the part comes to, said beside its name: read most while folded */
  summary?: ReactNode
  /** controls of the part's own, kept out of the folding key */
  aside?: ReactNode
  testId?: string
  children: ReactNode
}) {
  const [open, setOpen] = useState(true)
  return (
    <Collapsible
      open={open}
      onOpenChange={setOpen}
      asChild
      data-testid={testId}
      data-section-open={open}
      {...stylex.props(styles.section)}
    >
      {/* a section of its own, which is also how the column finds its last */}
      <section>
        <div {...stylex.props(styles.headRow)}>
          {/* the heading holds the key, not the other way round: a heading
              inside a button is not one a screen reader can jump to */}
          <h3 {...stylex.props(styles.heading)}>
            <CollapsibleTrigger {...stylex.props(styles.trigger)}>
              <span {...stylex.props(styles.title)}>{title}</span>
              <span {...stylex.props(styles.spacer)} />
              {summary !== undefined && summary !== null && (
                <span {...stylex.props(styles.summary)}>{summary}</span>
              )}
              <ChevronDownIcon
                aria-hidden
                className={stylex.props(styles.chevron, !open && styles.chevronShut).className}
              />
            </CollapsibleTrigger>
          </h3>
          {aside !== undefined && <div {...stylex.props(styles.aside)}>{aside}</div>}
        </div>
        <CollapsibleContent>
          <div {...stylex.props(styles.body)}>{children}</div>
        </CollapsibleContent>
      </section>
    </Collapsible>
  )
}
