import * as stylex from '@stylexjs/stylex'
import type { StyleXStyles } from '@stylexjs/stylex'
import type { ComponentProps, ReactNode } from 'react'
import { breakpoints } from '../../theme/breakpoints.stylex.ts'
import { tokens } from '../../theme/tokens.stylex.ts'
import { surfaceStyles } from './surface-styles.ts'

// White panels on the page's own ground: the surfaces an administration
// screen is assembled from.
//
// The page is one shade off white and everything that can be read or
// pressed sits on a white card with a hairline ring. A card's head names
// it, a table's head is a strip of small grey words, rows are cut by the
// faintest rule, and a state is a small dot beside a word - never a
// coloured pill. The metrics here are the design's, written once, so a
// table on the roles page and a table on the audit log are the same table.

const styles = stylex.create({
  card: {
    display: 'flex',
    minWidth: 0,
    flexShrink: 0,
    flexDirection: 'column',
    overflow: 'hidden',
    borderRadius: 14,
    backgroundColor: tokens.surface,
    boxShadow: `0 0 0 1px ${tokens.border}, 0 1px 2px rgb(0 0 0 / 0.04)`,
  },
  cardHead: {
    display: 'flex',
    flexShrink: 0,
    alignItems: 'center',
    gap: 10,
    minHeight: 42,
    paddingInline: 16,
    paddingBlock: 8,
    borderBottomWidth: 1,
    borderBottomStyle: 'solid',
    borderBottomColor: tokens.divider,
    flexWrap: { default: null, [breakpoints.phone]: 'wrap' },
  },
  // the controls take a line of their own under the title when the head is
  // too short for both, rather than squeezing the title's note
  cardHeadWrap: { flexWrap: 'wrap', rowGap: 8 },
  cardTitleStack: { display: 'flex', minWidth: 0, flexDirection: 'column', gap: 1 },
  cardTitle: { flexShrink: 0, margin: 0, fontSize: 13, lineHeight: 1.4, fontWeight: 600 },
  cardNote: {
    minWidth: 0,
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
    fontSize: 12,
    fontVariantNumeric: 'tabular-nums',
    color: tokens.mutedForeground,
  },
  cardSub: { fontSize: 11.5, fontVariantNumeric: 'tabular-nums', color: tokens.mutedForeground },
  cardHint: {
    margin: 0,
    paddingInline: 16,
    paddingBottom: 12,
    fontSize: 11.5,
    lineHeight: 1.6,
    color: tokens.mutedForeground,
    textWrap: 'pretty',
  },
  cardHintTop: { paddingTop: 10 },
  cardFoot: {
    display: 'flex',
    flexShrink: 0,
    alignItems: 'center',
    gap: 10,
    minHeight: 44,
    paddingInline: 16,
    paddingBlock: 8,
    borderTopWidth: 1,
    borderTopStyle: 'solid',
    borderTopColor: tokens.divider,
    fontSize: 12,
    color: tokens.mutedForeground,
    flexWrap: 'wrap',
  },
  cardFootInset: { backgroundColor: tokens.surfaceInset },
  cardFootUnseparated: { borderTopWidth: 0 },
  cardFootCompact: { minHeight: 32, paddingBlock: 6 },
  cardEmpty: {
    margin: 0,
    paddingInline: 16,
    paddingBlock: 14,
    fontSize: 13,
    color: tokens.mutedForeground,
  },
  // ---- facts -----------------------------------------------------------
  factStrip: {
    display: 'grid',
    margin: 0,
    gap: 18,
    paddingInline: 16,
    paddingBlock: 14,
    gridTemplateColumns: {
      default: 'repeat(2, minmax(0, 1fr))',
      [breakpoints.desktop]: 'repeat(5, minmax(0, 1fr))',
    },
  },
  factStripFour: {
    gridTemplateColumns: {
      default: 'repeat(2, minmax(0, 1fr))',
      [breakpoints.desktop]: 'repeat(4, minmax(0, 1fr))',
    },
  },
  fact: { display: 'flex', minWidth: 0, flexDirection: 'column', gap: 3 },
  factLabel: { fontSize: 11, color: tokens.mutedForeground },
  factValue: { display: 'flex', minWidth: 0, alignItems: 'baseline', gap: 8, margin: 0 },
  factWord: {
    minWidth: 0,
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
    fontSize: 13.5,
    fontVariantNumeric: 'tabular-nums',
  },
})

