import * as stylex from '@stylexjs/stylex'
import { ChevronDownIcon, ChevronRightIcon, FilePlusIcon, FolderPlusIcon } from 'lucide-react'
import type { ReactNode } from 'react'
import { Button } from '@qualy/ui/button'
import { DropdownMenuItem } from '@qualy/ui/dropdown-menu'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import * as m from '#messages'
import { trimAmount } from '../../entry/model.ts'
import { wordsFrom } from './depth.ts'
import type { StructureRow } from '../structure.ts'
import { DepthSpacer, FactRun, type RowHandlers, RowMenu } from './parts.tsx'
import { tableStyles } from './styles.ts'
import { tableShape } from './shape.stylex.ts'

// A section of the table, and what can be done with it.

/** what stands before a name: the seat of the fold control or the grip, and the gap after each part */
const SEAT = 22

const styles = stylex.create({
  // a section shown only because something inside it was found
  rowContext: { opacity: 0.6 },
  // a section's name and what it says about itself take every column but the last
  leadSpan: {
    gridColumn: { default: '1 / 7', [tableShape.middling]: '1 / 6', [tableShape.stacked]: 1 },
  },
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
  glyph: { width: 13, height: 13 },
  ordinal: {
    flexShrink: 0,
    marginInlineEnd: 4,
    fontSize: 12,
    fontVariantNumeric: 'tabular-nums',
    color: tokens.mutedForeground,
  },
  groupName: { flexShrink: 1, fontWeight: 600 },
  // what a section says about itself, quietly, after its name
  groupFacts: {
    display: { default: 'inline-flex', [tableShape.stacked]: 'none' },
    flexShrink: 0,
    marginInlineStart: 10,
    fontSize: 12,
    fontVariantNumeric: 'tabular-nums',
    whiteSpace: 'nowrap',
    color: tokens.mutedForeground,
  },
  // the two things a section can gain are one press away where there is a
  // pointer; on a phone they are in the row's menu, beside everything else
  actWide: { display: { default: 'inline-flex', [tableShape.stacked]: 'none' } },
})

/** a section: its number and name, what it is worth, and what it can gain */
export function GroupRow({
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
        tableStyles.row,
        selected && tableStyles.rowSelected,
        context && styles.rowContext,
        mark,
        stylex.defaultMarker(),
      )}
    >
      <span {...stylex.props(tableStyles.lead, styles.leadSpan)}>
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
          <span aria-hidden {...stylex.props(tableStyles.seat)} />
        )}
        <span {...stylex.props(styles.ordinal)}>{row.ordinal}</span>
        <button
          type="button"
          aria-current={selected || undefined}
          data-testid="structure-open"
          {...stylex.props(tableStyles.open, tableStyles.name, styles.groupName)}
          title={label}
          onClick={onOpen}
        >
          {row.name.trim() === '' ? label : name}
        </button>
        <span {...stylex.props(styles.groupFacts)}>
          <FactRun facts={facts} />
        </span>
      </span>
      <span {...stylex.props(tableStyles.facts)} style={{ paddingLeft: wordsFrom(row.depth) }}>
        <FactRun facts={facts} />
      </span>
      {!closed && (
        <span {...stylex.props(tableStyles.acts)}>
          <Button
            size="icon-xs"
            variant="ghost"
            aria-label={m.items_structureAddItemIn({ name: label })}
            title={m.items_outlineAddItem()}
            className={stylex.props(styles.actWide, tableStyles.quietButton).className}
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
            className={stylex.props(styles.actWide, tableStyles.quietButton).className}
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
