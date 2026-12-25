import { type ReactNode, useState } from 'react'
import * as stylex from '@stylexjs/stylex'
import { useList, useLocale } from '@qualy/web-i18n'
import * as commonMessages from '@qualy/web-i18n/messages'
import { useApiQuery, useLoadFailure } from '@qualy/web-runtime'
import { useQuery } from '@qualy/web-runtime/query'
import { AsyncSection } from '@qualy/ui/admin'
import { Button } from '@qualy/ui/button'
import { Skeleton } from '@qualy/ui/skeleton'
import { useLingering } from '@qualy/ui/use-lingering'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { EntryFiles } from '../../attachment/contexts.ts'
import { assessmentApi } from '../api.ts'
import { useNow } from '../batch/use-now.ts'
import { useWhen } from '../batch/when.ts'
import { ClaimName } from '../claims/ClaimName.tsx'
import { ClaimRing } from '../claims/ClaimRing.tsx'
import { type Claim, pathOf } from '../claims/model.ts'
import { ClaimNotice } from '../claims/sheet/ClaimNotice.tsx'
import {
  ClaimFace,
  type ClaimFaceProps,
  ClaimSheet,
  type SheetFact,
  type SheetPlace,
} from '../claims/sheet/ClaimSheet.tsx'
import { factsOf } from '../claims/sheet/facts.ts'
import { FieldList } from '../claims/sheet/FieldList.tsx'
import { fieldTableOf } from '../claims/sheet/fields.ts'
import { TrailList } from '../claims/sheet/TrailList.tsx'
import { WhoseTurn } from '../claims/sheet/WhoseTurn.tsx'
import { stepWord } from '../claims/words.ts'
import { AttachmentScope } from '../entry/AttachmentScope.tsx'
import { type HeldAct, holdOf, sayBlocked, sayHeld } from '../entry/refusals.ts'
import type { BatchDto } from '../phase/model.ts'
import type { ItemDto } from '../entry/model.ts'
import type { GroupDto } from '../claims/model.ts'
import { AnewDialog, type Deed, subjectOf } from './deeds.ts'
import { RING_OF, standingWord } from './standing.ts'
import { StuckNotice } from './StuckNotice.tsx'
import type { ClaimDto } from './use-round-claims.ts'
import * as m from '#messages'

// One claim of the round in full, for whoever answers for it: everything its
// owner sees in the same drawer, whose it is, and what may be put right about
// it at the foot - sent back, looked at again, or determined anew.

const styles = stylex.create({
  bones: { display: 'flex', flexDirection: 'column', gap: 18, paddingBlockStart: 14 },
  who: {
    padding: 0,
    fontWeight: 500,
    color: 'inherit',
    textDecorationLine: 'underline',
    textDecorationColor: {
      default: `color-mix(in oklab, ${tokens.foreground} 24%, transparent)`,
      ':hover': tokens.foreground,
    },
    textUnderlineOffset: 4,
    borderRadius: 4,
    outline: 'none',
    boxShadow: { default: 'none', ':focus-visible': `0 0 0 2px ${tokens.focusRing}` },
    cursor: 'pointer',
  },
  quiet: { color: tokens.mutedForeground, fontVariantNumeric: 'tabular-nums' },
  says: {
    minWidth: 0,
    flexGrow: 1,
    flexShrink: 1,
    flexBasis: { default: 80, [breakpoints.phone]: '100%' },
    fontSize: 13,
    lineHeight: '19px',
    color: tokens.mutedForeground,
    textWrap: 'pretty',
  },
  key: {
    height: { default: 36, [breakpoints.phone]: 44 },
    flexGrow: { default: 0, [breakpoints.phone]: 1 },
  },
})

const Bones = ({ lines }: { lines: readonly number[] }) => (
  <div {...stylex.props(styles.bones)}>
    {lines.map((wide, index) => (
      <Skeleton key={index} height={16} width={`${String(wide)}%`} />
    ))}
  </div>
)

const ACTS = [
  { act: 'returnForRevision', held: 'return', word: () => m.staff_returnEntry() },
  { act: 'reopen', held: 'reopen', word: () => m.staff_reopenTitle() },
  { act: 'redetermine', held: 'redetermine', word: () => m.staff_redetermineTitle() },
] as const satisfies readonly { readonly held: HeldAct; readonly [key: string]: unknown }[]

