import { type ReactNode, useState } from 'react'
import * as stylex from '@stylexjs/stylex'
import { authTerms } from '@qualy/auth-contract/terms'
import { useTerm } from '@qualy/plugin-settings/client/terms'
import * as commonMessages from '@qualy/web-i18n/messages'
import { useApiQuery, useLoadFailure } from '@qualy/web-runtime'
import { useQuery } from '@qualy/web-runtime/query'
import { AsyncSection, Feedback, Field } from '@qualy/ui/admin'
import { Checkbox } from '@qualy/ui/checkbox'
import { FolioTabs } from '@qualy/ui/folio'
import { Input } from '@qualy/ui/input'
import { Tabs } from '@qualy/ui/tabs'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { layout } from '@qualy/ui/theme/layout.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { useIsMobile } from '@qualy/ui/use-mobile'
import { Bone, OutlineForm } from '@qualy/ui/outline'
import { assessmentApi } from '../api.ts'
import { PeoplePicker, PickerOutline } from '@qualy/web-table/people-picker'
import { WorkBody, WorkWindow } from '@qualy/ui/work-window'
import type { Candidate, SourcesDto } from '../roster/adding.ts'
import type { Begun, StaffDeed } from './deeds.ts'
import { RoleField } from './RoleField.tsx'
import { UntilField } from './UntilField.tsx'
import { type Granting, type Plan, useGranting } from './use-granting.ts'
import type { OptionsDto } from './dto.ts'
import type { Staff } from './use-staff.ts'
import { WhereField } from './WhereField.tsx'
import { unitWord } from './words.ts'
import * as m from '#messages'

// Bringing people into a round for its own while, in one window: whom on the
// left, as what, where and until when on the right, and what it comes to at
// the foot. Somebody appointed to a step of review, and one handing theirs to
// another, are the same window begun further along.

const styles = stylex.create({
  about: {
    minWidth: 0,
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
    fontSize: 14,
    color: tokens.surfaceMutedForeground,
  },
  fill: { display: 'flex', minHeight: 0, flexGrow: 1, flexDirection: 'column' },
  what: {
    display: 'flex',
    minHeight: 0,
    flexGrow: 1,
    flexDirection: 'column',
    gap: 20,
    overflowY: 'auto',
    overscrollBehavior: 'contain',
    scrollbarWidth: 'thin',
    scrollbarColor: `${tokens.border} transparent`,
    paddingBlock: { default: '16px 26px', [breakpoints.phone]: '16px 24px' },
    paddingInline: { default: 26, [breakpoints.phone]: layout.pageGutter },
  },
  title: {
    display: { default: 'block', [breakpoints.phone]: 'none' },
    margin: 0,
    marginBlockEnd: -8,
    fontSize: 14,
    lineHeight: '22px',
    fontWeight: 600,
  },
  sums: {
    display: 'grid',
    gridTemplateColumns: 'auto minmax(0, 1fr)',
    columnGap: 24,
    rowGap: 5,
    margin: 0,
    paddingBlockStart: 18,
    borderBlockStartWidth: 1,
    borderBlockStartStyle: 'solid',
    borderBlockStartColor: tokens.divider,
    lineHeight: '22px',
  },
  stale: { opacity: 0.55 },
  sumName: { color: tokens.mutedForeground },
  sum: { margin: 0, fontWeight: 500, textWrap: 'var(--q-tidy-wrap)' },
  quiet: { fontWeight: 400, color: tokens.surfaceMutedForeground },
  due: { color: tokens.warningForeground },
  gain: { color: tokens.successForeground },
  stops: { display: 'flex', alignItems: 'center', gap: 10, cursor: 'pointer' },
  tabs: {
    display: 'flex',
    flexShrink: 0,
    minHeight: 46,
    alignItems: 'center',
    paddingInline: layout.pageGutter,
    borderBlockEndWidth: 1,
    borderBlockEndStyle: 'solid',
    borderBlockEndColor: tokens.border,
  },
})

/** as many of a few as are named */
const NAMED = 3

