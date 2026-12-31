import { type MouseEvent, type ReactNode, useMemo } from 'react'
import * as stylex from '@stylexjs/stylex'
import { ChevronDownIcon, GripVerticalIcon, TriangleAlertIcon } from 'lucide-react'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { useArrival } from '@qualy/ui/use-arrival'
import { Marked } from '@qualy/web-table/marked'
import { useList } from '@qualy/web-i18n'
import { trimAmount } from '../../entry/model.ts'
import { carryProps, overLine } from './carry-props.ts'
import { lines } from './line-styles.ts'
import { StandingTag } from './Marks.tsx'
import { ScoredBy } from './ScoredBy.tsx'
import { paperTable } from './shape.stylex.ts'
import { type PaperQuestion, type PaperRow, paperRows } from './tree.ts'
import type { Carry } from './use-carry.ts'
import type { Folds } from './use-folds.ts'
import type { PaperWork } from './use-paper.ts'
import type { Press } from './use-press.ts'
import {
  byShort,
  ceilingWords,
  groupNameOf,
  mostWords,
  nameOf,
  newsWords,
  stepsWords,
} from './words.ts'
import * as m from '#messages'

// The paper as one table: the groups and the questions under the same columns,
// folded and carried as they are in the contents beside it. A press on a line
// tells what it is and what may be done with it, where the press was.

const styles = stylex.create({
  columns: {
    gridTemplateColumns: {
      default: paperTable.columns,
      [paperTable.middling]: paperTable.columnsMiddling,
      [paperTable.narrow]: paperTable.columnsNarrow,
    },
    columnGap: { default: 20, [paperTable.middling]: 16, [paperTable.narrow]: 14 },
  },
  // a name says how deep it lies by where it begins
  deep: (depth: number) => ({ paddingInlineStart: depth * 20 }),
  from: (depth: number) => ({ '--carry-from': `${String(44 + depth * 20)}px` }),
  whole: { gridColumnEnd: 'span 2' },
  // who files it and how much there is of it give way first
  by: { display: { default: 'block', [paperTable.narrow]: 'none' }, paddingInlineStart: 12 },
  claims: {
    display: { default: 'block', [paperTable.middling]: 'none', [paperTable.narrow]: 'none' },
  },
  grip: {
    position: 'absolute',
    insetInlineStart: { default: 8, [paperTable.narrow]: 3 },
    insetBlockStart: 15,
    width: 14,
    height: 14,
    color: tokens.mutedForeground,
    cursor: 'grab',
    opacity: { default: 0, [stylex.when.ancestor(':hover')]: 0.75, '@media (hover: none)': 0 },
    transitionProperty: 'opacity',
    transitionDuration: '120ms',
  },
  seat: { width: 18, flexShrink: 0 },
  fold: {
    display: 'grid',
    width: 22,
    height: 22,
    flexShrink: 0,
    marginInlineStart: -4,
    placeItems: 'center',
    borderRadius: 6,
    color: tokens.mutedForeground,
    backgroundColor: { default: 'transparent', ':hover:not(:disabled)': tokens.hoverSurface },
    outline: 'none',
    boxShadow: { default: 'none', ':focus-visible': `0 0 0 2px ${tokens.focusRing}` },
  },
  foldGlyph: {
    width: 14,
    height: 14,
    transitionProperty: { default: 'transform', '@media (prefers-reduced-motion: reduce)': 'none' },
    transitionDuration: '160ms',
  },
  shut: { transform: 'rotate(-90deg)' },
  // where there is no room for the words their colour is still there
  news: {
    display: { default: 'inline', [paperTable.narrow]: 'inline-block' },
    width: { default: 'auto', [paperTable.narrow]: 7 },
    height: { default: 'auto', [paperTable.narrow]: 7 },
    overflow: 'hidden',
    borderRadius: { default: 0, [paperTable.narrow]: '50%' },
    fontSize: { default: 13, [paperTable.narrow]: 0 },
    backgroundColor: { default: 'transparent', [paperTable.narrow]: tokens.warning },
  },
  reach: { display: 'inline-flex', maxWidth: '100%', alignItems: 'center', gap: 5 },
  reachGlyph: { width: 13, height: 13, flexShrink: 0 },
})