export function OpenClaim({
  claimId,
  batch,
  items,
  groups,
  known,
  place,
  up,
  onClose,
  onWhom,
  onDeed,
  onDone,
}: {
  /** the claim that is open; null while the drawer goes away */
  claimId: string | null
  batch: BatchDto
  items: readonly ItemDto[]
  groups: readonly GroupDto[]
  /** its line, where the list it was opened from has it already */
  known: ClaimDto | undefined
  place: SheetPlace | null
  /**
   * What it was opened from inside a drawer that is there already: the claim
   * takes its place in that one, and this is the way back.
   */
  up?: ClaimFaceProps['up']
  onClose: () => void
  /** everything of its owner's */
  onWhom: (participantId: string) => void
  onDeed: (deed: Deed) => void
  onDone: () => void
}) {
  const query = useApiQuery(assessmentApi)
  const failures = useLoadFailure()
  const locale = useLocale()
  const listed = useList()
  const when = useWhen()
  const now = useNow()
  const [anew, setAnew] = useState(false)
  // the drawer goes away with the claim still in it
  const lingering = useLingering(claimId)
  const id = claimId ?? lingering
  const open = claimId !== null
  const params = { entryId: id ?? '' }
  const line = useQuery({
    ...query.assessment.getClaim.queryOptions({ params: { batchId: batch.id, ...params } }),
    enabled: id !== null,
    ...(known === undefined ? {} : { placeholderData: { claim: known } }),
  })
  const read = useQuery({
    ...query.assessment.getEntry.queryOptions({ params }),
    enabled: id !== null,
  })
  const course = useQuery({
    ...query.assessment.getEntryHistory.queryOptions({ params }),
    enabled: id !== null,
  })
  if (id === null) return null
  const row = line.data?.claim
  const entry = read.data?.entry
  const history = course.data
  const item = items.find((one) => one.id === row?.itemId)
  const failed =
    (line.isError && row === undefined) || (read.isError && entry === undefined)
      ? failures.of(line.error ?? read.error, { missing: ['ASSESSMENT_ENTRY_NOT_FOUND'] })
      : course.isError && history === undefined
        ? failures.of(course.error)
        : null
  const again = () => {
    void line.refetch()
    void read.refetch()
    void course.refetch()
  }
  const reading = (bones: readonly number[], pending: boolean, children: ReactNode) => (
    <AsyncSection
      pending={pending && failed === null}
      error={failed}
      retrying={line.isFetching || read.isFetching || course.isFetching}
      loadingLabel={commonMessages.state_loading()}
      retryLabel={commonMessages.action_retry()}
      onRetry={again}
      skeleton={<Bones lines={bones} />}
    >
      {children}
    </AsyncSection>
  )
  const face = { onClose, claimId: id, place, up }
  const sheet = (said: Omit<ClaimFaceProps, keyof typeof face>) =>
    up === undefined ? (
      <ClaimSheet open={open} rises {...face} {...said} />
    ) : (
      <ClaimFace {...face} {...said} />
    )
  if (row === undefined)
    return sheet({
      path: '',
      title: m.claims_sheet(),
      ring: null,
      state: '',
      tone: 'quiet',
      facts: [],
      filed: reading([46, 62, 38, 54], true, null),
      trail: null,
    })
  const claim: Claim | null =
    entry === undefined || item === undefined
      ? null
      : {
          id: row.entryId,
          entry,
          item,
          path: pathOf(item, groups),
          state: row.state === 'stuck' ? 'review' : RING_OF[row.state],
          name: row.name,
          course:
            row.total === 0
              ? null
              : {
                  entryId: row.entryId,
                  roundNo: 1,
                  origin: 'initial',
                  done: row.done,
                  total: row.total,
                  step: row.step,
                  waitingSince: row.waitingSince,
                  expectedAt: null,
                },
          fresh: false,
          worth: row.worth,
        }
  const filed: readonly SheetFact[] = [
    { name: m.records_filed(), value: when.moment(Date.parse(row.filedAt)) },
  ]
  const facts =
    claim === null
      ? []
      : [
          ...factsOf(claim, history, { now, when, locale, closesAt: undefined }),
          ...(row.state === 'review' || row.state === 'stuck' || row.state === 'off' ? filed : []),
        ]
  // read back against the form it was filed under, not the one the question asks today
  const formConfig =
    entry?.currentRevision == null || item === undefined
      ? undefined
      : entry.currentRevision.itemRevisionId === item.currentRevision?.id
        ? item.currentRevision.formConfig
        : history?.revisions.find((one) => one.id === entry.currentRevision?.id)?.formConfig
  const state =
    row.state === 'review' && row.step !== null
      ? m.claims_stateAt({ step: stepWord(row.step, listed) })
      : standingWord(row)
  const offered = ACTS.map((one) => ({ ...one, may: row.corrections[one.act] })).filter(
    ({ may }) => may.state !== 'hidden',
  )
  const round = { status: batch.status, phaseName: batch.currentPhaseName }
  // one reason usually holds several of them, and is said once for all of those
  const heldBy = new Map<string, HeldAct[]>()
  for (const { held, may } of offered)
    if (may.state === 'blocked')
      heldBy.set(may.reason ?? '', [...(heldBy.get(may.reason ?? '') ?? []), held])
  const whyHeld = [...heldBy].map(([reason, acts]) => {
    const hold = holdOf(reason, round)
    return hold === null
      ? sayBlocked(acts[0]!, reason, round, { locale })
      : sayHeld(hold, acts, { locale })
  })
  const waits =
    row.state !== 'owner'
      ? null
      : row.wants === 'supplement'
        ? m.records_waitsMaterials()
        : m.records_waitsRevision()
  const press = (act: (typeof ACTS)[number]['act']) => {
    if (act === 'redetermine') setAnew(true)
    else
      onDeed({
        kind: act === 'reopen' ? 'reopen' : 'return',
        on: [subjectOf(row)],
        others: 0,
      })
  }
  const foot =
    offered.length === 0 && waits === null ? undefined : (
      <>
        <div data-testid="claim-held" {...stylex.props(styles.says)}>
          {waits ?? whyHeld.map((why) => <div key={why}>{why}</div>)}
        </div>
        {offered.map(({ act, word, may }) => (
          <Button
            key={act}
            variant="outline"
            data-act={act}
            data-gate={may.state}
            disabled={may.state === 'blocked'}
            onClick={() => press(act)}
            className={stylex.props(styles.key).className}
          >
            {word()}
          </Button>
        ))}
      </>
    )
  return (
    <AttachmentScope
      files={history?.files ?? entry?.files}
      context={EntryFiles.at({ entryId: id })}
    >
      {sheet({
        path: [...(item === undefined ? [] : pathOf(item, groups)), row.itemTitle].join(' / '),
        title: <ClaimName name={row.name} question={row.itemTitle} wraps />,
        ring: (
          <ClaimRing
            state={RING_OF[row.state]}
            course={row.total === 0 ? null : row}
            size={60}
            words={
              row.total === 0
                ? undefined
                : `${String(Math.min(row.done + 1, row.total))}/${String(row.total)}`
            }
            label={
              row.total === 0 ? undefined : m.claims_ringSays({ done: row.done, total: row.total })
            }
          />
        ),
        state: state,
        tone:
          row.state === 'settled'
            ? 'settled'
            : row.state === 'owner' || row.state === 'stuck'
              ? 'due'
              : 'quiet',
        whose: (
          <>
            <button
              type="button"
              data-testid="whose-claims"
              title={m.records_everythingOf({ name: row.participantName })}
              onClick={() => onWhom(row.participantId)}
              {...stylex.props(styles.who)}
            >
              {row.participantName}
            </button>
            {row.unitName !== null && <span {...stylex.props(styles.quiet)}>{row.unitName}</span>}
            {row.businessNo !== null && (
              <span {...stylex.props(styles.quiet)}>{row.businessNo}</span>
            )}
          </>
        ),
        facts: facts,
        filed: (
          <>
            {row.state === 'stuck' && (
              <StuckNotice step={row.step === null ? null : stepWord(row.step, listed)} />
            )}
            {claim !== null && <ClaimNotice claim={claim} />}
            {reading(
              [46, 62, 38, 54],
              claim === null || (formConfig === undefined && entry?.currentRevision != null),
              claim === null ? null : (
                <FieldList table={fieldTableOf(claim.entry, claim.item, formConfig, locale)} />
              ),
            )}
          </>
        ),
        trail: reading(
          [54, 72, 60],
          history === undefined,
          history === undefined ? null : (
            <TrailList
              history={history}
              more={({ mark }) => (mark === 'now' ? <WhoseTurn entryId={id} /> : null)}
              office={
                row.recorded
                  ? {
                      at: entry?.createdAt ?? row.filedAt,
                      batch: entry?.source === 'import',
                      basis: null,
                    }
                  : null
              }
            />
          ),
        ),
        foot: foot,
      })}
      <AnewDialog
        // a second claim does not open on what was typed about the first
        key={`${id}:${String(entry?.recognition?.id)}`}
        open={anew && open}
        claim={row}
        entry={entry}
        onClose={() => setAnew(false)}
        onDone={onDone}
      />
    </AttachmentScope>
  )
}
