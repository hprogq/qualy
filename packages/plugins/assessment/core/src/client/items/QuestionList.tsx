import { useEffect, useRef, useState, type ReactNode } from 'react'
import * as stylex from '@stylexjs/stylex'
import { PlusIcon } from 'lucide-react'
import { trimAmount } from '../entry/model.ts'
import { Button } from '@qualy/ui/button'
import { ScrollArea } from '@qualy/ui/scroll-area'
import { SearchField } from '@qualy/ui/screen'
import { ToggleGroup, ToggleGroupItem } from '@qualy/ui/toggle-group'
import { useLingering } from '@qualy/ui/use-lingering'
import { VisuallyHidden } from '@qualy/ui/visually-hidden'
import { tokens } from '@qualy/ui/theme/tokens.stylex'

import { draftKey, itemKey, type UnsavedQuestion } from './compositions.ts'
import type { EditorArea } from './editor/draft/problem.ts'
import { type Outline } from './editor/problems.ts'
import { AREA_LABEL } from './editor/words.ts'
import { shownRows, type StructureRow } from './structure.ts'
import * as m from '#messages'

// Every question of the round, beside the one that is open.
//
// The same rows the paper's own table reads, in the same order, so a
// question is where the reader left it. Under the open one stand the parts
// of its form: which one is being read, and which still want something.

const styles = stylex.create({
  root: {
    display: 'flex',
    minWidth: 0,
    minHeight: 0,
    flexGrow: 1,
    flexShrink: 1,
    flexBasis: '0%',
    flexDirection: 'column',
  },
  find: { display: 'flex', flexShrink: 0, gap: 6, paddingInline: 12, paddingBottom: 8 },
  search: { minWidth: 0, flexGrow: 1, height: 32 },
  filter: { flexShrink: 0, paddingInline: 12, paddingBottom: 6 },
  scroller: { minHeight: 0, flexGrow: 1, flexShrink: 1, flexBasis: '0%' },
  list: {
    display: 'flex',
    flexDirection: 'column',
    margin: 0,
    padding: 0,
    paddingInline: 8,
    paddingBottom: 16,
    listStyleType: 'none',
  },
  group: {
    display: 'flex',
    minWidth: 0,
    height: 32,
    alignItems: 'center',
    gap: 8,
    marginTop: 6,
    paddingInlineEnd: 8,
    fontSize: 12,
    color: tokens.mutedForeground,
  },
  groupName: {
    minWidth: 0,
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
    fontSize: 13,
    fontWeight: 600,
    color: tokens.foreground,
  },
  groupCap: {
    flexShrink: 0,
    marginInlineStart: 'auto',
    fontVariantNumeric: 'tabular-nums',
    whiteSpace: 'nowrap',
  },
  ordinal: { flexShrink: 0, fontVariantNumeric: 'tabular-nums' },
  row: {
    display: 'flex',
    width: '100%',
    height: 34,
    minWidth: 0,
    alignItems: 'center',
    gap: 10,
    borderWidth: 0,
    borderRadius: tokens.radiusMd,
    paddingInlineEnd: 10,
    fontFamily: 'inherit',
    fontSize: 13,
    textAlign: 'start',
    color: tokens.foreground,
    outline: 'none',
    boxShadow: { default: 'none', ':focus-visible': `inset 0 0 0 2px ${tokens.focusRing}` },
    transitionProperty: 'background-color',
    transitionDuration: '150ms',
  },
  rowOther: {
    cursor: 'pointer',
    backgroundColor: {
      default: 'transparent',
      ':hover': `color-mix(in oklab, ${tokens.surfaceMuted} 45%, transparent)`,
    },
  },
  rowOpen: { cursor: 'default', fontWeight: 600, backgroundColor: tokens.surfaceMuted },
  rowName: {
    minWidth: 0,
    flexGrow: 1,
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
  },
  withdrawn: { color: tokens.mutedForeground },
  standing: {
    width: 7,
    height: 7,
    flexShrink: 0,
    boxSizing: 'border-box',
    borderRadius: '9999px',
    borderWidth: 1.5,
    borderStyle: 'solid',
    borderColor: `color-mix(in oklab, ${tokens.mutedForeground} 60%, transparent)`,
  },
  standingLive: { borderColor: tokens.success, backgroundColor: tokens.success },
  aside: { flexShrink: 0, fontSize: 11, fontWeight: 500, whiteSpace: 'nowrap' },
  asideUnsaved: { color: tokens.warningForeground },
  asideQuiet: { color: tokens.mutedForeground },
  // The parts unfold under a row as those of the last one fold away, both
  // over the same moment, so the rows between the two slide and no others.
  fold: {
    display: 'grid',
    gridTemplateRows: '0fr',
    transitionProperty: 'grid-template-rows',
    transitionDuration: { default: '180ms', '@media (prefers-reduced-motion: reduce)': '0ms' },
    transitionTimingFunction: 'cubic-bezier(0.22, 0.61, 0.36, 1)',
  },
  unfolded: { gridTemplateRows: '1fr' },
  parts: {
    display: 'flex',
    minHeight: 0,
    overflow: 'hidden',
    flexDirection: 'column',
    margin: 0,
    padding: 0,
    listStyleType: 'none',
  },
  partsRoom: { height: 4, flexShrink: 0 },
  part: {
    display: 'flex',
    width: '100%',
    height: 28,
    minWidth: 0,
    alignItems: 'center',
    gap: 8,
    borderWidth: 0,
    borderInlineStartWidth: 1,
    borderInlineStartStyle: 'solid',
    borderInlineStartColor: tokens.border,
    paddingInline: 10,
    backgroundColor: 'transparent',
    fontFamily: 'inherit',
    fontSize: 12.5,
    textAlign: 'start',
    color: { default: tokens.mutedForeground, ':hover': tokens.foreground },
    cursor: 'pointer',
    outline: 'none',
    boxShadow: { default: 'none', ':focus-visible': `inset 0 0 0 2px ${tokens.focusRing}` },
  },
  partIn: {
    borderInlineStartColor: tokens.foreground,
    fontWeight: 500,
    color: tokens.foreground,
  },
  partWants: {
    width: 6,
    height: 6,
    flexShrink: 0,
    marginInlineStart: 'auto',
    borderRadius: '9999px',
    backgroundColor: tokens.warning,
  },
  partWrong: { backgroundColor: tokens.danger },
  empty: {
    margin: 0,
    paddingInline: 8,
    paddingBlock: 20,
    fontSize: 13,
    color: tokens.mutedForeground,
  },
})

