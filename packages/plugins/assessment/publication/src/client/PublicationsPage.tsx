'use client'
import { useEffect, useState } from 'react'
import * as stylex from '@stylexjs/stylex'
import { useQueryClient } from '@tanstack/react-query'
import { BatchScreen, useWalk } from '@qualy/plugin-assessment/client/round'
import {
  LoadFailure,
  useApi,
  useApiMutation,
  useApiQuery,
  useLoadFailure,
  usePageQueryState,
} from '@qualy/web-runtime'
import { useQuery } from '@qualy/web-runtime/query'
import * as commonMessages from '@qualy/web-i18n/messages'
import { Button } from '@qualy/ui/button'
import { Folio, FolioBody, FolioFoot, FolioSheet, FolioTabs } from '@qualy/ui/folio'
import { Skeleton } from '@qualy/ui/skeleton'
import { Tabs } from '@qualy/ui/tabs'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { toast } from '@qualy/ui/toast'
import { useIsMobile } from '@qualy/ui/use-mobile'
import {
  publicationApi,
  type PublicationDetail,
  type PublicationStage,
  type PublicationSummary,
} from './api.ts'
import { EndDialog, RemoveDialog } from './manage/AskDialogs.tsx'
import { ChecksTab } from './manage/ChecksTab.tsx'
import { ConfirmDialog } from './manage/ConfirmDialog.tsx'
import { EventsTab } from './manage/EventsTab.tsx'
import { ExportDialog } from './manage/ExportDialog.tsx'
import { MainKey, type ManageAsk, ManageHead } from './manage/ManageHead.tsx'
import { MakeDialog } from './manage/MakeDialog.tsx'
import { PersonDrawer } from './manage/PersonDrawer.tsx'
import { type ManageAt, useManagePlace } from './manage/place.ts'
import { type ManageTab, TABS } from './manage/tabs.ts'
import { ResultsTab } from './manage/ResultsTab.tsx'
import { type Editing, useSettings } from './manage/settings/edited.ts'
import type { Device } from './manage/settings/PreviewPane.tsx'
import { SettingsTab } from './manage/settings/SettingsTab.tsx'
import { type Somebody, useAnybody } from './manage/settings/use-anybody.ts'
import { useAccounts } from './manage/use-accounts.ts'
import { useChecks } from './manage/use-checks.ts'
import { blankRing, BOX } from './paper/rings.ts'
import { detailRead, listRead, managedOf, resultsRead, unitsRead } from './reads.ts'
import { sayFailure } from './refusals.ts'
import * as m from '#messages'

// The publications of a round, for whoever runs it. One of them is open, the
// others are behind its name; what may be done with it is at its head, and
// under that how it came out, what there is to look over, what people see of
// it, and what was done to it.

const styles = stylex.create({
  // the settings keep their own two halves where they are, and each scrolls
  held: { display: 'flex', minHeight: 0, flexDirection: 'column', overflow: 'hidden' },
  page: {
    display: 'flex',
    minHeight: '100%',
    flexDirection: 'column',
    fontSize: { default: 14, [breakpoints.phone]: 15 },
    lineHeight: { default: '22px', [breakpoints.phone]: '23px' },
  },
  pageHeld: { minHeight: 0, flexGrow: 1, flexBasis: 0 },
  tabs: {
    display: 'flex',
    flexShrink: 0,
    paddingInline: { default: 36, [breakpoints.phone]: 16 },
    borderBlockEndWidth: 1,
    borderBlockEndStyle: 'solid',
    borderBlockEndColor: tokens.border,
  },
  tab: { display: 'flex', minHeight: 0, flexGrow: 1, flexDirection: 'column' },
  bones: { display: 'flex', flexDirection: 'column', gap: 20, padding: 36 },
  foot: { display: 'flex', width: '100%', gap: 10 },
  footKey: { height: 46, flexGrow: 1, flexBasis: 0 },
  // ---- none yet ----
  none: {
    display: 'flex',
    flexGrow: 1,
    flexDirection: 'column',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingBlock: '72px 112px',
    paddingInline: 24,
    borderBlockStartWidth: 1,
    borderBlockStartStyle: 'solid',
    borderBlockStartColor: tokens.divider,
    textAlign: 'center',
  },
  ring: { width: 132, height: 132 },
  piece: { fill: `color-mix(in oklab, ${tokens.foreground} 10%, transparent)` },
  noneTitle: { margin: 0, marginBlockStart: 16, fontSize: 18, lineHeight: '26px', fontWeight: 600 },
  noneSays: { margin: 0, color: tokens.surfaceMutedForeground },
})

