'use client'
import { useCallback, useState } from 'react'
import { AtWidth } from '@qualy/ui/at-width'
import { ConfirmDialog } from '@qualy/ui/admin'
import { Button } from '@qualy/ui/button'
import { MoreMenu } from '@qualy/ui/more-menu'
import { WorkFrame } from '@qualy/ui/work-frame'
import { pageNumber } from '@qualy/api-kit/schema'
import {
  LoadFailure,
  ScreenFill,
  useApiQuery,
  useLoadFailure,
  usePageNavigate,
  usePageQueryState,
  usePageQueryUpdate,
  usePageRouteParams,
  usePageTitle,
} from '@qualy/web-runtime'
import { useQuery } from '@qualy/web-runtime/query'
import { useWhen } from '@qualy/web-runtime/when'
import { basisApi, type Dictionary, type DictionaryEdition } from './api.ts'
import { Columns } from './charter/Bar.tsx'
import { BringWindow } from './dictionaries/bring/BringWindow.tsx'
import { ColumnsPane } from './dictionaries/columns/ColumnsPane.tsx'
import { DictionaryOutline } from './dictionaries/DictionaryOutline.tsx'
import { DictionaryRail, type RailLine } from './dictionaries/DictionaryRail.tsx'
import { DictionaryUses } from './dictionaries/DictionaryUses.tsx'
import { EditionsPane } from './dictionaries/editions/EditionsPane.tsx'
import { editionsIn } from './dictionaries/editions/use-comparison.ts'
import { DictionaryHand } from './dictionaries/hand/DictionaryHand.tsx'
import { type View, viewOf } from './dictionaries/place.ts'
import { PublishDialog } from './dictionaries/PublishDialog.tsx'
import { dictionaryRead, type RowsPlace } from './dictionaries/reads.ts'
import { RenameDialog } from './dictionaries/RenameDialog.tsx'
import { RepeatedPane } from './dictionaries/repeated/RepeatedPane.tsx'
import { RowsPane } from './dictionaries/rows/RowsPane.tsx'
import { SharingDialog } from './dictionaries/SharingDialog.tsx'
import { useDictionaryActs } from './dictionaries/use-dictionary-acts.ts'
import * as m from '#messages'

// One dictionary: its rows and columns, written in by whoever keeps it, and
// sent out as an edition that stays as it is.

export default function DictionaryPage() {
  const { dictionaryId } = usePageRouteParams('dictionaryId')
  const query = useApiQuery(basisApi).assessmentBasis
  const failure = useLoadFailure()
  const { data, isError, error, refetch, isFetching } = useQuery(
    query.getDictionary.queryOptions(dictionaryRead(dictionaryId)),
  )
  usePageTitle(data?.name ?? m.dictionaries_title())
  return (
    <>
      <ScreenFill />
      {data !== undefined ? (
        <Opened key={data.id} dictionary={data} />
      ) : isError ? (
        <LoadFailure
          failure={failure.of(error)}
          onRetry={() => void refetch()}
          retrying={isFetching}
        />
      ) : (
        <DictionaryOutline />
      )}
    </>
  )
}

/** how one stands, in a few words and by its colour */
const standing = ({
  withdrawn,
  current,
  draft,
}: Dictionary): { readonly words: string; readonly tone?: 'ok' | 'due' } => {
  if (current === null) return { words: m.dictionary_unpublished(), tone: 'due' }
  const changes = draft?.changes ?? 0
  if (withdrawn) return { words: m.dictionaries_withdrawn() }
  return changes > 0
    ? { words: m.dictionary_changed({ count: changes }), tone: 'due' }
    : { words: m.charter_current(), tone: 'ok' }
}

type Ask = 'publish' | 'rename' | 'sharing' | 'withdraw' | 'discard' | 'bring'

