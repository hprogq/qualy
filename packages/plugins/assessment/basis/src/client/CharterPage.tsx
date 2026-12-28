'use client'
import {
  type ReactNode,
  type UIEvent,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react'
import * as stylex from '@stylexjs/stylex'
import { useQueryClient } from '@tanstack/react-query'
import { AtWidth } from '@qualy/ui/at-width'
import { Button } from '@qualy/ui/button'
import { ToldNote } from '@qualy/ui/folio'
import { MoreMenu } from '@qualy/ui/more-menu'
import { toast } from '@qualy/ui/toast'
import { WorkFrame } from '@qualy/ui/work-frame'
import { OriginalFiles } from '../charters/files.ts'
import {
  LoadFailure,
  PageLink,
  ScreenFill,
  useApi,
  useApiMutation,
  useApiQuery,
  useLoadFailure,
  useManifest,
  usePageNavigate,
  usePageQueryState,
  usePageQueryUpdate,
  usePageRouteParams,
  usePageTitle,
} from '@qualy/web-runtime'
import { useQuery } from '@qualy/web-runtime/query'
import { Seek } from '@qualy/web-table/seek'
import { basisApi, type Charter, type Clause, type Content, type Doubt } from './api.ts'
import { ArrivingPane } from './charter/ArrivingPane.tsx'
import { Bar, Columns, Work } from './charter/Bar.tsx'
import { CharterHand } from './charter/CharterHand.tsx'
import { CharterOutline } from './charter/CharterOutline.tsx'
import { CharterRail, type RailLine } from './charter/CharterRail.tsx'
import { chaptersOf, clauseName, namesOf, passagesAt, saysSo } from './charter/clause-names.ts'
import { ClauseEditor } from './charter/ClauseEditor.tsx'
import { ClauseList } from './charter/ClauseList.tsx'
import { DetailsDialog } from './charter/DetailsDialog.tsx'
import { DictionaryKey } from './charter/DictionaryKey.tsx'
import { DraftsPane, type TakenDrafts } from './charter/DraftsPane.tsx'
import { FlowPaper, type LitWords } from './charter/FlowPaper.tsx'
import { LeftPane } from './charter/LeftPane.tsx'
import { NewEditionDialog } from './charter/NewEditionDialog.tsx'
import { PageList } from './charter/PageList.tsx'
import { type Box, boxOf, boxOfWords, pagesOfClause } from './charter/paper-places.ts'
import type { Mark } from './charter/PaperPage.tsx'
import { Papers, type Wanted } from './charter/Papers.tsx'
import { type View, viewOf } from './charter/place.ts'
import { ProofPane } from './charter/ProofPane.tsx'
import { PublishDialog } from './charter/PublishDialog.tsx'
import { charterRead, contentRead } from './charter/reads.ts'
import { SharingDialog } from './charter/SharingDialog.tsx'
import { isAtWork, isRenewable, isUnread, standing } from './charter/standing.ts'
import { type ClauseAct, useCharterActs } from './charter/use-charter-acts.ts'
import { usePagesOf } from './charter/use-paper.ts'
import { UsesPane } from './charter/UsesPane.tsx'
import { VersionsPane } from './charter/VersionsPane.tsx'
import { AiKey } from './kit/Sparkle.tsx'
import { useDay } from './words/use-day.ts'
import { refusalWords } from './words/refusal-words.ts'
import * as m from '#messages'

// One charter: read beside the file it came as, put right where the file could
// not be read for sure, and sent out as a version that stays as it is.

const styles = stylex.create({
  note: { padding: '14px 24px 4px' },
  keys: { display: 'flex', alignItems: 'center', gap: 4 },
  // beside a line of words, and no taller than it
  noteKeys: { display: 'flex', flexShrink: 0, alignItems: 'center', gap: 4, marginBlock: -5 },
})

/** while a model is at work on it, how it stands is asked for again so often */
const AGAIN = 2_000
const NO_MARKS: readonly Mark[] = []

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
  const charter = found.data
  const edition =
    charter?.editions.find(({ number }) => String(number) === editionParam) ??
    charter?.draft ??
    charter?.current ??
    charter?.editions[0]
  const content = useQuery({
    ...query.getCharterContent.queryOptions(contentRead(charterId, edition?.id ?? '')),
    enabled: edition !== undefined,
    placeholderData: (before) => (before?.edition.id === edition?.id ? before : undefined),
    refetchInterval: ({ state }) =>
      state.data !== undefined && isAtWork(state.data.edition) ? AGAIN : false,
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
        key={`${edition.id} ${String(isUnread(content.data.edition))}`}
        charter={charter}
        content={content.data}
      />
    </>
  )
}

function Opened({ charter, content }: { readonly charter: Charter; readonly content: Content }) {
  const { id: charterId, keeps, draft, current } = charter
  const { edition, clauses, doubts, pages, dropped, drafts } = content
  /** it is the edition in the hands of its keepers, whether there is anything to read of it or not */
  const drafting = keeps && edition.id === draft?.id
  const working = drafting && edition.state === 'proofreading'
  const renewable = isRenewable(charter)
  const scanned = pages.some(({ read }) => read)
  const paged = edition.paged === true
  const left = doubts.filter(({ settled }) => settled === null).length
  const unseen = pages.filter(({ read, confirmed }) => read && !confirmed).length

  const [viewParam] = usePageQueryState('view', '', { history: 'push' })
  const [clauseParam] = usePageQueryState('clause')
  const write = usePageQueryUpdate()
  const navigate = usePageNavigate()
  const day = useDay()
  const identity = useManifest().identity
  const acts = useCharterActs(charterId)
  const queryClient = useQueryClient()
  const { assessmentBasis } = useApi(basisApi)
  const query = useApiQuery(basisApi)

  const first: View = working && scanned && left + unseen > 0 ? 'proof' : 'text'
  const asked = viewOf(viewParam)
  const view: View =
    asked === null ||
    (asked === 'proof' && !(working && scanned)) ||
    (asked === 'left' && !working && dropped.length === 0)
      ? first
      : asked

  const names = useMemo(() => namesOf(clauses), [clauses])
  const fullNames = useMemo(
    () => new Map(clauses.map((clause) => [clause.id, clauseName(clause)])),
    [clauses],
  )
  const passages = useMemo(() => passagesAt(clauses), [clauses])
  const chapters = useMemo(() => chaptersOf(clauses), [clauses])
  const [find, setFind] = useState('')
  const [chosenId, setChosenId] = useState<string | null>(null)
  const [editing, setEditing] = useState<string | null>(null)
  const [wanted, setWanted] = useState<Wanted | null>(null)
  const [publishing, setPublishing] = useState(false)
  const [sharing, setSharing] = useState(false)
  const [renewing, setRenewing] = useState(false)
  const [describing, setDescribing] = useState(false)
  /** the page that is open in the hand */
  const [handPage, setHandPage] = useState<number | null>(null)
  const [doubtAt, setDoubtAt] = useState(() =>
    Math.max(
      0,
      doubts.findIndex(({ settled }) => settled === null),
    ),
  )
  const chosen =
    clauses.find(({ id }) => id === chosenId) ??
    (chosenId === null ? clauses.find(({ key }) => key === clauseParam) : undefined)
  const doubt = view === 'proof' ? doubts[doubtAt] : undefined

  const toPage = useCallback((page: number | undefined) => {
    if (page !== undefined) setWanted((before) => ({ page, turn: (before?.turn ?? 0) + 1 }))
  }, [])
  const pick = useCallback(
    (clause: Clause) => {
      setChosenId(clause.id)
      toPage(pagesOfClause(clause)[0])
    },
    [toPage],
  )
  const goDoubt = (at: number) => {
    setDoubtAt(at)
    toPage(doubts[at]?.page)
  }
  // the place at hand is in sight from the first
  const doubtPage = doubt?.page
  useEffect(() => toPage(doubtPage), [doubtPage, toPage])

  // ---- where things stand on the paper ----
  const needed = [
    ...(view === 'proof'
      ? doubts.filter(({ page }) => Math.abs(page - (doubt?.page ?? 0)) < 2).map(({ page }) => page)
      : chosen === undefined
        ? []
        : pagesOfClause(chosen)),
  ]
  const known = usePagesOf(charterId, edition.id, paged ? needed : [])
  const marks = (page: number): readonly Mark[] => {
    const at = (box: Box | null, tone: Mark['tone']): readonly Mark[] =>
      box === null ? [] : [{ at: box, ...(tone === undefined ? {} : { tone }) }]
    if (view === 'proof') {
      return doubts.flatMap((one, n) =>
        one.page !== page
          ? []
          : at(
              boxOfWords(known.get(page), {
                line: one.line,
                before: one.before,
                reading: one.settled ?? one.readings[0] ?? '',
              }),
              n === doubtAt ? 'due' : 'later',
            ),
      )
    }
    return chosen === undefined ? NO_MARKS : at(boxOf(known.get(page), chosen.lines), 'here')
  }

  // ---- which chapter is in sight ----
  const [inSight, setInSight] = useState<string | null>(
    () => chapters.find(({ section }) => section !== null)?.section?.id ?? null,
  )
  // one that was asked for is the one, however far down the last of them can be brought
  const askedUntil = useRef(0)
  const seeChapter = ({ currentTarget: box }: UIEvent<HTMLDivElement>) => {
    if (performance.now() < askedUntil.current) return
    const edge = box.getBoundingClientRect().top + 60
    const seen = [...box.querySelectorAll<HTMLElement>('section[data-chapter]')].findLast(
      (one) => one.getBoundingClientRect().top <= edge,
    )
    const id = seen?.dataset['chapter']
    if (id !== undefined && id !== inSight) setInSight(id)
  }
  const toChapter = (id: string) => {
    askedUntil.current = performance.now() + 900
    setInSight(id)
    const section = clauses.find((one) => one.id === id)
    if (section !== undefined) toPage(pagesOfClause(section)[0])
    document
      .querySelector(`section[data-chapter="${CSS.escape(id)}"]`)
      ?.scrollIntoView({ block: 'start', behavior: 'smooth' })
  }

  // ---- what may be done ----
  const act = (one: ClauseAct) =>
    acts.change.mutateAsync({ revision: edition.revision, act: one }).then(
      () => true,
      () => false,
    )
  const settle = (one: Doubt, settled: string) =>
    acts.settle.mutate(
      { doubtIds: [one.id], settled },
      {
        onSuccess: () => {
          const next = doubts.findIndex(
            (other, n) => n > doubtAt && other.settled === null && other.id !== one.id,
          )
          if (next !== -1) goDoubt(next)
        },
      },
    )
  const take = useApiMutation({
    mutationFn: (taken: TakenDrafts) =>
      assessmentBasis.takeCharterDrafts({
        params: { charterId },
        payload: { revision: edition.revision, ...taken },
      }),
    onSuccess: (_, { points, disputes, open }) =>
      toast.success(m.drafts_taken({ count: points.length + disputes.length + open.length })),
    onError: (error) => toast.error(refusalWords(error)),
    onSettled: () => queryClient.invalidateQueries({ queryKey: query.assessmentBasis.key() }),
  })

  const blocked =
    left > 0
      ? m.left_doubts({ count: left })
      : unseen > 0
        ? m.left_pages({ count: unseen })
        : undefined
  const publishKey = working && (
    <Button
      disabled={blocked !== undefined}
      title={blocked}
      onClick={() => setPublishing(true)}
      data-testid="charter-publish-open"
    >
      {m.act_publish()}
    </Button>
  )
  const download =
    edition.id === undefined || identity === undefined
      ? false
      : (() => {
          const file = charter.editions.find(({ id }) => id === edition.id)?.originalId
          return file == null
            ? false
            : {
                name: m.act_download(),
                onAct: () =>
                  window.location.assign(
                    OriginalFiles.at({ charterId, editionId: edition.id }).contentUrl(
                      file,
                      identity,
                    ),
                  ),
              }
        })()
  const dropDraft = () =>
    acts.drop.mutate(undefined, {
      onSuccess: () =>
        current === null ? navigate('assessment-basis/charters') : write({ view: '', edition: '' }),
    })
  /** what else may be done; in the hand there is no rail to lead to the units it is offered to */
  const moreOf = (hand: boolean) => (
    <MoreMenu
      label={m.act_more()}
      groups={[
        [
          download,
          renewable && { name: m.edition_upload(), onAct: () => setRenewing(true) },
          hand &&
            keeps &&
            current !== null && { name: m.view_sharing(), onAct: () => setSharing(true) },
          working && {
            name: m.clause_add(),
            onAct: () =>
              void acts.change
                .mutateAsync({
                  revision: edition.revision,
                  act: {
                    kind: 'add',
                    after: chosen?.id ?? clauses.at(-1)?.id ?? null,
                    as: 'clause',
                    label: '',
                    topic: '',
                    body: m.clause_addBody(),
                  },
                })
                .then(
                  ({ clauseId }) => {
                    setChosenId(clauseId)
                    setEditing(clauseId)
                  },
                  () => {},
                ),
          },
        ],
        [
          keeps &&
            current !== null &&
            !drafting && {
              name: charter.withdrawn ? m.act_reinstate() : m.act_withdraw(),
              danger: !charter.withdrawn,
              onAct: () => acts.withdraw.mutate(!charter.withdrawn),
            },
          drafting && { name: m.act_dropDraft(), danger: true, onAct: dropDraft },
        ],
      ]}
    />
  )
  const more = moreOf(false)
  const endKeys = working ? (
    publishKey
  ) : keeps && edition.id === current?.id && !charter.withdrawn ? (
    draft === null ? (
      <Button
        disabled={acts.revise.isPending}
        onClick={() => acts.revise.mutate(undefined, { onSuccess: () => write({ edition: '' }) })}
      >
        {m.act_revise()}
      </Button>
    ) : (
      <Button onClick={() => write({ edition: '' })}>{m.act_seeDraft()}</Button>
    )
  ) : null

  const clauseCount = clauses.filter(({ kind }) => kind === 'clause').length
  const go = (next: View | 'sharing') => {
    if (next === 'sharing') return setSharing(true)
    setEditing(null)
    write({ view: next === first ? '' : next })
  }

  // ---- the parts of the sheet ----
  const arriving = drafting && isUnread(edition) && (
    <ArrivingPane
      charterId={charterId}
      edition={edition}
      dropping={acts.drop.isPending}
      onDrop={dropDraft}
    />
  )
  const lit: readonly LitWords[] =
    drafts === null
      ? []
      : [
          ...drafts.points.flatMap(({ from }) => from.map(({ words }) => ({ words, odd: false }))),
          ...drafts.disputes.flatMap(({ sides }) =>
            sides.map(({ words }) => ({ words, odd: true })),
          ),
          ...drafts.open.map(({ from }) => ({ words: from.words, odd: true })),
        ]
  const pageKeys = (number: number): ReactNode => {
    const at = pages.find((one) => one.number === number)
    if (!working || at === undefined || !at.read) return undefined
    return (
      <span {...stylex.props(styles.keys)}>
        {charter.assisted && (
          <Button
            variant="ghost"
            size="sm"
            disabled={acts.busy}
            onClick={() => acts.readPage.mutate(number)}
          >
            {m.page_readAgain()}
          </Button>
        )}
        <Button
          variant="outline"
          size="sm"
          disabled={acts.busy}
          onClick={() => acts.confirm.mutate({ page: number, confirmed: !at.confirmed })}
          data-testid="page-confirm"
        >
          {at.confirmed ? m.page_unconfirm() : m.page_confirm()}
        </Button>
      </span>
    )
  }
  const pageList = (onOpen: (page: number) => void) => (
    <PageList
      pages={pages}
      busy={acts.busy}
      onOpen={onOpen}
      onConfirm={(number, confirmed) => acts.confirm.mutate({ page: number, confirmed })}
    />
  )
  const paper = paged ? (
    <Papers charterId={charterId} content={content} marks={marks} wanted={wanted} keys={pageKeys} />
  ) : (
    <FlowPaper
      charterId={charterId}
      content={content}
      chosen={chosen}
      numbers={passages}
      lit={lit}
    />
  )

  const tidying = working && edition.tidying
  const proposal =
    tidying === 'proposed' || tidying === 'working' || tidying === 'failed' ? (
      <div {...stylex.props(styles.note)}>
        <ToldNote
          act={
            tidying === 'working' ? undefined : (
              <span {...stylex.props(styles.noteKeys)}>
                {charter.assisted && (
                  <AiKey disabled={acts.tidy.isPending} onClick={() => acts.tidy.mutate()}>
                    {tidying === 'failed' ? m.drafts_again() : m.drafts_title()}
                  </AiKey>
                )}
                <Button size="sm" variant="ghost" onClick={() => acts.leave.mutate()}>
                  {m.drafts_ignore()}
                </Button>
              </span>
            )
          }
        >
          {tidying === 'working'
            ? m.drafts_working()
            : tidying === 'failed'
              ? m.drafts_failed()
              : m.drafts_loose()}
        </ToldNote>
      </div>
    ) : null

  const dictionaryKey = (clause: Clause) =>
    keeps && <DictionaryKey charterId={charterId} content={content} clause={clause} />
  const firstClause = clauses.find(({ kind }) => kind === 'clause')
  const editor = (clause: Clause) =>
    editing === clause.id ? (
      <ClauseEditor
        key={`${clause.id}-${String(clause.depth)}`}
        clause={clause}
        first={clause.id === firstClause?.id}
        busy={acts.change.isPending}
        onAct={act}
        onClose={() => setEditing(null)}
      />
    ) : undefined
  const textWork =
    drafts !== null && working ? (
      <DraftsPane
        drafts={drafts}
        names={fullNames}
        busy={take.isPending || acts.leave.isPending}
        onSee={(id) => {
          const clause = clauses.find((one) => one.id === id)
          if (clause !== undefined) pick(clause)
        }}
        onTake={(taken) => take.mutate(taken)}
        onLeave={() => acts.leave.mutate()}
      />
    ) : (
      <Work
        label={m.view_text()}
        onScroll={seeChapter}
        bar={
          <Bar
            title={m.view_text()}
            {...(find === ''
              ? {}
              : {
                  note: m.clause_found({
                    count: clauses.filter((one) => one.kind === 'clause' && saysSo(one, find))
                      .length,
                    words: find,
                  }),
                })}
          >
            <Seek label={m.clause_search()} sought={find} onSeek={setFind} />
            {more}
            {endKeys}
          </Bar>
        }
      >
        {proposal}
        <ClauseList
          chapters={chapters}
          names={names}
          chosen={chosen?.id ?? null}
          find={find}
          paged={paged}
          onPick={pick}
          acts={(clause) => (
            <>
              {dictionaryKey(clause)}
              {working && (
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => setEditing(clause.id)}
                  data-testid="clause-edit"
                >
                  {m.clause_edit()}
                </Button>
              )}
            </>
          )}
          {...(working ? { instead: editor, onEdit: ({ id }: Clause) => setEditing(id) } : {})}
        />
      </Work>
    )

  const sheet = ((): ReactNode => {
    switch (view) {
      case 'proof':
        return (
          <Columns>
            {paper}
            <ProofPane
              charterId={charterId}
              content={content}
              names={fullNames}
              pages={known}
              at={doubtAt}
              busy={acts.settle.isPending}
              end={publishKey}
              onGo={goDoubt}
              onSettle={settle}
            >
              {pageList(toPage)}
            </ProofPane>
          </Columns>
        )
      case 'left':
        return (
          <Columns>
            {paper}
            <LeftPane
              content={content}
              paged={paged}
              busy={acts.change.isPending}
              end={publishKey}
              onPage={toPage}
              {...(working
                ? { onTake: (at: number) => void act({ kind: 'take', dropped: at }) }
                : {})}
            />
          </Columns>
        )
      case 'versions':
        return (
          <VersionsPane
            charter={charter}
            onOpen={({ number, id }) =>
              write({ view: 'text', edition: id === draft?.id ? '' : String(number) })
            }
            {...(draft !== null && !isUnread(draft) && blocked === undefined && keeps
              ? { onPublish: () => setPublishing(true) }
              : {})}
            {...(renewable ? { onUpload: () => setRenewing(true) } : {})}
          />
        )
      case 'uses':
        return <UsesPane charterId={charterId} />
      case 'text':
        return arriving === false ? (
          <Columns>
            {paper}
            {textWork}
          </Columns>
        ) : (
          <Work label={m.view_text()} bar={<Bar title={m.view_text()}>{more}</Bar>}>
            {arriving}
          </Work>
        )
    }
  })()

  const entries: readonly RailLine[] = [
    ...(working && scanned
      ? [{ at: 'proof', count: left + unseen, due: left + unseen > 0 } as const]
      : []),
    { at: 'text', count: clauseCount },
    ...(working && dropped.length > 0 ? [{ at: 'left', count: dropped.length } as const] : []),
    ...(charter.editions.length > 1 || current !== null
      ? [{ at: 'versions', count: charter.editions.length } as const]
      : []),
    ...(current !== null ? [{ at: 'uses', count: charter.uses } as const] : []),
    ...(current !== null && keeps ? [{ at: 'sharing', count: charter.shares } as const] : []),
  ]
  const { words, tone } = standing(charter, edition)
  const facts = [
    ...(edition.code === null ? [] : [[m.charter_code(), edition.code] as const]),
    [m.charter_unit(), charter.unit.name] as const,
    [
      m.charter_effective(),
      edition.effectiveOn === null ? m.charter_effectiveNone() : day(edition.effectiveOn),
    ] as const,
    ...(edition.issuer === null ? [] : [[m.charter_issuer(), edition.issuer] as const]),
  ]
  const dialogs = (
    <>
      <PublishDialog
        charterId={publishing ? charterId : null}
        onClose={() => setPublishing(false)}
        onCompare={() => {
          setPublishing(false)
          write({ view: 'versions' })
        }}
        onDone={() => write({ view: '', edition: '' })}
      />
      <SharingDialog
        charterId={charterId}
        original={charter.openOriginal}
        open={sharing}
        onClose={() => setSharing(false)}
      />
      {renewing && (
        <NewEditionDialog
          charter={charter}
          onArrived={() => write({ view: '', edition: '' })}
          onClose={() => setRenewing(false)}
        />
      )}
      {describing && (
        <DetailsDialog
          charterId={charterId}
          edition={edition}
          onClose={() => setDescribing(false)}
        />
      )}
    </>
  )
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
              entries={entries}
              view={view}
              chapters={chapters}
              chapter={inSight}
              facts={facts}
              onDetails={working ? () => setDescribing(true) : undefined}
              onView={go}
              onChapter={toChapter}
            />
          }
        >
          {sheet}
        </WorkFrame>
      </AtWidth>
      <AtWidth below={768}>
        <CharterHand
          charter={charter}
          content={content}
          state={words}
          view={view}
          entries={entries}
          names={names}
          chapters={chapters}
          chosen={chosen}
          pages={known}
          marks={marks}
          facts={facts}
          more={moreOf(true)}
          publishKey={publishKey}
          working={working}
          arriving={arriving === false ? undefined : arriving}
          acts={chosen === undefined ? undefined : dictionaryKey(chosen)}
          proof={
            <ProofPane
              charterId={charterId}
              content={content}
              names={fullNames}
              pages={known}
              at={doubtAt}
              busy={acts.settle.isPending}
              end={null}
              onGo={goDoubt}
              onSettle={settle}
            >
              {pageList(setHandPage)}
            </ProofPane>
          }
          blocked={blocked}
          page={handPage}
          pageKeys={pageKeys}
          onPage={setHandPage}
          onView={go}
          onPick={(clause) => (clause === null ? setChosenId('') : pick(clause))}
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
      {dialogs}
    </>
  )
}
