import { type ReactNode, useMemo, useState } from 'react'
import * as stylex from '@stylexjs/stylex'
import { PlusIcon, Table2Icon } from 'lucide-react'
import { Button } from '@qualy/ui/button'
import { FolioBody, HandLine, HandWaits } from '@qualy/ui/folio'
import { Nothing } from '@qualy/ui/nothing'
import { Pager } from '@qualy/ui/pager'
import { layout } from '@qualy/ui/theme/layout.stylex'
import { useLocale } from '@qualy/web-i18n'
import { LoadFailure, useLoadFailure } from '@qualy/web-runtime'
import { Seek } from '@qualy/web-table/seek'
import { type Cells, type Column, mainColumn, nameIn } from '../../../dictionaries/columns.ts'
import { Tag } from '../../kit/Tag.tsx'
import { cellWords } from '../../words/dictionary-words.ts'
import { isWhole, keysIn, linesOf, type View as Sight } from '../grid/view.ts'
import type { Findings } from '../sheet/findings.ts'
import { insertRows, removeRows, type Row, says, type Sheet, write } from '../sheet/state.ts'
import type { SheetStore } from '../sheet/store.ts'
import { type OpenRow, RowRise } from './RowRise.tsx'
import * as m from '#messages'

// The rows of a dictionary in the hand: a line to each, with as much of it as
// tells it from the others, and the row itself from below. What is written of
// one is saved with it.

const styles = stylex.create({
  seek: { padding: '14px 16px 12px' },
  pages: { paddingBlock: 12, paddingInline: layout.pageGutter },
  end: { display: 'inline-flex', alignItems: 'center', gap: 8 },
})

const NONE: readonly Column[] = []
/** as many as are turned over at once */
const PAGE = 50

/** the first words that are said of it besides what it is called */
const underOf = (columns: readonly Column[], main: string, { cells }: Row): string =>
  columns
    .filter(({ kind, key }) => kind === 'text' && key !== main && (cells[key] ?? '') !== '')
    .slice(0, 2)
    .map(({ key }) => cells[key]!)
    .join(m.dictionary_comma())

/** what it is among few, and what is so of it */
const endOf = (columns: readonly Column[], { cells }: Row): ReactNode => {
  const so = columns.find(({ kind, key }) => kind === 'flag' && cells[key] === 'true')
  const among = columns.find(({ kind }) => kind === 'choice')
  const words = among === undefined ? '' : cellWords(among, cells[among.key] ?? '')
  if (so === undefined && words === '') return undefined
  return (
    <span {...stylex.props(styles.end)}>
      {so !== undefined && <Tag>{so.name}</Tag>}
      {words}
    </span>
  )
}

export function RowsHand({
  sheet,
  store,
  findings,
  failure: broke,
  onAgain,
  sight,
  onSight,
  adding,
  onAdding,
  onSave,
}: {
  readonly sheet: Sheet | null
  readonly store: SheetStore | null
  readonly findings: Findings | null
  readonly failure: unknown
  readonly onAgain: () => void
  readonly sight: Sight
  readonly onSight: (sight: Sight) => void
  /** a new row is being written */
  readonly adding: boolean
  readonly onAdding: (on: boolean) => void
  readonly onSave: () => Promise<boolean>
}) {
  const failure = useLoadFailure()
  const locale = useLocale()
  const [asked, setAsked] = useState(1)
  const [openKey, setOpenKey] = useState<string | null>(null)
  const columns = sheet?.columns ?? NONE
  const lines = useMemo(() => {
    if (sheet === null || findings === null) return null
    return linesOf(
      sheet,
      keysIn(sheet, sight, findings, locale),
      sight.filter === 'repeated' ? findings.repeated : null,
      () => '',
    ).flatMap((line) => ('row' in line && says(sheet.columns, line.row) ? [line] : []))
  }, [sheet, findings, sight, locale])
  const main = useMemo(
    () =>
      mainColumn(
        columns,
        sheet?.rows.slice(0, 50).map(({ cells }) => cells),
      )?.key ?? '',
    [columns, sheet],
  )
  const open: OpenRow | null = adding
    ? 'fresh'
    : (lines?.find(({ row }) => row.key === openKey) ?? null)
  const total = lines?.length ?? 0
  const page = Math.min(asked, Math.max(1, Math.ceil(total / PAGE)))
  const act = (to: (sheet: Sheet) => Sheet) => {
    store?.act(to)
    void onSave()
  }
  return (
    <>
      <FolioBody>
        <div {...stylex.props(styles.seek)}>
          <Seek
            whole
            label={m.rows_search()}
            sought={sight.search}
            onSeek={(search) => {
              setAsked(1)
              onSight({ ...sight, search })
            }}
          />
        </div>
        {lines === null ? (
          broke === null ? (
            <HandWaits />
          ) : (
            <LoadFailure
              size="section"
              failure={failure.of(broke)}
              onRetry={onAgain}
              retrying={false}
            />
          )
        ) : total === 0 ? (
          isWhole(sight) ? (
            <Nothing
              fills
              icon={Table2Icon}
              title={m.rows_none()}
              {...(store === null ? {} : { says: m.rows_noneHand() })}
            >
              {store !== null && (
                <Button onClick={() => onAdding(true)}>
                  <PlusIcon aria-hidden />
                  {m.rows_add()}
                </Button>
              )}
            </Nothing>
          ) : (
            <Nothing fills state="narrowed" title={m.rows_noMatch()} />
          )
        ) : (
          lines
            .slice((page - 1) * PAGE, page * PAGE)
            .map(({ row }) => (
              <HandLine
                key={row.key}
                name={nameIn(columns, row.cells) || m.rows_unnamed()}
                under={underOf(columns, main, row) || undefined}
                end={endOf(columns, row)}
                onOpen={() => setOpenKey(row.key)}
              />
            ))
        )}
        {total > PAGE && (
          <div {...stylex.props(styles.pages)}>
            <Pager
              touch
              label={m.rows_title()}
              page={page}
              pageSize={PAGE}
              total={total}
              summary={m.rows_shown({
                from: (page - 1) * PAGE + 1,
                to: Math.min(total, page * PAGE),
                total,
              })}
              onPage={setAsked}
            />
          </div>
        )}
      </FolioBody>
      <RowRise
        open={open}
        columns={columns}
        main={main}
        writable={store !== null}
        onWrite={(row, cells: Cells) => act((before) => write(before, new Map([[row.key, cells]])))}
        onAdd={(cells) => {
          act((before) => insertRows(before, before.rows.length, [cells]).sheet)
          setAsked(Number.MAX_SAFE_INTEGER)
        }}
        onRemove={(row) => act((before) => removeRows(before, new Set([row.key])))}
        onClose={() => {
          setOpenKey(null)
          onAdding(false)
        }}
      />
    </>
  )
}
