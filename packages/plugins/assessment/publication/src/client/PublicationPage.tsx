'use client'
import { useEffect } from 'react'
import { MegaphoneIcon } from 'lucide-react'
import { useQueryClient } from '@tanstack/react-query'
import { BatchScreen } from '@qualy/plugin-assessment/client/round'
import { useWhen } from '@qualy/web-runtime/when'
import {
  LoadFailure,
  ScreenFill,
  useApiMutation,
  useApiQuery,
  useApi,
  useDocumentNow,
  useLoadFailure,
  usePageQueryState,
} from '@qualy/web-runtime'
import { useQuery } from '@qualy/web-runtime/query'
import { AsyncSection } from '@qualy/ui/admin'
import { Nothing } from '@qualy/ui/nothing'
import { AtWidth } from '@qualy/ui/at-width'
import { Folio, FolioBody, FolioSheet } from '@qualy/ui/folio'
import * as commonMessages from '@qualy/web-i18n/messages'
import { type OwnPublication, type OwnPublications, publicationApi, type Seen } from './api.ts'
import { Paper } from './paper/Paper.tsx'
import { PublicationChoice } from './paper/PaperHead.tsx'
import { PaperParts } from './paper/PaperOutline.tsx'
import { useAddressedPlace } from './paper/place.ts'
import { useSeen } from './paper/source.ts'
import { mineRead, openingOf, seenRead } from './reads.ts'
import * as m from '#messages'

// What was published of the round, for the people in it. It opens on the
// publication that is on show; the ones before it are behind its name, since
// everybody keeps their own result in every one of them.

/** how long an answer stands before the page asks again on its own */
const FRESH = 60_000
/** as long as a timer may be set for */
const FAR = 2 ** 31 - 1
const OWN = { kind: 'own' } as const

export default function PublicationPage() {
  return (
    <>
      <ScreenFill from="tablet" />
      <BatchScreen title={m.page_title()} chrome="none" requires="personal">
        {(batch) => <Publications batchId={batch.id} />}
      </BatchScreen>
    </>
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
            skeleton={<PaperParts />}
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
  const opens = coming?.opensAt ?? null
  return (
    <Nothing
      data-testid="publication-none"
      fills
      headingLevel={2}
      state={opens === null ? 'none' : 'shut'}
      icon={MegaphoneIcon}
      title={m.shown_none()}
      says={
        opens === null
          ? m.shown_noneHint()
          : m.shown_coming({ name: coming?.name ?? '', at: moment(Date.parse(opens)) })
      }
    />
  )
}
