import * as React from 'react'
import * as stylex from '@stylexjs/stylex'
import type { StyleXStyles } from '@stylexjs/stylex'
import { clsx } from 'clsx'
import { tokens } from '../theme/tokens.stylex.ts'

// The semantic table, styled in its own StyleX base. `xstyle` is the
// standard extension seat; `className` stays as the legacy escape hatch.
//
// What a cell HOLDS is the caller's business, and two of these styles turn
// on it: a row that carries a control for opening itself is tinted like a
// hovered one, and a column of checkboxes sheds its trailing padding. Each
// asks its own box with `:has()` rather than being told.
//
// Which section a row is in is not something a row can ask - so the body
// tells the rows inside it, and the last of them drops its rule.

const styles = stylex.create({
  container: {
    position: 'relative',
    width: '100%',
    overflowX: 'auto',
  },
  // the table as the part of its box that scrolls: it takes the height it is
  // given and scrolls both ways inside it, so a head held at its top stays
  // there while the rows move under it
  containerFill: {
    minHeight: 0,
    flexGrow: 1,
    flexShrink: 1,
    flexBasis: 'auto',
    overflowY: 'auto',
    // a bounce would take the head with it
    overscrollBehavior: 'none',
  },
  // A head that stays at the top of a scrolling table, held by its cells.
  //
  // The rule under it is an inset shadow, because a collapsed table draws
  // its borders on the grid and a border there stays behind while the head
  // holds still. It is on the cells rather than on the row group: Chrome
  // paints no shadow on a thead at all, so a rule written there left the
  // rows sliding under the head with nothing between them.
  headSticky: {
    position: 'sticky',
    insetBlockStart: 0,
    zIndex: 1,
    backgroundColor: tokens.surface,
    boxShadow: `inset 0 -1px 0 ${tokens.divider}`,
  },
  table: {
    width: '100%',
    captionSide: 'bottom',
    fontSize: '0.875rem',
    lineHeight: '1.25rem',
  },
  footer: {
    borderTopWidth: 1,
    borderTopStyle: 'solid',
    borderTopColor: tokens.divider,
    backgroundColor: `color-mix(in oklab, ${tokens.surfaceMuted} 50%, transparent)`,
    fontWeight: 500,
  },
  row: {
    borderBottomWidth: 1,
    borderBottomStyle: 'solid',
    borderBottomColor: tokens.divider,
    transitionProperty: 'color, background-color, border-color',
    transitionDuration: '150ms',
    transitionTimingFunction: 'cubic-bezier(0.4, 0, 0.2, 1)',
    // Standing, not only pointing: a row whose control is OPEN, and a row
    // that has been picked, read as the hovered one does.
    //
    // The value is part of the test on purpose. `[aria-expanded]` alone
    // matches a closed control too, and every row holding one - a hover card
    // over a person's name, say - tinted the moment that control mounted. A
    // table of names went grey a beat after it had drawn white, for no
    // reason a reader could see.
    backgroundColor: {
      default: null,
      ':hover': `color-mix(in oklab, ${tokens.surfaceMuted} 50%, transparent)`,
      ':has([aria-expanded="true"])': `color-mix(in oklab, ${tokens.surfaceMuted} 50%, transparent)`,
      '[data-state="selected"]': `color-mix(in oklab, ${tokens.surfaceMuted} 50%, transparent)`,
    },
  },
  // the run of rows ends at the section's edge, which draws its own line
  lastInBody: {
    borderBottomWidth: { default: 1, ':last-child': 0 },
  },
  head: {
    height: 48,
    paddingInlineStart: 12,
    // a checkbox sits against the row's edge; the padding would double the
    // gap between it and the first thing it selects
    paddingInlineEnd: { default: 12, ':has([role="checkbox"])': 0 },
    textAlign: 'left',
    verticalAlign: 'middle',
    fontWeight: 500,
    whiteSpace: 'nowrap',
    color: tokens.foreground,
  },
  cell: {
    paddingBlock: 12,
    paddingInlineStart: 12,
    paddingInlineEnd: { default: 12, ':has([role="checkbox"])': 0 },
    verticalAlign: 'middle',
    whiteSpace: 'nowrap',
  },
  caption: {
    marginTop: 16,
    fontSize: '0.875rem',
    lineHeight: '1.25rem',
    color: tokens.mutedForeground,
  },
})

type Extendable = { xstyle?: StyleXStyles }

function Table({
  className,
  xstyle,
  fill = false,
  ...props
}: React.ComponentProps<'table'> &
  Extendable & {
    /**
     * Take the height the box around it hands out and scroll inside it, for a
     * table with a head that should stay in view; the box must be a column
     * that gives it one.
     */
    fill?: boolean
  }) {
  const sx = stylex.props(styles.table, xstyle)
  return (
    <div
      data-slot="table-container"
      {...stylex.props(styles.container, fill && styles.containerFill)}
    >
      <table data-slot="table" {...sx} {...props} className={clsx(sx.className, className)} />
    </div>
  )
}

/** whether the rows below are the table's own run of records */
const InBody = React.createContext(false)

/** whether the head cells below hold still at the top of a scrolling table */
const StickyHead = React.createContext(false)

function TableHeader({
  className,
  sticky = false,
  children,
  ...props
}: React.ComponentProps<'thead'> & {
  /** held at the top of a table that scrolls; see `fill` */
  sticky?: boolean
}) {
  return (
    <thead data-slot="table-header" {...props} className={className}>
      <StickyHead value={sticky}>{children}</StickyHead>
    </thead>
  )
}

function TableBody({ className, children, ...props }: React.ComponentProps<'tbody'>) {
  return (
    <tbody data-slot="table-body" {...props} className={className}>
      <InBody value>{children}</InBody>
    </tbody>
  )
}

function TableFooter({ className, xstyle, ...props }: React.ComponentProps<'tfoot'> & Extendable) {
  const sx = stylex.props(styles.footer, xstyle)
  return (
    <tfoot data-slot="table-footer" {...sx} {...props} className={clsx(sx.className, className)} />
  )
}

function TableRow({ className, xstyle, ...props }: React.ComponentProps<'tr'> & Extendable) {
  const sx = stylex.props(styles.row, React.use(InBody) && styles.lastInBody, xstyle)
  return <tr data-slot="table-row" {...sx} {...props} className={clsx(sx.className, className)} />
}

function TableHead({ className, xstyle, ...props }: React.ComponentProps<'th'> & Extendable) {
  const sx = stylex.props(styles.head, React.use(StickyHead) && styles.headSticky, xstyle)
  return <th data-slot="table-head" {...sx} {...props} className={clsx(sx.className, className)} />
}

function TableCell({ className, xstyle, ...props }: React.ComponentProps<'td'> & Extendable) {
  const sx = stylex.props(styles.cell, xstyle)
  return <td data-slot="table-cell" {...sx} {...props} className={clsx(sx.className, className)} />
}

function TableCaption({
  className,
  xstyle,
  ...props
}: React.ComponentProps<'caption'> & Extendable) {
  const sx = stylex.props(styles.caption, xstyle)
  return (
    <caption
      data-slot="table-caption"
      {...sx}
      {...props}
      className={clsx(sx.className, className)}
    />
  )
}

export { Table, TableHeader, TableBody, TableFooter, TableHead, TableRow, TableCell, TableCaption }