/** what one level of the paper sets a row in by */
const STEP = 12

const keyOf = (row: StructureRow) => (row.kind === 'draft' ? draftKey(row.id) : itemKey(row.id))

export function QuestionList({
  rows,
  unsaved,
  open,
  outline,
  at,
  lead,
  away = false,
  onOpen,
  onArea,
  onAdd,
}: {
  /** the paper as rows, in the order its table reads them */
  rows: readonly StructureRow[]
  /** the questions with changes nobody has saved, and what they are called now */
  unsaved: ReadonlyMap<string, UnsavedQuestion>
  /** the open question, by the key its changes are kept under */
  open: string
  /** the parts of its form, and what each still wants */
  outline: Outline
  /** the part being read; null until the form has said */
  at: EditorArea | null
  /** what stands over the search: the way back, and the keys to either side */
  lead?: ReactNode
  /** out of sight for now, because something else needs its room */
  away?: boolean
  onOpen: (row: StructureRow) => void
  onArea: (area: EditorArea) => void
  /** absent where nothing may be added */
  onAdd?: (() => void) | undefined
}) {
  const [term, setTerm] = useState('')
  const [filter, setFilter] = useState<'all' | 'draft'>('all')
  const questions = rows.filter((row) => row.kind !== 'group')
  const unused = questions.filter((row) => row.kind === 'draft' || row.status === 'draft').length
  // with nothing left to publish there is nothing to filter for, and the
  // list it had been narrowed to is the whole one again
  const status = unused === 0 ? 'all' : filter
  const shown = shownRows(rows, { term, status, folded: new Set() })

  // the open row stays in sight as the keys step past the edge of the list,
  // and is there when the list is back from having made way
  const seat = useRef<HTMLLIElement>(null)
  useEffect(() => {
    if (!away) seat.current?.scrollIntoView({ block: 'nearest' })
  }, [open, away])

  return (
    <div {...stylex.props(styles.root)} data-testid="question-list">
      {lead}
      <div {...stylex.props(styles.find)}>
        <SearchField
          value={term}
          onChange={setTerm}
          label={m.items_listSearch()}
          name="question-search"
          xstyle={styles.search}
        />
        {onAdd !== undefined && (
          <Button
            variant="outline"
            size="icon-sm"
            aria-label={m.items_new()}
            title={m.items_new()}
            onClick={onAdd}
          >
            <PlusIcon aria-hidden />
          </Button>
        )}
      </div>
      {unused > 0 && unused < questions.length && (
        <div {...stylex.props(styles.filter)}>
          <ToggleGroup
            size="xs"
            fill
            aria-label={m.items_listFilter()}
            value={status}
            onValueChange={(next) => setFilter(next as 'all' | 'draft')}
          >
            <ToggleGroupItem value="all">
              {m.items_listAll({ count: questions.length })}
            </ToggleGroupItem>
            <ToggleGroupItem value="draft">
              {m.items_listUnpublished({ count: unused })}
            </ToggleGroupItem>
          </ToggleGroup>
        </div>
      )}
      <ScrollArea scrollbars="y" xstyle={styles.scroller}>
        {shown.length === 0 ? (
          <p {...stylex.props(styles.empty)}>{m.items_structureNoMatch()}</p>
        ) : (
          <ul {...stylex.props(styles.list)} aria-label={m.items_listName()}>
            {shown.map(({ row }) =>
              row.kind === 'group' ? (
                <li
                  key={row.key}
                  {...stylex.props(styles.group)}
                  style={{ paddingInlineStart: 8 + row.depth * STEP }}
                  data-testid="question-list-group"
                >
                  <span {...stylex.props(styles.ordinal)}>{row.ordinal}</span>
                  <span {...stylex.props(styles.groupName)} title={row.name}>
                    {row.name.trim() === '' ? m.items_groupUnnamed() : row.name}
                  </span>
                  {row.cap !== null && row.cap !== undefined && (
                    <span {...stylex.props(styles.groupCap)}>
                      {m.items_listCap({ cap: trimAmount(row.cap) })}
                    </span>
                  )}
                </li>
              ) : (
                <QuestionRow
                  key={row.key}
                  seat={keyOf(row) === open ? seat : undefined}
                  row={row}
                  name={unsaved.get(keyOf(row))?.title ?? row.name}
                  unsaved={unsaved.has(keyOf(row))}
                  outline={keyOf(row) === open ? outline : null}
                  at={at}
                  onOpen={() => onOpen(row)}
                  onArea={onArea}
                />
              ),
            )}
          </ul>
        )}
      </ScrollArea>
    </div>
  )
}

