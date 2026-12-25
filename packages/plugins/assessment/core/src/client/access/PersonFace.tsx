import { type ReactNode, useState } from 'react'
import * as stylex from '@stylexjs/stylex'
import { useLoadFailure, usePageNavigate } from '@qualy/web-runtime'
import { useApiQuery } from '@qualy/web-runtime'
import { useQuery } from '@qualy/web-runtime/query'
import * as commonMessages from '@qualy/web-i18n/messages'
import { AsyncSection } from '@qualy/ui/admin'
import { Button } from '@qualy/ui/button'
import { ShareRing } from '@qualy/ui/ring'
import { Skeleton } from '@qualy/ui/skeleton'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { assessmentApi } from '../api.ts'
import { useWhen } from '../batch/when.ts'
import { DetailFace, type SheetFact } from '../claims/sheet/DetailSheet.tsx'
import { ActsRecord } from './ActsRecord.tsx'
import { effectOf } from './change-words.ts'
import { ChangeKeys } from './ChangesPanel.tsx'
import type { Begun, StaffDeed } from './deeds.ts'
import { NoteCard } from './NoteCard.tsx'
import { PersonGrants } from './PersonGrants.tsx'
import type { StaffOpened } from './use-open-staff.ts'
import { useStaffActs } from './use-staff-acts.ts'
import type { ChangeDto, PersonDto } from './dto.ts'
import type { Staff } from './use-staff.ts'
import { codeNames, isLoss, KIND_WORD, unitWord } from './words.ts'
import * as m from '#messages'

// One person who works on the round, in full: what waits to be answered about
// them, what is turned off, everything they hold and where from, and beside
// it the review that is theirs and what was done about them.

const REVIEW = 'assessment.review.process'
/** as many steps of review as are read at a glance */
const FEW = 6
const WEEK = 7 * 86_400_000

