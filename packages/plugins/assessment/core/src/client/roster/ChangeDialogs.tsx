import { type ReactNode, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import * as stylex from '@stylexjs/stylex'
import { ArrowRightIcon } from 'lucide-react'
import { formatPlatformFailure as formatError } from '@qualy/web-i18n'
import * as commonMessages from '@qualy/web-i18n/messages'
import { useApi, useApiMutation, useApiQuery, useRunApi } from '@qualy/web-runtime'
import type { ApiError, ApiResult } from '@qualy/web-runtime/api'
import { useQuery } from '@qualy/web-runtime/query'
import { Feedback, Field, FormDialog } from '@qualy/ui/admin'
import { Button } from '@qualy/ui/button'
import { Textarea } from '@qualy/ui/textarea'
import { toast } from '@qualy/ui/toast'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { MAX_DECIDED, MAX_READMITTED } from '../../api/limits.ts'
import { assessmentApi } from '../api.ts'
import { inParts } from '../in-parts.ts'
import type { DeedOn } from './deeds.ts'
import { moveOf } from './moved-words.ts'
import type { MovedRow } from './use-roster.ts'
import * as m from '#messages'

// What is asked before something is done to the people of a round: whom it is
// about, what follows from it, and why it is done.

const styles = stylex.create({
  footer: { display: 'flex', justifyContent: 'flex-end', gap: 8 },
  notes: {
    display: 'flex',
    flexDirection: 'column',
    gap: 4,
    margin: 0,
    padding: 0,
    listStyle: 'none',
    fontSize: 13,
    lineHeight: '20px',
    color: tokens.surfaceMutedForeground,
  },
  box: {
    display: 'flex',
    maxHeight: 280,
    flexDirection: 'column',
    margin: 0,
    padding: 0,
    listStyle: 'none',
    overflowY: 'auto',
    borderWidth: 1,
    borderStyle: 'solid',
    borderColor: tokens.border,
    borderRadius: tokens.radiusMd,
  },
  one: {
    display: 'flex',
    minHeight: 40,
    alignItems: 'baseline',
    gap: 10,
    paddingBlock: 9,
    paddingInline: 12,
    borderBlockEndWidth: { default: 1, ':last-child': 0 },
    borderBlockEndStyle: 'solid',
    borderBlockEndColor: tokens.divider,
    fontSize: 14,
    lineHeight: '20px',
  },
  name: { flexShrink: 0, fontWeight: 500 },
  quiet: { color: tokens.mutedForeground, fontVariantNumeric: 'tabular-nums' },
  end: { marginInlineStart: 'auto', minWidth: 0, textAlign: 'end' },
  move: {
    display: 'grid',
    gridTemplateColumns: 'minmax(0, 5rem) minmax(0, 1fr) 16px minmax(0, 1fr)',
    alignItems: 'baseline',
    columnGap: 10,
  },
  arrow: { width: 14, height: 14, alignSelf: 'center', color: tokens.mutedForeground },
  due: { color: tokens.warningForeground },
  why: { display: 'block', fontSize: 13, color: tokens.mutedForeground },
})

/** as many of them as a dialog names before it says how many more there are */
const NAMED = 5

const REASON_MOST = 500

function Named({ chosen }: { chosen: DeedOn }) {
  if (chosen.many === 1) return null
  const shown = chosen.named.slice(0, chosen.many <= NAMED + 1 ? NAMED + 1 : NAMED)
  const rest = chosen.many - shown.length
  return (
    <ul data-testid="deed-people" {...stylex.props(styles.box)}>
      {shown.map((one) => (
        <li key={one.id} {...stylex.props(styles.one)}>
          <span {...stylex.props(styles.name)}>{one.name}</span>
          <span {...stylex.props(styles.quiet)}>{one.number}</span>
          <span {...stylex.props(styles.quiet, styles.end)}>{one.unit}</span>
        </li>
      ))}
      {rest > 0 && (
        <li {...stylex.props(styles.one, styles.quiet)}>{m.people_besides({ count: rest })}</li>
      )}
    </ul>
  )
}

const Notes = ({ notes }: { notes: readonly (string | null)[] }) => (
  <ul {...stylex.props(styles.notes)}>
    {notes.flatMap((note) => (note === null ? [] : [<li key={note}>{note}</li>]))}
  </ul>
)

/** the one it is about, where it is about one: said under the title, and not in a list of one */
const about = ({ many, named }: DeedOn): string | undefined => {
  const [one] = named
  return many !== 1 || one === undefined
    ? undefined
    : [one.name, one.unit].filter((part) => part !== '').join(m.records_comma())
}

function Asked({
  open,
  waits = false,
  title,
  description,
  reason,
  onReason,
  reasonHint,
  reasonName,
  act,
  busy,
  off = false,
  problem,
  onAct,
  onClose,
  children,
  notes,
}: {
  open: boolean
  /** what it comes to is still being asked for */
  waits?: boolean
  title: string
  description?: string | undefined
  reason: string
  onReason: (next: string) => void
  reasonName: string
  reasonHint: string
  act: string
  busy: boolean
  off?: boolean
  problem: string | null
  onAct: () => void
  onClose: () => void
  children?: ReactNode
  notes: ReactNode
}) {
  return (
    <FormDialog
      open={open}
      waits={waits}
      title={title}
      {...(description === undefined ? {} : { description })}
      onClose={onClose}
      footer={
        <div {...stylex.props(styles.footer)}>
          <Button variant="outline" onClick={onClose}>
            {commonMessages.action_cancel()}
          </Button>
          <Button disabled={busy || off} onClick={onAct}>
            {act}
          </Button>
        </div>
      }
    >
      {children}
      <Field label={reasonName}>
        {(id, control) => (
          <Textarea
            id={id}
            {...control}
            rows={2}
            maxLength={REASON_MOST}
            placeholder={reasonHint}
            value={reason}
            onChange={(event) => onReason(event.target.value)}
          />
        )}
      </Field>
      {notes}
      <Feedback message={problem} />
    </FormDialog>
  )
}

const given = (reason: string) => (reason.trim() === '' ? {} : { reason: reason.trim() })

export function RemoveDialog({
  open,
  batchId,
  begun,
  chosen,
  onClose,
  onDone,
}: {
  open: boolean
  batchId: string
  begun: boolean
  chosen: DeedOn
  onClose: () => void
  onDone: () => void
}) {
  const api = useApi(assessmentApi)
  const query = useApiQuery(assessmentApi)
  const queryClient = useQueryClient()
  const [reason, setReason] = useState('')
  const [problem, setProblem] = useState<string | null>(null)
  const input = { params: { batchId }, payload: { whom: chosen.whom } }
  // asked and changes nothing: what it ends is said before it is done
  const preview = useQuery({
    ...query.assessment.previewRemoval.queryOptions(input),
    enabled: open,
    staleTime: 0,
    gcTime: 0,
  })
  const told = preview.data
  const many = told?.people ?? chosen.many
  const act = useApiMutation({
    mutationFn: () =>
      api.assessment.removeParticipants({
        params: { batchId },
        payload: {
          whom: chosen.whom,
          ...(told === undefined ? {} : { stamp: told.stamp }),
          ...given(reason),
        },
      }),
    onSuccess: ({ removed }) => {
      toast.success(m.people_doneRemove({ count: removed }))
      onClose()
      onDone()
    },
    onError: (error) => {
      // the list finds somebody else by now: whom it is about is looked at again
      if (error._tag === 'ASSESSMENT_ROSTER_SELECTION_CHANGED') {
        setProblem(m.people_selectionChanged())
        void queryClient.invalidateQueries({
          queryKey: query.assessment.previewRemoval.key(input),
        })
        onDone()
      } else setProblem(formatError(error))
    },
  })
  const ends = (told?.drafts ?? 0) + (told?.held ?? 0)
  return (
    <Asked
      open={open}
      waits={preview.isPending}
      title={many === 1 ? m.people_removeOne() : m.people_removeMany({ count: many })}
      description={about(chosen)}
      reasonName={m.people_removeReason()}
      reasonHint={m.people_removeHint()}
      reason={reason}
      onReason={setReason}
      act={many === 1 ? m.people_remove() : m.people_removeKey({ count: many })}
      busy={act.isPending}
      off={told === undefined || many === 0}
      problem={problem ?? (preview.isError ? formatError(preview.error) : null)}
      onAct={() => {
        setProblem(null)
        act.mutate()
      }}
      onClose={onClose}
      notes={
        <Notes
          notes={[
            ends > 0
              ? m.people_removeEnds({ drafts: told?.drafts ?? 0, held: told?.held ?? 0 })
              : null,
            (told?.decided ?? 0) > 0
              ? m.people_removeKeeps({ count: told?.decided ?? 0 })
              : begun
                ? m.people_removeStops()
                : null,
            m.people_removeBack(),
          ]}
        />
      }
    >
      <Named chosen={{ ...chosen, many }} />
    </Asked>
  )
}

type Readmitted = ApiResult<typeof assessmentApi, 'assessment', 'readmitParticipants'>

const REFUSED: Readonly<Record<string, () => string>> = {
  'user-not-found': () => m.people_refusedGone(),
  'user-not-eligible': () => m.people_refusedOff(),
  'user-out-of-scope': () => m.people_refusedBeyond(),
  'not-found': () => m.people_refusedGone(),
}

export function ReadmitDialog({
  open,
  batchId,
  chosen,
  onClose,
  onDone,
}: {
  open: boolean
  batchId: string
  chosen: DeedOn
  onClose: () => void
  onDone: () => void
}) {
  const api = useApi(assessmentApi)
  const [reason, setReason] = useState('')
  const [problem, setProblem] = useState<string | null>(null)
  const run = useRunApi()
  const act = useApiMutation<
    { readonly readmitted: number; readonly not: readonly { readonly id: string; why: string }[] },
    ApiError<typeof assessmentApi, 'assessment', 'readmitParticipants'>,
    void
  >({
    mutationFn: async () => {
      const { done, left, stopped } = await inParts(
        chosen.named.map(({ id }) => id),
        MAX_READMITTED,
        (participantIds): Promise<Readmitted> =>
          run(
            api.assessment.readmitParticipants({
              params: { batchId },
              payload: { participantIds, ...given(reason) },
            }),
          ),
      )
      return {
        readmitted: done.reduce((sum, { readmitted }) => sum + readmitted, 0),
        not: [
          ...done.flatMap(({ refused }) =>
            refused.map(({ participantId, why }) => ({
              id: participantId,
              why: (REFUSED[why] ?? (() => m.people_refusedOther()))(),
            })),
          ),
          ...left.map((id) => ({ id, why: formatError(stopped) })),
        ],
      }
    },
    onSuccess: ({ readmitted, not }) => {
      if (readmitted > 0) onDone()
      if (not.length > 0) return
      toast.success(m.people_doneReadmit({ count: readmitted }))
      onClose()
    },
    onError: (error) => setProblem(formatError(error)),
  })
  const not = act.data?.not ?? []
  // where some of them could not be let back the dialog stays and says who, and why
  if (act.data !== undefined && not.length > 0)
    return (
      <FormDialog
        open={open}
        title={m.people_readmitPart({ done: act.data.readmitted, count: not.length })}
        onClose={onClose}
        footer={
          <div {...stylex.props(styles.footer)}>
            <Button onClick={onClose}>{commonMessages.action_close()}</Button>
          </div>
        }
      >
        <ul data-testid="not-done" {...stylex.props(styles.box)}>
          {not.map(({ id: participantId, why }) => {
            const one = chosen.named.find(({ id }) => id === participantId)
            return (
              <li key={participantId} {...stylex.props(styles.one)}>
                <span>
                  <span {...stylex.props(styles.name)}>{one?.name}</span>{' '}
                  <span {...stylex.props(styles.quiet)}>{one?.number}</span>
                  <span {...stylex.props(styles.why)}>{why}</span>
                </span>
              </li>
            )
          })}
        </ul>
      </FormDialog>
    )
  const one = chosen.many === 1
  return (
    <Asked
      open={open}
      title={one ? m.people_readmitOne() : m.people_readmitMany({ count: chosen.many })}
      description={about(chosen)}
      reasonName={m.placement_reason()}
      reasonHint={m.people_readmitHint()}
      reason={reason}
      onReason={setReason}
      act={one ? m.people_readmit() : m.people_readmitKey({ count: chosen.many })}
      busy={act.isPending}
      problem={problem}
      onAct={() => {
        setProblem(null)
        act.mutate()
      }}
      onClose={onClose}
      notes={<Notes notes={[m.people_readmitBrings(), m.people_readmitStands()]} />}
    >
      <Named chosen={chosen} />
    </Asked>
  )
}

export function PlacementDialog({
  open,
  batchId,
  kind,
  rows,
  onClose,
  onDone,
}: {
  open: boolean
  batchId: string
  kind: 'sync' | 'keep'
  rows: readonly MovedRow[]
  onClose: () => void
  onDone: () => void
}) {
  const api = useApi(assessmentApi)
  const [reason, setReason] = useState('')
  const [problem, setProblem] = useState<string | null>(null)
  // whoever is decided about already is not asked about again
  const [some, setSome] = useState(rows)
  const run = useRunApi()
  const act = useApiMutation<
    { readonly many: number; readonly left: readonly MovedRow[]; readonly stopped: unknown },
    ApiError<typeof assessmentApi, 'assessment', 'reconcileParticipantPlacements'>,
    void
  >({
    mutationFn: async () => {
      const { done, left, stopped } = await inParts(some, MAX_DECIDED, (part) =>
        run(
          api.assessment.reconcileParticipantPlacements({
            params: { batchId },
            payload: {
              // what was looked at goes back with the decision: somebody who has
              // moved on since is not taken anywhere nobody saw
              decisions: part.map((row) => ({
                participantId: row.participantId,
                observedFingerprint: row.observedFingerprint,
                decision: kind,
              })),
              ...given(reason),
            },
          }),
        ),
      )
      return { many: done.reduce((sum, { synced, kept }) => sum + synced + kept, 0), left, stopped }
    },
    onSuccess: ({ many: count, left, stopped }) => {
      toast.success(kind === 'sync' ? m.people_doneSync({ count }) : m.people_doneKeep({ count }))
      onDone()
      if (left.length === 0) return onClose()
      setSome(left)
      setProblem(formatError(stopped))
    },
    onError: (error) => {
      setProblem(formatError(error))
      if (error._tag === 'ASSESSMENT_PARTICIPANT_PLACEMENT_CHANGED') onDone()
    },
  })
  const many = some.length
  const one = many === 1
  const costly = some.filter((row) => (row.closedBySync ?? 0) > 0).length
  const typesOnly = some.every((row) => row.kind === 'type')
  const shown = some.slice(0, many <= NAMED + 1 ? NAMED + 1 : NAMED)
  return (
    <Asked
      open={open}
      title={
        kind === 'sync'
          ? one
            ? m.people_syncOne()
            : m.people_syncMany({ count: many })
          : one
            ? m.people_keepOne()
            : m.people_keepMany({ count: many })
      }
      reasonName={m.placement_reason()}
      reasonHint={kind === 'sync' ? m.people_syncHint() : m.people_keepHint()}
      reason={reason}
      onReason={setReason}
      act={
        kind === 'sync'
          ? one
            ? m.placement_sync()
            : m.people_syncKey({ count: many })
          : one
            ? m.people_keep()
            : m.people_keepKey({ count: many })
      }
      busy={act.isPending}
      problem={problem}
      onAct={() => {
        setProblem(null)
        act.mutate()
      }}
      onClose={onClose}
      notes={
        <Notes
          notes={
            kind === 'keep'
              ? [m.people_keepStays(), m.people_keepAgain()]
              : [
                  typesOnly ? m.people_syncTypes() : m.people_syncRoute(),
                  typesOnly ? null : m.people_syncRanks(),
                  costly > 0 ? m.people_syncCosts({ count: costly, all: many }) : null,
                ]
          }
        />
      }
    >
      <ul data-testid="deed-people" {...stylex.props(styles.box)}>
        {shown.map((row) => {
          const move = moveOf(row)
          return (
            <li key={row.participantId} {...stylex.props(styles.one, styles.move)}>
              <span {...stylex.props(styles.name)}>{row.displayName}</span>
              <span {...stylex.props(styles.quiet)}>{move.was}</span>
              <ArrowRightIcon
                role="img"
                aria-label={m.people_becomes()}
                {...stylex.props(styles.arrow)}
              />
              <span {...stylex.props(move.stuck && styles.due)}>
                {row.kind === 'above' ? move.nowAbove : move.now}
              </span>
            </li>
          )
        })}
        {many > shown.length && (
          <li {...stylex.props(styles.one, styles.quiet)}>
            {m.people_besides({ count: many - shown.length })}
          </li>
        )}
      </ul>
    </Asked>
  )
}