function QuestionRow({
  seat,
  row,
  name,
  unsaved,
  outline,
  at,
  onOpen,
  onArea,
}: {
  seat: React.RefObject<HTMLLIElement | null> | undefined
  row: StructureRow
  name: string
  unsaved: boolean
  /** the parts of its form while it is the open one; null otherwise */
  outline: Outline | null
  at: EditorArea | null
  onOpen: () => void
  onArea: (area: EditorArea) => void
}) {
  const open = outline !== null
  // kept while they fold away, or they would vanish rather than close
  const parts = useLingering(outline)
  const indent = 14 + (row.depth - 1) * STEP
  const live = row.status === 'active'
  const withdrawn = row.status === 'voided'
  return (
    <li ref={seat} data-testid="question-list-row" data-open={open} data-status={row.status}>
      <button
        type="button"
        aria-current={open ? 'true' : undefined}
        onClick={() => !open && onOpen()}
        {...stylex.props(styles.row, open ? styles.rowOpen : styles.rowOther)}
        style={{ paddingInlineStart: Math.max(14, indent) }}
      >
        <span aria-hidden {...stylex.props(styles.standing, live && styles.standingLive)} />
        <span {...stylex.props(styles.rowName, withdrawn && styles.withdrawn)} title={name}>
          {name.trim() === '' ? m.items_untitled() : name}
        </span>
        {unsaved ? (
          <span {...stylex.props(styles.aside, styles.asideUnsaved)}>{m.items_listUnsaved()}</span>
        ) : withdrawn ? (
          <span {...stylex.props(styles.aside, styles.asideQuiet)}>{m.items_statusVoided()}</span>
        ) : (
          <VisuallyHidden>
            {(live ? m.items_structureStatusLive : m.items_statusDraft)()}
          </VisuallyHidden>
        )}
      </button>
      <div {...stylex.props(styles.fold, open && styles.unfolded)} inert={!open}>
        {parts !== null && (
          <ul
            {...stylex.props(styles.parts)}
            style={{ marginInlineStart: Math.max(14, indent) + 3 }}
            aria-label={m.items_listParts()}
          >
            {parts.map(({ area, tone }) => (
              <li key={area}>
                <button
                  type="button"
                  data-testid="question-part"
                  data-part={area}
                  data-tone={tone}
                  aria-current={open && at === area ? 'location' : undefined}
                  onClick={() => onArea(area)}
                  {...stylex.props(styles.part, open && at === area && styles.partIn)}
                >
                  {AREA_LABEL[area]()}
                  {tone !== 'ok' && (
                    <>
                      <span
                        aria-hidden
                        {...stylex.props(styles.partWants, tone === 'error' && styles.partWrong)}
                      />
                      <VisuallyHidden>
                        {(tone === 'error' ? m.items_partWrong : m.items_partWants)()}
                      </VisuallyHidden>
                    </>
                  )}
                </button>
              </li>
            ))}
            <li aria-hidden {...stylex.props(styles.partsRoom)} />
          </ul>
        )}
      </div>
    </li>
  )
}
