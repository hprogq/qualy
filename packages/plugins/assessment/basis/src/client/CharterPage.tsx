'use client'
import { type ReactNode, useEffect, useMemo, useRef, useState } from 'react'
import {
  BanIcon,
  DownloadIcon,
  FileUpIcon,
  HistoryIcon,
  ListChecksIcon,
  PlusIcon,
  RotateCcwIcon,
  Share2Icon,
  Trash2Icon,
  Undo2Icon,
} from 'lucide-react'
import { AtWidth } from '@qualy/ui/at-width'
import { Button } from '@qualy/ui/button'
import { ConfirmDialog } from '@qualy/ui/admin'
import { MoreMenu } from '@qualy/ui/more-menu'
import { toast } from '@qualy/ui/toast'
import { WorkFrame } from '@qualy/ui/work-frame'
import {
  type LeaveGuardOptions,
  LoadFailure,
  PageLink,
  ScreenFill,
  useApiQuery,
  useLeaveGuard,
  useLoadFailure,
  useManifest,
  usePageNavigate,
  usePageQueryState,
  usePageQueryUpdate,
  usePageRouteParams,
  usePageTitle,
} from '@qualy/web-runtime'
import { useLocale } from '@qualy/web-i18n'
import { useQuery } from '@qualy/web-runtime/query'
import { OriginalFiles } from '../charters/files.ts'
import { countOf } from '../charters/tree.ts'
import { basisApi, type Charter, type Clause, type Content, type Edition } from './api.ts'
import { ArrivingPane } from './charter/ArrivingPane.tsx'
import { Bar, Work } from './charter/Bar.tsx'
import { ArrangeKey } from './charter/ArrangeKey.tsx'
import { ArrangingPane } from './charter/ArrangingPane.tsx'
import { CharterHand } from './charter/hand/CharterHand.tsx'
import { CharterOutline } from './charter/CharterOutline.tsx'
import { CharterRail, type RailLine } from './charter/CharterRail.tsx'
import { CharterUses } from './charter/CharterUses.tsx'
import { Contents } from './charter/Contents.tsx'
import { DetailsDialog } from './charter/DetailsDialog.tsx'
import { DictionaryKey } from './charter/DictionaryKey.tsx'
import { entriesOf } from './charter/entries.ts'
import { NewEditionDialog } from './charter/NewEditionDialog.tsx'
import { type View, viewOf } from './charter/place.ts'
import { labelOf, useSums } from './charter/going-out.ts'
import { PublishCharter } from './charter/PublishDialog.tsx'
import { charterRead, contentRead } from './charter/reads.ts'
import { SharingDialog } from './charter/SharingDialog.tsx'
import { isAtWork, isRenewable, isUnread, standing } from './charter/standing.ts'
import { doubtsAt } from './charter/text/doubts.ts'
import { isLoose } from './charter/text/paragraphs.ts'
import { type OnBegun, useText } from './charter/text/use-text.ts'
import { TextPane } from './charter/TextPane.tsx'
import { useTextSight } from './charter/use-text-sight.ts'
import { useCharterActs } from './charter/use-charter-acts.ts'
import { VersionsPane } from './charter/VersionsPane.tsx'
import { CopyDialog } from './kit/CopyDialog.tsx'
import { fileWords } from './kit/files.ts'
import { arrange as arranged, write as writeRow } from './charter/text/acts.ts'
import { useDay } from './words/use-day.ts'
import * as m from '#messages'

// One charter: read as a document, put right beside the file it came as, and
// sent out as an edition that stays as it is.

/** while a model is at work on it, how it stands is asked for again so often */
const AGAIN = 2_000
/** as long after a file was brought in, pictures of its pages may still be on their way */
const DRAWN_WITHIN = 10 * 60_000