const FRESH = 30_000
/** as long as a timer may be set for */
const FAR = 2 ** 31 - 1

const TAB: Readonly<Record<ManageTab, () => string>> = {
  results: m.tab_results,
  checks: m.tab_checks,
  settings: m.tab_settings,
  events: m.tab_events,
}

export default function PublicationsPage() {
  return (
    <BatchScreen title={m.manage_title()} size="full" chrome="none" fill requires="manage">
      {(batch) => <Publications batchId={batch.id} />}
    </BatchScreen>
  )
}

function Publications({ batchId }: { batchId: string }) {
  const query = useApiQuery(publicationApi).assessmentPublication
  const failures = useLoadFailure()
  const at = useManagePlace()
  const compact = useIsMobile()
  const [chosen] = usePageQueryState('publication')
  const [ask, setAsk] = useState<ManageAsk | null>(null)
  const list = useQuery({
    ...query.listPublications.queryOptions(listRead(batchId)),
    staleTime: FRESH,
    // one opens or closes at a moment that is known: the page asks as it comes
    refetchInterval: ({ state }) => {
      const turns = (state.data?.items ?? [])
        .flatMap(({ opensAt, closesAt, state: now }) =>
          now === 'scheduled' ? [opensAt] : now === 'open' ? [closesAt] : [],
        )
        .flatMap((when) => (when === null ? [] : [Date.parse(when) - Date.now()]))
        .filter((left) => left > 0)
      return turns.length === 0 ? false : Math.min(FAR, ...turns.map((left) => left + 500))
    },
  })
  const all = list.data?.items ?? NONE
  const here = managedOf(all, chosen)
  const detail = useQuery({
    ...query.getPublication.queryOptions(detailRead(here?.id ?? '')),
    enabled: here !== undefined,
    staleTime: FRESH,
    placeholderData: (previous) => previous,
  })
  const publication = here === undefined ? undefined : detail.data?.publication
  // it opened or closed, or somebody else changed it, since it was read
  const { refetch } = detail
  const turned =
    publication !== undefined && publication.id === here?.id && publication.state !== here.state
  useEffect(() => {
    if (turned) void refetch()
  }, [turned, refetch])

  if (list.isError && list.data === undefined)
    return (
      <LoadFailure
        failure={failures.of(list.error)}
        onRetry={() => void list.refetch()}
        retrying={list.isFetching}
      />
    )
  if (detail.isError && publication === undefined)
    return (
      <LoadFailure
        failure={failures.of(detail.error, { missing: ['ASSESSMENT_PUBLICATION_NOT_FOUND'] })}
        onRetry={() => void detail.refetch()}
        retrying={detail.isFetching}
      />
    )
  const { stages = NO_STAGES, canMake = false } = list.data ?? {}
  const making = (ask === 'make' || ask === 'remake') && (
    // drawn anew each time it is opened, so it starts from what is so now
    <MakeDialog
      open
      batchId={batchId}
      all={all}
      again={ask === 'remake' ? publication : undefined}
      onClose={() => setAsk(null)}
      onMade={({ id }) => {
        setAsk(null)
        if (ask === 'make') at.turnTo(id)
      }}
    />
  )
  if (publication === undefined)
    return (
      <Folio>
        <FolioSheet alone label={m.manage_title()}>
          <FolioBody>
            <div {...stylex.props(styles.page)}>
              {list.isPending || here !== undefined ? (
                <div
                  data-testid="list-pending"
                  role="status"
                  aria-label={commonMessages.state_loading()}
                  {...stylex.props(styles.bones)}
                >
                  <Skeleton height={36} width={280} radius={6} />
                  <Skeleton height={60} radius={8} />
                  <Skeleton height={360} radius={10} />
                </div>
              ) : (
                <>
                  <ManageHead
                    publication={undefined}
                    all={all}
                    stages={stages}
                    canMake={canMake}
                    unsaved={false}
                    onChoose={at.turnTo}
                    onAsk={setAsk}
                    onWithdraw={() => undefined}
                    compact={compact}
                  />
                  <NoneYet canMake={canMake} />
                </>
              )}
            </div>
          </FolioBody>
          {compact && canMake && here === undefined && !list.isPending && (
            <FolioFoot>
              <MainKey state={undefined} canMake unsaved={false} onAsk={setAsk} wide />
            </FolioFoot>
          )}
        </FolioSheet>
        {making}
      </Folio>
    )
  return (
    <>
      <Managed
        publication={publication}
        all={all}
        stages={stages}
        follows={detail.data?.stages ?? NO_STAGES}
        canMake={canMake}
        at={at}
        ask={ask}
        onAsk={setAsk}
        compact={compact}
      />
      {making}
    </>
  )
}