/** one white panel; everything readable on an administration screen sits in one */
export function Card({
  xstyle,
  ...props
}: Omit<ComponentProps<'section'>, 'className' | 'style'> & { xstyle?: StyleXStyles }) {
  return <section {...props} {...stylex.props(styles.card, xstyle)} />
}

/** what the card is, what it rules or counts, and what can be done to all of it */
export function CardHead({
  title,
  note,
  sub,
  wrap = false,
  children,
}: {
  title: ReactNode
  /** said quietly beside the title: a rule, a count */
  note?: ReactNode
  /** said under the title instead, where the title is a name and this is its scope */
  sub?: ReactNode
  /**
   * The controls may go under the title, on a line of their own, when the
   * head is too short for both; a control that asks for the whole line
   * (`flexBasis: 100%`) always does.
   */
  wrap?: boolean
  /** controls at the far end */
  children?: ReactNode
}) {
  return (
    <div {...stylex.props(styles.cardHead, wrap && styles.cardHeadWrap)}>
      {sub === undefined ? (
        <h2 {...stylex.props(styles.cardTitle)}>{title}</h2>
      ) : (
        <span {...stylex.props(styles.cardTitleStack)}>
          <h2 {...stylex.props(styles.cardTitle)}>{title}</h2>
          <span {...stylex.props(styles.cardSub)}>{sub}</span>
        </span>
      )}
      {note !== undefined && <span {...stylex.props(styles.cardNote)}>{note}</span>}
      <span {...stylex.props(surfaceStyles.spacer)} />
      {children}
    </div>
  )
}

/** the small print under a card's content: what a control means, where else it is set */
export function CardHint({ children, top = false }: { children: ReactNode; top?: boolean }) {
  return <p {...stylex.props(styles.cardHint, top && styles.cardHintTop)}>{children}</p>
}

/** what a card says when it has nothing to list */
export function CardEmpty({ children }: { children: ReactNode }) {
  return <p {...stylex.props(styles.cardEmpty)}>{children}</p>
}

/** the strip a card ends on: a count and a way to more, or what is unsaved and the way to save it */
export function CardFoot({
  children,
  inset = false,
  separated = true,
  compact = false,
}: {
  children: ReactNode
  inset?: boolean
  separated?: boolean
  compact?: boolean
}) {
  return (
    <div
      {...stylex.props(
        styles.cardFoot,
        inset && styles.cardFootInset,
        !separated && styles.cardFootUnseparated,
        compact && styles.cardFootCompact,
      )}
    >
      {children}
    </div>
  )
}

/** pushes what follows to the far end of a head or a foot */
export function Spacer() {
  return <span {...stylex.props(surfaceStyles.spacer)} />
}

/**
 * What is true of the open thing, on one strip: a small grey word over the
 * fact it names, and beside the fact - where there is one - the way to change
 * it. The way on belongs there rather than in a toolbar: "change type" means
 * nothing until the type it would change is in front of you.
 */
export function FactStrip({
  items,
  columns = 5,
  testId,
}: {
  items: readonly { label: string; value: ReactNode; action?: ReactNode }[]
  columns?: 4 | 5
  testId?: string
}) {
  return (
    <Card>
      <dl
        {...stylex.props(styles.factStrip, columns === 4 && styles.factStripFour)}
        data-testid={testId}
      >
        {items.map((item) => (
          <div key={item.label} {...stylex.props(styles.fact)}>
            <dt {...stylex.props(styles.factLabel)}>{item.label}</dt>
            <dd {...stylex.props(styles.factValue)}>
              <span {...stylex.props(styles.factWord)}>{item.value}</span>
              {item.action}
            </dd>
          </div>
        ))}
      </dl>
    </Card>
  )
}
