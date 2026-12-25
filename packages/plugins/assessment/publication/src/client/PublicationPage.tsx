'use client'
import { useEffect } from 'react'
import * as stylex from '@stylexjs/stylex'
import { useQueryClient } from '@tanstack/react-query'
import { BatchScreen, useWhen } from '@qualy/plugin-assessment/client/round'
import {
  LoadFailure,
  useApiMutation,
  useApiQuery,
  useApi,
  useDocumentNow,
  useLoadFailure,
  usePageQueryState,
} from '@qualy/web-runtime'
import { useQuery } from '@qualy/web-runtime/query'
import { AsyncSection } from '@qualy/ui/admin'
import { AtWidth } from '@qualy/ui/at-width'
import { Folio, FolioBody, FolioSheet } from '@qualy/ui/folio'
import { Skeleton } from '@qualy/ui/skeleton'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import * as commonMessages from '@qualy/web-i18n/messages'
import { type OwnPublication, type OwnPublications, publicationApi, type Seen } from './api.ts'
import { Paper } from './paper/Paper.tsx'
import { PublicationChoice } from './paper/PaperHead.tsx'
import { useAddressedPlace } from './paper/place.ts'
import { blankRing, BOX } from './paper/rings.ts'
import { useSeen } from './paper/source.ts'
import { mineRead, openingOf, seenRead } from './reads.ts'
import * as m from '#messages'

// What was published of the round, for the people in it. It opens on the
// publication that is on show; the ones before it are behind its name, since
// everybody keeps their own result in every one of them.

const styles = stylex.create({
  none: {
    display: 'flex',
    flexGrow: 1,
    flexDirection: 'column',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 12,
    paddingBlock: '48px 96px',
    paddingInline: 24,
    textAlign: 'center',
  },
  ring: { width: 132, height: 132 },
  piece: { fill: `color-mix(in oklab, ${tokens.foreground} 10%, transparent)` },
  noneTitle: { margin: 0, marginBlockStart: 10, fontSize: 18, lineHeight: '26px', fontWeight: 600 },
  noneSays: { margin: 0, color: tokens.surfaceMutedForeground },
  bones: { display: 'flex', flexDirection: 'column', gap: 24, paddingBlock: 28, paddingInline: 36 },
})

/** how long an answer stands before the page asks again on its own */
const FRESH = 60_000
/** as long as a timer may be set for */
const FAR = 2 ** 31 - 1
const OWN = { kind: 'own' } as const

export default function PublicationPage() {
  return (
    <BatchScreen title={m.page_title()} size="full" chrome="none" requires="personal">
      {(batch) => <Publications batchId={batch.id} />}
    </BatchScreen>
  )
}

/** the first time somebody has their result before them is told once, by the page that shows it */
function useFirstSight(batchId: string, seen: Seen | undefined) {
  const api = useApi(publicationApi)
  const queryClient = useQueryClient()
  const query = useApiQuery(publicationApi).assessmentPublication
  const { mutate } = useApiMutation({
    mutationFn: (publicationId: string) =>
      api.assessmentPublication.seePublication({ params: { publicationId } }),
    onSuccess: ({ seenAt }, publicationId) => {
      queryClient.setQueryData(
        query.getMyPublication.queryOptions(seenRead(publicationId)).queryKey,
        (was: Seen | undefined) => (was === undefined ? was : { ...was, seenAt }),
      )
      queryClient.setQueryData(
        query.listMyPublications.queryOptions(mineRead(batchId)).queryKey,
        (was: OwnPublications | undefined) =>
          was === undefined
            ? was
            : {
                ...was,
                publications: was.publications.map((one) =>
                  one.id === publicationId ? { ...one, seenAt } : one,
                ),
              },
      )
    },
    // what was not noted this time is the next time the page is opened
    onError: () => undefined,
  })
  const unseen =
    seen !== undefined && seen.mine !== null && seen.seenAt === null ? seen.id : undefined
  useEffect(() => {
    if (unseen === undefined) return
    // a page in a window behind another is before nobody
    const tell = () => {
      if (document.visibilityState !== 'visible') return
      document.removeEventListener('visibilitychange', tell)
      mutate(unseen)
    }
    document.addEventListener('visibilitychange', tell)
    tell()
    return () => document.removeEventListener('visibilitychange', tell)
  }, [unseen, mutate])
}