const NONE: readonly PublicationSummary[] = []
const NO_STAGES: readonly PublicationStage[] = []

function Managed({
  publication,
  all,
  stages,
  follows,
  canMake,
  at,
  ask,
  onAsk,
  compact,
}: {
  publication: PublicationDetail
  all: readonly PublicationSummary[]
  stages: readonly PublicationStage[]
  /** the ones it could follow */
  follows: readonly PublicationStage[]
  canMake: boolean
  at: ManageAt
  ask: ManageAsk | null
  onAsk: (ask: ManageAsk | null) => void
  compact: boolean
}) {
  const api = useApi(publicationApi)
  const query = useApiQuery(publicationApi)
  const queryClient = useQueryClient()
  const editing = useSettings(publication)
  const draft = publication.state === 'draft'
  // what there is to look over is counted on the tab of a draft, and only there
  const checks = useChecks(publication, draft || at.tab === 'checks' || at.tab === 'settings')
  const [person, setPerson] = useState<Somebody | null>(null)
  const [device, setDevice] = useState<Device>('desk')
  const [whole, setWhole] = useState(false)
  const anybody = useAnybody(publication.id, '', at.tab === 'settings')
  const whom = person ?? anybody.data?.items[0] ?? null
  // somebody looked at in one publication may not be in the next
  useEffect(() => setPerson(null), [publication.id])
  const withdraw = useApiMutation({
    mutationFn: () =>
      api.assessmentPublication.withdrawPublication({ params: { publicationId: publication.id } }),
    onSuccess: () => toast.success(m.withdraw_done()),
    onError: (error) => toast.error(sayFailure(error)),
    onSettled: () => queryClient.invalidateQueries({ queryKey: query.assessmentPublication.key() }),
  })
  const settings = at.tab === 'settings'
  const held = settings && !compact
  return (
    <Folio>
      <FolioSheet alone label={m.manage_title()}>
        <FolioBody xstyle={held ? styles.held : null}>
          <div {...stylex.props(styles.page, held && styles.pageHeld)}>
            <ManageHead
              publication={publication}
              all={all}
              stages={stages}
              canMake={canMake}
              unsaved={editing.unsaved}
              onChoose={at.turnTo}
              onAsk={onAsk}
              onWithdraw={() => withdraw.mutate()}
              compact={compact}
            />
            <div {...stylex.props(styles.tabs)}>
              <Tabs value={at.tab} onValueChange={(tab) => at.go({ tab: tab as ManageTab })}>
                <FolioTabs
                  label={m.manage_title()}
                  chosen={at.tab}
                  tabs={TABS.map((tab) => ({
                    value: tab,
                    name: TAB[tab](),
                    ...(tab === 'checks' && draft ? { count: checks.warnings, due: true } : {}),
                  }))}
                />
              </Tabs>
            </div>
            <div {...stylex.props(styles.tab)}>
              {at.tab === 'results' && (
                <ResultsTab
                  publication={publication}
                  at={at}
                  onExport={() => onAsk('export')}
                  compact={compact}
                />
              )}
              {at.tab === 'checks' && (
                <ChecksTab
                  publication={publication}
                  checks={checks}
                  at={at}
                  onRules={() => at.go({ tab: 'settings', part: 'ranks' })}
                  compact={compact}
                />
              )}
              {settings && (
                <SettingsTab
                  publication={publication}
                  stages={follows}
                  editing={editing}
                  tied={checks.read.data?.ties.people ?? null}
                  at={at}
                  person={whom}
                  device={device}
                  onPerson={setPerson}
                  onDevice={setDevice}
                  onWhole={() => setWhole(true)}
                  compact={compact}
                />
              )}
              {at.tab === 'events' && <EventsTab publication={publication} stages={stages} />}
            </div>
          </div>
        </FolioBody>
        {compact && (
          <PhoneFoot
            settings={settings}
            editing={editing}
            state={publication.state}
            canMake={canMake}
            onAsk={onAsk}
            onPreview={() => setWhole(true)}
          />
        )}
      </FolioSheet>
      <OpenPerson
        publication={publication}
        stages={follows}
        at={at}
        editing={editing}
        whole={whole ? (whom?.participantId ?? null) : null}
        onWhole={() => setWhole(false)}
        compact={compact}
      />
      {ask === 'confirm' && (
        <ConfirmDialog
          open
          publication={publication}
          checks={checks}
          onLook={(check) => {
            onAsk(null)
            at.go({ tab: 'checks', check })
          }}
          onClose={() => onAsk(null)}
        />
      )}
      {ask === 'end' && <EndDialog open publication={publication} onClose={() => onAsk(null)} />}
      {ask === 'remove' && (
        <RemoveDialog
          open
          publication={publication}
          onClose={() => onAsk(null)}
          onGone={() => {
            onAsk(null)
            at.turnTo('')
          }}
        />
      )}
      {ask === 'export' && <Export publication={publication} at={at} onClose={() => onAsk(null)} />}
    </Folio>
  )
}

