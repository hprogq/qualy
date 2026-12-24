import * as stylex from '@stylexjs/stylex'
import { EyeIcon } from 'lucide-react'
import { BatchBanner } from '@qualy/plugin-assessment/client/round'
import { useApiQuery, useLoadFailure } from '@qualy/web-runtime'
import { useQuery } from '@qualy/web-runtime/query'
import { AsyncSection, BannerBack, PageHeader } from '@qualy/ui/admin'
import { Button } from '@qualy/ui/button'
import { Skeleton } from '@qualy/ui/skeleton'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import * as commonMessages from '@qualy/web-i18n/messages'
import * as m from '#messages'
import { publicationApi, type PublicationDetail } from '../api.ts'
import { shownRead } from '../reads.ts'
import { Shown } from '../Shown.tsx'

// The publication as one of the people in it will have it before them, drawn
// by the very page they read it on.

const styles = stylex.create({
  column: { display: 'flex', minWidth: 0, flexDirection: 'column', gap: 16 },
  note: {
    display: 'flex',
    alignItems: 'center',
    gap: 8,
    margin: 0,
    borderRadius: tokens.radiusMd,
    backgroundColor: tokens.surfaceMuted,
    paddingInline: 14,
    paddingBlock: 9,
    fontSize: 13.5,
    color: tokens.surfaceMutedForeground,
  },
  icon: { width: 15, height: 15, flexShrink: 0 },
  words: { flexGrow: 1 },
})

/** in the address where a person would be named: whoever comes first */
export const ANYBODY = 'any'

export function Preview({
  publication,
  participantId,
  onBack,
  onAnother,
}: {
  publication: PublicationDetail
  /** whose, or `ANYBODY` */
  participantId: string
  onBack: () => void
  /** to the list, where somebody else can be chosen */
  onAnother: () => void
}) {
  const query = useApiQuery(publicationApi)
  const failures = useLoadFailure()
  const anybody = participantId === ANYBODY
  const first = useQuery({
    ...query.assessmentPublication.listPublicationAccounts.queryOptions({
      params: { publicationId: publication.id },
      query: { limit: '1', sort: 'name' },
    }),
    enabled: anybody,
    staleTime: Infinity,
  })
  const person = anybody ? first.data?.items[0]?.participantId : participantId
  const shown = useQuery({
    ...query.assessmentPublication.getMyPublication.queryOptions(
      shownRead(publication.id, person ?? ''),
    ),
    enabled: person !== undefined,
  })
  const name = shown.data?.mine?.displayName
  return (
    <div {...stylex.props(styles.column)}>
      <BatchBanner>
        <PageHeader
          variant="banner"
          title={m.act_preview()}
          description={<BannerBack label={m.preview_back()} onBack={onBack} />}
        />
      </BatchBanner>
      {name !== undefined && (
        <div data-testid="publication-preview" {...stylex.props(styles.note)}>
          <EyeIcon aria-hidden {...stylex.props(styles.icon)} />
          <span {...stylex.props(styles.words)}>{m.preview_as({ name })}</span>
          <Button variant="ghost" size="sm" onClick={onAnother}>
            {m.preview_another()}
          </Button>
        </div>
      )}
      <AsyncSection
        pending={shown.isPending}
        error={shown.isError ? failures.of(shown.error) : null}
        framed
        loadingLabel={commonMessages.state_loading()}
        retryLabel={commonMessages.action_retry()}
        onRetry={() => void shown.refetch()}
        retrying={shown.isFetching}
        skeleton={<Skeleton height={420} radius={10} />}
      >
        {shown.data !== undefined && person !== undefined && (
          <Shown shown={shown.data} as={person} />
        )}
      </AsyncSection>
    </div>
  )
}
