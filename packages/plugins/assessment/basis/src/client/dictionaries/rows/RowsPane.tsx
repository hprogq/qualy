import { type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import * as stylex from '@stylexjs/stylex'
import { PlusIcon, Table2Icon, UploadIcon } from 'lucide-react'
import { Button } from '@qualy/ui/button'
import { FolioFoot, FootSpace } from '@qualy/ui/folio'
import { Nothing } from '@qualy/ui/nothing'
import { Pager } from '@qualy/ui/pager'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { LoadFailure, useApiQuery, useLoadFailure } from '@qualy/web-runtime'
import { useQuery } from '@qualy/web-runtime/query'
import { ListFoot, PickedKey } from '@qualy/web-table/list-foot'
import { Seek } from '@qualy/web-table/seek'
import { Bar, Work } from '../../charter/Bar.tsx'
import { basisApi } from '../../api.ts'
import { PAGE, type RowsPlace, rowsRead } from '../reads.ts'
import { LONG } from './row-styles.ts'
import { type RowEditing, RowGrid } from './RowGrid.tsx'
import { useRowWriting } from './use-row-writing.ts'
import * as m from '#messages'

const styles = stylex.create({
  add: {
    display: 'inline-flex',
    height: 40,
    flexShrink: 0,
    alignItems: 'center',
    gap: 8,
    marginInlineStart: -12,
    paddingInline: 12,
    borderWidth: 0,
    borderRadius: 8,
    fontSize: 14,
    whiteSpace: 'nowrap',
    color: { default: tokens.mutedForeground, ':hover': tokens.foreground },
    backgroundColor: 'transparent',
    outline: 'none',
    boxShadow: { default: 'none', ':focus-visible': `0 0 0 2px ${tokens.focusRing}` },
    cursor: 'pointer',
  },
  glyph: { width: 15, height: 15 },
  // as it is said where some of the rows are chosen
  says: { fontSize: 13, fontVariantNumeric: 'tabular-nums' },
  ground: { minHeight: 0, flexGrow: 1, overflowY: 'auto' },
})

/** the rows of a dictionary, a page of them at a time, written in where that may be */
export function RowsPane({
  dictionaryId,
  place,
  older,
  writable,
  end,
  onPlace,
  onBring,
}: {
  readonly dictionaryId: string
  readonly place: RowsPlace
  /** what an edition that is not the one at hand is called */
  readonly older?: string | undefined
  readonly writable: boolean
  /** what stands at the end of the bar */
  readonly end: ReactNode
  readonly onPlace: (place: { readonly search?: string; readonly page?: number }) => void
  /** brings a file in; missing where that may not be */
  readonly onBring?: (() => void) | undefined
}) {
  const query = useApiQuery(basisApi).assessmentBasis
  const failure = useLoadFailure()
  const { search, edition } = place
  const { data, isPlaceholderData, isError, error, refetch, isFetching } = useQuery({
    ...query.listDictionaryRows.queryOptions(rowsRead(dictionaryId, place)),
    meta: { search, edition },
    placeholderData: (before, was) =>
      was?.meta?.['search'] === search && was.meta['edition'] === edition ? before : undefined,
  })
  const writing = useRowWriting(dictionaryId, place)
  const [adding, setAdding] = useState(false)
  const [picked, setPicked] = useState<ReadonlySet<string>>(() => new Set())
  // what was chosen among other rows is not what is looked at any more
  useEffect(() => setPicked(new Set()), [search, edition])

  const last = data === undefined ? 1 : Math.max(1, Math.ceil(data.total / PAGE))
  const begin = () => {
    if (search !== '' || place.page !== last) onPlace({ search: '', page: last })
    setAdding(true)
  }
  const latest = useRef({ writing, onPlace })
  latest.current = { writing, onPlace }
  const onPick = useCallback(
    (keys: readonly string[], on: boolean) =>
      setPicked((before) => {
        const next = new Set(before)
        for (const key of keys) {
          if (on) next.add(key)
          else next.delete(key)
        }
        return next
      }),
    [],
  )
  // the same for as long as nothing of it changes, so that a cell that is
  // written in does not draw every other one anew
  const editing = useMemo(
    (): RowEditing | undefined =>
      writable
        ? {
            onWrite: (row, cells) => latest.current.writing.write(row, cells),
            onAdd: (rows) =>
              void latest.current.writing.add(rows).then((many) => {
                // new rows stand at the end, and the end may be a page further on by now
                if (many === null) return
                latest.current.onPlace({ search: '', page: Math.max(1, Math.ceil(many / PAGE)) })
              }),
            picked,
            onPick,
          }
        : undefined,
    [writable, picked, onPick],
  )

  const none = data !== undefined && data.total === 0 && !adding
  const addKey = writable && (
    <button
      type="button"
      data-testid="dictionary-row-add"
      onClick={begin}
      {...stylex.props(styles.add)}
    >
      <PlusIcon aria-hidden {...stylex.props(styles.glyph)} />
      {m.rows_add()}
    </button>
  )
  const go = (page: number) => onPlace({ page })
  const foot = ((): ReactNode => {
    if (data === undefined || none) return null
    if (picked.size > 0) {
      return (
        <ListFoot
          page={data.page}
          size={PAGE}
          total={data.total}
          moves={{ go: ({ page = 1 }) => go(page) }}
          label={m.rows_title()}
          shown={m.rows_shown}
          picked={m.rows_picked({ count: picked.size })}
          onDrop={() => setPicked(new Set())}
        >
          <PickedKey
            name={m.rows_remove()}
            onPress={() =>
              void writing.remove([...picked]).then((done) => {
                if (done) setPicked(new Set())
              })
            }
          />
        </ListFoot>
      )
    }
    return (
      <FolioFoot label={m.rows_title()}>
        {addKey}
        <FootSpace>
          <span {...stylex.props(styles.says)}>
            {data.total > 0 &&
              m.rows_shown({
                from: (data.page - 1) * PAGE + 1,
                to: Math.min(data.total, data.page * PAGE),
                total: data.total,
              })}
          </span>
        </FootSpace>
        <Pager
          label={m.rows_title()}
          page={data.page}
          pageSize={PAGE}
          total={data.total}
          onPage={go}
        />
      </FolioFoot>
    )
  })()

  return (
    <Work
      still
      label={m.rows_title()}
      bar={
        <Bar
          title={m.rows_title()}
          {...(data === undefined
            ? {}
            : {
                note: [
                  ...(older === undefined ? [] : [older]),
                  search === ''
                    ? m.rows_many({ count: data.total })
                    : m.rows_found({ count: data.total, words: search }),
                ].join(m.dictionary_comma()),
              })}
        >
          <Seek
            label={m.rows_search()}
            sought={search}
            onSeek={(next) => onPlace({ search: next, page: 1 })}
          />
          {onBring !== undefined && (
            <Button variant="outline" onClick={onBring} data-testid="dictionary-bring">
              <UploadIcon aria-hidden />
              {m.bring_key()}
            </Button>
          )}
          {end}
        </Bar>
      }
      foot={foot}
    >
      {isError && data === undefined ? (
        <LoadFailure
          size="section"
          failure={failure.of(error)}
          onRetry={() => void refetch()}
          retrying={isFetching}
        />
      ) : none ? (
        <div {...stylex.props(styles.ground)}>
          {search === '' ? (
            <Nothing
              fills
              icon={Table2Icon}
              title={m.rows_none()}
              {...(writable ? { says: m.rows_noneHint() } : {})}
              data-testid="dictionary-empty"
            >
              {writable && (
                <>
                  {onBring !== undefined && (
                    <Button onClick={onBring}>
                      <UploadIcon aria-hidden />
                      {m.bring_key()}
                    </Button>
                  )}
                  <Button variant="outline" onClick={begin} data-testid="dictionary-row-first">
                    <PlusIcon aria-hidden />
                    {m.rows_add()}
                  </Button>
                </>
              )}
            </Nothing>
          ) : (
            <Nothing
              fills
              state="narrowed"
              title={m.rows_noMatch()}
              says={m.library_noMatchHint()}
            />
          )}
        </div>
      ) : (
        <RowGrid
          dictionaryId={dictionaryId}
          columns={data?.columns}
          rows={data?.items}
          stale={isPlaceholderData}
          // told by the whole list, so that nothing moves as its pages are turned
          long={
            data !== undefined &&
            (data.total >= LONG || data.items.some(({ number }) => number >= LONG))
          }
          adding={adding && writable}
          onAdding={setAdding}
          editing={editing}
        />
      )}
    </Work>
  )
}
