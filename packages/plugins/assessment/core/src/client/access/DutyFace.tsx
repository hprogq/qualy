import type { ReactNode } from 'react'
import * as stylex from '@stylexjs/stylex'
import { useApiQuery, useLoadFailure } from '@qualy/web-runtime'
import { useQuery } from '@qualy/web-runtime/query'
import { useList } from '@qualy/web-i18n'
import * as commonMessages from '@qualy/web-i18n/messages'
import { AsyncSection } from '@qualy/ui/admin'
import { Button } from '@qualy/ui/button'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { assessmentApi } from '../api.ts'
import { useWhen } from '../batch/when.ts'
import { DetailFace } from '../claims/sheet/DetailSheet.tsx'
import { briefSpan } from '../claims/words.ts'
import { ActsRecord } from './ActsRecord.tsx'
import { appointTo } from './begun.ts'
import type { StaffDeed } from './deeds.ts'
import { NoteCard } from './NoteCard.tsx'
import { Bones, ChangeCard } from './PersonFace.tsx'
import { StaffTag } from './StaffName.tsx'
import type { StaffOpened } from './use-open-staff.ts'
import type { OpenDutyDto } from './dto.ts'
import type { Staff } from './use-staff.ts'
import { unitsAbove } from './units.ts'
import { DUTY_WORD, unitWord } from './words.ts'
import * as m from '#messages'

// One step of review at one unit: who does it and by which authority, how
// much waits there, and what was done about it.

const WEEK = 7 * 86_400_000

const styles = stylex.create({
  state: { fontWeight: 500 },
  due: { color: tokens.warningForeground },
  quiet: { color: tokens.mutedForeground },
  table: {
    width: '100%',
    marginBlockStart: 14,
    borderCollapse: 'separate',
    borderSpacing: 0,
    tableLayout: 'fixed',
  },
  who: { width: '38%' },
  from: { width: '29%' },
  figure: { width: '14%' },
  head: {
    height: 36,
    padding: 0,
    borderBlockEndWidth: 1,
    borderBlockEndStyle: 'solid',
    borderBlockEndColor: tokens.border,
    textAlign: 'start',
    fontSize: 13,
    fontWeight: 400,
    color: tokens.mutedForeground,
  },
  row: {
    backgroundColor: { default: 'transparent', ':hover': tokens.surfaceInset },
    cursor: 'pointer',
  },
  cell: {
    paddingBlock: 9,
    paddingInline: 0,
    paddingInlineEnd: 10,
    borderBlockEndWidth: 1,
    borderBlockEndStyle: 'solid',
    borderBlockEndColor: tokens.divider,
    lineHeight: '20px',
    verticalAlign: 'middle',
    fontVariantNumeric: 'tabular-nums',
  },
  named: {
    display: 'block',
    maxWidth: '100%',
    padding: 0,
    borderRadius: 4,
    textAlign: 'start',
    outline: 'none',
    boxShadow: { default: 'none', ':focus-visible': `0 0 0 2px ${tokens.focusRing}` },
    cursor: 'pointer',
  },
  name: { display: 'flex', alignItems: 'center', gap: 8, fontWeight: 500 },
  under: { display: 'block', fontSize: 13, lineHeight: '18px', color: tokens.mutedForeground },
  none: {
    margin: 0,
    paddingBlock: 40,
    textAlign: 'center',
    color: tokens.surfaceMutedForeground,
  },
  wide: { display: { default: 'table-cell', [breakpoints.phone]: 'none' } },
  key: {
    height: { default: 36, [breakpoints.phone]: 46 },
    flexGrow: { default: 0, [breakpoints.phone]: 1 },
  },
  push: { display: { default: 'block', [breakpoints.phone]: 'none' }, flexGrow: 1 },
})