/** what it comes to, line by line */
function Sums({ plan, settled }: { plan: Plan; settled: boolean }) {
  const { making, givenTo, standing, unplaced, refused, effects } = plan
  const more = effects.filter(({ was, is }) => is > was)
  const less = effects.filter(({ was, is }) => is < was && is === 0)
  const names = (all: readonly { readonly name: string }[]) =>
    all.length > NAMED
      ? m.access_namesMany({
          named: all
            .slice(0, NAMED)
            .map(({ name }) => name)
            .join(m.records_pause()),
          count: all.length,
        })
      : all.map(({ name }) => name).join(m.records_pause())
  const why = [...new Set(refused.map(({ refusal }) => refusal))]
  const lines: readonly { name: string; says: ReactNode; tone?: 'quiet' | 'due' | 'gain' }[] = [
    ...(making > 0
      ? [
          {
            name: m.access_sumNew(),
            says: m.access_sumNewSays({ people: givenTo, count: making }),
          },
        ]
      : []),
    ...(standing > 0
      ? [
          {
            name: m.access_sumStanding(),
            says: m.access_sumStandingSays({ count: standing }),
            tone: 'quiet' as const,
          },
        ]
      : []),
    ...(unplaced.length > 0
      ? [
          {
            name: m.access_wantsUnitKey(),
            says: m.table_people({ count: unplaced.length }),
            tone: 'due' as const,
          },
        ]
      : []),
    ...(refused.length > 0
      ? [
          {
            name: m.access_sumRefused(),
            says: `${names([...new Map(refused.map(({ person }) => [person.userId, person])).values()])}${m.records_comma()}${why
              .map((one) =>
                one === 'user-type'
                  ? m.access_refusedType()
                  : one === 'org-type'
                    ? m.access_refusedPlace()
                    : one === 'person-disabled'
                      ? m.access_disabled()
                      : one === 'self-escalation'
                        ? m.access_refusedSelf()
                        : m.access_roleAuthority(),
              )
              .join(m.records_pause())}`,
            tone: 'due' as const,
          },
        ]
      : []),
    ...(more.length > 0
      ? [
          {
            name: m.access_tabDuties(),
            says:
              more.length === 1
                ? m.access_sumGain({ unit: unitWord(more[0]!), count: more[0]!.is })
                : m.access_gains({ count: more.length }),
            tone: 'gain' as const,
          },
        ]
      : []),
    ...(less.length > 0
      ? [
          {
            name: m.access_dutyVacant(),
            says: less.map(unitWord).join(m.records_pause()),
            tone: 'due' as const,
          },
        ]
      : []),
  ]
  if (lines.length === 0) return null
  return (
    <dl data-testid="grant-sums" {...stylex.props(styles.sums, !settled && styles.stale)}>
      {lines.map(({ name, says, tone }) => (
        <div key={name} style={{ display: 'contents' }}>
          <dt {...stylex.props(styles.sumName)}>{name}</dt>
          <dd {...stylex.props(styles.sum, tone !== undefined && styles[tone])}>{says}</dd>
        </div>
      ))}
    </dl>
  )
}

function Whom({ granting }: { granting: Granting }) {
  const number = useTerm(authTerms.businessNumber)
  const { choosing } = granting
  return (
    <PeoplePicker
      choosing={choosing}
      idOf={(person: Candidate) => person.userId}
      lineOf={(person) => ({
        name: person.name,
        number: person.businessNo,
        note: granting.may(person)
          ? granting.rolesOf(person).join(m.records_pause()) || null
          : m.access_notSelf(),
      })}
      may={granting.may}
      bare={(unit) => choosing.counts.own.get(unit.id)?.free === 0}
      inUnit={granting.inUnit}
      found={granting.found}
      byNumber={granting.byNumber}
      words={{
        title: m.access_whom(),
        seek: m.access_seekWhom({ number }),
        number,
        everybody: m.access_everybody(),
        can: (count) => m.access_canGrant({ count }),
        canGroup: m.access_canGroup(),
        cannotGroup: m.access_cannotGroup(),
        missing: m.people_missingNone({ number }),
      }}
    />
  )
}

function Granting({
  work,
  sources,
  options,
  people,
  begun,
  words,
  onClose,
}: {
  work: Staff
  sources: SourcesDto
  options: OptionsDto
  people: readonly Candidate[]
  begun: Begun
  words: { readonly title: string; readonly key: string }
  onClose: () => void
}) {
  const phone = useIsMobile()
  const granting = useGranting({ work, sources, options, people, begun, onClose })
  const { choosing, plan, wants, settled, role } = granting
  const [half, setHalf] = useState<'who' | 'what'>(people.length > 0 ? 'what' : 'who')
  const whom = phone && half === 'who'
  const making = plan?.making ?? 0
  const ready = wants === null && plan !== undefined
  return (
    <WorkBody
      tabs={
        phone && (
          <Tabs value={half} onValueChange={(next) => setHalf(next as 'who' | 'what')}>
            <div {...stylex.props(styles.tabs)}>
              <FolioTabs
                label={words.title}
                chosen={half}
                tabs={[
                  {
                    value: 'who',
                    name: m.access_whom(),
                    ...(choosing.many === 0 ? {} : { count: choosing.many }),
                  },
                  { value: 'what', name: m.access_what() },
                ]}
              />
            </div>
          </Tabs>
        )
      }
      first={
        phone && !whom
          ? null
          : { name: m.access_whom(), width: 400, body: <Whom granting={granting} /> }
      }
      second={
        whom
          ? null
          : {
              name: m.access_what(),
              body: (
                <div {...stylex.props(styles.what)}>
                  <h3 {...stylex.props(styles.title)}>{m.access_what()}</h3>
                  <RoleField roles={options.roles} role={role} onChoose={granting.setRole} />
                  <WhereField batchId={work.batch.id} granting={granting} />
                  <UntilField until={granting.until} />
                  <Field label={m.access_noteLabel()}>
                    {(id, control) => (
                      <Input
                        id={id}
                        {...control}
                        maxLength={500}
                        value={granting.note}
                        onChange={(event) => granting.setNote(event.target.value)}
                      />
                    )}
                  </Field>
                  {plan !== undefined && <Sums plan={plan} settled={settled} />}
                  {begun.from !== undefined && (
                    <label {...stylex.props(styles.stops)}>
                      <Checkbox
                        checked={granting.stops}
                        onCheckedChange={(on) => granting.setStops(on === true)}
                      />
                      {m.access_alsoStops({ name: begun.from.name })}
                    </label>
                  )}
                  <Feedback message={granting.problem} />
                </div>
              ),
            }
      }
      foot={
        whom
          ? {
              says: null,
              ready: false,
              key:
                choosing.many === 0 ? m.office_next() : m.access_nextWith({ count: choosing.many }),
              disabled: choosing.many === 0,
              onAct: () => setHalf('what'),
            }
          : {
              says: wants,
              ready: false,
              key: making > 1 ? m.access_actMany({ act: words.key, count: making }) : words.key,
              disabled: !ready || !settled || granting.busy,
              onAct: granting.grant,
            }
      }
      onClose={onClose}
    />
  )
}

