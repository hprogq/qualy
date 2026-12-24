import * as stylex from '@stylexjs/stylex'
import { GripVerticalIcon, TriangleAlertIcon } from 'lucide-react'
import type { ReactNode } from 'react'
import { DropdownMenuItem, DropdownMenuSeparator } from '@qualy/ui/dropdown-menu'
import { Status } from '@qualy/ui/screen'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import * as m from '#messages'
import { trimAmount } from '../../entry/model.ts'
import { wordsFrom } from './depth.ts'
import type { QuestionActs, Reach, StructureRow } from '../structure.ts'
import { DepthSpacer, FactRun, type RowHandlers, RowMenu } from './parts.tsx'
import { tableStyles } from './styles.ts'
import { tableShape } from './shape.stylex.ts'

// A question of the table, and what can be done with it.

const styles = stylex.create({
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
  nameVoided: { color: tokens.mutedForeground, textDecorationLine: 'line-through' },
  nameComposing: { color: tokens.mutedForeground },
  unsaved: {
    flexShrink: 0,
    marginInlineStart: 10,
    fontSize: 11,
    fontWeight: 500,
    whiteSpace: 'nowrap',
    color: tokens.warningForeground,
  },
  cell: {
    display: { default: 'block', [tableShape.stacked]: 'none' },
    minWidth: 0,
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
    fontSize: 12.5,
    color: tokens.mutedForeground,
  },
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
    gridColumn: { default: null, [tableShape.stacked]: 2 },
    gridRow: { default: null, [tableShape.stacked]: 1 },
  },
})

/** a question, read across the columns it fills */
export function ItemRow({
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
      {...stylex.props(
        tableStyles.row,
        selected && tableStyles.rowSelected,
        mark,
        stylex.defaultMarker(),
      )}
    >
      <span {...stylex.props(tableStyles.lead)}>
        <DepthSpacer depth={row.depth} />
        <span aria-hidden {...stylex.props(tableStyles.seat)}>
          {!composing && <GripVerticalIcon {...stylex.props(styles.grip)} />}
        </span>
        <button
          type="button"
          aria-current={selected || undefined}
          data-testid="structure-open"
          {...stylex.props(
            tableStyles.open,
            tableStyles.name,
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
      <span {...stylex.props(styles.cell, tableStyles.cellSource)}>{source}</span>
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
      <span {...stylex.props(tableStyles.facts)} style={{ paddingLeft: wordsFrom(row.depth) }}>
        <FactRun facts={facts} />
        {reachMark}
      </span>
      <span {...stylex.props(tableStyles.acts)}>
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
