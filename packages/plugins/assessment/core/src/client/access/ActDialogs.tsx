import { type ReactNode, useState } from 'react'
import * as stylex from '@stylexjs/stylex'
import { TriangleAlertIcon } from 'lucide-react'
import { formatPlatformFailure as formatError } from '@qualy/web-i18n'
import * as commonMessages from '@qualy/web-i18n/messages'
import { useApi, useApiMutation, useApiQuery } from '@qualy/web-runtime'
import { useQuery } from '@qualy/web-runtime/query'
import { Feedback, Field, FormDialog } from '@qualy/ui/admin'
import { Button } from '@qualy/ui/button'
import { Checkbox } from '@qualy/ui/checkbox'
import { Textarea } from '@qualy/ui/textarea'
import { toast } from '@qualy/ui/toast'
import { OutlineChoices } from '@qualy/ui/outline'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { assessmentApi } from '../api.ts'
import { useWhen } from '@qualy/web-runtime/when'
import { dutyName } from './change-words.ts'
import type { ChosenAppointments, People, StaffDeed } from './deeds.ts'
import { staffRefusal } from './refusals.ts'
import { UntilField } from './UntilField.tsx'
import type { DutyRefDto } from './dto.ts'
import type { Staff } from './use-staff.ts'
import { useUntil } from './use-until.ts'
import { codeName, codeNames, CODES, KIND_WORD, unitWord } from './words.ts'
import * as m from '#messages'

// What is asked before something is done about the staff of a round: whom and
// what it is about, which steps of review it leaves without anybody, and why
// it is done. Somebody else can be appointed first from the same place.