export default function CharterPage() {
  const { charterId } = usePageRouteParams('charterId')
  const query = useApiQuery(basisApi).assessmentBasis
  const failure = useLoadFailure()
  const found = useQuery({
    ...query.getCharter.queryOptions(charterRead(charterId)),
    refetchInterval: ({ state }) =>
      state.data?.draft != null && isAtWork(state.data.draft) ? AGAIN : false,
  })
  const [editionParam] = usePageQueryState('edition')
  /** one with something on the page that is not kept stays open, whatever becomes of the charter meanwhile */
  const [held, setHeld] = useState<string | null>(null)
  /** which edition the page was opened with that another one was begun on: that one is read on the same page */
  const opened = useRef(new Map<string, string>())
  const charter = found.data
  const edition =
    charter?.editions.find(({ number }) => String(number) === editionParam) ??
    charter?.editions.find(({ id }) => id === held) ??
    charter?.draft ??
    charter?.current ??
    charter?.editions[0]
  const content = useQuery({
    ...query.getCharterContent.queryOptions(contentRead(charterId, edition?.id ?? '')),
    enabled: edition !== undefined,
    placeholderData: (before) => (before?.edition.id === edition?.id ? before : undefined),
    refetchInterval: ({ state }) =>
      state.data !== undefined && (isAtWork(state.data.edition) || isDrawing(state.data))
        ? AGAIN
        : false,
  })
  usePageTitle(edition?.title ?? m.library_title())

  const lost = found.isError && charter === undefined ? found : content.isError ? content : null
  if (charter === undefined || edition === undefined || content.data === undefined) {
    return (
      <>
        <ScreenFill />
        {lost !== null ? (
          <LoadFailure
            failure={failure.of(lost.error)}
            onRetry={() => void lost.refetch()}
            retrying={lost.isFetching}
          />
        ) : (
          <CharterOutline />
        )}
      </>
    )
  }
  return (
    <>
      <ScreenFill />
      <Opened
        // what is open in it is chosen anew once there is something to read
        key={`${opened.current.get(edition.id) ?? edition.id} ${String(isUnread(content.data.edition))}`}
        charter={charter}
        content={content.data}
        held={held === edition.id}
        onHold={setHeld}
        onBegun={(from, to) => opened.current.set(to, opened.current.get(from) ?? from)}
      />
    </>
  )
}

/** whether some of its pages cannot be looked at yet, and will be in a moment */
const isDrawing = ({ edition, pages }: Content): boolean =>
  edition.paged === true &&
  pages.some(({ pictureId }) => pictureId === null) &&
  Date.now() - Date.parse(edition.createdAt) < DRAWN_WITHIN

type Ask = 'publish' | 'copy' | 'sharing' | 'renew' | 'details' | 'withdraw' | 'discard'

/** a move to another edition, or out of writing on this one, leaves what is on the page as a move to another page does */
const leavesText: NonNullable<LeaveGuardOptions['blocks']> = (from, to) => {
  const [was, next] = [new URLSearchParams(from.search), new URLSearchParams(to.search)]
  return (
    from.pathname !== to.pathname || ['edition', 'edit'].some((at) => was.get(at) !== next.get(at))
  )
}

