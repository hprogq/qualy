import { type ReactNode, useState } from 'react'
import * as stylex from '@stylexjs/stylex'
import { useLocale } from '@qualy/web-i18n'
import * as commonMessages from '@qualy/web-i18n/messages'
import { useApiQuery, useLoadFailure } from '@qualy/web-runtime'
import { useQuery } from '@qualy/web-runtime/query'
import { AsyncSection } from '@qualy/ui/admin'
import { Button } from '@qualy/ui/button'
import { useLingering } from '@qualy/ui/use-lingering'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { EntryFiles } from '../../attachment/contexts.ts'
import { assessmentApi } from '../api.ts'
import { useWhen } from '@qualy/web-runtime/when'
import { ClaimName } from '../claims/ClaimName.tsx'
import { ClaimRing } from '../claims/ClaimRing.tsx'
import { pathOf } from '../claims/model.ts'
import {
  type ClaimFaceProps,
  ClaimSheet,
  type SheetFact,
  type SheetPlace,
} from '../claims/sheet/ClaimSheet.tsx'
import { BesideFields, FieldList } from '../claims/sheet/FieldList.tsx'
import { type FieldTable, fieldTableOf } from '../claims/sheet/fields.ts'
import { TrailList } from '../claims/sheet/TrailList.tsx'
import { WhoseTurn } from '../claims/sheet/WhoseTurn.tsx'
import { points } from '../claims/words.ts'
import { AttachmentScope } from '../entry/AttachmentScope.tsx'
import { AnewDialog } from '../round-claims/deeds.ts'
import { type OfficeDeed, subjectOf } from './deeds.ts'
import { RecordNotice } from './RecordNotice.tsx'
import { whyRefused } from './refusal-words.ts'
import { OFFICE_STATE, RING_OF, waitsOn } from './standing.ts'
import type { Office, RecordDto } from './use-office.ts'
import { FiledOutline, TrailOutline } from '../outline/FaceOutline.tsx'
import { PersonKey } from '../people/PersonKey.tsx'
import * as m from '#messages'

// One record of the office in full: whose it is, what was determined and why,
// which act it came of, what became of it since - and at the foot the ways to
// put it right.

const styles = stylex.create({
  // the act it came of, which opens in the list of them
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
  source: { fontWeight: 400, textAlign: 'start' },
  quiet: { color: tokens.mutedForeground, fontVariantNumeric: 'tabular-nums' },
  says: {
    minWidth: 0,
    flexGrow: 1,
    flexShrink: 1,
    flexBasis: { default: 80, [breakpoints.phone]: '100%' },
    fontSize: 13,
    lineHeight: '19px',
    color: tokens.mutedForeground,
    textWrap: 'var(--q-tidy-wrap)',
  },
  key: {
    height: { default: 36, [breakpoints.phone]: 44 },
    flexGrow: { default: 0, [breakpoints.phone]: 1 },
  },
})

/** a record is told as it stands determined: nobody filed anything to set beside that */
const determinedOnly = ({ lines }: FieldTable): FieldTable => ({
  judged: false,
  lines: lines.map((line) =>
    line.determined === null
      ? line
      : {
          ...line,
          says: line.determined === '' ? m.claims_blank() : line.determined,
          quiet: line.determined === '',
        },
  ),
})

/** the act it came of, in the words of the record of acts */
function Source({
  act,
  onAct,
}: {
  act: NonNullable<RecordDto['act']>
  onAct: (actId: string) => void
}) {
  const when = useWhen()
  const said = { at: when.moment(Date.parse(act.at)), count: act.many }
  return (
    <button
      type="button"
      data-testid="record-source"
      onClick={() => onAct(act.id)}
      {...stylex.props(styles.who, styles.source)}
    >
      {act.by === 'record'
        ? m.office_fromRecord(said)
        : act.rowNo === null
          ? m.office_fromImport(said)
          : m.office_fromRow({ ...said, row: act.rowNo })}
    </button>
  )
}

