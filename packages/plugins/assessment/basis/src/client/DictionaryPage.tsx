'use client'
import { useDeferredValue, useEffect, useMemo, useRef, useState } from 'react'
import * as stylex from '@stylexjs/stylex'
import {
  BanIcon,
  Columns2Icon,
  CopyIcon,
  DownloadIcon,
  FileSpreadsheetIcon,
  RotateCcwIcon,
  Trash2Icon,
  Undo2Icon,
} from 'lucide-react'
import { AtWidth } from '@qualy/ui/at-width'
import { ConfirmDialog } from '@qualy/ui/admin'
import { Button } from '@qualy/ui/button'
import { type MoreAct, MoreMenu } from '@qualy/ui/more-menu'
import { toast } from '@qualy/ui/toast'
import { useIsBelow } from '@qualy/ui/use-mobile'
import { WorkFrame } from '@qualy/ui/work-frame'
import {
  LoadFailure,
  ScreenFill,
  useApiQuery,
  useLeaveGuard,
  useLoadFailure,
  usePageNavigate,
  usePageQueryState,
  usePageQueryUpdate,
  usePageRouteParams,
  usePageTitle,
} from '@qualy/web-runtime'
import { useQuery } from '@qualy/web-runtime/query'
import { basisApi, type Dictionary, type DictionaryEdition } from './api.ts'
import { Columns } from './charter/Bar.tsx'
import { CopyDialog } from './kit/CopyDialog.tsx'
import { editionName } from './kit/edition-name.ts'
import { fileWords, sizeWords } from './kit/files.ts'
import { DictionaryOutline } from './dictionaries/DictionaryOutline.tsx'
import { DictionaryRail, type RailLine } from './dictionaries/DictionaryRail.tsx'
import { DictionaryUses } from './dictionaries/DictionaryUses.tsx'
import { EditionsPane } from './dictionaries/editions/EditionsPane.tsx'
import { FieldsPane } from './dictionaries/fields/FieldsPane.tsx'
import { type View as Sight, WHOLE } from './dictionaries/grid/view.ts'
import { DictionaryHand } from './dictionaries/hand/DictionaryHand.tsx'
import { AppendWindow } from './dictionaries/import/AppendWindow.tsx'
import { ofList, type View, viewOf } from './dictionaries/place.ts'
import { PublishDialog } from './dictionaries/PublishDialog.tsx'
import { SourcePane } from './dictionaries/rows/SourcePane.tsx'
import { sourcesOf, useSources } from './dictionaries/use-sources.ts'
import { dictionaryRead } from './dictionaries/reads.ts'
import { RenameDialog } from './dictionaries/RenameDialog.tsx'
import { barStyles } from './dictionaries/rows/bar-styles.ts'
import { RowsPane } from './dictionaries/rows/RowsPane.tsx'
import { SharingDialog } from './dictionaries/SharingDialog.tsx'
import { findingsOf } from './dictionaries/sheet/findings.ts'
import { useSaving } from './dictionaries/sheet/use-saving.ts'
import { useMoment, useSheet } from './dictionaries/sheet/use-sheet.ts'
import { useDictionaryActs } from './dictionaries/use-dictionary-acts.ts'
import * as m from '#messages'

// One dictionary: a list written in by whoever keeps it, kept on the page
// until it is saved, and sent out as an edition that stays as it is.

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
const standing = (
  { withdrawn, current, draft }: Dictionary,
  unsaved: boolean,
): { readonly words: string; readonly tone?: 'ok' | 'due' } => {
  if (current === null) return { words: m.dictionary_unpublished(), tone: 'due' }
  if (withdrawn) return { words: m.dictionaries_withdrawn() }
  return unsaved || (draft?.changes ?? 0) > 0
    ? { words: m.dictionary_changedSince(), tone: 'due' }
    : { words: m.charter_current(), tone: 'ok' }
}

type Ask = 'publish' | 'rename' | 'sharing' | 'withdraw' | 'discard' | 'import' | 'copy'