const styles = stylex.create({
  state: { fontWeight: 500 },
  due: { color: tokens.warningForeground },
  quiet: { color: tokens.mutedForeground, fontVariantNumeric: 'tabular-nums' },
  bones: { display: 'flex', flexDirection: 'column', gap: 18, paddingBlockStart: 22 },
  under: { display: 'block', fontSize: 13, lineHeight: '20px' },
  lack: { color: tokens.warningForeground },
  gain: { color: tokens.successForeground },
  section: { marginBlockEnd: 26 },
  head: { display: 'flex', alignItems: 'baseline', marginBlockEnd: 4 },
  title: { margin: 0, fontSize: 13, lineHeight: '20px', fontWeight: 600 },
  many: { marginInlineStart: 6, fontWeight: 400, color: tokens.mutedForeground },
  link: {
    height: { default: 24, [breakpoints.phone]: 44 },
    marginInlineStart: 'auto',
    marginInlineEnd: -4,
    paddingInline: 4,
    fontSize: 13,
    fontWeight: 400,
    textDecorationLine: 'underline',
    textDecorationColor: `color-mix(in oklab, ${tokens.foreground} 25%, transparent)`,
    textUnderlineOffset: 4,
  },
  one: {
    display: 'block',
    boxSizing: 'border-box',
    width: 'calc(100% + 16px)',
    marginInline: -8,
    paddingBlock: 7,
    paddingInline: 8,
    borderRadius: 9,
    textAlign: 'start',
    backgroundColor: { default: 'transparent', ':hover': tokens.hoverSurface },
    outline: 'none',
    boxShadow: { default: 'none', ':focus-visible': `inset 0 0 0 2px ${tokens.focusRing}` },
    cursor: 'pointer',
  },
  line: { display: 'flex', alignItems: 'baseline', gap: 12 },
  second: { fontSize: 13, lineHeight: '19px', color: tokens.mutedForeground },
  end: { flexShrink: 0, marginInlineStart: 'auto', fontVariantNumeric: 'tabular-nums' },
  waits: { fontWeight: 600 },
  cut: { minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' },
  rest: {
    height: { default: 32, [breakpoints.phone]: 44 },
    marginInlineStart: -8,
    paddingInline: 8,
    fontSize: 13,
    fontWeight: 400,
    color: tokens.surfaceMutedForeground,
  },
  key: {
    height: { default: 36, [breakpoints.phone]: 44 },
    flexGrow: { default: 0, [breakpoints.phone]: 1 },
    paddingInline: { default: 14, [breakpoints.phone]: 8 },
  },
  push: { display: { default: 'block', [breakpoints.phone]: 'none' }, flexGrow: 1 },
  still: { fontSize: 13, color: tokens.mutedForeground },
})

export const Bones = () => (
  <div {...stylex.props(styles.bones)}>
    {[46, 72, 58, 64, 40].map((wide) => (
      <Skeleton key={wide} height={16} width={`${String(wide)}%`} />
    ))}
  </div>
)

/** what waits about somebody, or was not taken, with what may be done about it */
export function ChangeCard({
  change,
  work,
  about,
  onDeed,
}: {
  change: ChangeDto
  work: Staff
  /** whom or what it is about: the capabilities beside a person, the person at a step */
  about: string
  onDeed: (deed: StaffDeed) => void
}) {
  const when = useWhen()
  const { decided, happened } = change
  const effect = decided === null ? effectOf(change) : null
  const act = decided ?? happened
  return (
    <NoteCard
      mark={decided !== null ? 'refused' : isLoss(change.kind) ? 'lost' : 'offered'}
      waits={decided === null}
      name={
        decided === null
          ? KIND_WORD[change.kind]()
          : m.access_notTaken({ kind: KIND_WORD[change.kind]() })
      }
      what={about}
      says={[change.roleName, unitWord(change)].join(m.records_comma())}
      by={[act.by ?? m.records_nobody(), when.moment(Date.parse(act.at))].join(' ')}
      extra={
        effect !== null ? (
          <span
            {...stylex.props(
              styles.under,
              effect.tone === 'quiet' ? styles.quiet : styles[effect.tone],
            )}
          >
            {effect.says}
          </span>
        ) : decided?.reason != null ? (
          <span {...stylex.props(styles.under)}>{decided.reason}</span>
        ) : null
      }
      acts={<ChangeKeys change={change} work={work} onDeed={onDeed} />}
    />
  )
}

function OffCards({ told, work }: { told: PersonDto; work: Staff }) {
  const when = useWhen()
  const acts = useStaffActs(work)
  // what was turned off in one go is told, and turned on, in one
  const sets = new Map<string, PersonDto['off'][number][]>()
  for (const one of told.off) {
    const key = [one.at, one.by ?? '', one.reason ?? ''].join('/')
    sets.set(key, [...(sets.get(key) ?? []), one])
  }
  return [...sets].map(([key, all]) => {
    const [first] = all as [PersonDto['off'][number]]
    const codes = all.map(({ code }) => code)
    return (
      <NoteCard
        key={key}
        mark="off"
        name={m.access_markOff()}
        what={codeNames(codes).join(m.records_pause())}
        says={first.reason ?? m.access_noReason()}
        by={[first.by ?? '', when.moment(Date.parse(first.at))].join(' ')}
        acts={
          work.over || told.person.self ? null : (
            <Button
              variant="outline"
              disabled={acts.busy}
              onClick={() => acts.turnOn({ whom: { userIds: [told.person.userId] }, codes })}
              className={stylex.props(styles.key).className}
            >
              {m.access_turnOn()}
            </Button>
          )
        }
      />
    )
  })
}

function Work({
  told,
  batchId,
  onOpen,
}: {
  told: PersonDto
  batchId: string
  onOpen: (dutyId: string) => void
}) {
  const [all, setAll] = useState(false)
  const navigate = usePageNavigate()
  const { duties, person, judged } = told
  if (duties.length === 0 && judged === 0) return null
  const shown = all ? duties : duties.slice(0, FEW)
  return (
    <section data-testid="person-work" {...stylex.props(styles.section)}>
      <div {...stylex.props(styles.head)}>
        <h3 {...stylex.props(styles.title)}>
          {m.access_reviewWork()}
          {duties.length > 0 && (
            <span {...stylex.props(styles.many)}>{m.queue_many({ count: duties.length })}</span>
          )}
        </h3>
        {judged > 0 && (
          <Button
            variant="ghost"
            onClick={() =>
              navigate('assessment/batch-claims', {
                params: { batchId },
                search: { view: 'acts', by: person.userId },
              })
            }
            className={stylex.props(styles.link).className}
          >
            {m.access_reviewRecord()}
          </Button>
        )}
      </div>
      {shown.map((duty) => (
        <button
          key={duty.id}
          type="button"
          data-duty={duty.id}
          onClick={() => onOpen(duty.id)}
          {...stylex.props(styles.one)}
        >
          <span {...stylex.props(styles.line)}>
            <span {...stylex.props(styles.cut)}>{unitWord(duty)}</span>
            <span {...stylex.props(styles.end, duty.waiting > 0 ? styles.waits : styles.quiet)}>
              {m.records_many({ count: duty.waiting })}
            </span>
          </span>
          <span {...stylex.props(styles.line, styles.second)}>
            <span title={duty.steps.join(m.records_pause())} {...stylex.props(styles.cut)}>
              {duty.steps[0]}
            </span>
            <span {...stylex.props(styles.end, duty.others === 0 && styles.lack)}>
              {duty.others === 0 ? m.access_noOthers() : m.access_others({ count: duty.others })}
            </span>
          </span>
        </button>
      ))}
      {duties.length > FEW && (
        <Button
          variant="ghost"
          onClick={() => setAll(!all)}
          className={stylex.props(styles.rest).className}
        >
          {all ? m.records_less() : m.access_restUnits({ count: duties.length - FEW })}
        </Button>
      )}
    </section>
  )
}

/** what somebody's review work would be handed over with: the role they do it in, and where */
const handoverOf = (told: PersonDto): Begun | null => {
  const posts = told.holdings.filter(
    ({ codes, unitId }) =>
      unitId !== null && codes.some(({ code, standing }) => code === REVIEW && standing === 'held'),
  )
  const at = new Set(told.duties.map(({ unitId }) => unitId))
  const roles = new Map<string, string[]>()
  for (const { roleId, unitId } of posts)
    if (at.has(unitId)) roles.set(roleId, [...(roles.get(roleId) ?? []), unitId!])
  const [most] = [...roles].toSorted((one, other) => other[1].length - one[1].length)
  if (most === undefined) return null
  const [roleId, unitIds] = most
  const names = told.duties.flatMap((duty) =>
    duty.unitId !== null && unitIds.includes(duty.unitId) ? [unitWord(duty)] : [],
  )
  const units = [...new Set(names)]
  return {
    roleId,
    unitIds: [...new Set(unitIds)],
    from: {
      userId: told.person.userId,
      name: told.person.name,
      where:
        units.length > 2
          ? m.access_unitsNamed({ name: units[0]!, count: units.length })
          : units.join(m.records_pause()),
    },
  }
}

export function PersonFace({
  work,
  opened,
  userId,
  up,
  onDeed,
}: {
  work: Staff
  opened: StaffOpened
  userId: string
  up: { readonly name: string; readonly onUp: () => void } | undefined
  onDeed: (deed: StaffDeed) => void
}) {
  const { batch, over, now } = work
  const query = useApiQuery(assessmentApi)
  const failures = useLoadFailure()
  const when = useWhen()
  const read = useQuery({
    ...query.assessment.getAccessPerson.queryOptions({ params: { batchId: batch.id, userId } }),
    refetchInterval: 60_000,
  })
  const told = read.data
  // what the list has of them already stands there at once
  const known =
    told?.person ??
    [
      ...(work.people.data?.items ?? []),
      ...(work.changes.data?.items ?? []),
      ...(work.temporary.data?.items ?? []),
    ].find(({ person }) => person.userId === userId)?.person
  const waiting = (told?.duties ?? []).reduce((sum, one) => sum + one.waiting, 0)
  const reviews = told !== undefined && (told.duties.length > 0 || told.judged > 0)
  const asked = (told?.changes ?? []).filter(({ state }) => state === 'pending')
  const refused = (told?.changes ?? []).filter(({ state }) => state === 'refused')
  const held = (told?.holdings ?? []).filter(({ codes }) =>
    codes.some(({ standing }) => standing === 'held'),
  )
  const soon = held.find(({ until }) => until !== null && Date.parse(until) - now < WEEK)
  const roles = [...new Set(held.map(({ roleName }) => roleName))]
  const offCodes = told?.off ?? []
  const state: ReactNode =
    told === undefined ? null : asked.length > 0 ? (
      <span {...stylex.props(styles.state, styles.due)}>
        {m.access_statePending({ count: asked.length })}
      </span>
    ) : offCodes.length > 0 ? (
      <span {...stylex.props(styles.state, styles.due)}>
        {m.access_stateOff({ count: offCodes.length })}
      </span>
    ) : soon !== undefined ? (
      <span {...stylex.props(styles.state, styles.due)}>
        {m.access_stateSoon({ day: when.dayUntil(Date.parse(soon.until!)) })}
      </span>
    ) : (
      <span {...stylex.props(styles.state)}>
        {roles.length === 0
          ? m.access_stateNone()
          : roles.length > 2
            ? m.access_rolesNamed({
                named: roles.slice(0, 2).join(m.records_pause()),
                count: roles.length,
              })
            : roles.join(m.records_pause())}
      </span>
    )
  const facts: readonly SheetFact[] = !reviews
    ? []
    : [
        { name: m.access_columnWaiting(), value: m.records_many({ count: waiting }) },
        { name: m.access_columnJudged(), value: m.records_many({ count: told.judged }) },
        {
          name: m.access_lastJudged(),
          value:
            told.lastJudged === null
              ? m.access_neverJudged()
              : when.moment(Date.parse(told.lastJudged)),
        },
      ]
  const people =
    known === undefined ? null : { whom: { userIds: [userId] }, many: 1, names: [known.name] }
  const handover = told === undefined || over ? null : handoverOf(told)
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
  const foot =
    told === undefined || people === null ? null : told.person.self ? (
      <span {...stylex.props(styles.still)}>{m.access_refusedSelf()}</span>
    ) : (
      [
        held.length > 0
          ? {
              name: m.access_actOff(),
              go: () => onDeed({ kind: 'off', people, code: null }),
            }
          : null,
        handover !== null
          ? {
              name: m.access_actHandedOver(),
              go: () => onDeed({ kind: 'grant', begun: handover }),
            }
          : null,
        !over
          ? {
              name: m.access_grant(),
              go: () => onDeed({ kind: 'grant', begun: { people: [told.person] } }),
            }
          : null,
      ].filter((one) => one !== null)
    )
  const beside = told !== undefined && (reviews || told.acts.length > 0)
  return (
    <DetailFace
      id={userId}
      label={m.access_person()}
      path={[known?.type ?? '', known?.unit ?? ''].filter((one) => one !== '').join(' / ')}
      {...(up === undefined ? {} : { up })}
      title={known?.name ?? m.access_person()}
      ring={
        reviews ? (
          <ShareRing
            size={60}
            shares={[
              {
                weight: 1,
                full: told.judged + waiting === 0 ? 0 : told.judged / (told.judged + waiting),
              },
            ]}
            label={m.access_ringSays({ judged: told.judged, waiting })}
          />
        ) : null
      }
      standing={
        <>
          {state}
          {known?.businessNo != null && (
            <span {...stylex.props(styles.quiet)}>{known.businessNo}</span>
          )}
          {known?.enabled === false && (
            <span {...stylex.props(styles.quiet)}>{m.access_disabled()}</span>
          )}
        </>
      }
      facts={facts}
      place={up === undefined ? opened.place : null}
      walk={{ previous: m.people_previous(), next: m.people_next() }}
      main={{
        name: m.access_columnPermissions(),
        content: reading(
          told === undefined ? null : (
            <>
              {asked.map((change) => (
                <ChangeCard
                  key={change.id}
                  change={change}
                  work={work}
                  about={codeNames(change.codes).join(m.records_pause())}
                  onDeed={onDeed}
                />
              ))}
              <OffCards told={told} work={work} />
              {refused.map((change) => (
                <ChangeCard
                  key={change.id}
                  change={change}
                  work={work}
                  about={codeNames(change.codes).join(m.records_pause())}
                  onDeed={onDeed}
                />
              ))}
              <PersonGrants work={work} told={told} onDeed={onDeed} />
            </>
          ),
        ),
      }}
      aside={
        told !== undefined && !beside
          ? null
          : {
              name: reviews ? m.access_reviewWork() : m.access_tabActs(),
              count: reviews ? told.duties.length : told?.acts.length,
              content:
                told === undefined ? null : (
                  <>
                    <Work
                      told={told}
                      batchId={batch.id}
                      onOpen={(id) => opened.open({ kind: 'duty', id })}
                    />
                    <ActsRecord acts={told.acts} />
                  </>
                ),
            }
      }
      footLabel="person-acts"
      foot={
        foot === null || (Array.isArray(foot) && foot.length === 0) ? undefined : (
          <>
            <span {...stylex.props(styles.push)} />
            {Array.isArray(foot)
              ? foot.map(({ name, go }) => (
                  <Button
                    key={name}
                    variant="outline"
                    onClick={go}
                    className={stylex.props(styles.key).className}
                  >
                    {name}
                  </Button>
                ))
              : foot}
          </>
        )
      }
      onClose={opened.close}
    />
  )
}
