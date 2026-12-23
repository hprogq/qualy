import { useEffect, useRef, useState, type ReactNode } from 'react'
import * as stylex from '@stylexjs/stylex'
import {
  ChevronDownIcon,
  ChevronRightIcon,
  EllipsisIcon,
  FilePlusIcon,
  FolderPlusIcon,
  GripVerticalIcon,
  PlusIcon,
  TriangleAlertIcon,
} from 'lucide-react'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { Button } from '@qualy/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@qualy/ui/dropdown-menu'
import { Card, CardEmpty, SearchField, Status } from '@qualy/ui/screen'
import { useUiCollection } from '@qualy/web-runtime'
import { Choice } from './Choice.tsx'
import { StructureHead } from './StructureHead.tsx'
import { paperPage } from './page-shape.stylex.ts'

import { calculatorAuthoringOptions } from '../../surfaces.ts'
import { trimAmount } from '../entry/model.ts'
import { draftKey, itemKey, type UnsavedQuestion } from './compositions.ts'
import {
  questionActs,
  shownRows,
  type QuestionActs,
  type Reach,
  type StructureRow,
} from './structure.ts'
import * as m from '#messages'

// The whole paper, one row at a time, drawn the way every tree on an
// administration screen is drawn: a white card, a strip of grey column
// words, rows cut by the faintest rule, a level told by how far a name is
// set in, and a state told by a dot beside a word.
//
// A section folds, and what can be done to a row waits at its end until the
// row is pointed at or holds the focus - forty rows are not forty sets of
// buttons - and is always there on a screen with nothing to point with.
// Searching keeps the sections a match sits in, so a question found by name
// is still read where it counts.

// The table answers to its own width, not the window's: beside the batch's
// rail a laptop leaves it far less room than the screen suggests, and seven
// fixed columns there squeezed the names - the thing a reader is looking
// for - down to a character or two.
const STACKED = '@container (max-width: 619.98px)'
const MIDDLING = '@container (min-width: 620px) and (max-width: 899.98px)'

/** the columns every row lines up against, where there is room for all of them */
const COLUMNS = 'minmax(0, 1fr) 5.25rem 4.75rem 9rem 8rem 5.5rem 4.5rem'
/** less room: the way a question is filed goes first, since it is rarely what differs */
const COLUMNS_MIDDLING = 'minmax(0, 1fr) 5.25rem 4.5rem 7.5rem 5rem 4.5rem'
const INDENT = 20
const INDENT_NARROW = 12
/** what stands before a name: the seat of the fold control or the grip, and the gap after each part */
const SEAT = 22
const LEAD_GAP = 4
/** where a row's words begin once stacked, for the line of facts under them */
const wordsFrom = (depth: number) =>
  (depth === 0 ? 0 : depth * INDENT_NARROW + LEAD_GAP) + SEAT + LEAD_GAP