function Opened({
  charter,
  content,
  held,
  onHold,
  onBegun,
}: {
  readonly charter: Charter
  readonly content: Content
  /** it stays open for what is written on it, even where another one is the latest by now */
  readonly held: boolean
  readonly onHold: (editionId: string | null) => void
  readonly onBegun: OnBegun
}) {
  const { id: charterId, keeps, draft, current, withdrawn } = charter
  const { edition, drafts, doubts, pages } = content
  const unread = isUnread(edition)
  /** what its keepers have in hand: what was never published, or changed since */
  const latest = edition.id === draft?.id || (draft === null && edition.id === current?.id)
  const [viewParam] = usePageQueryState('view', '', { history: 'push' })
  const [editParam] = usePageQueryState('edit', '', { history: 'push' })
  /** what somebody came for from a search over all of the library */
  const [clauseParam] = usePageQueryState('clause')
  const [findParam] = usePageQueryState('find')
  const write = usePageQueryUpdate()
  const navigate = usePageNavigate()
  const day = useDay()
  const locale = useLocale()
  const identity = useManifest().identity
  const acts = useCharterActs(charterId)
  const query = useApiQuery(basisApi).assessmentBasis
  const [ask, setAsk] = useState<Ask | null>(null)
  const shut = () => setAsk(null)
  const [beside, setBeside] = useState(false)

  const writes =
    keeps &&
    !unread &&
    (held || (latest && (edition.id === draft?.id || (editParam === '1' && !withdrawn))))
  const view = viewOf(viewParam)
  const { store, moment, saving, reload } = useText(charterId, content, writes, onBegun)
  const { text, unsaved } = moment
  const [editing, setEditing] = useState(editParam)
  if (editing !== editParam) {
    setEditing(editParam)
    // whoever went back out of writing and would not keep it has thrown it away
    if (unsaved) reload()
  }
  useEffect(() => {
    if (!unsaved) return
    onHold(edition.id)
    return () => onHold(null)
  }, [unsaved, edition.id, onHold])
  const entries = useMemo(() => entriesOf(text.rows), [text.rows])
  const named = useMemo(() => new Set(entries.map(({ row }) => row.uid)), [entries])
  const count = useMemo(() => countOf(text.rows), [text.rows])
  const own = writes ? store : null
  const sight = useTextSight({
    charterId,
    content,
    text,
    store: own,
    entries: named,
    first: clauseParam === '' ? null : clauseParam,
  })
  const open = doubts.filter(({ settled }) => settled === null)
  const due = useMemo(() => {
    const at = doubtsAt(
      text.rows,
      doubts.filter(({ settled }) => settled === null),
    )
    const found = new Set<string>()
    let over: string | null = null
    for (const { uid } of text.rows) {
      if (named.has(uid)) over = uid
      if (at.has(uid) && over !== null) found.add(over)
    }
    return found
  }, [text.rows, doubts, named])

  // ---- leaving with something that is not kept, and the key that keeps it ----
  const { bypass } = useLeaveGuard({ when: unsaved, onSave: saving.save, blocks: leavesText })
  const save = useRef(saving.save)
  save.current = async () => {
    // what is being written is a part of it
    const at = document.activeElement
    if (at instanceof HTMLTextAreaElement) at.blur()
    return saving.save()
  }
  useEffect(() => {
    if (!writes) return
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key.toLowerCase() !== 's' || !(event.metaKey || event.ctrlKey) || event.shiftKey) {
        return
      }
      event.preventDefault()
      void save.current()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [writes])
  const { data: kept } = useQuery({
    ...query.listCharterUnits.queryOptions(),
    enabled: ask === 'copy',
  })
  const sums = useSums(charter, ask === 'publish')

  // ---- what may be done with the whole of it ----
  const why =
    open.length > 0
      ? m.left_doubts({ count: open.length })
      : count === 0
        ? m.charter_refusedEmpty()
        : undefined
  const publishable =
    writes &&
    why === undefined &&
    saving.busy === null &&
    (current === null || draft !== null || unsaved)
  const publishKey = writes && (
    <Button
      data-testid="charter-publish-open"
      disabled={!publishable}
      title={why}
      onClick={() => setAsk('publish')}
    >
      {m.act_publish()}
    </Button>
  )
  const file = charter.editions.find(({ id }) => id === edition.id)?.original ?? null
  const download = file !== null &&
    identity !== undefined && {
      name: m.act_download(),
      icon: DownloadIcon,
      note: fileWords(edition.fileName, file.size),
      onAct: () =>
        window.location.assign(
          OriginalFiles.at({ charterId, editionId: edition.id }).contentUrl(file.id, identity),
        ),
    }
  const drop = () =>
    acts.drop.mutate(undefined, {
      onSuccess: () => {
        shut()
        if (current === null) bypass(() => navigate('assessment-basis/charters'))
        else {
          reload()
          bypass(() => write({ view: '', edition: '', edit: '' }))
        }
      },
    })
  /** another file takes the place of what is on the page, which has to be kept or thrown away before */
  const renewable = isRenewable(charter) && !unsaved
  const moreOf = (hand: boolean) => (
    <MoreMenu
      label={m.act_more()}
      testId="charter-more"
      groups={[
        [
          download,
          current !== null &&
            view !== 'versions' && {
              name: m.act_versions(),
              icon: HistoryIcon,
              onAct: () => write({ view: 'versions' }),
            },
          writes &&
            !hand && { name: m.clause_add(), icon: PlusIcon, onAct: () => sight.hand.add() },
          renewable && {
            name: m.edition_upload(),
            icon: FileUpIcon,
            onAct: () => setAsk('renew'),
          },
          hand &&
            current !== null && {
              name: m.view_uses(),
              icon: ListChecksIcon,
              onAct: () => write({ view: 'uses' }),
            },
          hand &&
            keeps &&
            current !== null && {
              name: m.view_sharing(),
              icon: Share2Icon,
              onAct: () => setAsk('sharing'),
            },
        ],
        [
          keeps &&
            current !== null &&
            latest &&
            !unsaved &&
            draft === null && {
              name: withdrawn ? m.act_reinstate() : m.act_withdraw(),
              icon: withdrawn ? RotateCcwIcon : BanIcon,
              danger: !withdrawn,
              onAct: () => (withdrawn ? acts.withdraw.mutate(false) : setAsk('withdraw')),
            },
          keeps &&
            draft !== null &&
            edition.id === draft.id && {
              name: current === null ? m.dictionary_dropKey() : m.dictionary_discardKey(),
              icon: current === null ? Trash2Icon : Undo2Icon,
              danger: true,
              onAct: () => setAsk('discard'),
            },
        ],
      ]}
    />
  )
  const copyKey = keeps && !unread && (
    <Button
      variant="outline"
      data-testid="charter-copy-open"
      disabled={saving.busy !== null}
      onClick={() => setAsk('copy')}
    >
      {m.copy_title()}
    </Button>
  )
  const keys: ReactNode = (
    <>
      {moreOf(false)}
      {copyKey}
      {writes ? (
        <>
          {draft === null && !unsaved && (
            <Button variant="ghost" onClick={() => write({ edit: '' })}>
              {m.charter_leaveEdit()}
            </Button>
          )}
          <Button
            variant="outline"
            data-testid="charter-save"
            disabled={!unsaved || saving.busy !== null}
            onClick={() => void save.current()}
          >
            {m.common_save()}
          </Button>
          {publishKey}
        </>
      ) : keeps && !latest ? (
        <Button onClick={() => write({ edition: '' })}>{m.dictionary_seeNow()}</Button>
      ) : (
        keeps &&
        !withdrawn && (
          <Button
            variant="outline"
            data-testid="charter-edit"
            onClick={() => write({ edit: '1', edition: '' })}
          >
            {m.clause_edit()}
          </Button>
        )
      )}
    </>
  )

  const go = (next: View | 'sharing') => {
    if (next === 'sharing') return setAsk('sharing')
    write({ view: next === 'text' ? '' : next })
  }
  const openEdition = ({ number, id }: Edition) =>
    write({
      view: '',
      edition: id === (draft ?? current)?.id ? '' : String(number),
      edit: '',
    })
  const facts = [
    ...(edition.code === null ? [] : [edition.code]),
    ...(edition.effectiveOn === null
      ? []
      : [m.version_effectiveOn({ when: day(edition.effectiveOn) })]),
  ]
  const { words, tone } = standing(charter, edition, {
    unsaved: writes && unsaved,
    open: open.length,
  })
  const lines: readonly RailLine[] = [
    { at: 'text' },
    ...(current === null
      ? [{ at: 'versions' } as const, { at: 'uses' } as const]
      : [
          { at: 'versions', count: charter.editions.length } as const,
          { at: 'uses', ...(charter.uses === 0 ? {} : { count: charter.uses }) } as const,
        ]),
    ...(keeps
      ? [{ at: 'sharing', ...(charter.shares === 0 ? {} : { count: charter.shares }) } as const]
      : []),
  ]

  // ---- the parts of the sheet ----
  const arriving = unread && (
    <ArrivingPane
      charterId={charterId}
      edition={edition}
      dropping={acts.drop.isPending}
      onDrop={drop}
    />
  )
  // ---- a text without numbers, put in order by a model ----
  const { tidying } = edition
  const loose = isLoose(text, content.paragraphs)
  /** what it proposes is there to be taken, and nobody has yet */
  const arranging = writes && drafts !== null && !text.arranged
  const arrangeable = writes && charter.assisted && tidying !== null
  const arrange = () => {
    shut()
    acts.tidy.mutate()
  }
  const float = arrangeable && (
    <ArrangeKey
      says={
        tidying === 'failed'
          ? m.arrange_failed()
          : tidying === 'proposed' && loose
            ? m.arrange_suggest()
            : undefined
      }
      working={tidying === 'working'}
      busy={acts.tidy.isPending}
      onAsk={arrange}
      onShut={() => acts.leave.mutate()}
    />
  )

  /** has a page read once more, where nobody could make anything of it or too much was read in two ways */
  const pageKeys = (number: number): ReactNode => {
    const at = pages.find((one) => one.number === number)
    const empty = sight.known.get(number)?.lines.length === 0
    if (!writes || !charter.assisted || at?.read !== true || !(at.unclear || empty)) return null
    return (
      <Button
        variant="outline"
        size="sm"
        // what comes of it is read anew, over whatever is on the page
        disabled={acts.readPage.isPending || unsaved}
        title={at.unclear ? m.page_unclear() : undefined}
        data-testid="page-again"
        onClick={() => acts.readPage.mutate(number)}
      >
        {m.page_readAgain()}
      </Button>
    )
  }
  /** what else may be done with a clause than read it */
  const clauseActs = (clause: Clause): ReactNode =>
    keeps && (
      <DictionaryKey key={clause.id} charterId={charterId} content={content} clause={clause} />
    )

  const pane = ((): ReactNode => {
    if (view === 'versions') {
      return (
        <VersionsPane
          charter={charter}
          onOpen={openEdition}
          {...(publishable && !unsaved && draft !== null
            ? { onPublish: () => setAsk('publish') }
            : {})}
        />
      )
    }
    if (view === 'uses') return <CharterUses charterId={charterId} />
    if (arriving !== false) {
      return (
        <Work label={m.view_text()} bar={<Bar title={m.view_text()}>{moreOf(false)}</Bar>}>
          {arriving}
        </Work>
      )
    }
    if (arranging) {
      return (
        <ArrangingPane
          title={edition.title}
          drafts={drafts}
          paragraphs={content.paragraphs}
          busy={acts.leave.isPending || acts.tidy.isPending}
          keys={
            <>
              {moreOf(false)}
              {copyKey}
              <Button variant="outline" disabled>
                {m.common_save()}
              </Button>
              <Button disabled>{m.act_publish()}</Button>
            </>
          }
          onTake={(points) => store.act((one) => arranged(one, points))}
          onAgain={() => acts.tidy.mutate()}
          onLeave={() => acts.leave.mutate()}
        />
      )
    }
    return (
      <TextPane
        charterId={charterId}
        content={content}
        moment={moment}
        store={own}
        sight={sight}
        title={edition.title}
        facts={facts}
        count={count}
        beside={beside}
        busy={saving.busy !== null}
        keys={keys}
        float={float}
        sought={findParam}
        acts={clauseActs}
        pageKeys={pageKeys}
        onBeside={setBeside}
        onSettle={saving.settle}
      />
    )
  })()

  return (
    <>
      <AtWidth from={768}>
        <WorkFrame
          testId="charter"
          status={edition.state}
          labels={{ rail: m.rail_label(), resize: m.rail_resize() }}
          rail={
            <CharterRail
              name={edition.title}
              state={words}
              tone={tone}
              entries={lines}
              view={view}
              onDetails={
                keeps && edition.id === draft?.id && !unread ? () => setAsk('details') : undefined
              }
              onView={go}
            >
              {view === 'text' && arriving === false && !arranging && !loose && (
                <Contents
                  rows={text.rows}
                  here={sight.here}
                  due={due}
                  onGo={sight.go}
                  onName={
                    own === null
                      ? undefined
                      : (uid, topic) =>
                          own.act((one) =>
                            writeRow(one, uid, { topic: topic.trim(), topicDrafted: false }),
                          )
                  }
                />
              )}
            </CharterRail>
          }
        >
          {pane}
        </WorkFrame>
      </AtWidth>
      <AtWidth below={768}>
        <CharterHand
          charter={charter}
          content={content}
          state={words}
          text={text}
          entries={entries}
          due={due}
          facts={facts}
          view={view}
          more={moreOf(true)}
          publish={writes ? { ask: publishable ? () => setAsk('publish') : undefined } : undefined}
          arriving={arriving === false ? undefined : arriving}
          first={clauseParam === '' ? null : clauseParam}
          sought={findParam}
          onView={go}
          onOpen={openEdition}
          onSettle={saving.settle}
          busy={saving.busy !== null}
          acts={clauseActs}
          back={({ className, children }) => (
            <PageLink
              page="assessment-basis/charters"
              className={className}
              aria-label={m.library_back()}
            >
              {children}
            </PageLink>
          )}
        />
      </AtWidth>
      {ask === 'publish' && (
        <PublishCharter
          charter={charter}
          first={labelOf({ edition, dropped: text.dropped }, locale)}
          // what is not saved yet is not counted there, and is not said wrongly either
          sums={unsaved ? [] : sums}
          busy={saving.busy !== null}
          loose={loose}
          onArrange={arrangeable ? arrange : undefined}
          onPublish={(label) =>
            void saving.publish(label).then((done) => {
              if (!done) return
              shut()
              toast.success(m.publish_done({ title: edition.title }))
              write({ view: '', edition: '', edit: '' })
            })
          }
          onCompare={
            unsaved || draft === null
              ? undefined
              : () => {
                  shut()
                  write({ view: 'versions' })
                }
          }
          onClose={shut}
        />
      )}
      {ask === 'copy' && (
        <CopyDialog
          testId="charter-copy"
          placeholder={m.charter_namePlaceholder()}
          name={edition.title}
          units={kept?.units ?? [{ ...charter.unit, parentId: null, depth: 0 }]}
          unit={charter.unit.id}
          busy={saving.busy !== null}
          onCopy={(input) =>
            void saving.copy(input).then((made) => {
              if (made === null) return
              shut()
              toast.success(m.copy_made())
              bypass(() => navigate('assessment-basis/charter', { params: { charterId: made } }))
            })
          }
          onClose={shut}
        />
      )}
      <SharingDialog
        charterId={charterId}
        original={charter.openOriginal}
        open={ask === 'sharing'}
        onClose={shut}
      />
      {ask === 'renew' && (
        <NewEditionDialog
          charter={charter}
          onArrived={() => write({ view: '', edition: '', edit: '' })}
          onClose={shut}
        />
      )}
      {ask === 'details' && (
        <DetailsDialog charterId={charterId} edition={edition} onClose={shut} />
      )}
      <ConfirmDialog
        open={saving.late}
        title={m.charter_lateTitle()}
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
          reload()
        }}
        onCancel={() => saving.onLate(false)}
      />
      <ConfirmDialog
        open={ask === 'withdraw'}
        tone="destructive"
        title={m.charter_withdrawTitle({ title: edition.title })}
        description={m.charter_withdrawHint()}
        confirmLabel={m.act_withdraw()}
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
            ? m.charter_dropTitle({ title: edition.title })
            : m.dictionary_discardTitle()
        }
        description={current === null ? m.charter_dropHint() : m.charter_discardHint()}
        confirmLabel={current === null ? m.dictionary_dropKey() : m.dictionary_discardKey()}
        cancelLabel={m.common_cancel()}
        pending={acts.drop.isPending}
        onConfirm={drop}
        onCancel={shut}
      />
    </>
  )
}