/** whom a question's route finds nowhere, said before how many steps it has */
const reachOf = (work: PaperWork, itemId: string): string | null => {
  const routes = (work.alerts?.unreachable.routes ?? []).filter((one) => one.itemId === itemId)
  const normal = routes.find(({ route }) => route === 'normal')
  const again = routes.find(({ route }) => route === 'escalation')
  return normal !== undefined
    ? m.items_structureReachNormal({ count: normal.participants })
    : again !== undefined
      ? m.items_structureReachEscalation({ count: again.participants })
      : null
}

export function PaperTable({
  work,
  from,
  find = '',
  folds,
  carry,
  press,
  empty,
}: {
  work: PaperWork
  /** the group whose lines these are */
  from: string
  find?: string
  folds: Folds
  carry: Carry | undefined
  press: Press
  /** what stands there where there is no line */
  empty?: ReactNode
}) {
  const { tree } = work
  const { folded } = folds
  const arrival = useArrival()
  const rows = useMemo(() => paperRows(tree, from, { find, folded }), [tree, from, find, folded])
  if (rows.length === 0) {
    return find.trim() === '' && empty !== undefined ? (
      <>{empty}</>
    ) : (
      <p role="status" {...stylex.props(lines.none)}>
        {m.paper_noMatch()}
      </p>
    )
  }
  return (
    <div
      role="table"
      aria-label={m.items_tab()}
      data-testid="paper-table"
      {...stylex.props(lines.room, arrival)}
    >
      <div role="row" {...stylex.props(lines.head, styles.columns)}>
        <span role="columnheader">{m.items_name()}</span>
        <span role="columnheader">{m.items_scoringMethod()}</span>
        <span role="columnheader" {...stylex.props(lines.figure)}>
          {m.paper_most()}
        </span>
        <span role="columnheader" {...stylex.props(lines.figure)}>
          {m.items_ceiling()}
        </span>
        <span role="columnheader" {...stylex.props(styles.by)}>
          {m.items_channels()}
        </span>
        <span role="columnheader">{m.items_structureColChain()}</span>
        <span role="columnheader" {...stylex.props(lines.figure, styles.claims)}>
          {m.paper_claims()}
        </span>
      </div>
      {rows.map((row) =>
        row.kind === 'group' ? (
          <GroupLine
            key={row.group.id}
            row={row}
            open={!folded.has(row.group.id) || find.trim() !== ''}
            find={find}
            {...{ folds, carry, press }}
          />
        ) : (
          <QuestionLine
            key={row.question.key}
            work={work}
            question={row.question}
            depth={row.depth}
            {...{ find, carry, press }}
          />
        ),
      )}
    </div>
  )
}

const rowPress = (press: Press, kind: 'group' | 'item', key: string) => ({
  'data-line': key,
  onClick: (event: MouseEvent<HTMLElement>) => press.at(event, { kind, key }),
})

function GroupLine({
  row: { group, depth, holds, count, over },
  open,
  find,
  folds,
  carry,
  press,
}: {
  row: Extract<PaperRow, { kind: 'group' }>
  open: boolean
  find: string
  folds: Folds
  carry: Carry | undefined
  press: Press
}) {
  const name = groupNameOf(group.name)
  const of = { kind: 'group', id: group.id } as const
  const shown = press.isOpen('group', group.id)
  return (
    <div
      role="row"
      data-kind="group"
      data-depth={depth}
      {...rowPress(press, 'group', group.id)}
      {...carryProps(carry, of, name)}
      {...stylex.props(
        stylex.defaultMarker(),
        lines.row,
        styles.columns,
        styles.from(depth),
        lines.opens,
        shown && lines.open,
        carry !== undefined && overLine(carry, of),
      )}
    >
      <span role="cell" {...stylex.props(lines.names, styles.whole, styles.deep(depth))}>
        {carry !== undefined && <GripVerticalIcon aria-hidden {...stylex.props(styles.grip)} />}
        {holds ? (
          <button
            type="button"
            data-still=""
            aria-expanded={open}
            aria-label={m.paper_fold({ name })}
            // what is looked for is shown wherever it lies
            disabled={find.trim() !== ''}
            onClick={(event) => {
              event.stopPropagation()
              folds.toggle(group.id)
            }}
            {...stylex.props(styles.fold)}
          >
            <ChevronDownIcon
              aria-hidden
              {...stylex.props(styles.foldGlyph, !open && styles.shut)}
            />
          </button>
        ) : (
          <span aria-hidden {...stylex.props(styles.seat)} />
        )}
        <button
          type="button"
          aria-haspopup="dialog"
          title={name}
          {...stylex.props(lines.name, lines.nameGroup, shown && lines.nameOpen)}
        >
          <Marked text={name} sought={find} />
        </button>
        <span {...stylex.props(lines.beside)}>
          {over === null ? m.paper_many({ count }) : m.paper_manyOver({ count, sum: over })}
        </span>
      </span>
      <span role="cell" />
      <span role="cell" {...stylex.props(lines.figure, lines.strong)}>
        {group.cap === null ? m.paper_noLimit() : trimAmount(group.cap)}
      </span>
      <span role="cell" {...stylex.props(styles.by)} />
      <span role="cell" />
      <span role="cell" {...stylex.props(styles.claims)} />
    </div>
  )
}

