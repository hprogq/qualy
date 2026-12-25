import { type ReactNode, useState } from 'react'
import * as stylex from '@stylexjs/stylex'
import { useApiQuery } from '@qualy/web-runtime'
import { useQuery } from '@qualy/web-runtime/query'
import { Button } from '@qualy/ui/button'
import { Popover, PopoverContent, PopoverTrigger } from '@qualy/ui/popover'
import { Skeleton } from '@qualy/ui/skeleton'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { assessmentApi } from '../api.ts'
import { useWhen } from '../batch/when.ts'
import type { StaffDeed } from './deeds.ts'
import { Mark } from './Mark.tsx'
import type { PersonDto, StaffPersonDto, StaffRow } from './dto.ts'
import type { Staff } from './use-staff.ts'
import { useStaffActs } from './use-staff-acts.ts'
import { codeName, MARK_WORD, type StaffCode, unitWord } from './words.ts'
import * as m from '#messages'

// A mark in the list, and what it opens: which of somebody's roles it comes
// from and until when, who turned it off or did not take it and why, and what
// may be done about it here.

const styles = stylex.create({
  key: {
    display: 'inline-grid',
    width: 36,
    height: 32,
    placeItems: 'center',
    borderRadius: 8,
    verticalAlign: 'middle',
    backgroundColor: { default: 'transparent', ':hover': tokens.hoverSurface },
    outline: 'none',
    boxShadow: { default: 'none', ':focus-visible': `0 0 0 2px ${tokens.focusRing}` },
    cursor: 'pointer',
  },
  open: { backgroundColor: tokens.surfaceMuted },
  off: {
    display: 'inline-block',
    height: 23,
    paddingInline: 6,
    borderRadius: 6,
    backgroundColor: `color-mix(in oklab, ${tokens.warning} 24%, ${tokens.surface})`,
    fontSize: 12,
    lineHeight: '23px',
    fontWeight: 500,
    whiteSpace: 'nowrap',
    verticalAlign: 'middle',
    color: tokens.warningForeground,
    outline: 'none',
    boxShadow: { default: 'none', ':focus-visible': `0 0 0 2px ${tokens.focusRing}` },
    cursor: 'pointer',
  },
  window: { gap: 0, paddingBlock: 14, paddingInline: 16 },
  head: { display: 'flex', alignItems: 'center', gap: 9, fontWeight: 600 },
  state: {
    display: 'inline-flex',
    marginInlineStart: 'auto',
    alignItems: 'center',
    gap: 6,
    fontSize: 13,
    fontWeight: 400,
    color: tokens.surfaceMutedForeground,
  },
  from: { marginBlockStart: 9, lineHeight: '20px' },
  cut: { overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' },
  unit: { marginInlineStart: 8, color: tokens.mutedForeground },
  about: {
    display: 'flex',
    flexWrap: 'wrap',
    columnGap: 12,
    fontSize: 13,
    color: tokens.mutedForeground,
  },
  near: { color: tokens.warningForeground },
  note: {
    marginBlockStart: 11,
    paddingBlock: 9,
    paddingInline: 11,
    borderRadius: 9,
    backgroundColor: tokens.surfaceInset,
    fontSize: 13,
    lineHeight: '20px',
  },
  noteAt: { color: tokens.mutedForeground },
  why: { overflowWrap: 'anywhere', textWrap: 'pretty' },
  still: { marginBlockStart: 11, fontSize: 13, color: tokens.mutedForeground },
  acts: {
    display: 'flex',
    flexWrap: 'wrap',
    justifyContent: 'flex-end',
    gap: 7,
    marginBlockStart: 13,
  },
  // about as tall as what comes in its place
  bones: { display: 'grid', minHeight: 84, alignContent: 'start', gap: 8, marginBlockStart: 12 },
})

type Shown = StaffRow['marks'][string]

function Told({
  work,
  told,
  code,
  mark,
  onDeed,
  onDone,
}: {
  work: Staff
  told: PersonDto
  code: StaffCode
  mark: Shown
  onDeed: (deed: StaffDeed) => void
  onDone: () => void
}) {
  const when = useWhen()
  const acts = useStaffActs(work)
  const { over, now } = work
  const { person } = told
  /** the standing that shows as this mark */
  const shows = mark === 'offered' ? 'offered' : mark === 'refused' ? 'refused' : 'held'
  const from = told.holdings.filter(
    (one) =>
      one.codes.some((each) => each.code === code && each.standing === shows) &&
      (mark !== 'temporary' || one.origin === 'explicit'),
  )
  const off = told.off.find((one) => one.code === code)
  const changes = told.changes.filter(
    (one) => one.codes.includes(code) && one.state === (mark === 'refused' ? 'refused' : 'pending'),
  )
  const refused = changes.find((one) => one.decided !== null)?.decided
  const only = from[0]?.codes.find((one) => one.code === code)?.since
  const day = (at: string) => when.moment(Date.parse(at))
  const said = (since: { readonly at: string; readonly by: string | null } | undefined) =>
    since === undefined ? '' : [day(since.at), since.by].filter((one) => one !== null).join(' ')
  const people = { whom: { userIds: [person.userId] }, many: 1, names: [person.name] }
  const ask = (deed: StaffDeed) => () => {
    onDeed(deed)
    onDone()
  }
  const accept = () => {
    acts.decide({
      act: 'accept',
      changes: { ids: changes.map(({ id }) => id) },
    })
    onDone()
  }
  const temporary = from.flatMap(({ sourceId, origin }) =>
    origin === 'explicit' && sourceId !== null ? [sourceId] : [],
  )
  const keys: readonly { name: string; go: () => void; strong?: boolean }[] =
    mark === 'held'
      ? [{ name: m.access_markOff(), go: ask({ kind: 'off', people, code }) }]
      : mark === 'temporary'
        ? [
            ...(over
              ? []
              : [
                  {
                    name: m.access_actExtended(),
                    go: ask({ kind: 'until' as const, appointments: { sourceIds: temporary } }),
                  },
                ]),
            {
              name: m.access_revokeKey(),
              go: ask({ kind: 'revoke', appointments: { sourceIds: temporary } }),
            },
          ]
        : over
          ? []
          : mark === 'off'
            ? [
                {
                  name: m.access_turnOn(),
                  go: () => {
                    acts.turnOn({ whom: people.whom, codes: [code] })
                    onDone()
                  },
                },
              ]
            : [
                ...(mark === 'offered'
                  ? [
                      {
                        name: m.access_markRefused(),
                        go: ask({
                          kind: 'refuse' as const,
                          changes: { ids: changes.map(({ id }) => id) },
                          many: changes.length,
                          only: changes.length === 1 ? changes[0]! : null,
                        }),
                      },
                    ]
                  : []),
                { name: m.access_accept(), go: accept, strong: mark === 'offered' },
              ]
  // an offer to whoever reads is theirs to take as anybody's is
  const may = !person.self || mark === 'offered' || mark === 'refused'
  return (
    <>
      {from.map((one) => (
        <div key={one.assignmentId} {...stylex.props(styles.from)}>
          <div {...stylex.props(styles.cut)}>
            {one.roleName}
            <span {...stylex.props(styles.unit)}>{unitWord(one)}</span>
          </div>
          <div {...stylex.props(styles.about)}>
            {mark !== 'temporary' && (
              <span>
                {one.origin === 'explicit' ? m.access_markTemporary() : m.access_markOrganization()}
              </span>
            )}
            <span
              {...stylex.props(
                one.until !== null && Date.parse(one.until) - now < WEEK && styles.near,
              )}
            >
              {mark === 'offered'
                ? said(only)
                : one.until === null
                  ? m.access_open()
                  : m.access_endsAt({ at: when.until(Date.parse(one.until)) })}
            </span>
          </div>
        </div>
      ))}
      {off !== undefined && mark === 'off' && (
        <div {...stylex.props(styles.note)}>
          <div {...stylex.props(styles.noteAt)}>
            {m.access_offAt({ at: day(off.at), by: off.by ?? '' })}
          </div>
          {off.reason !== null && <div {...stylex.props(styles.why)}>{off.reason}</div>}
        </div>
      )}
      {mark === 'refused' && refused != null && (
        <div {...stylex.props(styles.note)}>
          <div {...stylex.props(styles.noteAt)}>
            {m.access_refusedAt({ at: day(refused.at), by: refused.by ?? '' })}
          </div>
          {refused.reason !== null && <div {...stylex.props(styles.why)}>{refused.reason}</div>}
        </div>
      )}
      {!may && <div {...stylex.props(styles.still)}>{m.access_refusedSelf()}</div>}
      {may && keys.length > 0 && (
        <div {...stylex.props(styles.acts)}>
          {keys.map(({ name, go, strong = false }) => (
            <Button
              key={name}
              size="sm"
              variant={strong ? 'default' : 'outline'}
              disabled={acts.busy}
              onClick={go}
            >
              {name}
            </Button>
          ))}
        </div>
      )}
    </>
  )
}
const WEEK = 7 * 86_400_000

export function MarkWindow({
  work,
  person,
  code,
  mark,
  onDeed,
}: {
  work: Staff
  person: StaffPersonDto
  code: StaffCode
  mark: Shown
  onDeed: (deed: StaffDeed) => void
}) {
  const [open, setOpen] = useState(false)
  const query = useApiQuery(assessmentApi)
  const told = useQuery({
    ...query.assessment.getAccessPerson.queryOptions({
      params: { batchId: work.batch.id, userId: person.userId },
    }),
    enabled: open,
  })
  const label = `${person.name} ${codeName(code)} ${MARK_WORD[mark]()}`
  const inside: ReactNode =
    told.data === undefined ? (
      <div {...stylex.props(styles.bones)}>
        <Skeleton height={14} width="64%" />
        <Skeleton height={14} width="42%" />
      </div>
    ) : (
      <Told
        work={work}
        told={told.data}
        code={code}
        mark={mark}
        onDeed={onDeed}
        onDone={() => setOpen(false)}
      />
    )
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          type="button"
          data-mark-of={code}
          data-shows={mark}
          aria-label={label}
          {...stylex.props(mark === 'off' ? styles.off : styles.key, open && styles.open)}
        >
          {mark === 'off' ? m.access_offTag() : <Mark kind={mark} />}
        </button>
      </PopoverTrigger>
      <PopoverContent width={312} aria-label={label} xstyle={styles.window}>
        <div {...stylex.props(styles.head)}>
          {codeName(code)}
          {mark !== 'held' && (
            <span {...stylex.props(styles.state)}>
              <Mark kind={mark} size={19} />
              {MARK_WORD[mark]()}
            </span>
          )}
        </div>
        {inside}
      </PopoverContent>
    </Popover>
  )
}