/** what a phone keeps at its foot: the next step, or the settings that are not saved */
function PhoneFoot({
  settings,
  editing,
  state,
  canMake,
  onAsk,
  onPreview,
}: {
  settings: boolean
  editing: Editing
  state: PublicationSummary['state']
  canMake: boolean
  onAsk: (ask: ManageAsk) => void
  onPreview: () => void
}) {
  if (settings)
    return (
      <FolioFoot acting={editing.unsaved}>
        <div {...stylex.props(styles.foot)}>
          <Button
            variant="outline"
            onClick={onPreview}
            className={stylex.props(styles.footKey).className}
          >
            {m.act_preview()}
          </Button>
          <Button
            data-testid="publication-save"
            disabled={!editing.unsaved || !editing.complete || editing.saving}
            onClick={editing.save}
            className={stylex.props(styles.footKey).className}
          >
            {m.set_save()}
          </Button>
        </div>
      </FolioFoot>
    )
  if (state !== 'draft' && !canMake) return null
  return (
    <FolioFoot>
      <MainKey state={state} canMake={canMake} unsaved={editing.unsaved} onAsk={onAsk} wide />
    </FolioFoot>
  )
}

/** somebody's page over this one: out of the list, or by itself from the settings */
function OpenPerson({
  publication,
  stages,
  at,
  editing,
  whole,
  onWhole,
  compact,
}: {
  publication: PublicationDetail
  stages: readonly PublicationStage[]
  at: ManageAt
  editing: Editing
  /** whose page is looked at as large as it will be; null while none is */
  whole: string | null
  onWhole: () => void
  compact: boolean
}) {
  const accounts = useAccounts(publication, at, at.tab === 'results')
  const { data } = accounts
  const { place } = useWalk({
    openId: at.person === '' ? null : at.person,
    walked:
      data === undefined
        ? null
        : {
            ids: data.items.map(({ participantId }) => participantId),
            paged: {
              page: data.page,
              size: data.pageSize,
              total: data.total,
              settled: !accounts.isPlaceholderData,
            },
          },
    onOpen: (person) => at.go({ person }),
    onTurn: (page) => at.go({ page }),
  })
  // whom it was about stays in it while it leaves
  const [last, setLast] = useState('')
  const now = whole ?? at.person
  if (now !== '' && now !== last) setLast(now)
  return (
    <PersonDrawer
      open={now !== ''}
      publication={publication}
      participantId={now === '' ? last : now}
      settings={whole === null ? null : editing.settings}
      stages={stages}
      place={whole === null ? place : null}
      whole={whole !== null}
      compact={compact}
      onClose={() => (whole === null ? at.go({ person: '' }) : onWhole())}
    />
  )
}

/** the workbook starts from what of the results was being read */
function Export({
  publication,
  at,
  onClose,
}: {
  publication: PublicationDetail
  at: ManageAt
  onClose: () => void
}) {
  const query = useApiQuery(publicationApi).assessmentPublication
  const units = useQuery({
    ...query.listPublicationUnits.queryOptions(unitsRead(publication.id)),
    staleTime: FRESH,
  })
  const results = useQuery({
    ...query.getPublicationResults.queryOptions(resultsRead(publication.id, at.unit)),
    staleTime: FRESH,
  })
  if (units.data === undefined || results.data === undefined) return null
  const { unit, people, seen } = results.data
  return (
    <ExportDialog
      open
      publication={publication}
      units={units.data.units}
      unit={unit === null ? null : { ...unit, people, seen }}
      unseen={at.only === 'unseen'}
      onClose={onClose}
    />
  )
}

/** nothing published yet, and what comes of making one */
function NoneYet({ canMake }: { canMake: boolean }) {
  return (
    <div data-testid="publications-none" {...stylex.props(styles.none)}>
      <svg aria-hidden viewBox={`0 0 ${String(BOX)} ${String(BOX)}`} {...stylex.props(styles.ring)}>
        {blankRing().map((path) => (
          <path key={path} d={path} {...stylex.props(styles.piece)} />
        ))}
      </svg>
      <h2 {...stylex.props(styles.noneTitle)}>{m.list_none()}</h2>
      <p {...stylex.props(styles.noneSays)}>{canMake ? m.list_noneHint() : m.list_noneClosed()}</p>
    </div>
  )
}