const styles = stylex.create({
  menuColumn: { width: 176 },
  root: { display: 'flex', minWidth: 0, flexDirection: 'column', gap: 12 },
  // beside the page's name it takes what the line has left, up to what a
  // name needs; on a line of its own, the whole of it
  search: {
    minWidth: 0,
    maxWidth: { default: '14rem', [paperPage.narrow]: 'none' },
    flexGrow: 1,
    flexShrink: 1,
    flexBasis: '0%',
  },
  statusChoice: { width: 112, flexShrink: 0 },
  chevronDim: { opacity: 0.7 },
  // on a phone the card is the page, edge to edge
  card: {
    containerType: 'inline-size',
    borderRadius: { default: 14, [breakpoints.phone]: 0 },
    borderWidth: 1,
    borderInlineWidth: { default: 1, [breakpoints.phone]: 0 },
    borderStyle: 'solid',
    borderColor: tokens.border,
    boxShadow: { default: '0 1px 2px rgb(0 0 0 / 0.04)', [breakpoints.phone]: 'none' },
    marginInline: { default: null, [breakpoints.phone]: -16 },
  },
  // what the paper is still waiting for, said once under its name for as
  // long as there is more than one question to do it for
  waiting: {
    display: 'flex',
    minHeight: 40,
    alignItems: 'center',
    gap: 12,
    paddingInline: 16,
    paddingBlock: 6,
    borderBottomWidth: 1,
    borderBottomStyle: 'solid',
    borderBottomColor: tokens.divider,
  },
  head: {
    display: { default: 'grid', [STACKED]: 'none' },
    gridTemplateColumns: { default: COLUMNS, [MIDDLING]: COLUMNS_MIDDLING },
    alignItems: 'center',
    columnGap: 16,
    height: 32,
    paddingInline: 16,
    borderBottomWidth: 1,
    borderBottomStyle: 'solid',
    borderBottomColor: tokens.divider,
    backgroundColor: tokens.surfaceInset,
    fontSize: 11,
    fontWeight: 500,
    color: tokens.mutedForeground,
  },
  // a column's name stays on the strip's one line
  headWord: { minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' },
  end: { textAlign: 'right' },
  row: {
    display: 'grid',
    gridTemplateColumns: {
      default: COLUMNS,
      [MIDDLING]: COLUMNS_MIDDLING,
      [STACKED]: 'minmax(0, 1fr) auto auto',
    },
    alignItems: 'center',
    columnGap: { default: 16, [STACKED]: 10 },
    rowGap: { default: null, [STACKED]: 3 },
    minHeight: { default: 42, [STACKED]: 48 },
    paddingInline: 16,
    paddingBlock: { default: 0, [STACKED]: 8 },
    borderBottomWidth: { default: 1, ':last-child': 0 },
    borderBottomStyle: 'solid',
    borderBottomColor: tokens.divider,
    cursor: 'pointer',
    outlineOffset: -2,
    backgroundColor: {
      default: 'transparent',
      ':hover': `color-mix(in oklab, ${tokens.surfaceMuted} 55%, transparent)`,
    },
  },
  rowSelected: {
    backgroundColor: { default: tokens.surfaceMuted, ':hover': tokens.surfaceMuted },
  },
  // a section shown only because something inside it was found
  rowContext: { opacity: 0.6 },
  markBefore: { boxShadow: `inset 0 2px 0 0 ${tokens.primary}` },
  markAfter: { boxShadow: `inset 0 -2px 0 0 ${tokens.primary}` },
  markInto: { backgroundColor: `color-mix(in oklab, ${tokens.primary} 10%, transparent)` },
  lead: {
    display: 'flex',
    minWidth: 0,
    alignItems: 'center',
    gap: LEAD_GAP,
    gridColumn: { default: null, [STACKED]: 1 },
    gridRow: { default: null, [STACKED]: 1 },
  },
  // a section's name and what it says about itself take every column but the last
  leadSpan: { gridColumn: { default: '1 / 7', [MIDDLING]: '1 / 6', [STACKED]: 1 } },
  twistie: {
    display: 'flex',
    width: SEAT,
    height: 22,
    flexShrink: 0,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 0,
    borderWidth: 0,
    borderRadius: 6,
    backgroundColor: { default: 'transparent', ':hover': tokens.surfaceMuted },
    color: { default: tokens.mutedForeground, ':hover': tokens.foreground },
    cursor: 'pointer',
  },
  seat: {
    display: 'flex',
    width: SEAT,
    height: 22,
    flexShrink: 0,
    alignItems: 'center',
    justifyContent: 'center',
    color: tokens.mutedForeground,
  },
  // a row can be carried by a pointer; the grip says so where one rests
  grip: {
    width: 13,
    height: 13,
    opacity: {
      default: 0,
      [stylex.when.ancestor(':hover')]: 1,
      '@media (hover: none)': 0,
    },
    transitionProperty: 'opacity',
    transitionDuration: '120ms',
  },
  glyph: { width: 13, height: 13 },
  depthWide: { display: { default: 'block', [STACKED]: 'none' }, flexShrink: 0 },
  depthNarrow: { display: { default: 'none', [STACKED]: 'block' }, flexShrink: 0 },
  ordinal: {
    flexShrink: 0,
    marginInlineEnd: 4,
    fontSize: 12,
    fontVariantNumeric: 'tabular-nums',
    color: tokens.mutedForeground,
  },
  name: {
    minWidth: 0,
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
    fontSize: 13.5,
  },
  // The name is the way into the row: a real button, so the row's other
  // buttons stand beside it rather than inside something that is itself a
  // control. The rest of the row still answers a pointer.
  open: {
    display: 'block',
    minWidth: 0,
    margin: 0,
    padding: 0,
    borderWidth: 0,
    borderRadius: 4,
    backgroundColor: 'transparent',
    fontFamily: 'inherit',
    lineHeight: 'inherit',
    textAlign: 'start',
    color: 'inherit',
    cursor: 'pointer',
    outline: 'none',
    boxShadow: { default: 'none', ':focus-visible': `0 0 0 2px ${tokens.focusRing}` },
  },
  groupName: { flexShrink: 1, fontWeight: 600 },
  nameVoided: { color: tokens.mutedForeground, textDecorationLine: 'line-through' },
  nameComposing: { color: tokens.mutedForeground },
  hit: { fontWeight: 600, color: tokens.foreground },
  unsaved: {
    flexShrink: 0,
    marginInlineStart: 10,
    fontSize: 11,
    fontWeight: 500,
    whiteSpace: 'nowrap',
    color: tokens.warningForeground,
  },
  // what a section says about itself, quietly, after its name
  groupFacts: {
    display: { default: 'inline-flex', [STACKED]: 'none' },
    flexShrink: 0,
    marginInlineStart: 10,
    fontSize: 12,
    fontVariantNumeric: 'tabular-nums',
    whiteSpace: 'nowrap',
    color: tokens.mutedForeground,
  },
  // Every fact brings the hairline before it, and the strip it would stand
  // in at the start of a line is cut off: whichever fact a line begins with.
  factRun: {
    display: 'flex',
    minWidth: 0,
    flexWrap: 'wrap',
    alignItems: 'center',
    columnGap: 8,
    rowGap: 2,
    marginInlineStart: -9,
    clipPath: 'inset(0 0 0 9px)',
  },
  factItem: {
    display: 'inline-flex',
    alignItems: 'center',
    gap: 8,
    '::before': {
      width: 1,
      height: 10,
      flexShrink: 0,
      backgroundColor: `color-mix(in oklab, ${tokens.foreground} 12%, transparent)`,
      content: '""',
    },
  },
  cell: {
    display: { default: 'block', [STACKED]: 'none' },
    minWidth: 0,
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
    fontSize: 12.5,
    color: tokens.mutedForeground,
  },
  cellSource: { display: { default: 'block', [MIDDLING]: 'none', [STACKED]: 'none' } },
  figure: { textAlign: 'right', fontVariantNumeric: 'tabular-nums', color: tokens.foreground },
  // a route that finds some of the roster nowhere is what the column says
  // first: the steps are the question's own business, the people it
  // cannot reach are the round's
  reach: {
    display: 'inline-flex',
    minWidth: 0,
    maxWidth: '100%',
    alignItems: 'center',
    gap: 5,
    verticalAlign: 'middle',
    color: tokens.warningForeground,
  },
  reachIcon: { width: 12, height: 12, flexShrink: 0 },
  reachWords: { minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' },
  none: { color: tokens.mutedForeground },
  status: {
    display: 'flex',
    minWidth: 0,
    gridColumn: { default: null, [STACKED]: 2 },
    gridRow: { default: null, [STACKED]: 1 },
  },
  // Narrow, what the columns would have said goes on a line under the name,
  // each fact carrying its column's word, since there is no head above it.
  facts: {
    display: { default: 'none', [STACKED]: 'block' },
    gridColumn: '1 / -1',
    gridRow: 2,
    minWidth: 0,
    fontSize: 12,
    fontVariantNumeric: 'tabular-nums',
    color: tokens.mutedForeground,
  },
  acts: {
    display: 'inline-flex',
    justifySelf: 'end',
    alignItems: 'center',
    gap: 2,
    gridColumn: { default: null, [STACKED]: 3 },
    gridRow: { default: null, [STACKED]: 1 },
    opacity: {
      default: 0,
      [stylex.when.ancestor(':hover')]: 1,
      [stylex.when.ancestor(':focus-within')]: 1,
      '@media (hover: none)': 1,
    },
    transitionProperty: 'opacity',
    transitionDuration: '120ms',
  },
  // the two things a section can gain are one press away where there is a
  // pointer; on a phone they are in the row's menu, beside everything else
  actWide: { display: { default: 'inline-flex', [STACKED]: 'none' } },
  quietButton: { color: tokens.mutedForeground },
})

type StatusFilter = 'all' | 'draft' | 'active' | 'voided'

/** the key a question's unsaved changes are kept under */
const unsavedKey = (row: StructureRow) =>
  row.kind === 'draft' ? draftKey(row.id) : itemKey(row.id)

/** which sections this reader folded, remembered per round on this device */
const readFolded = (key: string): ReadonlySet<string> => {
  try {
    const held = window.localStorage.getItem(key)
    const ids: unknown = held === null ? [] : JSON.parse(held)
    return new Set(Array.isArray(ids) ? ids.filter((id) => typeof id === 'string') : [])
  } catch {
    return new Set()
  }
}

const writeFolded = (key: string, folded: ReadonlySet<string>) => {
  try {
    window.localStorage.setItem(key, JSON.stringify([...folded]))
  } catch {
    // nowhere to remember it; the folds last as long as the page does
  }
}

export function StructureTable({
  batchId,
  batchStatus,
  summary,
  otherWays,
  rows,
  unsaved,
  unreachable,
  selectedKey,
  onOpen,
  onAddGroup,
  onAddItem,
  onMove,
  accepts = () => true,
  onPublish,
  onPublishMany,
  onVoid,
  onRestore,
  onDuplicate,
  onDelete,
}: {
  /** which round this is, so the folds a reader made are its own */
  batchId: string
  /** where the round stands, which decides what may be done to a question */
  batchStatus: string
  /** the table's first line: the paper itself, and how much of it has been given out */
  summary?: ReactNode
  /** the ways somebody else brings to make a question, each a key beside the one that does here */
  otherWays?: ReactNode
  rows: readonly StructureRow[]
  /** the questions with changes nobody has saved, and what they are called now */
  unsaved?: ReadonlyMap<string, UnsavedQuestion>
  /** the questions whose route finds some of the roster nowhere, by how many */
  unreachable?: ReadonlyMap<string, Reach>
  selectedKey: string | null
  onOpen: (row: StructureRow) => void
  onAddGroup: (parentId: string | null) => void
  onAddItem: (groupId: string | null) => void
  /** the dragged row now belongs where the dropped row is */
  onMove: (dragged: StructureRow, target: StructureRow, edge: 'before' | 'after' | 'into') => void
  /** whether a drop there is one the page can carry out; no mark is drawn where it is not */
  accepts?: (
    dragged: StructureRow,
    target: StructureRow,
    edge: 'before' | 'after' | 'into',
  ) => boolean
  onPublish: (itemId: string) => void
  /** several questions are to be put to use together */
  onPublishMany: () => void
  onVoid: (itemId: string) => void
  onRestore: (itemId: string) => void
  onDuplicate: (itemId: string) => void
  onDelete: (itemId: string) => void
}) {
  const [search, setSearch] = useState('')
  const [status, setStatus] = useState<StatusFilter>('all')
  const foldKey = `qualy.assessment.structure-folded.${batchId}`
  const [folded, setFolded] = useState<ReadonlySet<string>>(() => readFolded(foldKey))
  useEffect(() => writeFolded(foldKey, folded), [foldKey, folded])
  const [drop, setDrop] = useState<{ key: string; edge: 'before' | 'after' | 'into' } | null>(null)
  // the row on the move, read while it is dragged over others: the drag's
  // own data cannot be read until the drop
  const carried = useRef<StructureRow | null>(null)

  // a round that is closed is read here and changed nowhere
  const closed = batchStatus === 'archived'

  // a way of scoring goes by the name it is chosen under; one nobody offers
  // any more has none here
  const calculators = useUiCollection(calculatorAuthoringOptions)
  const called = (method: string) =>
    calculators.find(({ ref }) => ref === method)?.label ?? m.items_structureEachByRule()

  const term = search.trim()
  const filtering = term !== '' || status !== 'all'
  const shown = shownRows(rows, { term, status, folded })
  const count = (filtering ? shown.map((one) => one.row) : rows).filter(
    (row) => row.kind !== 'group',
  ).length
  const unpublished = rows.filter(
    (row) => row.kind === 'item' && questionActs(row.status, batchStatus).publish,
  ).length

  const fold = (id: string) =>
    setFolded((was) => {
      const next = new Set(was)
      if (!next.delete(id)) next.add(id)
      return next
    })

  const edgeOf = (event: React.DragEvent, row: StructureRow) => {
    const box = event.currentTarget.getBoundingClientRect()
    const at = (event.clientY - box.top) / box.height
    if (row.kind === 'group' && at > 0.3 && at < 0.7) return 'into' as const
    return at < 0.5 ? ('before' as const) : ('after' as const)
  }

  /** everything every row needs to answer a drag and a press; written once */
  const handling = (row: StructureRow) => ({
    draggable: row.kind !== 'draft' && !closed,
    onDragStart: (event: React.DragEvent) => {
      carried.current = row
      event.dataTransfer.setData('qualy/row', row.key)
    },
    onDragEnd: () => {
      carried.current = null
    },
    onDragOver: (event: React.DragEvent) => {
      if (!event.dataTransfer.types.includes('qualy/row')) return
      const edge = edgeOf(event, row)
      if (carried.current !== null && !accepts(carried.current, row, edge)) {
        setDrop((mark) => (mark?.key === row.key ? null : mark))
        return
      }
      event.preventDefault()
      setDrop({ key: row.key, edge })
    },
    onDragLeave: () => setDrop((mark) => (mark?.key === row.key ? null : mark)),
    onDrop: (event: React.DragEvent) => {
      event.preventDefault()
      setDrop(null)
      carried.current = null
      const key = event.dataTransfer.getData('qualy/row')
      const dragged = rows.find((one) => one.key === key)
      const edge = edgeOf(event, row)
      if (dragged !== undefined && dragged.key !== row.key && accepts(dragged, row, edge)) {
        onMove(dragged, row, edge)
      }
    },
    onClick: (event: React.MouseEvent) => {
      // a control on the row, or a menu it opened, answered for itself
      if ((event.target as HTMLElement).closest('button, [role="menu"]') !== null) return
      onOpen(row)
    },
  })

  const markOf = (row: StructureRow) => {
    const marked = drop?.key === row.key ? drop.edge : null
    return marked === 'before'
      ? styles.markBefore
      : marked === 'after'
        ? styles.markAfter
        : marked === 'into'
          ? styles.markInto
          : null
  }

  /** the letters that were typed, wherever they fall in a name */
  const found = (name: string): ReactNode => {
    const lower = term.toLowerCase()
    if (lower === '') return name
    const parts: ReactNode[] = []
    let at = 0
    for (;;) {
      const hit = name.toLowerCase().indexOf(lower, at)
      if (hit === -1) break
      if (hit > at) parts.push(name.slice(at, hit))
      parts.push(
        <span key={hit} {...stylex.props(styles.hit)}>
          {name.slice(hit, hit + lower.length)}
        </span>,
      )
      at = hit + lower.length
    }
    if (parts.length === 0) return name
    if (at < name.length) parts.push(name.slice(at))
    return parts
  }

  return (
    <div {...stylex.props(styles.root)}>
      <StructureHead
        count={
          count === 0 && !filtering
            ? undefined
            : (filtering ? m.items_structureFound : m.items_treeSummaryNoCap)({ count })
        }
        finding={
          <>
            <SearchField
              name="structure-search"
              value={search}
              onChange={setSearch}
              label={m.items_structureSearch()}
              xstyle={styles.search}
            />
            <Choice
              aria-label={m.items_structureColStatus()}
              xstyle={styles.statusChoice}
              value={status}
              options={[
                { value: 'all', label: m.items_structureStatusAll() },
                { value: 'draft', label: m.items_statusDraft() },
                { value: 'active', label: m.items_structureStatusLive() },
                { value: 'voided', label: m.items_statusVoided() },
              ]}
              onChange={(next) => setStatus(next as StatusFilter)}
            />
          </>
        }
      >
        {/* One press to make something, one more to say what. Where it
            lands is settled in the form that opens - the paper to begin
            with, any section from there - or by starting from the
            section's own row. */}
        {closed ? undefined : (
          <>
            {otherWays}
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button>
                  <PlusIcon aria-hidden />
                  {m.items_structureNew()}
                  <ChevronDownIcon aria-hidden {...stylex.props(styles.chevronDim)} />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent
                align="end"
                className={stylex.props(styles.menuColumn).className}
              >
                <DropdownMenuItem onSelect={() => onAddItem(null)}>
                  <FilePlusIcon aria-hidden />
                  {m.items_new()}
                </DropdownMenuItem>
                <DropdownMenuItem onSelect={() => onAddGroup(null)}>
                  <FolderPlusIcon aria-hidden />
                  {m.items_groupNew()}
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </>
        )}
      </StructureHead>
      <Card data-testid="structure-table" xstyle={styles.card}>
        {summary}
        {unpublished > 1 && (
          <div
            {...stylex.props(styles.waiting)}
            data-testid="structure-waiting"
            data-count={unpublished}
          >
            <Status tone="warn">{m.items_unpublishedCount({ count: unpublished })}</Status>
            <Button variant="outline" size="xs" onClick={onPublishMany}>
              {m.items_publishMany()}
            </Button>
          </div>
        )}

        <div {...stylex.props(styles.head)}>
          <span {...stylex.props(styles.headWord)}>{m.items_structureColName()}</span>
          <span {...stylex.props(styles.headWord, styles.end)}>{m.items_structureColEach()}</span>
          <span {...stylex.props(styles.headWord, styles.end)}>{m.items_structureColMost()}</span>
          <span {...stylex.props(styles.headWord, styles.cellSource)}>
            {m.items_structureColSource()}
          </span>
          <span {...stylex.props(styles.headWord)}>{m.items_structureColChain()}</span>
          <span {...stylex.props(styles.headWord)}>{m.items_structureColStatus()}</span>
          <span />
        </div>

        {shown.length === 0 ? (
          <CardEmpty>
            {(filtering
              ? m.items_structureNoMatch
              : closed
                ? m.items_structureNothing
                : m.items_structureEmpty)()}
          </CardEmpty>
        ) : (
          <div data-testid="structure-rows">
            {shown.map(({ row, context, folded: shut, holds }) =>
              row.kind === 'group' ? (
                <GroupRow
                  key={row.key}
                  row={row}
                  context={context}
                  folded={shut}
                  folds={holds && !filtering}
                  selected={selectedKey === row.key}
                  mark={markOf(row)}
                  handlers={handling(row)}
                  name={found(row.name)}
                  onFold={() => fold(row.id)}
                  closed={closed}
                  onAddGroup={() => onAddGroup(row.id)}
                  onAddItem={() => onAddItem(row.id)}
                  onOpen={() => onOpen(row)}
                />
              ) : (
                <ItemRow
                  key={row.key}
                  row={row}
                  acts={questionActs(row.status, batchStatus)}
                  unsaved={unsaved?.has(unsavedKey(row)) === true}
                  method={row.method === undefined ? undefined : called(row.method)}
                  reach={row.kind === 'item' ? unreachable?.get(row.id) : undefined}
                  selected={selectedKey === row.key}
                  mark={markOf(row)}
                  handlers={handling(row)}
                  name={found(unsaved?.get(unsavedKey(row))?.title ?? row.name)}
                  onOpen={() => onOpen(row)}
                  onPublish={() => onPublish(row.id)}
                  onVoid={() => onVoid(row.id)}
                  onRestore={() => onRestore(row.id)}
                  onDuplicate={() => onDuplicate(row.id)}
                  onDelete={() => onDelete(row.id)}
                />
              ),
            )}
          </div>
        )}
      </Card>
    </div>
  )
}

/** what a row spreads onto its own element so a drag lands where it was drawn */
interface RowHandlers {
  draggable: boolean
  onDragStart: (event: React.DragEvent) => void
  onDragEnd: () => void
  onDragOver: (event: React.DragEvent) => void
  onDragLeave: () => void
  onDrop: (event: React.DragEvent) => void
  onClick: (event: React.MouseEvent) => void
}

/** a section: its number and name, what it is worth, and what it can gain */
function GroupRow({
  row,
  context,
  folded,
  folds,
  selected,
  mark,
  handlers,
  name,
  closed,
  onFold,
  onAddGroup,
  onAddItem,
  onOpen,
}: {
  row: StructureRow
  context: boolean
  folded: boolean
  /** whether a fold control belongs here: it holds something, and the table is not a search */
  folds: boolean
  selected: boolean
  mark: stylex.StyleXStyles | null
  handlers: RowHandlers
  name: ReactNode
  /** the round is closed: a section gains nothing any more */
  closed: boolean
  onFold: () => void
  onAddGroup: () => void
  onAddItem: () => void
  onOpen: () => void
}) {
  const label = row.name.trim() === '' ? m.items_groupUnnamed() : row.name
  const facts = [
    row.cap === null || row.cap === undefined
      ? m.items_structureUncapped()
      : m.items_capChip({ value: trimAmount(row.cap) }),
    row.subtotal === undefined ? null : m.items_structureSubtotal({ sum: row.subtotal }),
    row.count === undefined ? null : m.items_treeSummaryNoCap({ count: row.count }),
  ].filter((fact): fact is string => fact !== null)
  return (
    <div
      {...handlers}
      data-testid="structure-row"
      data-kind="group"
      data-depth={row.depth}
      data-context={context}
      data-folded={folded}
      data-subtotal={row.subtotal}
      {...stylex.props(
        styles.row,
        selected && styles.rowSelected,
        context && styles.rowContext,
        mark,
        stylex.defaultMarker(),
      )}
    >
      <span {...stylex.props(styles.lead, styles.leadSpan)}>
        <DepthSpacer depth={row.depth} />
        {folds ? (
          <button
            type="button"
            aria-expanded={!folded}
            aria-label={m.items_structureFold({ name: label })}
            {...stylex.props(styles.twistie)}
            onClick={(event) => {
              onFold()
              // a press made with a pointer gives the focus back, or the row
              // would keep its actions on show for good
              if (event.detail > 0) event.currentTarget.blur()
            }}
          >
            {folded ? (
              <ChevronRightIcon aria-hidden {...stylex.props(styles.glyph)} />
            ) : (
              <ChevronDownIcon aria-hidden {...stylex.props(styles.glyph)} />
            )}
          </button>
        ) : (
          <span aria-hidden {...stylex.props(styles.seat)} />
        )}
        <span {...stylex.props(styles.ordinal)}>{row.ordinal}</span>
        <button
          type="button"
          aria-current={selected || undefined}
          data-testid="structure-open"
          {...stylex.props(styles.open, styles.name, styles.groupName)}
          title={label}
          onClick={onOpen}
        >
          {row.name.trim() === '' ? label : name}
        </button>
        <span {...stylex.props(styles.groupFacts)}>
          <FactRun facts={facts} />
        </span>
      </span>
      <span {...stylex.props(styles.facts)} style={{ paddingLeft: wordsFrom(row.depth) }}>
        <FactRun facts={facts} />
      </span>
      {!closed && (
        <span {...stylex.props(styles.acts)}>
          <Button
            size="icon-xs"
            variant="ghost"
            aria-label={m.items_structureAddItemIn({ name: label })}
            title={m.items_outlineAddItem()}
            className={stylex.props(styles.actWide, styles.quietButton).className}
            onClick={(event) => {
              onAddItem()
              if (event.detail > 0) event.currentTarget.blur()
            }}
          >
            <FilePlusIcon aria-hidden />
          </Button>
          <Button
            size="icon-xs"
            variant="ghost"
            aria-label={m.items_structureAddGroupIn({ name: label })}
            title={m.items_outlineAddGroup()}
            className={stylex.props(styles.actWide, styles.quietButton).className}
            onClick={(event) => {
              onAddGroup()
              if (event.detail > 0) event.currentTarget.blur()
            }}
          >
            <FolderPlusIcon aria-hidden />
          </Button>
          <RowMenu name={label}>
            <DropdownMenuItem onSelect={onOpen}>{m.items_structureOpen()}</DropdownMenuItem>
            <DropdownMenuItem onSelect={onAddItem}>{m.items_outlineAddItem()}</DropdownMenuItem>
            <DropdownMenuItem onSelect={onAddGroup}>{m.items_outlineAddGroup()}</DropdownMenuItem>
          </RowMenu>
        </span>
      )}
    </div>
  )
}

/** the room a level takes: one step in per level, before the fold control's seat */
function DepthSpacer({ depth }: { depth: number }) {
  if (depth === 0) return null
  return (
    <>
      <span aria-hidden {...stylex.props(styles.depthWide)} style={{ width: depth * INDENT }} />
      <span
        aria-hidden
        {...stylex.props(styles.depthNarrow)}
        style={{ width: depth * INDENT_NARROW }}
      />
    </>
  )
}

/** a few quiet facts with a hairline between them */
function FactRun({ facts }: { facts: readonly string[] }) {
  return (
    <span {...stylex.props(styles.factRun)} data-testid="structure-facts">
      {facts.map((fact, index) => (
        <span key={`${index}:${fact}`} {...stylex.props(styles.factItem)}>
          {fact}
        </span>
      ))}
    </span>
  )
}

/** a question, read across the columns it fills */
function ItemRow({
  row,
  acts,
  unsaved,
  method,
  reach,
  selected,
  mark,
  handlers,
  name,
  onOpen,
  onPublish,
  onVoid,
  onRestore,
  onDuplicate,
  onDelete,
}: {
  row: StructureRow
  acts: QuestionActs
  /** it holds changes nobody has saved */
  unsaved: boolean
  /** what the way it is scored is called, where that says no amount */
  method: string | undefined
  /** how many on the roster its route finds nowhere, and on which route */
  reach: Reach | undefined
  selected: boolean
  mark: stylex.StyleXStyles | null
  handlers: RowHandlers
  name: ReactNode
  onOpen: () => void
  onPublish: () => void
  onVoid: () => void
  onRestore: () => void
  onDuplicate: () => void
  onDelete: () => void
}) {
  const composing = row.kind === 'draft'
  const label = row.name.trim() === '' ? m.items_untitled() : row.name
  const each = composing
    ? ''
    : row.each === undefined
      ? (method ?? '')
      : row.each.least === row.each.most
        ? trimAmount(row.each.most)
        : m.items_rangeBetween({
            min: trimAmount(row.each.least),
            max: trimAmount(row.each.most),
          })
  // points everybody is given are filed by nobody, so nothing limits how often
  const most =
    composing || row.review?.kind === 'automatic' ? '' : (row.most ?? m.items_structureUnlimited())
  const source =
    row.channels === undefined || row.channels.length === 0
      ? ''
      : (row.channels.includes('participant')
          ? row.channels.includes('administrative')
            ? m.items_entrySourceBoth
            : m.items_entrySourceStudent
          : m.items_entrySourceAdministrative)()
  const review =
    row.review === undefined
      ? ''
      : row.review.kind === 'automatic'
        ? m.items_modeAutomatic()
        : row.review.kind === 'direct'
          ? m.items_modeDirect()
          : row.review.escalation > 0
            ? m.items_structureStepsBoth({
                count: row.review.normal,
                escalation: row.review.escalation,
              })
            : m.items_structureSteps({ count: row.review.normal })
  const standing =
    row.status === 'active' ? (
      <Status tone="ok">{m.items_structureStatusLive()}</Status>
    ) : row.status === 'draft' ? (
      <Status tone="warn">{m.items_statusDraft()}</Status>
    ) : row.status === 'voided' ? (
      <Status>{m.items_statusVoided()}</Status>
    ) : row.status === 'composing' ? (
      <Status>{m.items_statusDraft()}</Status>
    ) : null
  const reachWords =
    reach === undefined
      ? null
      : (reach.route === 'normal'
          ? m.items_structureReachNormal
          : m.items_structureReachEscalation)({
          count: reach.count,
        })
  const reachMark =
    reachWords === null ? null : (
      <span
        {...stylex.props(styles.reach)}
        title={reachWords}
        data-testid="structure-reach"
        data-route={reach?.route}
        data-count={reach?.count}
      >
        <TriangleAlertIcon aria-hidden {...stylex.props(styles.reachIcon)} />
        <span {...stylex.props(styles.reachWords)}>{reachWords}</span>
      </span>
    )
  // stacked, the way a question is filed stays out: it is the same on most
  // rows and the longest of the four, and it pushed the rest onto a third line
  const facts = [
    each === '' ? '' : `${m.items_structureColEach()} ${each}`,
    most === '' ? '' : `${m.items_structureColMost()} ${most}`,
    review,
  ].filter((fact) => fact !== '')

  return (
    <div
      {...handlers}
      data-testid="structure-row"
      data-row={row.key}
      data-kind={row.kind}
      data-depth={row.depth}
      data-status={row.status}
      {...stylex.props(styles.row, selected && styles.rowSelected, mark, stylex.defaultMarker())}
    >
      <span {...stylex.props(styles.lead)}>
        <DepthSpacer depth={row.depth} />
        <span aria-hidden {...stylex.props(styles.seat)}>
          {!composing && <GripVerticalIcon {...stylex.props(styles.grip)} />}
        </span>
        <button
          type="button"
          aria-current={selected || undefined}
          data-testid="structure-open"
          {...stylex.props(
            styles.open,
            styles.name,
            row.status === 'voided' && styles.nameVoided,
            composing && styles.nameComposing,
          )}
          title={label}
          onClick={onOpen}
        >
          {row.name.trim() === '' ? label : name}
        </button>
        {unsaved && (
          <span {...stylex.props(styles.unsaved)} data-testid="structure-unsaved">
            {m.items_listUnsaved()}
          </span>
        )}
      </span>
      <span
        {...stylex.props(styles.cell, styles.figure, method !== undefined && styles.none)}
        data-testid="structure-each"
        data-each={row.each?.most ?? row.method ?? ''}
      >
        {each}
      </span>
      <span
        {...stylex.props(styles.cell, styles.figure, row.most === undefined && styles.none)}
        data-testid="structure-most"
      >
        {most}
      </span>
      <span {...stylex.props(styles.cell, styles.cellSource)}>{source}</span>
      <span
        {...stylex.props(styles.cell)}
        data-testid="structure-review"
        data-review={
          row.review?.kind === 'steps'
            ? `${row.review.normal}+${row.review.escalation}`
            : row.review?.kind
        }
      >
        {reachMark ?? review}
      </span>
      <span {...stylex.props(styles.status)}>{standing}</span>
      <span {...stylex.props(styles.facts)} style={{ paddingLeft: wordsFrom(row.depth) }}>
        <FactRun facts={facts} />
        {reachMark}
      </span>
      <span {...stylex.props(styles.acts)}>
        {!composing && (
          <RowMenu name={label}>
            <DropdownMenuItem onSelect={onOpen}>{m.items_structureOpen()}</DropdownMenuItem>
            {acts.publish && (
              <DropdownMenuItem onSelect={onPublish}>{m.items_publish()}</DropdownMenuItem>
            )}
            {acts.copy && (
              <DropdownMenuItem onSelect={onDuplicate}>{m.items_copy()}</DropdownMenuItem>
            )}
            {acts.void && <DropdownMenuItem onSelect={onVoid}>{m.items_void()}</DropdownMenuItem>}
            {acts.restore && (
              <DropdownMenuItem onSelect={onRestore}>{m.items_restore()}</DropdownMenuItem>
            )}
            {acts.delete && (
              <>
                <DropdownMenuSeparator />
                <DropdownMenuItem variant="destructive" onSelect={onDelete}>
                  {m.items_delete()}
                </DropdownMenuItem>
              </>
            )}
          </RowMenu>
        )}
      </span>
    </div>
  )
}

function RowMenu({ name, children }: { name: string; children: ReactNode }) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          variant="ghost"
          size="icon-xs"
          aria-label={m.items_structureRowMenuOf({ name })}
          className={stylex.props(styles.quietButton).className}
        >
          <EllipsisIcon aria-hidden />
        </Button>
      </DropdownMenuTrigger>
      {/* A portal's events travel up the React tree, not the DOM one, so a
          press in here reaches the row this menu was opened from - which
          opened the question every time somebody published one from the
          list. */}
      <DropdownMenuContent
        align="end"
        className={stylex.props(styles.menuColumn).className}
        onClick={(event) => event.stopPropagation()}
      >
        {children}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
