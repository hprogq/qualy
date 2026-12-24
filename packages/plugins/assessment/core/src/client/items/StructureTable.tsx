import * as stylex from '@stylexjs/stylex'
import { ChevronDownIcon, FilePlusIcon, FolderPlusIcon, PlusIcon } from 'lucide-react'
import { type ReactNode, useEffect, useRef, useState } from 'react'
import { Button } from '@qualy/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@qualy/ui/dropdown-menu'
import { Card, CardEmpty, SearchField, Status } from '@qualy/ui/screen'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { useUiCollection } from '@qualy/web-runtime'
import * as m from '#messages'
import { calculatorAuthoringOptions } from '../../surfaces.ts'
import { Choice } from './Choice.tsx'
import { StructureHead } from './StructureHead.tsx'
import type { UnsavedQuestion } from './compositions.ts'
import { paperPage } from './page-shape.stylex.ts'
import { GroupRow } from './structure-table/GroupRow.tsx'
import { ItemRow } from './structure-table/ItemRow.tsx'
import { readFolded, unsavedKey, writeFolded } from './structure-table/folded.ts'
import { tableStyles } from './structure-table/styles.ts'
import { questionActs, type Reach, shownRows, type StructureRow } from './structure.ts'
import { tableShape } from './structure-table/shape.stylex.ts'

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

const styles = stylex.create({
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
    display: { default: 'grid', [tableShape.stacked]: 'none' },
    gridTemplateColumns: {
      default: tableShape.columns,
      [tableShape.middling]: tableShape.columnsMiddling,
    },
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
  markBefore: { boxShadow: `inset 0 2px 0 0 ${tokens.primary}` },
  markAfter: { boxShadow: `inset 0 -2px 0 0 ${tokens.primary}` },
  markInto: { backgroundColor: `color-mix(in oklab, ${tokens.primary} 10%, transparent)` },
  hit: { fontWeight: 600, color: tokens.foreground },
})

type StatusFilter = 'all' | 'draft' | 'active' | 'voided'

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
                className={stylex.props(tableStyles.menuColumn).className}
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
          <span {...stylex.props(styles.headWord, tableStyles.cellSource)}>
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
