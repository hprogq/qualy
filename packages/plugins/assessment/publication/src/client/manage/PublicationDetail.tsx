import { useState } from 'react'
import * as stylex from '@stylexjs/stylex'
import { useQueryClient } from '@tanstack/react-query'
import { EllipsisIcon } from 'lucide-react'
import { BatchBanner } from '@qualy/plugin-assessment/client/round'
import {
  isRecordId,
  LoadFailure,
  useApi,
  useApiMutation,
  useApiQuery,
  useLoadFailure,
  usePageQueryState,
  usePageQueryUpdate,
} from '@qualy/web-runtime'
import { useQuery } from '@qualy/web-runtime/query'
import { AsyncSection, BannerBack, ConfirmDialog, PageHeader } from '@qualy/ui/admin'
import { Button } from '@qualy/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@qualy/ui/dropdown-menu'
import { Skeleton } from '@qualy/ui/skeleton'
import { Tabs, TabsList, TabsTrigger } from '@qualy/ui/tabs'
import { toast } from '@qualy/ui/toast'
import * as commonMessages from '@qualy/web-i18n/messages'
import * as m from '#messages'
import { publicationApi, type PublicationDetail as Publication } from '../api.ts'
import { detailRead } from '../reads.ts'
import { sayFailure } from '../refusals.ts'
import { checksOut, checkWords } from '../words.ts'
import { StateMark } from '../StateMark.tsx'
import { ConfirmPublishing, EndDialog } from './ConfirmPublishing.tsx'
import { Differences } from './Differences.tsx'
import { Events } from './Events.tsx'
import { MakeDialog } from './MakeDialog.tsx'
import { Overview } from './Overview.tsx'
import { People } from './People.tsx'
import { ANYBODY, Preview } from './Preview.tsx'
import { Settings } from './Settings.tsx'

// One publication, worked on: what it holds, whom it is about, what was
// decided and by whom, and the acts its state allows.

const styles = stylex.create({
  column: { display: 'flex', minWidth: 0, flexDirection: 'column', gap: 20 },
  title: { display: 'inline-flex', minWidth: 0, flexWrap: 'wrap', alignItems: 'center', gap: 10 },
  actions: { display: 'flex', alignItems: 'center', gap: 8 },
  icon: { width: 15, height: 15 },
})

const TABS = ['overview', 'people', 'differences', 'settings', 'events'] as const
type Tab = (typeof TABS)[number]

type Asking = 'confirm' | 'end' | 'remake' | 'remove' | null

