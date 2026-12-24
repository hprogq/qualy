'use client'
import * as stylex from '@stylexjs/stylex'
import { MegaphoneIcon } from 'lucide-react'
import { BatchScreen, useWhen } from '@qualy/plugin-assessment/client/round'
import {
  LoadFailure,
  useApiQuery,
  useDocumentNow,
  useLoadFailure,
  usePageQueryState,
} from '@qualy/web-runtime'
import { useQuery } from '@qualy/web-runtime/query'
import { AsyncSection } from '@qualy/ui/admin'
import { Blank } from '@qualy/ui/screen'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@qualy/ui/select'
import { Skeleton } from '@qualy/ui/skeleton'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import * as commonMessages from '@qualy/web-i18n/messages'
import * as m from '#messages'
import { publicationApi } from './api.ts'
import { mineRead, openingOf, shownRead } from './reads.ts'
import { Shown } from './Shown.tsx'
import { useOpenWords } from './words.ts'

// What was published of the round, for the people in it. It opens on the
// publication that is on show; the ones before it are a choice away, since
// everybody keeps their own result in every one of them.

const phone = '@media (max-width: 767.98px)'

const styles = stylex.create({
  page: {
    boxSizing: 'border-box',
    width: '100%',
    // as wide as the account it holds
    maxWidth: 1172,
    marginInline: 'auto',
    paddingInline: { default: 48, '@media (max-width: 1199.98px)': 24, [phone]: 16 },
    paddingTop: { default: 26, [phone]: 18 },
    paddingBottom: 64,
    display: 'flex',
    flexDirection: 'column',
    gap: 16,
  },
  title: { margin: 0, fontSize: 20, lineHeight: 1.4, fontWeight: 600 },
  coming: {
    margin: 0,
    borderRadius: tokens.radiusMd,
    backgroundColor: tokens.surfaceMuted,
    paddingInline: 14,
    paddingBlock: 9,
    fontSize: 13.5,
    color: tokens.surfaceMutedForeground,
  },
  choice: { width: { default: 220, [phone]: 180 } },
  bones: { display: 'flex', flexDirection: 'column', gap: 16 },
})

/** how long an answer stands before the page asks again on its own */
const FRESH = 60_000
/** as long as a timer may be set for */
const FAR = 2 ** 31 - 1

export default function PublicationPage() {
  return (
    <BatchScreen title={m.page_title()} size="full" chrome="none" requires="personal">
      {(batch) => <Publications batchId={batch.id} />}
    </BatchScreen>
  )
}

function Publications({ batchId }: { batchId: string }) {
  const query = useApiQuery(publicationApi)
  const failures = useLoadFailure()
  const { moment } = useWhen()
  const when = useOpenWords()
  const now = useDocumentNow()
  const [chosen, choose] = usePageQueryState('publication', '', { history: 'push' })
  const list = useQuery({
    ...query.assessmentPublication.listMyPublications.queryOptions(mineRead(batchId)),
    staleTime: FRESH,
    // one opens or closes at a moment that is known: the page asks as it comes
    refetchInterval: ({ state }) => {
      const turns = (state.data?.publications ?? [])
        .flatMap(({ opensAt, closesAt }) => [opensAt, closesAt])
        .flatMap((at) => (at === null ? [] : [Date.parse(at) - Date.now()]))
        .filter((left) => left > 0)
      return Math.min(FRESH, FAR, ...turns.map((left) => left + 500))
    },
  })
  const publications = list.data?.publications ?? []
  const opening = openingOf(publications, chosen)
  const coming = publications.find(({ state }) => state === 'scheduled')
  const shown = useQuery({
    ...query.assessmentPublication.getMyPublication.queryOptions(
      shownRead(opening?.id ?? '', null),
    ),
    enabled: opening !== undefined,
    staleTime: FRESH,
    // the publication a reader is looking at stays while another is fetched
    placeholderData: (previous) => previous,
  })
  // it closed, or another took its place, since the page read it
  const state = opening?.state
  const stale =
    shown.data !== undefined && shown.data.id === opening?.id && state !== shown.data.state
  const readable = publications.filter(({ state: one }) => one !== 'scheduled')

  if (list.isError && list.data === undefined) {
    return (
      <LoadFailure
        failure={failures.of(list.error)}
        onRetry={() => void list.refetch()}
        retrying={list.isFetching}
      />
    )
  }
  return (
    <div {...stylex.props(styles.page)}>
      {coming !== undefined && coming.opensAt !== null && Date.parse(coming.opensAt) > now && (
        <p data-testid="publication-coming" {...stylex.props(styles.coming)}>
          {m.shown_coming({ name: coming.name, at: moment(Date.parse(coming.opensAt)) })}
        </p>
      )}
      {list.data !== undefined && opening === undefined ? (
        <>
          <h1 {...stylex.props(styles.title)}>{m.page_title()}</h1>
          <Blank icon={<MegaphoneIcon />} title={m.shown_none()} description={m.shown_noneHint()} />
        </>
      ) : (
        <AsyncSection
          pending={list.isPending || shown.isPending}
          error={shown.isError && shown.data === undefined ? failures.of(shown.error) : null}
          framed
          loadingLabel={commonMessages.state_loading()}
          retryLabel={commonMessages.action_retry()}
          onRetry={() => void shown.refetch()}
          retrying={shown.isFetching}
          skeleton={
            <div {...stylex.props(styles.bones)}>
              <Skeleton height={28} width={220} radius={6} />
              <Skeleton height={44} width={420} radius={6} />
              <Skeleton height={420} radius={10} />
            </div>
          }
        >
          {shown.data !== undefined && (
            <Shown
              key={shown.data.id}
              shown={stale && state !== undefined ? { ...shown.data, state } : shown.data}
              as={null}
              aside={
                readable.length > 1 && (
                  <Select value={opening?.id ?? ''} onValueChange={choose}>
                    <SelectTrigger
                      aria-label={m.shown_choose()}
                      data-testid="publication-choice"
                      xstyle={styles.choice}
                    >
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {readable.map(({ id, name, opensAt, closesAt }) => (
                        <SelectItem key={id} value={id} description={when(opensAt, closesAt)}>
                          {name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                )
              }
            />
          )}
        </AsyncSection>
      )}
    </div>
  )
}