function Opened({ dictionary }: { readonly dictionary: Dictionary }) {
  const { id: dictionaryId, keeps, withdrawn, current, draft, editions } = dictionary
  const [viewParam] = usePageQueryState('view', '', { history: 'push' })
  const [searchParam] = usePageQueryState('search')
  const [pageParam] = usePageQueryState('page')
  const [editionParam] = usePageQueryState('edition')
  const write = usePageQueryUpdate()
  const navigate = usePageNavigate()
  const when = useWhen()
  const acts = useDictionaryActs(dictionaryId)
  const [ask, setAsk] = useState<Ask | null>(null)
  const shut = () => setAsk(null)

  // an older edition is opened by its number, and is only read
  const older = editions.find(
    ({ number, id }) => String(number) === editionParam && !(draft === null && id === current?.id),
  )
  const shown = older ?? draft ?? current
  const writable = keeps && older === undefined
  const asked = viewOf(viewParam)
  const view: View = asked === 'repeated' && !keeps ? 'rows' : asked
  const page = pageNumber(pageParam)
  const place: RowsPlace = {
    edition: older?.id ?? null,
    search: searchParam.trim(),
    page: view === 'rows' ? page : 1,
  }
  const onPlace = useCallback(
    (next: { readonly search?: string; readonly page?: number }) =>
      write({
        ...(next.search === undefined ? {} : { search: next.search }),
        ...(next.page === undefined ? {} : { page: next.page === 1 ? '' : String(next.page) }),
      }),
    [write],
  )
  const go = (next: View | 'sharing') => {
    if (next === 'sharing') return setAsk('sharing')
    write({
      view: next === 'rows' ? '' : next,
      search: '',
      page: '',
      ...(next === 'rows' || next === 'columns' ? {} : { edition: '' }),
    })
  }
  const openRows = (edition: DictionaryEdition) =>
    write({
      view: '',
      search: '',
      page: '',
      edition:
        edition.id === draft?.id || (draft === null && edition.id === current?.id)
          ? ''
          : String(edition.number),
    })

  const { words, tone } = standing(dictionary)
  const changes = draft?.changes ?? 0
  // a dictionary nobody published yet is sent out whole, however little was changed last
  const publishable = writable && draft !== null && (current === null || changes > 0)
  const publishKey = publishable ? (
    <Button
      data-testid="dictionary-publish-open"
      disabled={draft.rows === 0}
      title={draft.rows === 0 ? m.dictionary_refusedEmpty() : undefined}
      onClick={() => setAsk('publish')}
    >
      {current === null ? m.act_publish() : m.dictionary_publishChanges({ count: changes })}
    </Button>
  ) : null
  const more = keeps && (
    <MoreMenu
      label={m.act_more()}
      groups={[
        [
          current !== null &&
            older === undefined && {
              name: withdrawn ? m.act_reinstate() : m.dictionary_withdrawKey(),
              danger: !withdrawn,
              onAct: () => (withdrawn ? acts.withdraw.mutate(false) : setAsk('withdraw')),
            },
          draft !== null &&
            (current === null || changes > 0) && {
              name: current === null ? m.dictionary_dropKey() : m.dictionary_discardKey(),
              danger: true,
              onAct: () => setAsk('discard'),
            },
        ],
      ]}
    />
  )
  const end = (
    <>
      {more}
      {older === undefined ? (
        publishKey
      ) : (
        <Button onClick={() => write({ edition: '', page: '' })}>{m.dictionary_seeNow()}</Button>
      )}
    </>
  )

  const entries: readonly RailLine[] = [
    { at: 'rows', count: shown?.rows ?? 0 },
    { at: 'columns', count: shown?.columns.length ?? 0 },
    ...(keeps
      ? [
          {
            at: 'repeated',
            count: (draft ?? current)?.repeated ?? 0,
            due: ((draft ?? current)?.repeated ?? 0) > 0,
          } as const,
        ]
      : []),
    ...(current === null
      ? []
      : [{ at: 'versions', count: editionsIn(dictionary).length } as const]),
    ...(current === null ? [] : [{ at: 'uses', count: dictionary.uses } as const]),
    ...(current !== null && keeps ? [{ at: 'sharing', count: dictionary.shares } as const] : []),
  ]
  const facts = [
    [m.charter_unit(), dictionary.unit.name] as const,
    [m.dictionaries_updated(), when.moment(Date.parse(dictionary.updatedAt))] as const,
    ...(dictionary.updatedBy === null
      ? []
      : [[m.dictionary_updatedBy(), dictionary.updatedBy] as const]),
  ]
  const olderName = older === undefined ? undefined : m.version_name({ number: older.number })

  const sheet = (() => {
    switch (view) {
      case 'rows':
        return (
          <RowsPane
            // a table of its own for every edition
            key={older?.id ?? 'now'}
            dictionaryId={dictionaryId}
            place={place}
            older={olderName}
            writable={writable}
            end={end}
            onPlace={onPlace}
            onBring={writable ? () => setAsk('bring') : undefined}
          />
        )
      case 'columns':
        return (
          shown !== null && (
            <ColumnsPane
              key={`${shown.id} ${String(shown.revision)}`}
              dictionaryId={dictionaryId}
              edition={shown}
              older={olderName}
              writable={writable}
              end={publishKey}
            />
          )
        )
      case 'repeated':
        return (
          <RepeatedPane
            dictionaryId={dictionaryId}
            page={page}
            writable={writable}
            onPage={(next) => onPlace({ page: next })}
          />
        )
      case 'versions':
        return <EditionsPane dictionary={dictionary} onOpen={openRows} end={publishKey} />
      case 'uses':
        return <DictionaryUses dictionaryId={dictionaryId} />
    }
  })()

  return (
    <>
      <AtWidth from={768}>
        <WorkFrame
          testId="dictionary"
          status={current === null ? 'unpublished' : withdrawn ? 'withdrawn' : 'published'}
          labels={{ rail: m.dictionary_rail(), resize: m.rail_resize() }}
          rail={
            <DictionaryRail
              name={dictionary.name}
              state={words}
              tone={tone}
              entries={entries}
              view={view}
              facts={facts}
              onRename={keeps ? () => setAsk('rename') : undefined}
              onView={go}
            />
          }
        >
          <Columns>{sheet}</Columns>
        </WorkFrame>
      </AtWidth>
      <AtWidth below={768}>
        <DictionaryHand
          dictionary={dictionary}
          state={words}
          rows={shown?.rows ?? 0}
          view={view}
          place={place}
          page={page}
          writable={writable}
          publishKey={publishKey}
          onView={go}
          onSharing={() => setAsk('sharing')}
          onPlace={onPlace}
          onPage={(next) => onPlace({ page: next })}
        />
      </AtWidth>
      {ask === 'publish' && draft !== null && (
        <PublishDialog
          dictionary={dictionary}
          draft={draft}
          busy={acts.publish.isPending}
          onPublish={() => acts.publish.mutate(undefined, { onSuccess: shut })}
          onCompare={() => {
            shut()
            go('versions')
          }}
          onRepeated={() => {
            shut()
            go('repeated')
          }}
          onClose={shut}
        />
      )}
      {ask === 'rename' && (
        <RenameDialog
          name={dictionary.name}
          busy={acts.rename.isPending}
          onRename={(name) => acts.rename.mutate(name, { onSuccess: shut })}
          onClose={shut}
        />
      )}
      <SharingDialog dictionaryId={dictionaryId} open={ask === 'sharing'} onClose={shut} />
      <BringWindow
        open={ask === 'bring'}
        dictionaryId={dictionaryId}
        columns={shown?.columns ?? []}
        empty={(shown?.rows ?? 0) === 0 && current === null}
        onDone={() => {
          shut()
          onPlace({ search: '', page: 1 })
        }}
        onClose={shut}
      />
      <ConfirmDialog
        open={ask === 'withdraw'}
        tone="destructive"
        title={m.dictionary_withdrawTitle({ name: dictionary.name })}
        description={m.dictionary_withdrawHint()}
        confirmLabel={m.dictionary_withdrawKey()}
        cancelLabel={m.common_cancel()}
        pending={acts.withdraw.isPending}
        onConfirm={() => acts.withdraw.mutate(true, { onSuccess: shut })}
        onCancel={shut}
      />
      <ConfirmDialog
        open={ask === 'discard'}
        tone="destructive"
        title={
          current === null
            ? m.dictionary_dropTitle({ name: dictionary.name })
            : m.dictionary_discardTitle({ count: changes })
        }
        description={current === null ? m.dictionary_dropHint() : m.dictionary_discardHint()}
        confirmLabel={current === null ? m.dictionary_dropKey() : m.dictionary_discardKey()}
        cancelLabel={m.common_cancel()}
        pending={acts.discard.isPending}
        onConfirm={() =>
          acts.discard.mutate(undefined, {
            onSuccess: () =>
              current === null ? navigate('assessment-basis/dictionaries') : shut(),
          })
        }
        onCancel={shut}
      />
    </>
  )
}
