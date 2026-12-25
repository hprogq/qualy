import * as stylex from '@stylexjs/stylex'
import { useList, useLocale } from '@qualy/web-i18n'
import * as commonMessages from '@qualy/web-i18n/messages'
import { useApiQuery, useLoadFailure } from '@qualy/web-runtime'
import { useQuery } from '@qualy/web-runtime/query'
import { AsyncSection } from '@qualy/ui/admin'
import { Skeleton } from '@qualy/ui/skeleton'
import { EntryFiles } from '../../../attachment/contexts.ts'
import { assessmentApi } from '../../api.ts'
import { useWhen } from '../../batch/when.ts'
import { AttachmentScope } from '../../entry/AttachmentScope.tsx'
import type { RoundState } from '../../entry/refusals.ts'
import { ClaimName } from '../ClaimName.tsx'
import { ClaimRing } from '../ClaimRing.tsx'
import { byOffice, type Claim } from '../model.ts'
import { ClaimNotice } from '../sheet/ClaimNotice.tsx'
import { ClaimSheet, type SheetPlace } from '../sheet/ClaimSheet.tsx'
import { factsOf, stateWordOf } from '../sheet/facts.ts'
import { FieldList } from '../sheet/FieldList.tsx'
import { fieldTableOf } from '../sheet/fields.ts'
import { TrailList } from '../sheet/TrailList.tsx'
import { type OwnAct, ownActsOf } from './acts.ts'
import { OwnActs } from './OwnActs.tsx'
import type { OwnClaims } from './use-own-claims.ts'
import { useNow } from '../../batch/use-now.ts'
import { windowOf } from './window.ts'
import * as m from '#messages'

const styles = stylex.create({
  bones: { display: 'flex', flexDirection: 'column', gap: 18, paddingBlockStart: 14 },
})

const Bones = ({ lines }: { lines: readonly number[] }) => (
  <div {...stylex.props(styles.bones)}>
    {lines.map((wide, index) => (
      <Skeleton key={index} height={16} width={`${String(wide)}%`} />
    ))}
  </div>
)

/** one of the owner's claims in full, in the drawer every page opens it in */
export function OwnClaimSheet({
  open,
  own,
  claim,
  round,
  busy,
  place,
  onClose,
  onAnswer,
  onAct,
}: {
  open: boolean
  own: OwnClaims
  claim: Claim
  round: RoundState
  busy: boolean
  place: SheetPlace | null
  onClose: () => void
  onAnswer: () => void
  onAct: (act: OwnAct) => void
}) {
  const query = useApiQuery(assessmentApi)
  const failures = useLoadFailure()
  const locale = useLocale()
  const listed = useList()
  const when = useWhen()
  const now = useNow()
  const { entry, item } = claim
  const read = useQuery({
    ...query.assessment.getEntryHistory.queryOptions({ params: { entryId: claim.id } }),
    enabled: open,
  })
  const history = read.data
  const window = windowOf(own.stages, item.id)
  // Read back against the form this version was filed under, not the one the
  // question asks today: a field since removed would take its answer off the
  // page, and one since added would read as left blank. Mostly the two are
  // one and nothing waits; where they differ, the fields wait for it.
  const filedUnder =
    entry.currentRevision?.itemRevisionId === item.currentRevision?.id
      ? item.currentRevision?.formConfig
      : history?.revisions.find((one) => one.id === entry.currentRevision?.id)?.formConfig
  const office = byOffice(entry)
  const acts = ownActsOf(claim, round)
  const none = [...acts.values()].every((act) => act.state === 'hidden')
  const failed =
    read.isError && history === undefined
      ? failures.of(read.error, { missing: ['ASSESSMENT_ENTRY_NOT_FOUND'] })
      : null
  const reading = (bones: readonly number[], children: React.ReactNode) => (
    <AsyncSection
      pending={history === undefined && failed === null}
      error={failed}
      retrying={read.isFetching}
      loadingLabel={commonMessages.state_loading()}
      retryLabel={commonMessages.action_retry()}
      onRetry={() => void read.refetch()}
      skeleton={<Bones lines={bones} />}
    >
      {children}
    </AsyncSection>
  )
  return (
    <AttachmentScope
      files={history?.files ?? entry.files}
      context={EntryFiles.at({ entryId: claim.id })}
    >
      <ClaimSheet
        open={open}
        onClose={onClose}
        claimId={claim.id}
        path={[...claim.path, item.title].join(' / ')}
        title={<ClaimName name={claim.name} question={item.title} wraps />}
        ring={
          <ClaimRing
            state={claim.state}
            course={claim.course}
            size={60}
            words={
              claim.course === null
                ? undefined
                : `${String(Math.min(claim.course.done + 1, claim.course.total))}/${String(claim.course.total)}`
            }
            label={
              claim.course === null || claim.course.total === 0
                ? undefined
                : m.claims_ringSays({ done: claim.course.done, total: claim.course.total })
            }
          />
        }
        state={stateWordOf(claim, history, listed)}
        tone={claim.state === 'settled' ? 'settled' : claim.state === 'todo' ? 'due' : 'quiet'}
        facts={factsOf(claim, history, {
          now,
          when,
          locale,
          closesAt: window.kind === 'over' ? undefined : window.until,
        })}
        place={place}
        filed={
          <>
            <ClaimNotice
              claim={claim}
              onAnswer={claim.entry.supplement === null || own.closed ? undefined : onAnswer}
            />
            {filedUnder === undefined && entry.currentRevision !== null ? (
              reading([46, 62, 38, 54], null)
            ) : (
              <FieldList table={fieldTableOf(entry, item, filedUnder, locale)} />
            )}
          </>
        }
        trail={reading(
          [54, 72, 60],
          history === undefined ? null : (
            <TrailList
              history={history}
              office={
                office
                  ? {
                      at: entry.createdAt,
                      batch: entry.source === 'import',
                      basis: null,
                    }
                  : null
              }
            />
          ),
        )}
        foot={
          claim.state === 'gone' || own.closed || none ? undefined : (
            <OwnActs claim={claim} acts={acts} round={round} busy={busy} onAct={onAct} />
          )
        }
      />
    </AttachmentScope>
  )
}
