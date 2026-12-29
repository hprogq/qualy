import { type ReactNode, useCallback, useDeferredValue, useMemo, useRef, useState } from 'react'
import * as stylex from '@stylexjs/stylex'
import {
  ArrowDownIcon,
  ArrowUpIcon,
  CheckIcon,
  FileInputIcon,
  RotateCcwIcon,
  UploadIcon,
} from 'lucide-react'
import { Button } from '@qualy/ui/button'
import { IconKey } from '@qualy/ui/icon-key'
import { Kbd } from '@qualy/ui/kbd'
import { Nothing } from '@qualy/ui/nothing'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { toast } from '@qualy/ui/toast'
import { useLocale } from '@qualy/web-i18n'
import { Seek } from '@qualy/web-table/seek'
import { type Cells, nameIn } from '../../../dictionaries/columns.ts'
import { Bar, Columns, Work } from '../../charter/Bar.tsx'
import { cellWords } from '../../words/dictionary-words.ts'
import type { GridActs } from '../grid/acts.ts'
import { blockOf, type Choice, one, partsOfBlock, placesOf, type Spot } from '../grid/choice.ts'
import { filled, filledDown } from '../grid/commands.ts'
import { SheetGrid } from '../grid/SheetGrid.tsx'
import { isWhole, keysIn, linesOf, type View, WHOLE } from '../grid/view.ts'
import type { Findings } from '../sheet/findings.ts'
import {
  decide,
  insertColumns,
  insertRows,
  removeRows,
  type Row,
  type Sheet,
} from '../sheet/state.ts'
import type { SheetStore } from '../sheet/store.ts'
import { barStyles as b } from './bar-styles.ts'
import { ChosenBar } from './ChosenBar.tsx'
import { ColumnMenu } from './ColumnMenu.tsx'
import { FilterKey } from './FilterKey.tsx'
import { freshColumns } from './fresh-columns.ts'
import { LongFoot } from './LongFoot.tsx'
import { MenuLine } from './MenuLine.tsx'
import { onMac } from './on-mac.ts'
import { RowMenu } from './RowMenu.tsx'
import { StepKeys } from './StepKeys.tsx'
import * as m from '#messages'

const styles = stylex.create({
  ground: { display: 'flex', minHeight: 0, flexGrow: 1, flexDirection: 'column' },
  side: {
    display: 'flex',
    minWidth: 0,
    minHeight: 0,
    flexGrow: 1,
    flexShrink: 1,
    flexBasis: 0,
    flexDirection: 'column',
    backgroundColor: tokens.surface,
  },
  // over the first cell of a list with nothing in it, and gone with the first letter
  hint: {
    position: 'absolute',
    zIndex: 5,
    // under the names of the columns, in the middle of the first row
    insetBlockStart: 47,
    insetInlineStart: 66,
    display: 'flex',
    height: 24,
    alignItems: 'center',
    gap: 8,
    fontSize: 13.5,
    color: tokens.mutedForeground,
    pointerEvents: 'none',
  },
})

/** a reading of a cell, for whoever says which of two it is */
const readAs = (value: string): string =>
  value === '' ? m.rows_readNothing() : m.rows_readAs({ value })

/** from as many rows or columns on, where one is among them is said at the foot */
const LONG = 1_000
const WIDE = 12

export interface Reveal {
  readonly spot: Spot
  /** said again, it is gone to again */
  readonly turn: number
}

