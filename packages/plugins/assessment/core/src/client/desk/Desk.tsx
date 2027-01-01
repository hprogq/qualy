import { lazy, Suspense, useCallback, useEffect, useMemo, useState } from 'react'
import * as stylex from '@stylexjs/stylex'
import { useList } from '@qualy/web-i18n'
import * as commonMessages from '@qualy/web-i18n/messages'
import {
  UiSlot,
  useApiQuery,
  useLoadFailure,
  usePageNavigate,
  usePageQueryState,
} from '@qualy/web-runtime'
import { useQuery } from '@qualy/web-runtime/query'
import { AsyncSection } from '@qualy/ui/admin'
import { Button } from '@qualy/ui/button'
import { entrance } from '@qualy/ui/entrance'
import { Folio, FolioBody, FolioSheet } from '@qualy/ui/folio'
import { useArrives } from '@qualy/ui/outline'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { useEnters } from '@qualy/ui/use-enters'
import { roundNoticeSlot } from '../../surfaces.ts'
import { assessmentApi } from '../api.ts'
import { owesAdministration, useAdminAlerts } from '../batch/admin-alerts.ts'
import { stagesOf } from '../batch/flow.ts'
import { useNow } from '../batch/use-now.ts'
import { useStand } from '../times/stand.ts'
import { useWhen } from '@qualy/web-runtime/when'
import { useMarkEntriesRead } from '../entry/reading-marks.ts'
import { useBatchLive } from '../live.ts'
import { OVERVIEW_FRESH_MS, overviewReads } from '../overview-reads.ts'
import type { BatchDto } from '../phase/model.ts'
import type { Meant } from './ClaimLayer.tsx'
import { DeskNote, type DrawnNote } from './DeskNote.tsx'
import { DeskPart, Judged, News, UnreadCount } from './Lately.tsx'
import { SetupList } from './SetupList.tsx'
import { StageNow, StageNowOutline } from './StageNow.tsx'
import { TaskList } from './TaskList.tsx'
import { TimeSide, TimeSideOutline } from './TimeSide.tsx'
import { type Task, tasksOf } from './tasks.ts'
import type { AskAgain } from './Unreadable.tsx'
import { desk as at } from './widths.stylex.ts'
import * as m from '#messages'

// The round's front page: the stage it is in, everything that waits on the
// reader whatever they are here, and under that what happened lately and what
// the round's managers wrote.
//
// A claim opens over the page rather than taking the reader away from it, and
// what that needs is read once they reach for one.

const ClaimLayer = lazy(() => import('./ClaimLayer.tsx'))

const styles = stylex.create({
  room: { containerType: 'inline-size', containerName: 'desk' },
  // as wide as it is read well at: a wider window leaves it where it is, and
  // never pulls a task from its key
  page: {
    display: 'grid',
    boxSizing: 'border-box',
    width: '100%',
    maxWidth: 1136,
    marginInline: 'auto',
    alignItems: 'start',
    columnGap: 64,
    gridTemplateColumns: { default: 'minmax(0, 1fr)', [at.beside]: 'minmax(0, 1fr) 312px' },
    paddingBlock: { default: '24px 48px', [breakpoints.phone]: '0 32px' },
    paddingInline: { default: 40, [breakpoints.phone]: 0 },
  },
  // there is little on it, and nothing stands beside it
  alone: {
    maxWidth: 800,
    gridTemplateColumns: 'minmax(0, 1fr)',
    paddingBlock: { default: '36px 48px', [breakpoints.phone]: '0 32px' },
  },
  main: { display: 'grid', minWidth: 0, gap: { default: 34, [breakpoints.phone]: 22 } },
  works: { display: 'grid', minWidth: 0, gap: { default: 34, [breakpoints.phone]: 22 } },
  side: { display: { default: 'none', [at.beside]: 'grid' }, gap: 26 },
  note: { paddingInline: 22 },
  read: {
    height: { default: 30, [breakpoints.phone]: 44 },
    marginInlineEnd: -10,
    paddingInline: 10,
    fontSize: 13,
    color: tokens.surfaceMutedForeground,
  },
  failed: { paddingBlock: 48 },
})