export function PublicationDetail({
  batchId,
  publicationId,
  from,
  stages,
  onBack,
}: {
  batchId: string
  publicationId: string
  /** the earliest moment the round can be shown as of, and its stages, for making it again */
  from: string | null
  stages: Parameters<typeof MakeDialog>[0]['stages']
  onBack: () => void
}) {
  const api = useApi(publicationApi)
  const query = useApiQuery(publicationApi)
  const queryClient = useQueryClient()
  const failures = useLoadFailure()
  const [tab] = usePageQueryState('tab', '', { history: 'push' })
  const [preview] = usePageQueryState('preview', '', { history: 'push' })
  const address = usePageQueryUpdate()
  const [asking, setAsking] = useState<Asking>(null)
  const named = isRecordId(publicationId)
  const detail = useQuery({
    ...query.assessmentPublication.getPublication.queryOptions(detailRead(publicationId)),
    enabled: named,
  })
  const settle = () =>
    queryClient.invalidateQueries({ queryKey: query.assessmentPublication.key() })
  const params = { publicationId }

  const check = useApiMutation({
    mutationFn: () => api.assessmentPublication.checkPublication({ params }),
    onSuccess: (found) => {
      if (checksOut(found)) toast.success(checkWords(found))
      else toast.error(checkWords(found))
    },
    onError: (error) => toast.error(sayFailure(error)),
    onSettled: settle,
  })
  const withdraw = useApiMutation({
    mutationFn: () => api.assessmentPublication.withdrawPublication({ params }),
    onSuccess: () => toast.success(m.withdraw_done()),
    onError: (error) => toast.error(sayFailure(error)),
    onSettled: settle,
  })
  const remove = useApiMutation({
    mutationFn: () => api.assessmentPublication.deletePublication({ params }),
    onSuccess: () => {
      toast.success(m.remove_done())
      setAsking(null)
      onBack()
    },
    onError: (error) => toast.error(sayFailure(error)),
    onSettled: settle,
  })

  const back = <BannerBack label={m.detail_back()} onBack={onBack} />
  const failure = named
    ? failures.subject(detail, {
        missing: ['ASSESSMENT_PUBLICATION_NOT_FOUND'],
        copy: { missing: { title: m.detail_missing() } },
      })
    : failures.missing({ copy: { missing: { title: m.detail_missing() } } })
  if (failure !== null) {
    return (
      <>
        <BatchBanner>
          <PageHeader variant="banner" title={m.manage_title()} description={back} />
        </BatchBanner>
        <LoadFailure
          size="section"
          failure={failure}
          onRetry={() => void detail.refetch()}
          retrying={detail.isFetching}
        />
      </>
    )
  }
  const publication = detail.data?.publication
  if (preview !== '' && publication !== undefined) {
    return (
      <Preview
        publication={publication}
        participantId={preview}
        onBack={() => address({ preview: '' }, { history: 'push' })}
        onAnother={() => address({ preview: '', person: '', tab: 'people' }, { history: 'push' })}
      />
    )
  }
  const view: Tab = TABS.find((one) => one === tab) ?? 'overview'
  const show = (next: Tab) =>
    address({ tab: next === 'overview' ? '' : next, person: '' }, { history: 'replace' })
  return (
    <div {...stylex.props(styles.column)}>
      <BatchBanner>
        <PageHeader
          variant="banner"
          title={
            <span {...stylex.props(styles.title)}>
              {publication?.name ?? m.manage_title()}
              {publication !== undefined && <StateMark state={publication.state} />}
            </span>
          }
          description={back}
          actions={
            publication !== undefined && (
              <Acts
                publication={publication}
                busy={check.isPending || withdraw.isPending}
                onCheck={() => check.mutate()}
                onWithdraw={() => withdraw.mutate()}
                onAsk={setAsking}
                onPreview={() => address({ preview: ANYBODY }, { history: 'push' })}
              />
            )
          }
        />
      </BatchBanner>
      <Tabs value={view} onValueChange={(next) => show(next as Tab)}>
        <TabsList>
          <TabsTrigger value="overview">{m.tab_overview()}</TabsTrigger>
          <TabsTrigger value="people">{m.tab_people()}</TabsTrigger>
          <TabsTrigger value="differences">{m.tab_differences()}</TabsTrigger>
          <TabsTrigger value="settings">{m.tab_settings()}</TabsTrigger>
          <TabsTrigger value="events">{m.tab_events()}</TabsTrigger>
        </TabsList>
      </Tabs>
      <AsyncSection
        pending={detail.isPending}
        loadingLabel={commonMessages.state_loading()}
        retryLabel={commonMessages.action_retry()}
        onRetry={() => void detail.refetch()}
        skeleton={<Skeleton height={320} radius={10} />}
      >
        {publication !== undefined &&
          (view === 'people' ? (
            <People
              batchId={batchId}
              publication={publication}
              onPreview={(person) => address({ preview: person }, { history: 'push' })}
            />
          ) : view === 'differences' ? (
            <Differences batchId={batchId} publication={publication} />
          ) : view === 'settings' ? (
            <Settings publication={publication} stages={detail.data?.stages ?? []} />
          ) : view === 'events' ? (
            <Events publication={publication} stages={detail.data?.stages ?? []} />
          ) : (
            <Overview
              publication={publication}
              onDifferences={() => show('differences')}
              onSettings={() => show('settings')}
            />
          ))}
      </AsyncSection>
      {publication !== undefined && (
        <>
          <ConfirmPublishing
            open={asking === 'confirm'}
            publication={publication}
            onClose={() => setAsking(null)}
          />
          <EndDialog
            open={asking === 'end'}
            publication={publication}
            onClose={() => setAsking(null)}
          />
          <MakeDialog
            key={publication.contentHash}
            open={asking === 'remake'}
            batchId={batchId}
            again={publication}
            count={0}
            from={from}
            stages={stages}
            onClose={() => setAsking(null)}
            onMade={() => setAsking(null)}
          />
          <ConfirmDialog
            open={asking === 'remove'}
            title={m.remove_title({ name: publication.name })}
            description={m.remove_hint()}
            confirmLabel={m.act_remove()}
            cancelLabel={commonMessages.action_cancel()}
            tone="destructive"
            pending={remove.isPending}
            onConfirm={() => remove.mutate()}
            onCancel={() => setAsking(null)}
          />
        </>
      )}
    </div>
  )
}

/** what its state allows: the one act it is waiting for, and the rest behind a key */
function Acts({
  publication: { state },
  busy,
  onCheck,
  onWithdraw,
  onAsk,
  onPreview,
}: {
  publication: Publication
  busy: boolean
  onCheck: () => void
  onWithdraw: () => void
  onAsk: (what: Asking) => void
  onPreview: () => void
}) {
  const draft = state === 'draft'
  return (
    <div {...stylex.props(styles.actions)}>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button
            variant="outline"
            size="icon-sm"
            aria-label={commonMessages.action_more()}
            data-testid="publication-more"
            disabled={busy}
          >
            <EllipsisIcon aria-hidden {...stylex.props(styles.icon)} />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          <DropdownMenuItem onSelect={onPreview}>{m.act_preview()}</DropdownMenuItem>
          <DropdownMenuItem onSelect={onCheck}>{m.act_check()}</DropdownMenuItem>
          {draft && (
            <DropdownMenuItem onSelect={() => onAsk('remake')}>{m.act_remake()}</DropdownMenuItem>
          )}
          {state === 'scheduled' && (
            <DropdownMenuItem onSelect={onWithdraw}>{m.act_withdraw()}</DropdownMenuItem>
          )}
          {(draft || state === 'open') && <DropdownMenuSeparator />}
          {draft && (
            <DropdownMenuItem variant="destructive" onSelect={() => onAsk('remove')}>
              {m.act_remove()}
            </DropdownMenuItem>
          )}
          {state === 'open' && (
            <DropdownMenuItem variant="destructive" onSelect={() => onAsk('end')}>
              {m.act_end()}
            </DropdownMenuItem>
          )}
        </DropdownMenuContent>
      </DropdownMenu>
      {draft && (
        <Button size="sm" data-testid="publication-ask-confirm" onClick={() => onAsk('confirm')}>
          {m.act_confirm()}
        </Button>
      )}
    </div>
  )
}
