import { type ReactNode, useState } from 'react'
import * as stylex from '@stylexjs/stylex'
import { useList, useLocale } from '@qualy/web-i18n'
import * as commonMessages from '@qualy/web-i18n/messages'
import { useApiQuery, useLoadFailure } from '@qualy/web-runtime'
import { useQuery } from '@qualy/web-runtime/query'
import { AsyncSection } from '@qualy/ui/admin'
import { Button } from '@qualy/ui/button'
import { Skeleton } from '@qualy/ui/skeleton'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { EntryFiles } from '../../attachment/contexts.ts'
import { assessmentApi } from '../api.ts'
import { useWhen } from '../batch/when.ts'
import { ClaimName } from '../claims/ClaimName.tsx'
import { ClaimRing } from '../claims/ClaimRing.tsx'
import { byOffice } from '../claims/model.ts'
import { ClaimNotice } from '../claims/sheet/ClaimNotice.tsx'
import { ClaimSheet, type SheetPlace } from '../claims/sheet/ClaimSheet.tsx'
import { factsOf, stateWordOf } from '../claims/sheet/facts.ts'
import { FieldList } from '../claims/sheet/FieldList.tsx'
import { fieldTableOf } from '../claims/sheet/fields.ts'
import { TrailList } from '../claims/sheet/TrailList.tsx'
import { AppealDialog } from '../entry/AppealDialog.tsx'
import { AttachmentScope } from '../entry/AttachmentScope.tsx'
import { historyAt } from './history-at.ts'
import { claimOf, groupsIn, itemsIn, type KeptAccount } from './model.ts'
import * as m from '#messages'

// A claim of an account somebody kept, as it stood then, in the drawer every
// page opens a claim in. Where its reader may contest how it was decided they
// do it from here; everything else about it is done on the page of claims.

const styles = stylex.create({
  bones: { display: 'flex', flexDirection: 'column', gap: 18, paddingBlockStart: 14 },
  says: {
    minWidth: 0,
    flexGrow: 1,
    flexShrink: 1,
    flexBasis: { default: 80, [breakpoints.phone]: '100%' },
    order: { default: 0, [breakpoints.phone]: -1 },
    fontSize: 13,
    lineHeight: '19px',
    textAlign: { default: 'end', [breakpoints.phone]: 'start' },
    color: tokens.mutedForeground,
  },
  key: { height: { default: 36, [breakpoints.phone]: 44 } },
})

const Bones = ({ lines }: { lines: readonly number[] }) => (
  <div {...stylex.props(styles.bones)}>
    {lines.map((wide) => (
      <Skeleton key={wide} height={16} width={`${String(wide)}%`} />
    ))}
  </div>
)

export default function KeptClaimSheet({
  open,
  kept,
  claimId,
  at,
  contests,
  place,
  onClose,
  onContested,
}: {
  open: boolean
  kept: KeptAccount
  claimId: string
  /** the moment the account was kept as of */
  at: number
  /** its reader may contest a conclusion now, as far as the round goes */
  contests: boolean
  place: SheetPlace | null
  onClose: () => void
  onContested: () => void
}) {
  const query = useApiQuery(assessmentApi)
  const failures = useLoadFailure()
  const locale = useLocale()
  const listed = useList()
  const when = useWhen()
  const [appealing, setAppealing] = useState(false)
  const read = useQuery({
    ...query.assessment.getEntryHistory.queryOptions({ params: { entryId: claimId } }),
    enabled: open,
  })
  const held = kept.claims.find((one) => one.id === claimId)
  const item = held === undefined ? undefined : itemsIn(kept).get(held.itemId)
  if (held === undefined || item === undefined) return null
  const history = read.data === undefined ? undefined : historyAt(read.data, at)
  const claim = claimOf(held, item, groupsIn(kept), history)
  const { course, state, entry } = claim
  const failed =
    read.isError && history === undefined
      ? failures.of(read.error, { missing: ['ASSESSMENT_ENTRY_NOT_FOUND'] })
      : null
  // read back against the form it was written under; mostly that is the kept one
  const form =
    history?.revisions.find((one) => one.id === entry.currentRevision?.id)?.formConfig ??
    item.currentRevision?.formConfig
  const reading = (bones: readonly number[], children: ReactNode) => (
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
  const contestable = contests && read.data?.entry.capabilities.appeal.state === 'available'
  return (
    <AttachmentScope files={read.data?.files} context={EntryFiles.at({ entryId: claimId })}>
      <ClaimSheet
        open={open}
        onClose={onClose}
        rises
        claimId={claimId}
        path={[...claim.path, item.title].join(' / ')}
        title={<ClaimName name={claim.name} question={item.title} wraps />}
        ring={
          <ClaimRing
            state={state}
            course={course}
            size={60}
            words={
              course === null
                ? undefined
                : `${String(Math.min(course.done + 1, course.total))}/${String(course.total)}`
            }
            label={
              course === null || course.total === 0
                ? undefined
                : m.claims_ringSays({ done: course.done, total: course.total })
            }
          />
        }
        state={stateWordOf(claim, history, listed)}
        tone={state === 'settled' ? 'settled' : state === 'todo' ? 'due' : 'quiet'}
        facts={factsOf(claim, history, { now: at, when, locale, closesAt: undefined })}
        place={place}
        filed={
          <>
            <ClaimNotice claim={claim} />
            <FieldList table={fieldTableOf(entry, item, form, locale)} />
          </>
        }
        trail={reading(
          [54, 72, 60],
          history === undefined ? null : (
            <TrailList
              history={history}
              office={
                byOffice(entry)
                  ? { at: entry.createdAt, batch: entry.source === 'import', basis: null }
                  : null
              }
            />
          ),
        )}
        foot={
          contestable ? (
            <>
              <div {...stylex.props(styles.says)}>
                {(byOffice(entry) ? m.claims_appealOnceRecorded : m.claims_appealOnce)()}
              </div>
              <Button
                variant="outline"
                data-act="appeal"
                onClick={() => setAppealing(true)}
                className={stylex.props(styles.key).className}
              >
                {m.entry_appeal()}
              </Button>
            </>
          ) : undefined
        }
      />
      <AppealDialog
        key={claimId}
        open={appealing}
        entryId={claimId}
        onClose={() => setAppealing(false)}
        onDone={() => {
          setAppealing(false)
          void read.refetch()
          onContested()
        }}
      />
    </AttachmentScope>
  )
}