export function Desk({ batch, drawnNote }: { batch: BatchDto; drawnNote: DrawnNote | undefined }) {
  const [detail] = usePageQueryState('detail')
  const [entry] = usePageQueryState('entry')
  const [reached, setReached] = useState(false)
  const [meant, setMeant] = useState<Meant | null>(null)
  const [among, setAmong] = useState<readonly string[]>([])
  const personal = batch.capabilities.personal
  const reach = useCallback(() => setReached(true), [])
  const taken = useCallback(() => setMeant(null), [])
  return (
    <>
      <Page
        batch={batch}
        drawnNote={drawnNote}
        onMean={
          personal
            ? (next) => {
                reach()
                setMeant(next)
              }
            : null
        }
        busy={meant !== null}
        onReach={reach}
        onAmong={setAmong}
      />
      {/* what a claim opens with is fetched once the reader reaches for one */}
      {personal && (reached || detail !== '' || entry !== '') && (
        <Suspense fallback={null}>
          <ClaimLayer batch={batch} among={among} meant={meant} onTaken={taken} />
        </Suspense>
      )}
    </>
  )
}

/** the way to ask again for a part that was never read; none where something of it stands */
const againFor = (read: {
  readonly isError: boolean
  readonly isFetching: boolean
  readonly data: unknown
  readonly refetch: () => unknown
}): AskAgain | null =>
  read.isError && read.data === undefined
    ? { retrying: read.isFetching, retry: () => void read.refetch() }
    : null

