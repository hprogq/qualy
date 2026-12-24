import * as stylex from '@stylexjs/stylex'
import type { StyleXStyles } from '@stylexjs/stylex'
import { ChevronRightIcon } from 'lucide-react'
import {
  Children,
  cloneElement,
  type ComponentProps,
  Fragment,
  isValidElement,
  type ReactElement,
  type ReactNode,
  useContext,
  useMemo,
} from 'react'
import { breakpoints } from '../../theme/breakpoints.stylex.ts'
import { tokens } from '../../theme/tokens.stylex.ts'
import { Skeleton } from '../skeleton.tsx'
import { surfaceStyles } from './surface-styles.ts'
import { flatten, labelVar, TableColumns, wordsOf } from './table-columns.ts'

// Rows that line up: a table where there is room for one, and a list of
// cards on a phone.

const MONO = "'SFMono-Regular', ui-monospace, 'JetBrains Mono', Menlo, Consolas, monospace"

const styles = stylex.create({
  bonesRow: {
    display: 'flex',
    minHeight: { default: 44, [breakpoints.phone]: 48 },
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 16,
    paddingInline: 16,
    borderBottomWidth: { default: 1, ':last-child': 0 },
    borderBottomStyle: 'solid',
    borderBottomColor: tokens.divider,
  },
  bonesLead: { height: 13, borderRadius: 3 },
  bonesFact: { height: 11, width: '3.5rem', borderRadius: 3, flexShrink: 0 },
  tableHead: {
    display: { default: 'grid', [breakpoints.phone]: 'none' },
    flexShrink: 0,
    columnGap: 16,
    alignItems: 'center',
    height: 32,
    paddingInline: 16,
    backgroundColor: tokens.surfaceInset,
    borderBottomWidth: 1,
    borderBottomStyle: 'solid',
    borderBottomColor: tokens.divider,
    fontSize: 11,
    fontWeight: 500,
    color: tokens.mutedForeground,
  },
  columns: (template: string) => ({
    // Across, the table's own columns. On a phone, three: the name with its
    // facts under it, then the one fact the list is scanned by, then the way
    // in - and those two stand against the whole row rather than at the end
    // of its second line, so a column of them reads straight down.
    gridTemplateColumns: {
      default: template,
      [breakpoints.phone]: 'minmax(0, 1fr) auto auto',
    },
  }),
  row: {
    display: 'grid',
    columnGap: { default: 16, [breakpoints.phone]: 10 },
    rowGap: { default: null, [breakpoints.phone]: 3 },
    alignItems: 'center',
    width: '100%',
    minWidth: 0,
    // A little taller under a thumb than under a pointer - a thumb covers
    // about nine millimetres of glass - but a floor, not a height: most
    // stacked rows are two lines already and are taller than this anyway.
    minHeight: { default: 44, [breakpoints.phone]: 48 },
    // The tracks are centred, not only the items in them. A grid centres
    // each item inside its own row; where the box is taller than the rows
    // put together - which a floor makes it - the stack of rows still sat
    // at the top, and a two-line row read as pressed up against its rule.
    alignContent: 'center',
    paddingInline: 16,
    paddingBlock: { default: 0, [breakpoints.phone]: 10 },
    margin: 0,
    borderWidth: 0,
    borderBottomWidth: { default: 1, ':last-child': 0 },
    borderBottomStyle: 'solid',
    borderBottomColor: tokens.divider,
    backgroundColor: 'transparent',
    fontFamily: 'inherit',
    textAlign: 'start',
    color: 'inherit',
  },
  rowCompact: { minHeight: { default: 42, [breakpoints.phone]: 46 } },
  rowTight: { minHeight: { default: 40, [breakpoints.phone]: 44 } },
  rowLive: {
    cursor: 'pointer',
    backgroundColor: {
      default: 'transparent',
      ':hover': `color-mix(in oklab, ${tokens.surfaceMuted} 55%, transparent)`,
    },
  },
  rowSelected: {
    backgroundColor: { default: tokens.surfaceMuted, ':hover': tokens.surfaceMuted },
  },
  cell: {
    minWidth: 0,
    // Across, a cell is a column and says one line's worth; stacked on a
    // phone it is a fact beside its name, and a fact that cannot fit takes
    // a second line rather than losing its end to an ellipsis - there is no
    // column head up there to guess the rest from.
    overflow: { default: 'hidden', [breakpoints.phone]: 'visible' },
    textOverflow: { default: 'ellipsis', [breakpoints.phone]: 'clip' },
    whiteSpace: { default: 'nowrap', [breakpoints.phone]: 'normal' },
    fontSize: 12.5,
    color: tokens.mutedForeground,
  },
  // The column's name, carried into the row itself.
  //
  // A phone drops the head strip - six columns will not fit - and the row
  // becomes a name with its facts under it. Unlabelled, those facts are a
  // run of words nobody can read back to a column: "328 班级 账号密码 启用"
  // could be anything. So each cell takes its own head's word with it, and
  // shows it exactly where the strip is gone.
  //
  // Drawn rather than written: a hidden span inside the cell would join the
  // cell's text, and every `getByText('郭航旗')` in the suite would then be
  // looking at "姓名郭航旗". Generated content is in no text node, so what a
  // reader sees changes and what anything reads stays the value alone.
  cellLabel: {
    '::before': {
      content: { default: 'none', [breakpoints.phone]: 'var(--q-cell-label)' },
      marginInlineEnd: 5,
      color: tokens.mutedForeground,
    },
  },
  // A column that is not worth a phone's width.
  //
  // Six facts stacked make three lines of small grey words, and a reader
  // scanning a list does not read three lines per row - they read the name
  // and one or two things about it. Which ones is the table's to say; the
  // rest are a press away in whatever the row opens.
  cellDropNarrow: { display: { default: null, [breakpoints.phone]: 'none' } },
  // What is left of a row once the name and the fact it is scanned by have
  // been placed: across, nothing at all - the cells are the table's own grid
  // items - and on a phone one line under the name.
  facts: {
    display: { default: 'contents', [breakpoints.phone]: 'flex' },
    gridColumn: { default: null, [breakpoints.phone]: 1 },
    gridRow: { default: null, [breakpoints.phone]: 2 },
    minWidth: 0,
    flexWrap: 'wrap',
    alignItems: 'baseline',
    columnGap: 8,
    rowGap: 3,
  },
  /** the same run held to one line, for a table that asked for it */
  factsOneLine: { flexWrap: 'nowrap', overflow: 'hidden' },
  /**
   * A fact on a one-line run: its own width, and it does not give any of it
   * up.
   *
   * Shrinking them all cut every one of them to three characters and an
   * ellipsis - a row of stubs saying nothing. The line runs on instead, and
   * the LAST fact is the one that loses its end, because it is the one the
   * eye is still reading when the room runs out.
   */
  cellHeld: { flexShrink: 0, whiteSpace: 'nowrap' },
  /** the last of them, which is the one that gives way and says it did */
  cellHeldLast: {
    minWidth: 0,
    flexShrink: 1,
    overflow: 'hidden',
    textOverflow: 'ellipsis',
  },
  /**
   * The rule between two facts, drawn by the row.
   *
   * By the row and not by the facts: a fact draws itself, and two of them
   * drawing their own dividers drew two different dividers - a glyph at
   * whatever size and colour each happened to be set in. One rule, one
   * height, one grey, put between them by whoever knows there are two.
   */
  factRule: {
    display: { default: 'none', [breakpoints.phone]: 'block' },
    alignSelf: 'center',
    width: 1,
    height: 11,
    flexShrink: 0,
    backgroundColor: `color-mix(in oklab, ${tokens.mutedForeground} 34%, transparent)`,
  },
  // one fact from the next: a hairline rather than a gap, because a run of
  // grey words with air between them reads as one phrase
  // A fact that keeps one line whatever the width.
  //
  // Stacked, a fact that will not fit takes a second line rather than losing
  // its end - there is no column head above to guess the rest from. That is
  // right for a fact somebody reads; it is wrong for a list of names that
  // runs to twenty, where three lines of it push everything else down the
  // row and say no more than one line would.
  cellClipped: {
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
  },
  // The one fact the row is scanned BY - a count, a state - kept at the far
  // end rather than queueing in the middle of the facts. The name has the
  // line above to itself, so this sits at the end of the line under it,
  // where the eye running down a list finds every row's in the same place.
  cellEndNarrow: {
    gridColumn: { default: null, [breakpoints.phone]: 2 },
    gridRow: { default: null, [breakpoints.phone]: '1 / 3' },
    textAlign: { default: null, [breakpoints.phone]: 'end' },
  },
  // A fact whose column comes after the scanned one. On a phone it joins
  // the facts under the name; left behind the scanned one it took a third
  // line of its own, and the state and the chevron, which span two, stood
  // above the middle of the row. Across, it keeps its column's place.
  cellTrailing: { order: { default: 2, [breakpoints.phone]: null } },
  // the scanned cell and the chevron, put back around the trailing ones
  // across; only in a row that has any, where the rest keep their own order
  cellEndOrdered: { order: { default: 1, [breakpoints.phone]: null } },
  chevronOrdered: { order: { default: 3, [breakpoints.phone]: null } },
  cellLead: {
    display: 'flex',
    alignItems: 'center',
    gap: 8,
    fontSize: 13.5,
    color: tokens.foreground,
    gridColumn: { default: null, [breakpoints.phone]: 1 },
    gridRow: { default: null, [breakpoints.phone]: 1 },
  },
  cellLeadWord: { minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' },
  cellStrong: { fontWeight: 600 },
  cellPlain: { color: tokens.foreground },
  cellQuiet: { color: tokens.mutedForeground },
  cellWarn: { color: tokens.warningForeground },
  cellNumeric: { fontVariantNumeric: 'tabular-nums' },
  cellMono: { fontFamily: MONO, fontSize: 12 },
  cellEnd: { textAlign: { default: 'right', [breakpoints.phone]: 'start' } },
  chevron: {
    display: 'inline-flex',
    justifySelf: 'end',
    gridColumn: { default: null, [breakpoints.phone]: 3 },
    gridRow: { default: null, [breakpoints.phone]: '1 / 3' },
    color: tokens.mutedForeground,
  },
  chevronGlyph: { width: 13, height: 13 },
})

/**
 * The shape of a table while its rows are still being fetched.
 *
 * Rows, not a rectangle the size of them. A reader waiting on a list is
 * waiting for names with facts beside them, and a slab says nothing about
 * what is coming - it also lands at whatever height it was written with and
 * then shoves the page when the real rows arrive. These are the rows.
 */
export function TableSkeleton({
  rows = 6,
  columns,
  headers,
  openable = false,
}: {
  rows?: number
  columns?: string
  headers?: readonly ReactNode[]
  openable?: boolean
}) {
  if (columns !== undefined && headers !== undefined)
    return (
      <div aria-hidden data-testid="table-bones">
        <Table columns={columns} openable={openable}>
          <TableHead>
            {headers.map((header, index) => (
              <span key={index}>{header}</span>
            ))}
          </TableHead>
          {Array.from({ length: rows }, (_, row) => (
            <TableRow key={row}>
              {headers.map((_, column) => (
                <Cell
                  key={column}
                  lead={column === 0}
                  narrow={headers[column] === '' ? 'end' : undefined}
                >
                  <Skeleton
                    height={headers[column] === '' ? 24 : column === 0 ? 14 : 12}
                    width={headers[column] === '' ? 56 : column === 0 ? '72%' : '60%'}
                  />
                </Cell>
              ))}
            </TableRow>
          ))}
        </Table>
      </div>
    )
  return (
    <div {...stylex.props(surfaceStyles.bones)} aria-hidden data-testid="table-bones">
      {Array.from({ length: rows }, (_, index) => (
        <div key={index} {...stylex.props(styles.bonesRow)}>
          <Skeleton
            className={stylex.props(styles.bonesLead).className}
            width={['38%', '52%', '44%', '60%', '41%', '49%'][index % 6]}
          />
          <Skeleton className={stylex.props(styles.bonesFact).className} />
        </div>
      ))}
    </div>
  )
}

/**
 * A table drawn as a grid, so that a row can be one pressable thing.
 *
 * `columns` is the grid template without the way-in column; a table whose
 * rows open something says so, and every row and the head get the same
 * narrow last column for the chevron.
 *
 * The head's words are read off the head itself and handed down, because a
 * phone shows no head and a row has to say them itself. Reading them here
 * rather than asking every table to state them twice is what keeps the two
 * from drifting apart.
 */
export function Table({
  columns,
  openable = false,
  facts = 'wrap',
  children,
}: {
  columns: string
  openable?: boolean
  /**
   * What a stacked row does with the facts under its name.
   *
   * `wrap` is the rule: a fact that will not fit takes a second line, since
   * there is no column head above it to guess the rest from. `line` is for a
   * table whose facts are short and read as one - a number, a kind, a unit -
   * where a wrapped one pushes the rule under itself and wins a line for
   * half a word.
   */
  facts?: 'wrap' | 'line'
  children: ReactNode
}) {
  const template = openable ? `${columns} 1.25rem` : columns
  const labels = useMemo(() => {
    const head = Children.toArray(children).find(
      (child) => isValidElement(child) && child.type === TableHead,
    )
    if (!isValidElement<{ children?: ReactNode }>(head)) return []
    return Children.toArray(head.props.children).map(wordsOf)
  }, [children])
  return (
    <TableColumns value={{ template, openable, labels, oneLine: facts === 'line' }}>
      {children}
    </TableColumns>
  )
}

export function TableHead({ children }: { children: ReactNode }) {
  const { template, openable } = useContext(TableColumns)
  return (
    <div {...stylex.props(styles.tableHead, styles.columns(template))}>
      {children}
      {openable && <span />}
    </div>
  )
}

export function TableRow({
  onOpen,
  nested = false,
  selected = false,
  height = 'regular',
  children,
  xstyle,
  ...rest
}: {
  onOpen?: (() => void) | undefined
  /**
   * The row holds controls of its own - a link inside a cell, a button at
   * its end. A button may not contain another, so the row is then a link-like
   * box that answers a press anywhere its own controls did not take, and
   * Enter when it has the focus.
   */
  nested?: boolean
  selected?: boolean
  height?: 'regular' | 'compact' | 'tight'
  children: ReactNode
  xstyle?: StyleXStyles
} & Omit<ComponentProps<'button'>, 'className' | 'style' | 'onClick' | 'type' | 'children'>) {
  const { template, openable, labels, oneLine } = useContext(TableColumns)
  const look = stylex.props(
    styles.row,
    styles.columns(template),
    height === 'compact' && styles.rowCompact,
    height === 'tight' && styles.rowTight,
    onOpen !== undefined && styles.rowLive,
    selected && styles.rowSelected,
    xstyle,
  )
  // Which column a cell is in, counted the way the grid counts it: by
  // position among the row's children, so a row that leads with something
  // that is not a cell - a drag handle, a tick - still lines its facts up
  // with the head above them.
  // Fragments are not children.
  //
  // `Children.toArray` leaves a fragment whole, so a row written as
  // `{narrow ? <><Cell/><Cell/></> : …}` arrives as ONE child - which put
  // the name inside the run of facts and, before that, made every column
  // after it count itself wrong when the phone asked for its head's word.
  // The DOM is the same either way; only the counting changes.
  const kids = flatten(Children.toArray(children)).map((child, column) =>
    labels.length > 0 && isValidElement(child) && child.type === Cell
      ? cloneElement(child as ReactElement<{ column?: number }>, { column })
      : child,
  )
  // The row in three parts, so a phone can place them: the name, the facts
  // under it, and whatever the row is scanned by at its end.
  //
  // Only the contiguous middle is gathered - from after the leading name to
  // the first cell marked as the row's end - because the order of what is
  // left is the order of the table's columns, and a partition would swap
  // two of them. Across, the wrapper is `display: contents`, so the table's
  // grid sees exactly the children it saw before.
  const isCell = (child: ReactNode) => isValidElement(child) && child.type === Cell
  const propsOf = (child: ReactNode) =>
    (isValidElement(child) ? child.props : {}) as { lead?: boolean; narrow?: string }
  // The run starts after the name - and after anything standing in front of
  // it that is not a fact at all: a tick, a drag handle, a seat held open
  // for one. Left in, such a thing took the name into the run with it, and
  // every fact after that was ruled off from the one before.
  //
  // Only in front of it: a component of somebody else's after the name is a
  // fact drawn by another hand, and skipped as well it stood beside the name
  // on a phone, took the row's middle column, and left the facts under the
  // name the width of whatever was left.
  let from = 0
  while (from < kids.length && !isCell(kids[from])) from += 1
  while (from < kids.length && isCell(kids[from]) && propsOf(kids[from]).lead === true) {
    from += 1
  }
  let until = from
  while (until < kids.length && !(isCell(kids[until]) && propsOf(kids[until]).narrow === 'end')) {
    until += 1
  }
  // cells after the scanned one belong to the run as well; the grid puts
  // them back after it across
  //
  // Only where everything after the scanned cell is a cell: something else
  // there - a row's own menu - is placed by the order it is written in, and
  // pulling cells from around it would put the scanned one after it.
  const behind = kids.slice(until + 1)
  const reorders = behind.length > 0 && behind.every(isCell)
  const trailing = reorders
    ? behind.map((child) =>
        cloneElement(child as ReactElement<{ trailing?: boolean }>, { trailing: true }),
      )
    : []
  const after = reorders
    ? kids
        .slice(until, until + 1)
        .map((child) =>
          cloneElement(child as ReactElement<{ ordered?: boolean }>, { ordered: true }),
        )
    : kids.slice(until)
  const labelled =
    until > from ? (
      <>
        {kids.slice(0, from)}
        <span {...stylex.props(styles.facts, oneLine && styles.factsOneLine)}>
          {(() => {
            // A rule goes BETWEEN two facts, so it is drawn only once one
            // fact has been drawn and another follows. A row's middle holds
            // cells this row has nothing for - and a rule beside an empty
            // cell is a rule with nothing on one side of it, which is what
            // filled a stacked row with strokes.
            const run = [...kids.slice(from, until), ...trailing]
            // which of them is the last with anything to say: on a one-line
            // run it is the one still being read when the room runs out, so
            // it is the one that gives way and ends in an ellipsis
            let last = -1
            run.forEach((child, index) => {
              if (says(child)) last = index
            })
            let said = false
            return run.map((child, index) => {
              const speaks = says(child)
              const rule = speaks && said
              if (speaks) said = true
              const give = oneLine && index === last && isValidElement(child) && child.type === Cell
              return (
                <Fragment key={index}>
                  {rule && <span aria-hidden {...stylex.props(styles.factRule)} />}
                  {give
                    ? cloneElement(child as ReactElement<{ lastOfRun?: boolean }>, {
                        lastOfRun: true,
                      })
                    : child}
                </Fragment>
              )
            })
          })()}
        </span>
        {after}
      </>
    ) : (
      kids
    )
  const body = (
    <>
      {labelled}
      {openable && (
        <span aria-hidden {...stylex.props(styles.chevron, reorders && styles.chevronOrdered)}>
          <ChevronRightIcon {...stylex.props(styles.chevronGlyph)} />
        </span>
      )}
    </>
  )
  if (onOpen === undefined) {
    const { disabled: _disabled, ...divProps } = rest as Record<string, unknown>
    return (
      <div {...divProps} {...look} data-selected={selected}>
        {body}
      </div>
    )
  }
  if (nested) {
    const { disabled: _disabled, ...divProps } = rest as Record<string, unknown>
    return (
      <div
        {...divProps}
        {...look}
        role="link"
        tabIndex={0}
        aria-current={selected || undefined}
        data-selected={selected}
        onClick={(event) => {
          // a control inside the row answered for itself
          if ((event.target as HTMLElement).closest('button, a, input') !== null) return
          onOpen()
        }}
        onKeyDown={(event) => {
          if (event.key !== 'Enter' || event.target !== event.currentTarget) return
          onOpen()
        }}
      >
        {body}
      </div>
    )
  }
  return (
    <button
      type="button"
      {...rest}
      {...look}
      aria-current={selected || undefined}
      data-selected={selected}
      onClick={onOpen}
    >
      {body}
    </button>
  )
}

/**
 * One cell. The first of a row is its name and is said in full weight; the
 * rest are facts about it and are said quietly, so the eye finds the row by
 * its name and reads across only when it wants to.
 */
export function Cell({
  lead = false,
  strong = false,
  tone = 'muted',
  numeric = false,
  mono = false,
  end = false,
  title,
  narrow = 'keep',
  unlabelled = false,
  clip = false,
  lastOfRun = false,
  trailing = false,
  ordered = false,
  column,
  children,
}: {
  lead?: boolean
  /** the row is the one open */
  strong?: boolean
  tone?: 'muted' | 'plain' | 'quiet' | 'warn'
  numeric?: boolean
  mono?: boolean
  end?: boolean
  title?: string | undefined
  /**
   * What becomes of this column on a phone, where the row is stacked.
   *
   * `keep` is a fact under the name. `end` is the one the list is scanned
   * by - a count, a state - kept opposite the name on the first line.
   * `drop` is a column worth a table's width and not a phone's; it is a
   * press away in whatever the row opens.
   */
  narrow?: 'keep' | 'drop' | 'end'
  /**
   * The value says what it is, so it needs no column word beside it.
   *
   * For a student number, a person's kind, a unit's name - read as
   * themselves wherever they appear. Everything else takes its head's word
   * on a phone, because a fact with no column above it and no name beside
   * it is a number nobody can place.
   */
  unlabelled?: boolean
  /**
   * One line at every width, ending in an ellipsis rather than wrapping.
   *
   * For a value that is a list rather than a fact - the names a role may be
   * held by, the units it may be anchored at - where the whole of it is a
   * paragraph and the first few words are the answer.
   */
  clip?: boolean
  /**
   * The last fact with anything to say, on a run held to one line.
   *
   * A caller never passes it: the row knows which of its facts is last,
   * because it is the row that decided where the run begins and ends.
   */
  lastOfRun?: boolean
  /** after the scanned fact, filled in by the row; a caller never passes it */
  trailing?: boolean
  /** the scanned cell of a row that has trailing ones; filled in by the row */
  ordered?: boolean
  /**
   * Which column this is, filled in by the row.
   *
   * A caller never passes it: the row counts positions and the table holds
   * the head's words, which is how a phone can name a fact the column head
   * would have named.
   */
  column?: number
  children?: ReactNode
}) {
  const { labels, oneLine } = useContext(TableColumns)
  // A cell with nothing in it is a fact this row does not have, and a bare
  // column name standing on its own says the opposite.
  const said = children !== undefined && children !== null && children !== false && children !== ''
  const label =
    column === undefined || !said || unlabelled || narrow === 'end' ? '' : (labels[column] ?? '')
  if (lead) {
    return (
      <span
        {...stylex.props(
          styles.cell,
          styles.cellLead,
          strong && styles.cellStrong,
          tone === 'quiet' && styles.cellQuiet,
          numeric && styles.cellNumeric,
        )}
        title={title}
      >
        {children}
      </span>
    )
  }
  const look = stylex.props(
    styles.cell,
    tone === 'plain' && styles.cellPlain,
    tone === 'quiet' && styles.cellQuiet,
    tone === 'warn' && styles.cellWarn,
    numeric && styles.cellNumeric,
    mono && styles.cellMono,
    end && styles.cellEnd,
    narrow === 'drop' && styles.cellDropNarrow,
    narrow === 'end' && styles.cellEndNarrow,
    oneLine && styles.cellHeld,
    lastOfRun && styles.cellHeldLast,
    trailing && styles.cellTrailing,
    ordered && styles.cellEndOrdered,
    clip && styles.cellClipped,
    label !== '' && styles.cellLabel,
  )
  return (
    <span
      {...look}
      style={label === '' ? look.style : { ...look.style, ...labelVar(label) }}
      title={title}
    >
      {children}
    </span>
  )
}

/**
 * Whether a row's child has anything to say.
 *
 * A cell with nothing in it is a fact this row does not have - the same test
 * the cell itself makes before taking its column's word. Anything that is
 * not a cell is assumed to speak: it is somebody else's component, and this
 * cannot see inside it.
 */
const says = (child: ReactNode): boolean => {
  if (!isValidElement(child)) return child !== null && child !== false && child !== ''
  const props = child.props as { children?: ReactNode; narrow?: string }
  // A column worth a table's width and not a phone's is not drawn here at
  // all, and the rules are only drawn here - so it never has a side.
  if (child.type === Cell && props.narrow === 'drop') return false
  const held = props.children
  // A cell with nothing in it is a fact this row does not have - the same
  // test the cell itself makes. Anything else that is empty is a seat held
  // open for something this row has not got either.
  return held !== undefined && held !== null && held !== false && held !== ''
}

/** the words of a lead cell, which give way before the tags beside them do */
export function LeadWord({ children }: { children: ReactNode }) {
  return <span {...stylex.props(styles.cellLeadWord)}>{children}</span>
}