const styles = stylex.create({
  footer: { display: 'flex', justifyContent: 'flex-end', gap: 8 },
  key: { flexGrow: { default: 0, [breakpoints.phone]: 1 } },
  lines: {
    display: 'flex',
    flexDirection: 'column',
    margin: 0,
    padding: 0,
    listStyle: 'none',
    borderBlockStartWidth: 1,
    borderBlockStartStyle: 'solid',
    borderBlockStartColor: tokens.divider,
  },
  line: {
    display: 'flex',
    alignItems: 'baseline',
    gap: 12,
    paddingBlock: 10,
    borderBlockEndWidth: 1,
    borderBlockEndStyle: 'solid',
    borderBlockEndColor: tokens.divider,
    lineHeight: '22px',
  },
  name: { flexShrink: 0, fontWeight: 600 },
  says: { minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' },
  end: {
    flexShrink: 0,
    marginInlineStart: 'auto',
    fontSize: 13,
    color: tokens.surfaceMutedForeground,
    fontVariantNumeric: 'tabular-nums',
  },
  boxes: {
    display: 'flex',
    flexDirection: 'column',
    borderWidth: 1,
    borderStyle: 'solid',
    borderColor: tokens.border,
    borderRadius: tokens.radiusLg,
  },
  box: {
    display: 'flex',
    minHeight: { default: 42, [breakpoints.phone]: 48 },
    alignItems: 'center',
    gap: 11,
    paddingInline: 13,
    borderBlockEndWidth: { default: 1, ':last-child': 0 },
    borderBlockEndStyle: 'solid',
    borderBlockEndColor: tokens.divider,
    cursor: 'pointer',
  },
  lack: {
    display: 'flex',
    gap: 10,
    paddingBlock: 11,
    paddingInline: 13,
    borderRadius: tokens.radiusLg,
    fontSize: 14,
    lineHeight: '20px',
    color: tokens.warningForeground,
    backgroundColor: `color-mix(in oklab, ${tokens.warning} 10%, ${tokens.surface})`,
  },
  lackGlyph: { width: 16, height: 16, flexShrink: 0, marginBlockStart: 2 },
  lackHead: { fontWeight: 500 },
  cure: {
    display: 'block',
    marginBlockStart: 5,
    padding: 0,
    borderRadius: 4,
    fontWeight: 600,
    color: 'inherit',
    textDecorationLine: 'underline',
    textDecorationColor: `color-mix(in oklab, ${tokens.warningForeground} 35%, transparent)`,
    textUnderlineOffset: 4,
    outline: 'none',
    boxShadow: { default: 'none', ':focus-visible': `0 0 0 2px ${tokens.focusRing}` },
    cursor: 'pointer',
  },
  sums: { display: 'flex', flexDirection: 'column', gap: 2, margin: 0, lineHeight: '22px' },
  gain: { color: tokens.successForeground },
  quiet: { color: tokens.surfaceMutedForeground },
  note: { margin: 0, fontSize: 13, lineHeight: '20px', color: tokens.surfaceMutedForeground },
})

const REASON_MOST = 500
/** as many names as stand under a title */
const NAMED = 4

interface AskedProps {
  open: boolean
  /** what it is about is still being asked for */
  waits: boolean
  title: string
  about?: string | undefined
  act: string
  busy: boolean
  off?: boolean
  problem: string | null
  onAct: () => void
  onClose: () => void
  children: ReactNode
}
function Asked({
  open,
  waits,
  title,
  about,
  act,
  busy,
  off = false,
  problem,
  onAct,
  onClose,
  children,
}: AskedProps) {
  return (
    <FormDialog
      open={open}
      waits={waits}
      title={title}
      {...(about === undefined || about === '' ? {} : { description: about })}
      onClose={onClose}
      restfulFocus
      footer={
        <div {...stylex.props(styles.footer)}>
          <Button
            variant="outline"
            onClick={onClose}
            className={stylex.props(styles.key).className}
          >
            {commonMessages.action_cancel()}
          </Button>
          <Button
            disabled={busy || off}
            onClick={onAct}
            className={stylex.props(styles.key).className}
          >
            {act}
          </Button>
        </div>
      }
    >
      {children}
      <Feedback message={problem} />
    </FormDialog>
  )
}

function Reason({
  name,
  value,
  onChange,
}: {
  name: string
  value: string
  onChange: (next: string) => void
}) {
  return (
    <Field label={name}>
      {(id, control) => (
        <Textarea
          id={id}
          {...control}
          rows={2}
          maxLength={REASON_MOST}
          value={value}
          onChange={(event) => onChange(event.target.value)}
        />
      )}
    </Field>
  )
}
const given = (reason: string) => (reason.trim() === '' ? null : reason.trim())

const namesOf = ({ names, many }: People): string =>
  many > names.length || names.length > NAMED
    ? m.access_namesMany({ named: names.slice(0, NAMED).join(m.records_pause()), count: many })
    : names.join(m.records_pause())

/** the steps of review an act leaves without anybody, and the way to somebody else for them */
function Lack({
  empties,
  onAppoint,
}: {
  empties: readonly DutyRefDto[]
  onAppoint: (() => void) | null
}) {
  const [first] = empties
  if (first === undefined) return null
  const waiting = empties.reduce((sum, one) => sum + one.waiting, 0)
  return (
    <div role="status" data-testid="lack" {...stylex.props(styles.lack)}>
      <TriangleAlertIcon aria-hidden {...stylex.props(styles.lackGlyph)} />
      <span>
        <span {...stylex.props(styles.lackHead)}>
          {empties.length === 1
            ? m.access_leavesNobody({ unit: unitWord(first), step: first.steps[0] ?? '' })
            : m.access_leavesNobodyMany({
                units: empties.slice(0, NAMED).map(dutyName).join(m.records_pause()),
                count: empties.length,
              })}
        </span>
        {waiting > 0 && <div>{m.access_stopsClaims({ count: waiting })}</div>}
        {onAppoint !== null && (
          <button type="button" onClick={onAppoint} {...stylex.props(styles.cure)}>
            {m.access_appointFirst()}
          </button>
        )}
      </span>
    </div>
  )
}

interface DialogProps {
  open: boolean
  work: Staff
  onClose: () => void
  /** another act asked about instead */
  onDeed: (deed: StaffDeed) => void
}

/** somebody else for the steps an act would leave without anybody */
const instead = (work: Staff, empties: readonly DutyRefDto[]): StaffDeed | null => {
  const [first] = empties
  if (work.over || first === undefined) return null
  const same = empties.filter(({ steps }) => steps[0] === first.steps[0])
  return {
    kind: 'grant',
    begun: {
      ...(first.roleIds[0] === undefined ? {} : { roleId: first.roleIds[0] }),
      unitIds: same.flatMap(({ unitId }) => (unitId === null ? [] : [unitId])),
      duty:
        same.length === 1
          ? dutyName(first)
          : [first.steps[0] ?? '', m.access_unitsCount({ count: same.length })].join(
              m.records_comma(),
            ),
    },
  }
}

// ---- offers of the organization ----

export function DecideDialog({
  open,
  work,
  deed,
  onClose,
}: DialogProps & { deed: Extract<StaffDeed, { readonly kind: 'accept' | 'refuse' }> }) {
  const { batch, refresh } = work
  const api = useApi(assessmentApi)
  const query = useApiQuery(assessmentApi)
  const [reason, setReason] = useState('')
  const [problem, setProblem] = useState<string | null>(null)
  const params = { batchId: batch.id }
  const { kind, changes, only } = deed
  const accept = kind === 'accept'
  const preview = useQuery({
    ...query.assessment.previewAccessChanges.queryOptions({
      params,
      payload: { act: kind, changes },
    }),
    enabled: open,
    staleTime: 0,
    gcTime: 0,
  })
  const told = preview.data
  const many = told?.many ?? deed.many
  const act = useApiMutation({
    mutationFn: () =>
      api.assessment.decideAccessChanges({
        params,
        payload: { act: kind, changes, reason: given(reason) },
      }),
    onSuccess: ({ done }) => {
      toast.success(
        accept ? m.access_doneAccept({ count: done }) : m.access_doneRefuse({ count: done }),
      )
      onClose()
    },
    onError: (error) => setProblem(staffRefusal(error) ?? formatError(error)),
    onSettled: refresh,
  })
  return (
    <Asked
      open={open}
      waits={preview.isPending}
      title={accept ? m.access_acceptTitle() : m.access_refuseTitle()}
      about={only === null ? m.access_changesMany({ count: many }) : undefined}
      act={
        only !== null || many === 1
          ? accept
            ? m.access_accept()
            : m.access_markRefused()
          : accept
            ? m.access_acceptKey({ count: many })
            : m.access_refuseKey({ count: many })
      }
      busy={act.isPending}
      off={many === 0}
      problem={problem ?? (preview.isError ? formatError(preview.error) : null)}
      onAct={() => {
        setProblem(null)
        act.mutate()
      }}
      onClose={onClose}
    >
      {only === null && preview.isPending && <OutlineChoices />}
      <ul data-testid="deciding" {...stylex.props(styles.lines)}>
        {only !== null ? (
          <li {...stylex.props(styles.line)}>
            <span {...stylex.props(styles.name)}>{only.person.name}</span>
            <span {...stylex.props(styles.says)}>
              {[only.roleName, unitWord(only)].join(m.records_comma())}
            </span>
            <span {...stylex.props(styles.end)}>{KIND_WORD[only.kind]()}</span>
          </li>
        ) : (
          (told?.groups ?? []).map((group, at) => (
            <li key={at} {...stylex.props(styles.line)}>
              <span {...stylex.props(styles.name)}>{group.roleName}</span>
              <span {...stylex.props(styles.says)}>
                {[KIND_WORD[group.kind](), codeNames(group.codes).join(m.records_pause())].join(
                  m.records_comma(),
                )}
              </span>
              <span {...stylex.props(styles.end)}>{m.table_people({ count: group.people })}</span>
            </li>
          ))
        )}
      </ul>
      {accept ? (
        told !== undefined &&
        told.gains + told.unused > 0 && (
          <div {...stylex.props(styles.sums)}>
            {told.gains > 0 && (
              <span {...stylex.props(styles.gain)}>{m.access_gains({ count: told.gains })}</span>
            )}
            {told.unused > 0 && (
              <span {...stylex.props(styles.quiet)}>{m.access_unused({ count: told.unused })}</span>
            )}
          </div>
        )
      ) : (
        <>
          <Reason name={m.access_reason()} value={reason} onChange={setReason} />
          <p {...stylex.props(styles.note)}>{m.access_refuseSays()}</p>
        </>
      )}
    </Asked>
  )
}

// ---- turned off ----

export function TurnOffDialog({
  open,
  work,
  people,
  code,
  onClose,
  onDeed,
}: DialogProps & { people: People; code: string | null }) {
  const { batch, refresh } = work
  const api = useApi(assessmentApi)
  const query = useApiQuery(assessmentApi)
  const [reason, setReason] = useState('')
  const [picked, setPicked] = useState<readonly string[] | null>(code === null ? null : [code])
  const [problem, setProblem] = useState<string | null>(null)
  const params = { batchId: batch.id }
  // what there is to turn off is asked first; what that leaves without
  // anybody, once it is known which of it is meant
  const offered = useQuery({
    ...query.assessment.previewTurn.queryOptions({
      params,
      payload: { whom: people.whom, codes: [] },
    }),
    enabled: open && code === null,
    staleTime: 0,
  })
  const choices = offered.data?.codes ?? []
  // reviewing is what somebody is usually stopped from; the first there is where nobody does
  const usual =
    choices.find((one) => one.code === 'assessment.review.process')?.code ?? choices[0]?.code
  const codes = picked ?? (usual === undefined ? [] : [usual])
  const asked = useQuery({
    ...query.assessment.previewTurn.queryOptions({
      params,
      payload: { whom: people.whom, codes: [...codes].toSorted() },
    }),
    enabled: open && codes.length > 0,
    staleTime: 0,
    placeholderData: (before) => before,
  })
  const empties = asked.data?.empties ?? []
  const act = useApiMutation({
    mutationFn: () =>
      api.assessment.turnAccess({
        params,
        payload: { whom: people.whom, codes: [...codes], off: true, reason: given(reason) },
      }),
    onSuccess: ({ people: many }) => {
      toast.success(
        many === 1
          ? m.access_doneOff({ name: people.names[0] ?? '' })
          : m.access_doneOffMany({ count: many }),
      )
      onClose()
    },
    onError: (error) => setProblem(staffRefusal(error) ?? formatError(error)),
    onSettled: refresh,
  })
  const other = instead(work, empties)
  return (
    <Asked
      open={open}
      waits={(code === null && offered.isPending) || (codes.length > 0 && asked.isPending)}
      title={m.access_actOff()}
      about={namesOf(people)}
      act={m.access_markOff()}
      busy={act.isPending}
      off={codes.length === 0}
      problem={problem ?? (offered.isError ? formatError(offered.error) : null)}
      onAct={() => {
        setProblem(null)
        act.mutate()
      }}
      onClose={onClose}
    >
      {code !== null ? (
        <ul {...stylex.props(styles.lines)}>
          <li {...stylex.props(styles.line)}>
            <span {...stylex.props(styles.name)}>{codeName(code)}</span>
          </li>
        </ul>
      ) : offered.isPending ? (
        <OutlineChoices />
      ) : (
        <div
          role="group"
          aria-label={m.access_columnPermissions()}
          data-testid="turn-codes"
          {...stylex.props(styles.boxes)}
        >
          {CODES.flatMap((one) => {
            const choice = choices.find((each) => each.code === one)
            if (choice === undefined) return []
            return [
              <label key={one} {...stylex.props(styles.box)}>
                <Checkbox
                  checked={codes.includes(one)}
                  onCheckedChange={(on) =>
                    setPicked(on ? [...codes, one] : codes.filter((each) => each !== one))
                  }
                />
                {codeName(one)}
                {people.many > 1 && (
                  <span {...stylex.props(styles.end)}>
                    {m.table_people({ count: choice.many })}
                  </span>
                )}
              </label>,
            ]
          })}
        </div>
      )}
      <Reason name={m.access_offReason()} value={reason} onChange={setReason} />
      <Lack empties={empties} onAppoint={other === null ? null : () => onDeed(other)} />
      <p {...stylex.props(styles.note)}>{m.access_offSays()}</p>
    </Asked>
  )
}

// ---- appointments of the round's own ----

type Told = NonNullable<ReturnType<typeof useAppointments>['data']>
const useAppointments = (work: Staff, appointments: ChosenAppointments, open: boolean) => {
  const query = useApiQuery(assessmentApi)
  return useQuery({
    ...query.assessment.tellAppointments.queryOptions({
      params: { batchId: work.batch.id },
      payload: { appointments },
    }),
    enabled: open,
    staleTime: 0,
  })
}

/** the first of them, and how many more there are */
function Appointments({ told }: { told: Told | undefined }) {
  const when = useWhen()
  if (told === undefined) return <OutlineChoices rows={1} />
  const rest = told.many - told.appointments.length
  return (
    <ul data-testid="appointments" {...stylex.props(styles.lines)}>
      {told.appointments.map((one) => (
        <li key={one.sourceId} {...stylex.props(styles.line)}>
          <span {...stylex.props(styles.name)}>{one.person.name}</span>
          <span {...stylex.props(styles.says)}>
            {[one.roleName, unitWord(one)].join(m.records_comma())}
          </span>
          <span {...stylex.props(styles.end)}>
            {one.until === null
              ? m.access_untilEnd()
              : m.access_endsAt({ at: when.until(Date.parse(one.until)) })}
          </span>
        </li>
      ))}
      {rest > 0 && (
        <li {...stylex.props(styles.line, styles.quiet)}>{m.access_moreItems({ count: rest })}</li>
      )}
    </ul>
  )
}

export function RevokeDialog({
  open,
  work,
  appointments,
  onClose,
  onDeed,
}: DialogProps & { appointments: ChosenAppointments }) {
  const api = useApi(assessmentApi)
  const [problem, setProblem] = useState<string | null>(null)
  const asked = useAppointments(work, appointments, open)
  const told = asked.data
  const act = useApiMutation({
    mutationFn: () =>
      api.assessment.revokeAppointments({
        params: { batchId: work.batch.id },
        payload: { appointments },
      }),
    onSuccess: ({ done }) => {
      toast.success(m.access_doneRevoke({ count: done }))
      onClose()
    },
    onError: (error) => setProblem(staffRefusal(error) ?? formatError(error)),
    onSettled: work.refresh,
  })
  const other = instead(work, told?.empties ?? [])
  return (
    <Asked
      open={open}
      waits={asked.isPending}
      title={m.access_actDismissed()}
      act={m.access_revokeKey()}
      busy={act.isPending}
      off={told === undefined || told.many === 0}
      problem={
        problem ??
        (asked.isError
          ? formatError(asked.error)
          : told?.many === 0
            ? m.access_refusedGone()
            : null)
      }
      onAct={() => {
        setProblem(null)
        act.mutate()
      }}
      onClose={onClose}
    >
      <Appointments told={told} />
      <Lack empties={told?.empties ?? []} onAppoint={other === null ? null : () => onDeed(other)} />
      <p {...stylex.props(styles.note)}>{m.access_revokeSays()}</p>
    </Asked>
  )
}

export function UntilDialog({
  open,
  work,
  appointments,
  onClose,
}: DialogProps & { appointments: ChosenAppointments }) {
  const api = useApi(assessmentApi)
  const [problem, setProblem] = useState<string | null>(null)
  const asked = useAppointments(work, appointments, open)
  const told = asked.data
  const until = useUntil(work.batch.id, 'stage')
  const act = useApiMutation({
    mutationFn: () =>
      api.assessment.extendAppointments({
        params: { batchId: work.batch.id },
        payload: { appointments, until: until.until },
      }),
    onSuccess: () => {
      toast.success(m.access_doneUntil())
      onClose()
    },
    onError: (error) => setProblem(staffRefusal(error) ?? formatError(error)),
    onSettled: work.refresh,
  })
  return (
    <Asked
      open={open}
      waits={asked.isPending}
      title={m.access_actExtended()}
      act={m.access_adjustKey()}
      busy={act.isPending}
      off={told === undefined || told.many === 0 || until.wrong}
      problem={
        problem ??
        (asked.isError
          ? formatError(asked.error)
          : told?.many === 0
            ? m.access_refusedGone()
            : null)
      }
      onAct={() => {
        setProblem(null)
        act.mutate()
      }}
      onClose={onClose}
    >
      <Appointments told={told} />
      <UntilField until={until} />
    </Asked>
  )
}