function QuestionLine({
  work,
  question,
  depth,
  find,
  carry: offered,
  press,
}: {
  work: PaperWork
  question: PaperQuestion
  depth: number
  find: string
  carry: Carry | undefined
  press: Press
}) {
  const listed = useList()
  const { item, id } = question
  const name = nameOf(question.title)
  const of = { kind: 'item', id } as const
  const stopped = item?.status === 'voided'
  // one that was never saved has no place yet, and one out of use stays at its own
  const carry = item === null ? undefined : offered
  const shown = press.isOpen('item', question.key)
  const standing = work.standing.get(id)
  const notes = [
    ...(stopped ? [] : newsWords(standing?.news ?? [], listed)),
    ...(question.unsaved ? [item === null ? m.items_versionNew() : m.items_unsaved()] : []),
  ]
  const ceiling = item === null ? null : ceilingWords(item)
  const reach = item === null || stopped ? null : reachOf(work, id)
  const cell = [lines.cell, stopped && lines.cellQuiet]
  return (
    <div
      role="row"
      data-kind="question"
      data-depth={depth}
      data-status={item?.status ?? 'new'}
      {...rowPress(press, 'item', question.key)}
      {...carryProps(carry, of, name, stopped)}
      {...stylex.props(
        stylex.defaultMarker(),
        lines.row,
        styles.columns,
        styles.from(depth),
        lines.opens,
        stopped && lines.quiet,
        shown && lines.open,
        carry !== undefined && overLine(carry, of),
      )}
    >
      <span role="cell" {...stylex.props(lines.names, styles.deep(depth))}>
        {carry !== undefined && !stopped && (
          <GripVerticalIcon aria-hidden {...stylex.props(styles.grip)} />
        )}
        <span aria-hidden {...stylex.props(styles.seat)} />
        <button
          type="button"
          aria-haspopup="dialog"
          title={name}
          {...stylex.props(lines.name, shown && lines.nameOpen)}
        >
          <Marked text={name} sought={find} />
        </button>
        <span {...stylex.props(lines.tag)}>
          <StandingTag question={question} />
        </span>
        {notes.length > 0 && (
          <span title={listed(notes)} {...stylex.props(lines.beside, lines.due, styles.news)}>
            {listed(notes)}
          </span>
        )}
      </span>
      <span role="cell" {...stylex.props(cell)}>
        {item !== null && <ScoredBy batchId={work.batchId} item={item} />}
      </span>
      <span role="cell" {...stylex.props(cell, lines.figure)}>
        {item === null ? '' : mostWords(item)}
      </span>
      <span role="cell" {...stylex.props(cell, lines.figure)}>
        {item === null ? (
          ''
        ) : ceiling === null ? (
          <span aria-label={m.paper_ceilingUnknown()} {...stylex.props(lines.dash)}>
            –
          </span>
        ) : (
          ceiling
        )}
      </span>
      <span role="cell" {...stylex.props(cell, styles.by)}>
        {item === null ? '' : byShort(item)}
      </span>
      <span role="cell" {...stylex.props(cell)}>
        {reach !== null ? (
          <span title={reach} {...stylex.props(styles.reach, lines.due)}>
            <TriangleAlertIcon aria-hidden {...stylex.props(styles.reachGlyph)} />
            {reach}
          </span>
        ) : item === null ? (
          ''
        ) : (
          stepsWords(item)
        )}
      </span>
      <span role="cell" {...stylex.props(cell, lines.figure, styles.claims)}>
        {item === null || item.itemType === 'constant' || standing === undefined
          ? ''
          : m.queue_many({ count: standing.claims })}
      </span>
    </div>
  )
}
