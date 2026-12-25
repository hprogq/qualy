import * as stylex from '@stylexjs/stylex'
import { useDocumentNow, useLoadFailure } from '@qualy/web-runtime'
import * as commonMessages from '@qualy/web-i18n/messages'
import { AsyncSection } from '@qualy/ui/admin'
import { Skeleton } from '@qualy/ui/skeleton'
import type { PublicationDetail, PublicationStage, PublicationTiming, Seen } from '../api.ts'
import { Paper } from '../paper/Paper.tsx'
import { useOwnPlace } from '../paper/place.ts'
import { useSeen } from '../paper/source.ts'
import type { Settings } from './settings/edited.ts'

// A publication as somebody in it has it before them, for whoever publishes:
// the very page, from the very code, with what is still being decided in
// place of what is saved.

const styles = stylex.create({
  bones: { display: 'flex', flexDirection: 'column', gap: 24, paddingBlock: 28, paddingInline: 36 },
})

/** when it is on show as it is decided now, whether or not that is saved */
const windowOf = (
  timing: PublicationTiming,
  stages: readonly PublicationStage[],
  now: number,
): Pick<Seen, 'opensAt' | 'closesAt'> => {
  if (timing.kind === 'times')
    return { opensAt: timing.opensAt ?? new Date(now).toISOString(), closesAt: timing.closesAt }
  const stage = stages.find(({ id }) => id === timing.stageId)
  return {
    opensAt: stage?.startsAt ?? new Date(now).toISOString(),
    closesAt: stage?.endsAt ?? null,
  }
}

export function AsSomebody({
  publication,
  participantId,
  settings,
  stages,
  compact = false,
}: {
  publication: PublicationDetail
  participantId: string
  /** what is being decided; null for what is saved */
  settings: Settings | null
  stages: readonly PublicationStage[]
  compact?: boolean
}) {
  const failures = useLoadFailure()
  const now = useDocumentNow()
  const at = useOwnPlace()
  const reader = {
    kind: 'as',
    participantId,
    audience: settings?.audience ?? null,
  } as const
  const shown = useSeen(publication.id, reader)
  const { data } = shown
  const seen: Seen | undefined =
    data === undefined
      ? undefined
      : {
          ...data,
          // one that has not opened yet is shown as it will be once it has
          state: data.state === 'ended' ? 'ended' : 'open',
          ...(settings === null
            ? data.opensAt === null
              ? windowOf(publication.timing, stages, now)
              : {}
            : {
                name: settings.name.trim() === '' ? data.name : settings.name.trim(),
                notes: settings.notes,
                ...(data.state === 'ended' ? {} : windowOf(settings.timing, stages, now)),
              }),
        }
  return (
    <AsyncSection
      pending={shown.isPending}
      error={shown.isError && data === undefined ? failures.of(shown.error) : null}
      retrying={shown.isFetching}
      loadingLabel={commonMessages.state_loading()}
      retryLabel={commonMessages.action_retry()}
      onRetry={() => void shown.refetch()}
      skeleton={
        <div {...stylex.props(styles.bones)}>
          <Skeleton height={30} width={220} radius={6} />
          <Skeleton height={228} radius={10} />
          <Skeleton height={280} radius={10} />
        </div>
      }
    >
      {seen !== undefined && <Paper seen={seen} reader={reader} at={at} compact={compact} />}
    </AsyncSection>
  )
}