function Opened({ dictionary }: { readonly dictionary: Dictionary }) {
  const { id: dictionaryId, keeps, withdrawn, current, draft, editions } = dictionary
  const [viewParam] = usePageQueryState('view', '', { history: 'push' })
  const [editionParam] = usePageQueryState('edition')
  const write = usePageQueryUpdate()
  const navigate = usePageNavigate()
  const query = useApiQuery(basisApi).assessmentBasis
  const failure = useLoadFailure()
  const acts = useDictionaryActs(dictionaryId)
  const [ask, setAsk] = useState<Ask | null>(null)
  const [sight, setSight] = useState<Sight>(WHOLE)
  const shut = () => setAsk(null)
  // the same width the key gives way at, see `bar-styles.ts`
  const narrow = useIsBelow(1181)

  // an older edition is opened by its number, and is only read
  const older = editions.find(
    ({ number, id }) => String(number) === editionParam && !(draft === null && id === current?.id),
  )
  const view = viewOf(viewParam)
  const list = ofList(view)
  // once it was read it stays, with whatever is written in it, whichever part of the page is open
  const read = useRef(false)
  const waits = keeps && draft !== null && draft.changes > 0
  if ((list && older === undefined) || (view === 'versions' && waits)) read.current = true
  const own = useSheet(dictionaryId, null, { writable: keeps, asked: read.current })
  const past = useSheet(dictionaryId, older?.id ?? null, {
    writable: false,
    asked: list && older !== undefined,
  })
  const { sheet: now, unsaved } = useMoment(own.store)
  const listed = older === undefined ? own : past
  const sheet = listed.store === null ? listed.sheet : older === undefined ? now : listed.sheet
  const settled = useDeferredValue(sheet)
  const findings = useMemo(() => (settled === null ? null : findingsOf(settled)), [settled])
  const saving = useSaving(dictionaryId, own.store)
  const store = keeps && older === undefined ? own.store : null

  const { bypass } = useLeaveGuard({ when: keeps && unsaved, onSave: saving.save })
  const save = useRef(saving.save)
  save.current = saving.save
  useEffect(() => {
    if (!keeps) return
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key.toLowerCase() !== 's' || !(event.metaKey || event.ctrlKey) || event.shiftKey) {
        return
      }
      event.preventDefault()
      void save.current()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [keeps])
  const { data: kept } = useQuery({
    ...query.listCharterUnits.queryOptions(),
    enabled: ask === 'copy',
  })

  const go = (next: View | 'sharing') => {
    if (next === 'sharing') return setAsk('sharing')
    write({ view: next === 'rows' ? '' : next, ...(ofList(next) ? {} : { edition: '' }) })
  }
  const openRows = (edition: DictionaryEdition) =>
    write({
      view: '',
      edition:
        edition.id === draft?.id || (draft === null && edition.id === current?.id)
          ? ''
          : String(edition.number),
    })

  const { words, tone } = standing(dictionary, unsaved)
  const changes = draft?.changes ?? 0
  const rows = findings?.rows ?? (older ?? draft ?? current)?.rows ?? 0
  const undecided = findings?.offered ?? 0
  const publishable =
    store !== null &&
    rows > 0 &&
    undecided === 0 &&
    (current === null || unsaved || changes > 0) &&
    saving.busy === null
  const why =
    undecided > 0
      ? m.dictionary_refusedUndecided()
      : rows === 0
        ? m.dictionary_refusedEmpty()
        : undefined
  const publishKey = keeps && older === undefined && (
    <Button
      data-testid="dictionary-publish-open"
      disabled={!publishable}
      title={why}
      onClick={() => setAsk('publish')}
    >
      {m.act_publish()}
    </Button>
  )
  const copyable = listed.store !== null && saving.busy === null
  const inLifeOf = keeps && older === undefined

  // ---- the files it was made of, and the list as a file ----
  const edition = older ?? draft ?? current
  const sources = sourcesOf(dictionary, edition)
  const paged = sources.filter((file) => file.paged)
  const { exporting, download } = useSources(dictionaryId)
  /** models read it, and what they read differently has to be held against the pages */
  const doubted =
    current === null && undecided > 0 && sources.length > 0 && sources.every((file) => file.read)
  const [besideAsked, setBeside] = useState<boolean | null>(null)
  const beside = paged.length > 0 && (besideAsked ?? doubted)
  const fileActs: readonly (MoreAct | false)[] = [
    ...sources.map((file) => ({
      name: sources.length === 1 ? m.act_download() : file.name,
      icon: DownloadIcon,
      note: sources.length === 1 ? fileWords(file.name, file.size) : sizeWords(file.size),
      onAct: () => download(file.id),
    })),
    {
      name: m.act_export(),
      icon: FileSpreadsheetIcon,
      // the file is made of what is kept, and not of what is still on the page
      ...(unsaved ? { note: m.act_exportSaved() } : {}),
      disabled: unsaved || rows === 0 || exporting.isPending,
      onAct: () => exporting.mutate({ edition: older?.id, name: dictionary.name }),
    },
  ]
  const end = (
    <>
      {edition !== null && (
        <MoreMenu
          label={m.act_more()}
          testId="dictionary-more"
          groups={[
            [
              view === 'rows' &&
                paged.length > 0 && {
                  name: beside ? m.act_besideShut() : m.text_beside(),
                  icon: Columns2Icon,
                  onAct: () => setBeside(!beside),
                },
              ...fileActs,
              narrow && {
                name: m.copy_title(),
                icon: CopyIcon,
                disabled: !copyable,
                onAct: () => setAsk('copy'),
              },
            ],
            [
              inLifeOf &&
                current !== null && {
                  name: withdrawn ? m.act_reinstate() : m.dictionary_withdrawKey(),
                  icon: withdrawn ? RotateCcwIcon : BanIcon,
                  danger: !withdrawn,
                  onAct: () => (withdrawn ? acts.withdraw.mutate(false) : setAsk('withdraw')),
                },
              inLifeOf &&
                draft !== null &&
                (current === null || changes > 0) && {
                  name: current === null ? m.dictionary_dropKey() : m.dictionary_discardKey(),
                  icon: current === null ? Trash2Icon : Undo2Icon,
                  danger: true,
                  onAct: () => setAsk('discard'),
                },
            ],
          ]}
        />
      )}
      <span {...stylex.props(barStyles.wide)}>
        <Button
          variant="outline"
          data-testid="dictionary-copy-open"
          disabled={!copyable}
          onClick={() => setAsk('copy')}
        >
          {m.copy_title()}
        </Button>
      </span>
      {keeps && older === undefined && (
        <Button
          variant="outline"
          data-testid="dictionary-save"
          disabled={!unsaved || saving.busy !== null}
          onClick={() => void saving.save()}
        >
          {m.common_save()}
        </Button>
      )}
      {older === undefined ? (
        publishKey
      ) : (
        <Button onClick={() => write({ edition: '' })}>{m.dictionary_seeNow()}</Button>
      )}
    </>
  )

  const entries: readonly RailLine[] = [
    { at: 'rows', count: rows },
    { at: 'fields', count: sheet?.columns.length ?? (draft ?? current)?.columns.length ?? 0 },
    { at: 'versions', ...(editions.length === 0 ? {} : { count: editions.length }) },
    { at: 'uses', ...(dictionary.uses === 0 ? {} : { count: dictionary.uses }) },
    ...(keeps
      ? [
          {
            at: 'sharing',
            ...(dictionary.shares === 0 ? {} : { count: dictionary.shares }),
          } as const,
        ]
      : []),
  ]
  const olderName = older === undefined ? undefined : editionName(older)

  const pane = (() => {
    if (view === 'versions') {
      return <EditionsPane dictionary={dictionary} onOpen={openRows} end={publishKey} />
    }
    if (view === 'uses') return <DictionaryUses dictionaryId={dictionaryId} />
    if (listed.failure !== null && sheet === null) {
      return (
        <LoadFailure
          size="section"
          failure={failure.of(listed.failure)}
          onRetry={listed.again}
          retrying={false}
        />
      )
    }
    // what has not been read yet comes in the frame it will stand in
    if (sheet === null || findings === null) return null
    return view === 'fields' ? (
      <FieldsPane
        key={older?.id ?? 'now'}
        sheet={sheet}
        store={store}
        findings={findings}
        older={olderName}
        end={end}
        onBlank={(column) => {
          setSight({ ...WHOLE, filter: 'blank', column })
          go('rows')
        }}
      />
    ) : (
      <RowsPane
        // a table of its own for every edition
        key={older?.id ?? 'now'}
        table={`dictionary-${dictionaryId}`}
        sheet={sheet}
        store={store}
        findings={findings}
        older={olderName}
        view={sight}
        onView={setSight}
        coming={listed.coming}
        end={end}
        read={doubted}
        beside={
          beside
            ? (sought) => (
                <SourcePane
                  dictionaryId={dictionaryId}
                  files={paged}
                  sought={sought}
                  onDownload={download}
                  onClose={() => setBeside(false)}
                />
              )
            : undefined
        }
        onImport={store === null ? undefined : () => setAsk('import')}
      />
    )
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
              onRename={keeps ? () => setAsk('rename') : undefined}
              onView={go}
            />
          }
        >
          <Columns>{pane}</Columns>
        </WorkFrame>
      </AtWidth>
      <AtWidth below={768}>
        <DictionaryHand
          dictionary={dictionary}
          state={words}
          sheet={sheet}
          store={store}
          findings={findings}
          failure={listed.failure}
          onAgain={listed.again}
          view={view}
          sight={sight}
          onSight={setSight}
          publish={keeps ? { ask: publishable ? () => setAsk('publish') : undefined } : undefined}
          fileActs={fileActs}
          onSave={saving.save}
          onView={go}
          onSharing={() => setAsk('sharing')}
        />
      </AtWidth>
      {ask === 'publish' && own.store !== null && findings !== null && (
        <PublishDialog
          first={current === null}
          used={dictionary.uses > 0}
          sums={{
            rows,
            changed: findings.changed,
            added: findings.added,
            removed: own.store.removed(),
          }}
          repeated={findings.repeated.length}
          busy={saving.busy !== null}
          onPublish={(label) => void saving.publish(label).then((done) => done && shut())}
          onCompare={() => {
            shut()
            setSight({ ...WHOLE, filter: 'changed' })
            go('rows')
          }}
          onRepeated={() => {
            shut()
            setSight({ ...WHOLE, filter: 'repeated' })
            go('rows')
          }}
          onClose={shut}
        />
      )}
      {ask === 'copy' && (
        <CopyDialog
          testId="dictionary-copy"
          placeholder={m.dictionaries_namePlaceholder()}
          name={dictionary.name}
          units={kept?.units ?? [{ ...dictionary.unit, parentId: null, depth: 0 }]}
          unit={dictionary.unit.id}
          busy={saving.busy !== null}
          onCopy={(input) =>
            void saving
              .copy(older === undefined ? input : { ...input, editionId: older.id })
              .then((made) => {
                if (made === null) return
                shut()
                toast.success(m.copy_made())
                bypass(() =>
                  navigate('assessment-basis/dictionary', { params: { dictionaryId: made } }),
                )
              })
          }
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
      <AppendWindow
        open={ask === 'import' && store !== null}
        sheet={now}
        onDone={({ sheet: next, merged }) => {
          own.store?.act(() => next)
          setSight(WHOLE)
          shut()
          const { fresh, filled, differing } = merged
          const did = [
            ...(fresh === 0 ? [] : [m.publish_added({ count: fresh })]),
            ...(filled === 0 ? [] : [m.bring_filled({ count: filled })]),
            ...(differing === 0 ? [] : [m.bring_differing({ count: differing })]),
          ]
          toast.success(did.length === 0 ? m.bring_allSame() : did.join(m.dictionary_comma()))
        }}
        onClose={shut}
      />
      <ConfirmDialog
        open={saving.late}
        title={m.sheet_lateTitle()}
        description={m.sheet_lateHint()}
        confirmLabel={m.copy_title()}
        otherLabel={m.sheet_reload()}
        cancelLabel={m.common_cancel()}
        onConfirm={() => {
          saving.onLate(false)
          setAsk('copy')
        }}
        onOther={() => {
          saving.onLate(false)
          own.reload()
        }}
        onCancel={() => saving.onLate(false)}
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
            : m.dictionary_discardTitle()
        }
        description={current === null ? m.dictionary_dropHint() : m.dictionary_discardHint()}
        confirmLabel={current === null ? m.dictionary_dropKey() : m.dictionary_discardKey()}
        cancelLabel={m.common_cancel()}
        pending={acts.discard.isPending}
        onConfirm={() =>
          acts.discard.mutate(undefined, {
            onSuccess: () => {
              if (current === null) bypass(() => navigate('assessment-basis/dictionaries'))
              else {
                shut()
                own.reload()
              }
            },
          })
        }
        onCancel={shut}
      />
    </>
  )
}