/** a list as it is worked with: looked through, written in, and put right */
export function RowsPane({
  table,
  sheet,
  store,
  findings,
  older,
  view,
  onView,
  coming,
  end,
  read = false,
  beside,
  onImport,
}: {
  /** under which the widths of its columns are kept */
  readonly table: string
  readonly sheet: Sheet
  /** missing where nothing may be changed */
  readonly store: SheetStore | null
  readonly findings: Findings
  /** what an edition that is not the one at hand is called */
  readonly older?: string | undefined
  readonly view: View
  readonly onView: (view: View) => void
  /** how much of a long list is there, while the rest is on its way */
  readonly coming: { readonly done: number; readonly total: number } | null
  /** what may be done with the whole of it, at the end of the bar */
  readonly end: ReactNode
  /** what there is to decide about are two readings of one place, and not a file against the list */
  readonly read?: boolean
  /** what stands beside the rows, told what the row that is looked at is called */
  readonly beside?: ((sought: string | null) => ReactNode) | undefined
  readonly onImport?: (() => void) | undefined
}) {
  const locale = useLocale()
  const { columns } = sheet
  const empty = findings.rows === 0
  const [choice, setChoice] = useState<Choice | null>(() => {
    const [row, column] = [sheet.rows[0], columns[0]]
    // a list that is only begun is written in from its first cell on
    return store !== null && empty && row !== undefined && column !== undefined
      ? one({ row: row.key, column: column.key })
      : null
  })
  const [reveal, setReveal] = useState<Reveal | null>(null)
  const [ghosts, setGhosts] = useState<ReadonlyMap<string, Cells> | null>(null)
  const goTo = useCallback((spot: Spot) => {
    setChoice(one(spot))
    setReveal((before) => ({ spot, turn: (before?.turn ?? 0) + 1 }))
  }, [])

  // which rows are in sight is settled as they are asked for, and not as they are put right
  const latest = useRef({ sheet, findings })
  latest.current = { sheet, findings }
  const search = useDeferredValue(view.search)
  const { filter, column: narrowed, sort } = view
  const keys = useMemo(
    () =>
      keysIn(
        latest.current.sheet,
        { search, filter, column: narrowed, sort },
        latest.current.findings,
        locale,
      ),
    [search, filter, narrowed, sort, locale],
  )
  const lines = useMemo(
    () =>
      linesOf(sheet, keys, filter === 'repeated' ? findings.repeated : null, ({ cells }: Row) =>
        nameIn(sheet.columns, cells),
      ),
    [sheet, keys, filter, findings.repeated],
  )

  const block = blockOf(choice, placesOf(lines), lines, columns)
  const some = block === null ? null : partsOfBlock(block, lines, columns)
  const cells = (some?.rows.length ?? 0) * (some?.columns.length ?? 0)
  const act = store?.act
  const offered = findings.offered
  const published = sheet.rows.some(({ was }) => was !== undefined)

  const firstColumn = columns[0]?.key ?? ''
  const addRow = () => {
    if (store === null) return
    let key = ''
    store.act((before) => {
      const next = insertRows(before, before.rows.length, [{}])
      key = next.keys[0]!
      return next.sheet
    })
    goTo({ row: key, column: firstColumn })
  }
  const acts: GridActs | undefined =
    store === null
      ? undefined
      : {
          act: store.act,
          undo: store.undo,
          redo: store.redo,
          onAdd: addRow,
          onAddColumn: () => {
            const [fresh] = freshColumns(sheet, 1)
            if (fresh === undefined) return void toast.error(m.dictionary_refusedTooMany())
            store.act((before) => insertColumns(before, before.columns.length, [fresh]))
          },
          onLeft: (many) => void toast.error(m.rows_leftOut({ count: many })),
          ...(filter === 'repeated'
            ? { onRemove: (key) => store.act((before) => removeRows(before, new Set([key]))) }
            : {}),
          columnMenu: (key, close) => {
            const column = columns.find((one_) => one_.key === key)
            return (
              column !== undefined && (
                <ColumnMenu
                  sheet={sheet}
                  column={column}
                  blanks={findings.blanks.get(key) ?? 0}
                  view={view}
                  act={store.act}
                  onView={onView}
                  onTry={setGhosts}
                  onClose={close}
                />
              )
            )
          },
          rowMenu: (rows, close) => (
            <RowMenu
              sheet={sheet}
              rows={rows}
              act={store.act}
              onAdded={([first]) => {
                if (first === undefined) return
                // a row with nothing in it is none of those that are looked for
                if (!isWhole(view)) onView(WHOLE)
                goTo({ row: first, column: firstColumn })
              }}
              onClose={close}
            />
          ),
          offerMenu: (row, key, close) => {
            const column = columns.find((one_) => one_.key === key)
            const settle = (which: 'file' | 'own') => () => {
              store.act((before) => decide(before, which, { row: row.key, column: key }))
              close()
            }
            return (
              column !== undefined &&
              (read ? (
                <>
                  <MenuLine icon={CheckIcon} onAct={settle('own')} testId="offer-own">
                    {readAs(cellWords(column, row.cells[key] ?? ''))}
                  </MenuLine>
                  <MenuLine icon={CheckIcon} onAct={settle('file')} testId="offer-file">
                    {readAs(cellWords(column, row.offered?.[key] ?? ''))}
                  </MenuLine>
                </>
              ) : (
                <>
                  <MenuLine
                    icon={FileInputIcon}
                    end={cellWords(column, row.offered?.[key] ?? '')}
                    onAct={settle('file')}
                    testId="offer-file"
                  >
                    {m.rows_takeOffer()}
                  </MenuLine>
                  <MenuLine
                    icon={RotateCcwIcon}
                    end={cellWords(column, row.cells[key] ?? '')}
                    onAct={settle('own')}
                    testId="offer-own"
                  >
                    {m.rows_keepOwn()}
                  </MenuLine>
                </>
              ))
            )
          },
        }

  /** the next cell somebody has to decide about, from the one that is chosen on */
  const nextOffer = (step: 1 | -1) => {
    const spots = lines.flatMap((line, at) =>
      'row' in line && line.row.offered !== undefined
        ? columns.flatMap(({ key }, place) =>
            line.row.offered?.[key] === undefined
              ? []
              : [{ row: line.row.key, column: key, at: at * columns.length + place }],
          )
        : [],
    )
    const here = block === null ? -1 : block.at.line * columns.length + block.at.column
    const next =
      step === 1
        ? (spots.find(({ at }) => at > here) ?? spots[0])
        : (spots.findLast(({ at }) => at < here) ?? spots.at(-1))
    if (next !== undefined) goTo({ row: next.row, column: next.column })
  }

  const bar = (() => {
    if (acts !== undefined && some !== null && (cells > 1 || choice?.whole === 'rows')) {
      return (
        <ChosenBar
          rows={some.rows}
          columns={some.columns}
          whole={choice?.whole === 'rows'}
          onFillDown={() => act?.((before) => filledDown(before, some.rows, some.columns))}
          onFill={(word) => act?.((before) => filled(before, some.rows, some.columns, word))}
          onClear={() => act?.((before) => filled(before, some.rows, some.columns, ''))}
          onRemove={() => {
            act?.((before) => removeRows(before, new Set(some.rows.map(({ key }) => key))))
            setChoice(null)
          }}
          onTry={setGhosts}
          onDrop={() => setChoice(null)}
        />
      )
    }
    const steps = store !== null && <StepKeys store={store} />
    if (store !== null && offered > 0) {
      return (
        <Bar
          wraps
          title={m.rows_title()}
          beside={
            <>
              <span data-testid="dictionary-offered" {...stylex.props(b.told)}>
                <i aria-hidden {...stylex.props(b.dot)} />
                {read ? m.rows_unsure({ count: offered }) : m.rows_differing({ count: offered })}
              </span>
              <span {...stylex.props(b.steps)}>
                <IconKey label={m.rows_offerBefore()} onClick={() => nextOffer(-1)}>
                  <ArrowUpIcon aria-hidden {...stylex.props(b.glyph)} />
                </IconKey>
                <IconKey label={m.rows_offerAfter()} onClick={() => nextOffer(1)}>
                  <ArrowDownIcon aria-hidden {...stylex.props(b.glyph)} />
                </IconKey>
              </span>
              {!read && (
                <>
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => store.act((before) => decide(before, 'file'))}
                  >
                    {m.rows_takeAll()}
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => store.act((before) => decide(before, 'own'))}
                  >
                    {m.rows_keepAll()}
                  </Button>
                </>
              )}
            </>
          }
        >
          {steps}
          <span {...stylex.props(b.keys)}>{end}</span>
        </Bar>
      )
    }
    const found = lines.reduce((many, line) => many + ('row' in line ? 1 : 0), 0)
    return (
      <Bar
        title={m.rows_title()}
        {...(older !== undefined
          ? { note: older }
          : search.trim() === ''
            ? {}
            : { note: m.rows_found({ count: found, words: search.trim() }) })}
      >
        {steps}
        <span {...stylex.props(b.find)}>
          <Seek
            whole
            label={m.rows_search()}
            sought={view.search}
            onSeek={(next) => onView({ ...view, search: next })}
          />
        </span>
        <span {...stylex.props(b.keys)}>
          <FilterKey
            view={view}
            findings={findings}
            columns={columns}
            published={published}
            onView={onView}
          />
          {onImport !== undefined && (
            <Button variant="outline" onClick={onImport} data-testid="dictionary-import">
              <UploadIcon aria-hidden />
              <span {...stylex.props(b.word)}>{m.bring_key()}</span>
            </Button>
          )}
          {end}
        </span>
      </Bar>
    )
  })()

  const long = lines.length >= LONG || columns.length > WIDE
  const at = block === null ? undefined : lines[block.at.line]
  const looked = at !== undefined && 'row' in at ? nameIn(columns, at.row.cells) : ''
  const grid =
    lines.length === 0 && !isWhole(view) ? (
      <div {...stylex.props(styles.ground)}>
        <Nothing fills state="narrowed" title={m.rows_noMatch()}>
          <Button variant="outline" onClick={() => onView(WHOLE)}>
            {m.rows_seeAll()}
          </Button>
        </Nothing>
      </div>
    ) : (
      <SheetGrid
        name={m.rows_title()}
        table={table}
        sheet={sheet}
        lines={lines}
        wanting={findings.wanting}
        view={view}
        choice={choice}
        onChoice={setChoice}
        reveal={reveal}
        acts={acts}
        ghosts={ghosts ?? undefined}
        hint={
          store !== null &&
          empty && (
            <span aria-hidden {...stylex.props(styles.hint)}>
              {m.rows_pasteHint()}
              <Kbd>{onMac() ? '⌘V' : 'Ctrl V'}</Kbd>
            </span>
          )
        }
        foot={
          long || coming !== null
            ? (first, last) => (
                <LongFoot
                  first={first}
                  last={last}
                  total={lines.length}
                  grouped={filter === 'repeated'}
                  coming={coming}
                  columns={columns}
                  onColumn={(key) => {
                    const line = lines[first]
                    if (line !== undefined && 'row' in line)
                      goTo({ row: line.row.key, column: key })
                  }}
                />
              )
            : undefined
        }
      />
    )
  return (
    <Work still label={m.rows_title()} bar={bar}>
      {beside === undefined ? (
        grid
      ) : (
        <Columns>
          {beside(looked === '' ? null : looked)}
          <div {...stylex.props(styles.side)}>{grid}</div>
        </Columns>
      )}
    </Work>
  )
}