function Publications({ batchId }: { batchId: string }) {
  const query = useApiQuery(publicationApi).assessmentPublication
  const failures = useLoadFailure()
  const now = useDocumentNow()
  const [chosen] = usePageQueryState('publication')
  const at = useAddressedPlace()
  const list = useQuery({
    ...query.listMyPublications.queryOptions(mineRead(batchId)),
    staleTime: FRESH,
    // one opens or closes at a moment that is known: the page asks as it comes
    refetchInterval: ({ state }) => {
      const turns = (state.data?.publications ?? [])
        .flatMap(({ opensAt, closesAt }) => [opensAt, closesAt])
        .flatMap((when) => (when === null ? [] : [Date.parse(when) - Date.now()]))
        .filter((left) => left > 0)
      return Math.min(FRESH, FAR, ...turns.map((left) => left + 500))
    },
  })
  const publications = list.data?.publications ?? []
  const opening = openingOf(publications, chosen)
  const shown = useSeen(opening?.id, OWN)
  const { data } = shown
  useFirstSight(batchId, data)
  // it closed, or another took its place, since the page read it
  const { refetch } = shown
  const turned = data !== undefined && data.id === opening?.id && data.state !== opening.state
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
  if (list.data !== undefined && opening === undefined)
    return (
      <NoneYet
        coming={publications.find(
          ({ state, opensAt }) =>
            state === 'scheduled' && opensAt !== null && Date.parse(opensAt) > now,
        )}
      />
    )
  const choice = data !== undefined && (
    <PublicationChoice
      name={data.name}
      all={publications}
      chosen={data.id}
      onChoose={(publication) => at.turnTo(publication)}
    />
  )
  return (
    <Folio>
      <FolioSheet alone label={m.page_title()}>
        <FolioBody>
          <AsyncSection
            pending={list.isPending || shown.isPending}
            error={
              shown.isError && data === undefined
                ? failures.of(shown.error, { missing: ['ASSESSMENT_PUBLICATION_NOT_FOUND'] })
                : null
            }
            loadingLabel={commonMessages.state_loading()}
            retryLabel={commonMessages.action_retry()}
            onRetry={() => void shown.refetch()}
            retrying={shown.isFetching}
            skeleton={
              <div {...stylex.props(styles.bones)}>
                <Skeleton height={30} width={240} radius={6} />
                <Skeleton height={228} radius={10} />
                <Skeleton height={320} radius={10} />
              </div>
            }
          >
            {data !== undefined && (
              <>
                <AtWidth below={768}>
                  <Paper seen={data} reader={OWN} at={at} choice={choice} compact />
                </AtWidth>
                <AtWidth from={768}>
                  <Paper seen={data} reader={OWN} at={at} choice={choice} />
                </AtWidth>
              </>
            )}
          </AsyncSection>
        </FolioBody>
      </FolioSheet>
    </Folio>
  )
}

/** nothing to read yet, and when there will be */
function NoneYet({ coming }: { coming: OwnPublication | undefined }) {
  const { moment } = useWhen()
  return (
    <div data-testid="publication-none" {...stylex.props(styles.none)}>
      <svg aria-hidden viewBox={`0 0 ${String(BOX)} ${String(BOX)}`} {...stylex.props(styles.ring)}>
        {blankRing().map((path) => (
          <path key={path} d={path} {...stylex.props(styles.piece)} />
        ))}
      </svg>
      <h1 {...stylex.props(styles.noneTitle)}>{m.shown_none()}</h1>
      <p {...stylex.props(styles.noneSays)}>
        {coming?.opensAt == null
          ? m.shown_noneHint()
          : m.shown_coming({ name: coming.name, at: moment(Date.parse(coming.opensAt)) })}
      </p>
    </div>
  )
}