function Reviewers({
  told,
  now,
  onOpen,
}: {
  told: OpenDutyDto
  now: number
  onOpen: (userId: string) => void
}) {
  const when = useWhen()
  if (told.reviewers.length === 0)
    return <p {...stylex.props(styles.none)}>{m.access_noReviewers()}</p>
  return (
    <table data-testid="duty-reviewers" {...stylex.props(styles.table)}>
      <colgroup>
        <col {...stylex.props(styles.who)} />
        <col {...stylex.props(styles.from)} />
        <col {...stylex.props(styles.figure)} />
        <col />
      </colgroup>
      <thead>
        <tr>
          <th scope="col" {...stylex.props(styles.head)}>
            {m.access_columnReviewers()}
          </th>
          <th scope="col" {...stylex.props(styles.head)}>
            {m.access_columnFrom()}
          </th>
          <th scope="col" {...stylex.props(styles.head)}>
            {m.access_columnJudged()}
          </th>
          <th scope="col" {...stylex.props(styles.head)}>
            {m.access_lastJudged()}
          </th>
        </tr>
      </thead>
      <tbody>
        {told.reviewers.map(({ person, origin, until, off, judged, lastJudged }, at) => (
          <tr
            key={`${person.userId} ${String(at)}`}
            data-reviewer={person.userId}
            onClick={() => onOpen(person.userId)}
            {...stylex.props(styles.row)}
          >
            <td {...stylex.props(styles.cell)}>
              <button type="button" {...stylex.props(styles.named)}>
                <span {...stylex.props(styles.name)}>
                  {person.name}
                  {off && <StaffTag>{m.access_markOff()}</StaffTag>}
                  {!person.enabled && <StaffTag>{m.access_disabled()}</StaffTag>}
                </span>
                <span {...stylex.props(styles.under)}>{person.businessNo}</span>
              </button>
            </td>
            <td {...stylex.props(styles.cell)}>
              {origin === 'explicit' ? m.access_markTemporary() : m.access_markOrganization()}
              <span
                {...stylex.props(
                  styles.under,
                  until !== null && Date.parse(until) - now < WEEK && styles.due,
                )}
              >
                {until === null
                  ? origin === 'explicit'
                    ? m.access_untilEnd()
                    : m.access_open()
                  : m.access_endsAt({ at: when.until(Date.parse(until)) })}
              </span>
            </td>
            <td {...stylex.props(styles.cell)}>{m.records_many({ count: judged })}</td>
            <td {...stylex.props(styles.cell)}>
              {lastJudged === null ? m.access_neverJudged() : when.moment(Date.parse(lastJudged))}
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  )
}

export function DutyFace({
  work,
  opened,
  dutyId,
  up,
  onDeed,
}: {
  work: Staff
  opened: StaffOpened
  dutyId: string
  up: { readonly name: string; readonly onUp: () => void } | undefined
  onDeed: (deed: StaffDeed) => void
}) {
  const { batch, over, now } = work
  const query = useApiQuery(assessmentApi)
  const failures = useLoadFailure()
  const when = useWhen()
  const listed = useList()
  const read = useQuery({
    ...query.assessment.getDuty.queryOptions({ params: { batchId: batch.id, dutyId } }),
    refetchInterval: 60_000,
  })
  const told = read.data
  const duty = told?.duty ?? work.duties.data?.items.find(({ id }) => id === dutyId)
  const reading = (children: ReactNode) => (
    <AsyncSection
      pending={read.isPending && !read.isError}
      error={
        read.isError && told === undefined
          ? failures.of(read.error, { missing: ['ASSESSMENT_ACCESS_RECORD_NOT_FOUND'] })
          : null
      }
      retrying={read.isFetching}
      loadingLabel={commonMessages.state_loading()}
      retryLabel={commonMessages.action_retry()}
      onRetry={() => void read.refetch()}
      skeleton={<Bones />}
    >
      {children}
    </AsyncSection>
  )
  const changes = told?.changes ?? []
  const ending = (told?.reviewers ?? []).filter(
    ({ origin, until }) => origin === 'explicit' && until !== null && until === duty?.vacantFrom,
  )
  return (
    <DetailFace
      id={dutyId}
      label={m.access_tabDuties()}
      path={unitsAbove(work, duty?.unitId ?? null).join(' / ')}
      {...(up === undefined ? {} : { up })}
      title={duty === undefined ? m.access_tabDuties() : unitWord(duty)}
      ring={null}
      standing={
        duty === undefined ? null : (
          <>
            <span
              {...stylex.props(
                styles.state,
                (duty.standing === 'vacant' || duty.standing === 'ending') && !over && styles.due,
              )}
            >
              {duty.standing === 'staffed'
                ? m.access_reviewersMany({ count: duty.reviewers.length })
                : DUTY_WORD[duty.standing]()}
            </span>
            <span {...stylex.props(styles.quiet)}>{duty.steps.join(m.records_pause())}</span>
          </>
        )
      }
      facts={
        duty === undefined
          ? []
          : [
              { name: m.access_columnPeople(), value: m.queue_many({ count: duty.people }) },
              { name: m.access_columnWaiting(), value: m.records_many({ count: duty.waiting }) },
              {
                name: m.access_columnLongest(),
                value:
                  duty.since === null
                    ? m.records_nothingYet()
                    : briefSpan(now - Date.parse(duty.since)),
              },
            ]
      }
      place={up === undefined ? opened.place : null}
      walk={{ previous: m.access_previousDuty(), next: m.access_nextDuty() }}
      main={{
        name: m.access_columnReviewers(),
        content: reading(
          told === undefined || duty === undefined ? null : (
            <>
              {changes.map((change) => (
                <ChangeCard
                  key={change.id}
                  change={change}
                  work={work}
                  about={change.person.name}
                  onDeed={onDeed}
                />
              ))}
              {duty.standing === 'vacant' && changes.length === 0 && !over && (
                <NoteCard
                  mark="lost"
                  waits
                  name={m.access_dutyVacant()}
                  says={m.access_neverGiven({ roles: listed(duty.roles.map(({ name }) => name)) })}
                />
              )}
              {duty.vacantFrom !== null && !over && (
                <NoteCard
                  mark="temporary"
                  waits
                  name={m.access_endingSoon()}
                  says={m.access_vacantFrom({
                    day: when.dayUntil(Date.parse(duty.vacantFrom)),
                  })}
                  acts={
                    ending.length === 0 || duty.unitId === null ? null : (
                      <Button
                        variant="outline"
                        onClick={() =>
                          onDeed({
                            kind: 'until',
                            appointments: {
                              of: { userIds: ending.map(({ person }) => person.userId) },
                            },
                          })
                        }
                        className={stylex.props(styles.key).className}
                      >
                        {m.access_actExtended()}
                      </Button>
                    )
                  }
                />
              )}
              {duty.reviewers.length === 1 && duty.reviewers[0]!.own && (
                <NoteCard
                  mark="lost"
                  waits
                  name={m.access_dutySingle()}
                  says={m.access_ownClaims({ name: duty.reviewers[0]!.name })}
                />
              )}
              <Reviewers
                told={told}
                now={now}
                onOpen={(id) => opened.open({ kind: 'person', id })}
              />
            </>
          ),
        ),
      }}
      aside={
        told !== undefined && told.acts.length === 0
          ? null
          : {
              name: m.access_tabActs(),
              count: told?.acts.length,
              content: told === undefined ? null : <ActsRecord acts={told.acts} named />,
            }
      }
      footLabel="duty-acts"
      foot={
        over || duty === undefined ? undefined : (
          <>
            <span {...stylex.props(styles.push)} />
            <Button
              variant={duty.reviewers.length === 0 ? 'default' : 'outline'}
              onClick={() => onDeed(appointTo([duty]))}
              className={stylex.props(styles.key).className}
            >
              {duty.reviewers.length === 0 ? m.access_appointReviewers() : m.access_addReviewers()}
            </Button>
          </>
        )
      }
      onClose={opened.close}
    />
  )
}