/** both halves before it is known whom there is and what they may be given */
function GrantOutline({
  words,
  stops,
  onClose,
}: {
  words: { readonly key: string }
  stops: boolean
  onClose: () => void
}) {
  const phone = useIsMobile()
  return (
    <WorkBody
      first={{
        name: m.access_whom(),
        width: 400,
        body: <PickerOutline title={m.access_whom()} />,
      }}
      second={
        phone
          ? null
          : {
              name: m.access_what(),
              body: (
                <div {...stylex.props(styles.what)}>
                  <h3 {...stylex.props(styles.title)}>{m.access_what()}</h3>
                  <OutlineForm
                    names={[m.access_columnRole(), m.access_columnUntil(), m.access_noteLabel()]}
                  />
                  {stops && (
                    <span {...stylex.props(styles.stops)}>
                      <Bone w={16} h={16} />
                      <Bone w={164} />
                    </span>
                  )}
                </div>
              ),
            }
      }
      foot={{
        says: null,
        ready: false,
        key: phone ? m.office_next() : words.key,
        disabled: true,
        onAct: () => {},
      }}
      onClose={onClose}
    />
  )
}

export function GrantDialog({
  open,
  work,
  begun,
  onClose,
}: {
  open: boolean
  work: Staff
  begun: Begun
  onClose: () => void
  onDeed: (deed: StaffDeed) => void
}) {
  const query = useApiQuery(assessmentApi)
  const failures = useLoadFailure()
  const params = { batchId: work.batch.id }
  const sources = useQuery({
    ...query.assessment.getRosterSources.queryOptions({ params }),
    staleTime: 60_000,
  })
  const options = useQuery({
    ...query.assessment.appointmentOptions.queryOptions({ params }),
    staleTime: 60_000,
  })
  // whoever it is opened for, where the organization has them
  const wanted = begun.people ?? []
  const numbers = wanted.flatMap(({ businessNo }) => businessNo ?? [])
  const known = useQuery({
    ...query.assessment.findCandidatesByNumber.queryOptions({
      params,
      payload: { numbers },
    }),
    enabled: numbers.length > 0,
    staleTime: 60_000,
  })
  const people = wanted.map((person): Candidate => {
    const found = known.data?.people.find(({ userId }) => userId === person.userId)
    return (
      found ?? {
        ...person,
        unitId: '',
        unitName: '',
        userTypeId: '',
        stands: 'inside',
        removedAt: null,
        reason: null,
      }
    )
  })
  const { from, duty } = begun
  const words =
    from !== undefined
      ? { title: m.access_actHandedOver(), key: m.access_handoverKey() }
      : duty !== undefined
        ? { title: m.access_appointReviewers(), key: m.access_appoint() }
        : { title: m.access_grant(), key: m.access_grantKey() }
  const reads = [sources, options, ...(numbers.length > 0 ? [known] : [])]
  const failed = reads.find((read) => read.isError && read.data === undefined)
  const waits = failed === undefined && reads.some((read) => read.data === undefined)
  return (
    <WorkWindow
      open={open}
      waits={waits}
      testId="grant-dialog"
      width="940px"
      title={words.title}
      about={
        <span {...stylex.props(styles.about)}>
          {from !== undefined
            ? m.access_handoverOf({ name: from.name, where: from.where })
            : (duty ?? '')}
        </span>
      }
      onClose={onClose}
    >
      <AsyncSection
        pending={waits}
        error={failed === undefined ? null : failures.of(failed.error)}
        retrying={reads.some((read) => read.isFetching)}
        loadingLabel={commonMessages.state_loading()}
        retryLabel={commonMessages.action_retry()}
        onRetry={() => {
          for (const read of reads) if (read.isError) void read.refetch()
        }}
        xstyle={styles.fill}
        skeleton={<GrantOutline words={words} stops={from !== undefined} onClose={onClose} />}
      >
        {sources.data !== undefined && options.data !== undefined && (
          <Granting
            work={work}
            sources={sources.data}
            options={options.data}
            people={people}
            begun={begun}
            words={words}
            onClose={onClose}
          />
        )}
      </AsyncSection>
    </WorkWindow>
  )
}