function Page({
  batch,
  drawnNote,
  onMean,
  busy,
  onReach,
  onAmong,
}: {
  batch: BatchDto
  drawnNote: DrawnNote | undefined
  /** what to do with one of the reader's own claims, by its id; null for whoever has none here */
  onMean: ((meant: Meant) => void) | null
  /** a press on a claim is still on its way */
  busy: boolean
  /** the pointer, a finger or the keyboard has come to where the claims are */
  onReach: () => void
  onAmong: (ids: readonly string[]) => void
}) {
  const query = useApiQuery(assessmentApi)
  const failures = useLoadFailure()
  const navigate = usePageNavigate()
  const listed = useList()
  // After the ring of the round, which goes over the head of the page to its place.
  // What takes the place of an outline has a way of its own to do that.
  const enters = useEnters()
  const arrives = useArrives()
  const comesIn = enters && !arrives
  const comes = (turn: number) => stylex.props(comesIn && entrance.rises(turn, '70ms'))
  const now = useNow()
  const when = useWhen()
  const { personal, review, manage } = batch.capabilities
  const reads = overviewReads(batch.id)
  const plan = useQuery({
    ...query.assessment.getTimeline.queryOptions(reads.timeline),
    staleTime: OVERVIEW_FRESH_MS,
  })
  const desk = useQuery({
    ...query.assessment.getMyOverview.queryOptions(reads.overview),
    staleTime: OVERVIEW_FRESH_MS,
  })
  const news = useQuery({
    ...query.assessment.listMyActivity.queryOptions(reads.news),
    staleTime: OVERVIEW_FRESH_MS,
    enabled: personal,
  })
  const judged = useQuery({
    ...query.assessment.listMyActivity.queryOptions(reads.judged),
    staleTime: OVERVIEW_FRESH_MS,
    enabled: review,
  })
  const result = useQuery({
    ...query.assessment.getMyResult.queryOptions(reads.result),
    staleTime: OVERVIEW_FRESH_MS,
    enabled: personal,
  })
  const alerts = useAdminAlerts(batch.id, owesAdministration(batch))
  // before it begins what waits on whoever runs it is the round itself
  const preparing = manage && batch.status === 'draft'
  const questions = useQuery({
    ...query.assessment.listItems.queryOptions({ params: { batchId: batch.id } }),
    enabled: preparing,
  })
  const many = (status: string) =>
    questions.data?.items.filter((item) => item.status === status).length
  const params = { batchId: batch.id }
  useBatchLive(batch.id, ({ kinds, stale }) => {
    const moves = [
      'sync',
      'phase-changed',
      'entries-changed',
      'result-changed',
      'review-inbox-changed',
      'review-instance-changed',
    ] as const
    if (!moves.some((kind) => kinds.has(kind))) return
    stale(query.assessment.getMyOverview.key({ params }))
    stale(query.assessment.listMyActivity.key({ params, query: {} }))
    stale(query.assessment.getMyResult.key({ params }))
  })
  const readAll = useMarkEntriesRead(batch.id)

  const timeline = useMemo(() => plan.data?.timeline ?? [], [plan.data])
  const stages = useMemo(() => stagesOf(timeline), [timeline])
  const stand = useStand(stages, batch.status)
  const tasks = tasksOf({
    desk: desk.data,
    alerts: manage ? alerts : null,
    stages: timeline,
    now,
    listed,
  })
  const rows = news.data?.items ?? []
  // the claims of the page in the order it shows them: what previous and next go through
  const ids = [
    ...new Set([
      ...tasks.flatMap((task) => (task.entryId === null ? [] : [task.entryId])),
      ...rows.map((row) => row.entryId),
    ]),
  ].join()
  useEffect(() => onAmong(ids === '' ? [] : ids.split(',')), [ids, onAmong])

  const go = (task: Task) => {
    if (task.to !== null)
      navigate(task.to.page, {
        params,
        ...(task.to.search === undefined ? {} : { search: task.to.search }),
      })
  }
  const unread = new Set(desk.data?.participant?.unreadEntryIds ?? [])
  const worth = new Map(
    (result.data?.lines ?? []).flatMap((line) =>
      line.kind === 'entry' && line.provenance?.entryId !== undefined
        ? [[line.provenance.entryId, line.value] as const]
        : [],
    ),
  )
  const note = batch.descriptionMd?.trim() ?? ''
  const showsNews = personal && (rows.length > 0 || news.isPending || news.isError)
  const showsJudged = review && !preparing
  const current = timeline.find((stage) => stage.status === 'current')
  const mayFile = personal && current?.operations?.includes('assessment.entry.create') === true
  const handsIn = timeline.find(
    (stage) => stage.status === 'future' && stage.submitting === true && stage.entry.at !== null,
  )
  const clear = {
    // drafts may be written before anything can be handed in
    says: !mayFile
      ? null
      : current?.submitting === true
        ? m.desk_clearOpen()
        : handsIn?.entry.at == null
          ? m.desk_clearEarly()
          : m.desk_clearEarlyFrom({ day: when.day(Date.parse(handsIn.entry.at)) }),
  }
  const drawn = drawnNote?.text === note ? drawnNote.drawn : undefined
  const noted = note === '' ? null : { text: note, drawn }
  // where the round is and what waits are the page: without either there is none
  const lost = [desk, plan].find((read) => read.isError && read.data === undefined)
  if (lost !== undefined)
    return (
      <Folio>
        <FolioSheet alone>
          <FolioBody xstyle={styles.failed}>
            <AsyncSection
              pending={false}
              error={failures.of(lost.error)}
              headingLevel={2}
              retrying={lost.isFetching}
              loadingLabel={commonMessages.state_loading()}
              retryLabel={commonMessages.action_retry()}
              onRetry={() => void lost.refetch()}
            >
              {null}
            </AsyncSection>
          </FolioBody>
        </FolioSheet>
      </Folio>
    )
  return (
    <Folio>
      <FolioSheet alone>
        <FolioBody>
          <div {...stylex.props(styles.room)}>
            <div {...stylex.props(styles.page, preparing && styles.alone)}>
              <div {...stylex.props(styles.main)}>
                {preparing ? (
                  <SetupList
                    batch={batch}
                    stages={plan.data?.timeline.length}
                    items={many('active')}
                    drafts={many('draft') ?? 0}
                    note={noted}
                    comes={comesIn}
                  />
                ) : plan.isPending ? (
                  <StageNowOutline />
                ) : (
                  <StageNow
                    stages={stages}
                    stand={stand}
                    note={noted}
                    comes={comesIn}
                    onFile={
                      personal ? () => navigate('assessment/batch-my-entries', { params }) : null
                    }
                  />
                )}
                <div
                  onPointerEnter={onReach}
                  onFocus={onReach}
                  onTouchStart={onReach}
                  {...stylex.props(styles.works)}
                >
                  {(!preparing || tasks.length > 0) && (
                    <div {...comes(1)}>
                      <TaskList
                        tasks={tasks}
                        now={now}
                        pending={desk.isPending || (manage && alerts.pending)}
                        busy={busy}
                        clear={clear}
                        failed={
                          manage && alerts.failed
                            ? { retrying: alerts.retrying, retry: alerts.retry }
                            : null
                        }
                        before={
                          <UiSlot
                            token={roundNoticeSlot}
                            context={{ batchId: batch.id, personal, manage }}
                            waitForFirstPaint
                          />
                        }
                        onOpen={(task) =>
                          task.entryId === null
                            ? go(task)
                            : onMean?.({ act: 'open', id: task.entryId })
                        }
                        onAct={(task) =>
                          task.entryId === null
                            ? go(task)
                            : onMean?.({ act: 'proceed', id: task.entryId })
                        }
                        onDrop={(task) => {
                          if (task.entryId !== null) onMean?.({ act: 'giveUp', id: task.entryId })
                        }}
                      />
                    </div>
                  )}
                  {showsNews && (
                    <div {...comes(2)}>
                      <DeskPart
                        title={m.desk_news()}
                        testId="desk-news"
                        pending={news.isPending}
                        failed={againFor(news)}
                        {...(unread.size === 0
                          ? {}
                          : { about: <UnreadCount many={unread.size} /> })}
                        {...(unread.size === 0
                          ? {}
                          : {
                              tail: (
                                <Button
                                  variant="ghost"
                                  disabled={readAll.isPending}
                                  onClick={() => readAll.mutate()}
                                  className={stylex.props(styles.read).className}
                                >
                                  {m.desk_readAll()}
                                </Button>
                              ),
                            })}
                        more={{
                          label: m.desk_toLog(),
                          go: () =>
                            navigate('assessment/batch-my-entries', {
                              params,
                              search: { open: 'log' },
                            }),
                        }}
                      >
                        <News
                          rows={rows}
                          unread={unread}
                          worthOf={(id) => worth.get(id)}
                          onOpen={(id) => onMean?.({ act: 'open', id })}
                        />
                      </DeskPart>
                    </div>
                  )}
                  {showsJudged && (
                    <div {...comes(3)}>
                      <DeskPart
                        title={m.desk_judged()}
                        testId="desk-judged"
                        pending={judged.isPending}
                        failed={againFor(judged)}
                        {...((desk.data?.reviewer?.judgedToday ?? 0) === 0
                          ? {}
                          : {
                              about: m.desk_judgedToday({
                                count: desk.data?.reviewer?.judgedToday ?? 0,
                              }),
                            })}
                        more={
                          judged.data?.items.length === 0
                            ? undefined
                            : {
                                label: m.bench_endRecord(),
                                go: () =>
                                  navigate('assessment/batch-reviews', {
                                    params,
                                    search: { view: 'done' },
                                  }),
                              }
                        }
                      >
                        <Judged
                          rows={judged.data?.items ?? []}
                          now={now}
                          onOpen={(instanceId) =>
                            navigate('assessment/review-instance', {
                              params: { batchId: batch.id, instanceId },
                            })
                          }
                        />
                      </DeskPart>
                    </div>
                  )}
                </div>
              </div>
              {!preparing && (
                <aside {...stylex.props(styles.side)}>
                  {plan.isPending ? (
                    <TimeSideOutline />
                  ) : (
                    <TimeSide stages={stages} stand={stand} comes={comesIn} />
                  )}
                  {note !== '' && (
                    <div {...stylex.props(styles.note, comesIn && entrance.rises(4, '70ms'))}>
                      <DeskNote text={note} drawn={drawn} />
                    </div>
                  )}
                </aside>
              )}
            </div>
          </div>
        </FolioBody>
      </FolioSheet>
    </Folio>
  )
}