export function OpenRecord({
  recordId,
  work,
  known,
  place,
  onClose,
  onWhom,
  onAct,
  onDeed,
}: {
  /** the record that is open; null while the drawer goes away */
  recordId: string | null
  work: Office
  /** its line, where the list it was opened from has it already */
  known: RecordDto | undefined
  place: SheetPlace | null
  onClose: () => void
  /** everything recorded for the same person */
  onWhom: (record: RecordDto) => void
  /** the act it came of, in the record of them */
  onAct: (actId: string) => void
  onDeed: (deed: OfficeDeed) => void
}) {
  const { batch, items, groups } = work
  const query = useApiQuery(assessmentApi)
  const failures = useLoadFailure()
  const locale = useLocale()
  const when = useWhen()
  const [anew, setAnew] = useState(false)
  // the drawer goes away with the record still in it
  const lingering = useLingering(recordId)
  const id = recordId ?? lingering
  const open = recordId !== null
  const params = { entryId: id ?? '' }
  const line = useQuery({
    ...query.assessment.getOfficeRecord.queryOptions({ params: { batchId: batch.id, ...params } }),
    enabled: id !== null,
    ...(known === undefined ? {} : { placeholderData: { record: known } }),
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
  const row = line.data?.record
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
  const reading = (waits: ReactNode, pending: boolean, children: ReactNode) => (
    <AsyncSection
      pending={pending && failed === null}
      error={failed}
      retrying={line.isFetching || read.isFetching || course.isFetching}
      loadingLabel={commonMessages.state_loading()}
      retryLabel={commonMessages.action_retry()}
      onRetry={again}
      skeleton={waits}
    >
      {children}
    </AsyncSection>
  )
  const sheet = (said: Omit<ClaimFaceProps, 'onClose' | 'claimId' | 'place' | 'up' | 'names'>) => (
    <ClaimSheet
      open={open}
      rises
      onClose={onClose}
      claimId={id}
      place={place}
      names={{ sheet: m.office_sheet(), filed: m.office_content(), trail: m.office_trail() }}
      {...said}
    />
  )
  if (row === undefined)
    return sheet({
      path: '',
      title: m.office_sheet(),
      ring: null,
      state: '',
      tone: 'quiet',
      facts: [],
      filed: reading(<FiledOutline />, true, null),
      trail: null,
    })
  // what was determined last: a record that was taken back stands determined as nothing
  const determined =
    entry?.recognition ??
    history?.recognitions?.reduce<(typeof history.recognitions)[number] | null>(
      (last, one) =>
        last === null || Date.parse(one.createdAt) >= Date.parse(last.createdAt) ? one : last,
      null,
    ) ??
    null
  // read back against the form it was recorded under, not the one the question asks today
  const revision = entry?.currentRevision ?? null
  const formConfig =
    revision === null || item === undefined
      ? undefined
      : revision.itemRevisionId === item.currentRevision?.id
        ? item.currentRevision.formConfig
        : history?.revisions.find((one) => one.id === revision.id)?.formConfig
  const table =
    entry === undefined || item === undefined || (revision !== null && formConfig === undefined)
      ? null
      : determinedOnly(
          fieldTableOf({ ...entry, recognition: determined }, item, formConfig, locale),
        )
  const fact = (name: string, value: string | null, tone?: SheetFact['tone']): SheetFact[] =>
    value === null ? [] : [{ name, value, ...(tone === undefined ? {} : { tone }) }]
  const facts = [
    ...fact(
      m.claims_factScore(),
      row.worth === null ? null : points(row.worth),
      row.worth !== null && Number(row.worth) < 0 ? 'less' : undefined,
    ),
    ...fact(m.office_recordedAt(), when.moment(Date.parse(row.recordedAt))),
    ...(row.recordedBy === null
      ? []
      : [
          {
            name: m.office_recordedBy(),
            value: (
              <PersonKey
                who={{ name: row.recordedBy, userId: row.recordedById }}
                role={m.office_recordedBy()}
              />
            ),
          },
        ]),
  ]
  const { revoke } = row
  const redo = row.corrections.redetermine
  const held = [revoke, redo].find((may) => may.state === 'blocked')
  const foot =
    revoke.state === 'hidden' && redo.state === 'hidden' ? undefined : (
      <>
        <div data-testid="record-held" {...stylex.props(styles.says)}>
          {held === undefined ? null : whyRefused(held.reason)}
        </div>
        {redo.state !== 'hidden' && (
          <Button
            variant="outline"
            data-gate={redo.state}
            disabled={redo.state === 'blocked'}
            onClick={() => setAnew(true)}
            className={stylex.props(styles.key).className}
          >
            {m.staff_redetermineTitle()}
          </Button>
        )}
        {revoke.state !== 'hidden' && (
          <Button
            variant="outline"
            data-gate={revoke.state}
            disabled={revoke.state === 'blocked'}
            onClick={() => onDeed({ kind: 'revoke', on: [subjectOf(row)], others: 0 })}
            className={stylex.props(styles.key).className}
          >
            {m.office_revoke()}
          </Button>
        )}
      </>
    )
  const under = row.total > 0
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
            course={under ? row : null}
            size={60}
            words={
              under
                ? `${String(Math.min(row.done + 1, row.total))}/${String(row.total)}`
                : undefined
            }
            label={under ? m.claims_ringSays({ done: row.done, total: row.total }) : undefined}
          />
        ),
        state: OFFICE_STATE[row.state](),
        tone: row.state === 'settled' ? 'settled' : waitsOn(row.state) ? 'due' : 'quiet',
        whose: (
          <>
            <span {...stylex.props(styles.quiet)}>{m.records_participant()}</span>
            <PersonKey
              who={{
                name: row.participantName,
                number: row.businessNo,
                unit: row.unitName,
                participantId: row.participantId,
              }}
              role={m.records_participant()}
              own={[{ name: m.person_records(), go: () => onWhom(row) }]}
            />
            {row.unitName !== null && <span {...stylex.props(styles.quiet)}>{row.unitName}</span>}
            {row.businessNo !== null && (
              <span {...stylex.props(styles.quiet)}>{row.businessNo}</span>
            )}
          </>
        ),
        facts,
        filed: (
          <>
            <RecordNotice record={row} history={history} />
            {reading(
              <FiledOutline />,
              table === null,
              table === null ? null : (
                <FieldList table={table} name={m.office_content()}>
                  {row.act !== null && (
                    <BesideFields name={m.office_source()}>
                      <Source act={row.act} onAct={onAct} />
                    </BesideFields>
                  )}
                </FieldList>
              ),
            )}
          </>
        ),
        trail: reading(
          <TrailOutline />,
          history === undefined,
          history === undefined ? null : (
            <TrailList
              history={history}
              title={m.office_trail()}
              more={({ mark }) => (mark === 'now' ? <WhoseTurn entryId={id} /> : null)}
              office={{
                at: entry?.createdAt ?? row.act?.at ?? row.recordedAt,
                batch: row.act?.by === 'import',
                basis: null,
                by: row.act?.byName == null ? null : { name: row.act.byName, userId: row.act.byId },
              }}
            />
          ),
        ),
        foot,
      })}
      <AnewDialog
        // a second record does not open on what was typed about the first
        key={`${id}:${String(entry?.recognition?.id)}`}
        open={anew && open}
        claim={row}
        entry={entry}
        onClose={() => setAnew(false)}
        onDone={work.refresh}
      />
    </AttachmentScope>
  )
}
