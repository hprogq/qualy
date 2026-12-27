import type { ReactNode } from 'react'
import * as stylex from '@stylexjs/stylex'

import type { StyleXStyles } from '@stylexjs/stylex'
import { tokens } from '../../theme/tokens.stylex.ts'

// Allow room for the title, a full status line and its action together.
const HEADER_ROOM = '@container page-heading (min-width: 40rem)'

const styles = stylex.create({
  header: {
    display: 'flex',
    flexWrap: 'wrap',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    columnGap: 16,
    rowGap: 8,
  },
  headerBanner: {
    paddingBlock: 4,
  },
  headerRoom: {
    containerType: 'inline-size',
    containerName: 'page-heading',
  },
  headerWithSummary: {
    display: 'grid',
    gridTemplateAreas: {
      default: '"title actions" "summary summary"',
      [HEADER_ROOM]: '"title summary actions"',
    },
    gridTemplateColumns: {
      default: 'minmax(0, 1fr) auto',
      [HEADER_ROOM]: 'minmax(7rem, 1fr) minmax(0, max-content) auto',
    },
    // The title row owns its rhythm. A late action fits this line without
    // changing the position of the tabs or list that follow the header.
    gridTemplateRows: {
      default: 'minmax(2.25rem, auto) auto',
      [HEADER_ROOM]: 'minmax(2.25rem, auto)',
    },
    alignItems: 'center',
    columnGap: { default: 8, [HEADER_ROOM]: 12 },
    rowGap: 4,
    paddingBlockEnd: 0,
  },
  headerWithoutActions: {
    gridTemplateAreas: {
      default: '"title" "summary"',
      [HEADER_ROOM]: '"title summary"',
    },
    gridTemplateColumns: {
      default: 'minmax(0, 1fr)',
      [HEADER_ROOM]: 'minmax(7rem, 1fr) minmax(0, max-content)',
    },
  },
  summary: {
    gridArea: 'summary',
    display: 'flex',
    alignItems: 'center',
    minWidth: 0,
    minHeight: '1.25rem',
    justifyContent: { default: 'flex-start', [HEADER_ROOM]: 'flex-end' },
  },
  summaryTitle: { gridArea: 'title', overflowWrap: 'anywhere' },
  summaryActions: { gridArea: 'actions', justifySelf: 'end' },
  headerText: {
    minWidth: 0,
    display: 'flex',
    flexDirection: 'column',
    gap: 4,
  },
  title: {
    display: 'flex',
    minWidth: 0,
    alignItems: 'center',
    gap: 10,
    fontSize: '1.125rem',
    lineHeight: '1.75rem',
    fontWeight: 600,
    letterSpacing: '-0.025em',
  },
  description: {
    display: 'flex',
    minWidth: 0,
    alignItems: 'center',
    gap: 6,
    fontSize: '0.875rem',
    lineHeight: '1.25rem',
    color: tokens.mutedForeground,
  },
  // capped at the header's own width so what a page puts here wraps
  // instead of running off the edge: a flex item that may not shrink is
  // sized to its content, and its own wrapping never gets a chance
  actions: {
    display: 'flex',
    maxWidth: '100%',
    flexShrink: 0,
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 8,
  },
  panel: {
    display: 'flex',
    minWidth: 0,
    flexDirection: 'column',
    gap: 12,
    borderTopWidth: { default: 1, ':first-child': 0 },
    borderTopStyle: 'solid',
    borderTopColor: tokens.border,
    paddingTop: { default: 16, ':first-child': 0 },
  },
  panelHead: {
    display: 'flex',
    minWidth: 0,
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: 16,
  },
  panelText: {
    minWidth: 0,
    display: 'flex',
    flexDirection: 'column',
    gap: 2,
  },
  panelTitle: {
    fontSize: '0.875rem',
    lineHeight: '1.25rem',
    fontWeight: 600,
  },
  panelDescription: {
    fontSize: '0.75rem',
    lineHeight: '1rem',
    color: tokens.mutedForeground,
  },
  panelBody: {
    display: 'flex',
    minWidth: 0,
    flexDirection: 'column',
    gap: 16,
  },
})

/**
 * What a page is, above what it shows.
 *
 * The shell says which application and which object; the page still has to
 * say which of that object's pages this is. Without it a section opens on
 * its own controls, which reads as a fragment of a screen rather than a
 * screen.
 */
export function PageHeader({
  title,
  description,
  summary,
  actions,
  variant = 'plain',
  xstyle,
}: {
  /**
   * Usually the page's name. Takes a node so a heading that has something to
   * say beside the name - a standing, a chip - is still this heading rather
   * than a second one built to look like it: two headings assembled
   * separately drift apart by a few pixels, and in a band that hands over
   * from one to the other those pixels are a jump.
   */
  title: ReactNode
  description?: ReactNode
  /** A compact status line that moves below the title and actions in narrow panes. */
  summary?: ReactNode
  actions?: ReactNode
  /**
   * The heading of a band that spans the content area, rather than a line of
   * text above it.
   *
   * Only the rhythm differs here - the band itself belongs to whoever draws
   * it edge to edge, because a header inset inside the page's own width is a
   * card pretending to be a header.
   */
  variant?: 'plain' | 'banner'
  xstyle?: StyleXStyles
}) {
  const hasSummary = summary != null
  const heading = (
    <div
      {...stylex.props(
        styles.header,
        variant === 'banner' && styles.headerBanner,
        hasSummary && styles.headerWithSummary,
        hasSummary && !actions && styles.headerWithoutActions,
        xstyle,
      )}
    >
      <div {...stylex.props(styles.headerText, hasSummary && styles.summaryTitle)}>
        <h1 {...stylex.props(styles.title)}>{title}</h1>
        {/* A div, not a paragraph: this takes a node, and pages put real
            content in it - a way back, a chip, an outline standing in for a
            number that has not arrived. A <div> inside a <p> is invalid
            markup the browser silently reshapes, which in React is a
            hydration mismatch rather than a cosmetic one. */}
        {description !== undefined && description !== '' && (
          <div {...stylex.props(styles.description)}>{description}</div>
        )}
      </div>
      {hasSummary && <div {...stylex.props(styles.summary)}>{summary}</div>}
      {actions && (
        <div {...stylex.props(styles.actions, hasSummary && styles.summaryActions)}>{actions}</div>
      )}
    </div>
  )
  return hasSummary ? <div {...stylex.props(styles.headerRoom)}>{heading}</div> : heading
}

/**
 * One part of a screen: a heading, what it says, and what it holds.
 *
 * A rule above it and nothing else. It used to be a card, and a screen of
 * five settings then read as five unrelated objects stacked on a page -
 * boxes inside a box, each with its own edge competing with the edges of the
 * rows inside it. What separates two parts of one thing is a line.
 */
export function Panel({
  title,
  description,
  actions,
  children,
  xstyle,
}: {
  title: string
  description?: string
  actions?: ReactNode
  children: ReactNode
  xstyle?: StyleXStyles
}) {
  return (
    <section {...stylex.props(styles.panel, xstyle)}>
      <div {...stylex.props(styles.panelHead)}>
        <div {...stylex.props(styles.panelText)}>
          <h2 {...stylex.props(styles.panelTitle)}>{title}</h2>
          {description && <p {...stylex.props(styles.panelDescription)}>{description}</p>}
        </div>
        {actions}
      </div>
      <div {...stylex.props(styles.panelBody)}>{children}</div>
    </section>
  )
}
