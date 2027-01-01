import { useState } from 'react'
import * as stylex from '@stylexjs/stylex'
import { useQueryClient } from '@tanstack/react-query'
import type { Effect } from 'effect'
import { selectKey } from '@qualy/i18n-contract'
import { assertNever, type UseCaseApiFailure } from '@qualy/web-i18n'
import * as commonMessages from '@qualy/web-i18n/messages'
import { UiSlot, useApi, useApiMutation, useApiQuery, usePageNavigate } from '@qualy/web-runtime'
import { ConfirmDialog, Feedback } from '@qualy/ui/admin'
import { Button } from '@qualy/ui/button'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { marks } from '@qualy/ui/theme/marks.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { toast } from '@qualy/ui/toast'
import { endingAdviceSlot } from '../../surfaces.ts'
import { assessmentApi } from '../api.ts'
import { ReopenDialog } from '../batch/ReopenDialog.tsx'
import { type BatchStanding, standingOf } from '../batch/standing.ts'
import { useWhen } from '@qualy/web-runtime/when'
import type { BatchDto } from '../phase/model.ts'
import { planRefusalWords, refusalsOf } from '../refusals.ts'
import { Condition } from './Condition.tsx'
import type { BatchSettingsDto } from './use-reasons.ts'
import * as m from '#messages'

// Where the round stands, from draft to ended, and the one thing that can
// happen to it next: a draft can be deleted, a running round ended once
// nothing is left open in it, an ended one opened again.

const styles = stylex.create({
  steps: {
    display: 'grid',
    gridTemplateColumns: 'repeat(4, minmax(0, 1fr))',
    columnGap: 3,
    margin: 0,
    padding: 0,
    listStyleType: 'none',
  },
  pieces: { display: 'flex', height: 14, alignItems: 'flex-end', gap: 3, overflow: 'hidden' },
  piece: {
    height: 10,
    flexGrow: 1,
    flexShrink: 1,
    flexBasis: '0%',
    borderRadius: 1.5,
    backgroundColor: marks.ahead,
  },
  first: { height: 14 },
  // twenty of them in a quarter of a phone would be a grey smear
  spare: { display: { default: 'block', [breakpoints.phone]: 'none' } },
  past: { backgroundColor: marks.past },
  now: { backgroundColor: marks.settled },
  over: { backgroundColor: tokens.foreground },
  name: {
    marginBlockStart: 7,
    fontSize: { default: 14, [breakpoints.phone]: 13 },
    lineHeight: '22px',
    color: tokens.mutedForeground,
  },
  reached: { color: tokens.foreground },
  here: { fontWeight: 600 },
  when: {
    minHeight: 20,
    fontSize: { default: 13, [breakpoints.phone]: 12 },
    lineHeight: '20px',
    color: tokens.mutedForeground,
    fontVariantNumeric: 'tabular-nums',
  },
  // a quarter of a phone holds a day, not the minute as well
  minute: { display: { default: 'inline', [breakpoints.phone]: 'none' } },
  act: { maxWidth: 620, marginBlockStart: 28 },
  title: { margin: 0, fontSize: 16, lineHeight: '24px', fontWeight: 600 },
  says: {
    marginBlockStart: 2,
    marginBlockEnd: 12,
    fontSize: 14,
    lineHeight: '22px',
    color: tokens.surfaceMutedForeground,
    textWrap: 'var(--q-tidy-wrap)',
  },
  conditions: {
    margin: 0,
    marginBlockEnd: 16,
    padding: 0,
    listStyleType: 'none',
    borderBlockStartWidth: 1,
    borderBlockStartStyle: 'solid',
    borderBlockStartColor: tokens.divider,
  },
  key: {
    width: { default: 'auto', [breakpoints.phone]: '100%' },
    height: { default: 36, [breakpoints.phone]: 48 },
  },
})

const STEPS: readonly { readonly standing: BatchStanding; readonly name: () => string }[] = [
  { standing: 'draft', name: m.status_draft },
  { standing: 'pending', name: m.status_pending },
  { standing: 'active', name: m.status_active },
  { standing: 'archived', name: m.status_archived },
]

const PIECES = 20

function Steps({ standing, settings }: { standing: BatchStanding; settings: BatchSettingsDto }) {
  const { day, time } = useWhen()
  const at: Record<BatchStanding, string | null> = {
    draft: settings.created.at,
    pending: settings.scheduledAt,
    active: settings.startsAt,
    archived: settings.endedAt,
  }
  const here = STEPS.findIndex((step) => step.standing === standing)
  return (
    <ol data-standing={standing} {...stylex.props(styles.steps)}>
      {STEPS.map((step, index) => {
        const when = at[step.standing]
        return (
          <li
            key={step.standing}
            aria-current={index === here ? 'step' : undefined}
            data-step={step.standing}
          >
            <span aria-hidden {...stylex.props(styles.pieces)}>
              {Array.from({ length: PIECES }, (_, piece) => (
                <span
                  key={piece}
                  {...stylex.props(
                    styles.piece,
                    piece === 0 && styles.first,
                    piece > 10 && styles.spare,
                    index < here && styles.past,
                    index === here && (standing === 'archived' ? styles.over : styles.now),
                  )}
                />
              ))}
            </span>
            <div
              {...stylex.props(
                styles.name,
                index <= here && styles.reached,
                index === here && styles.here,
              )}
            >
              {step.name()}
            </div>
            <div {...stylex.props(styles.when)}>
              {when === null ? null : (
                <time dateTime={when}>
                  {day(Date.parse(when))}
                  <span {...stylex.props(styles.minute)}> {time(Date.parse(when))}</span>
                </time>
              )}
            </div>
          </li>
        )
      })}
    </ol>
  )
}

export function StatePanel({
  batch,
  settings,
  bypass,
}: {
  batch: BatchDto
  settings: BatchSettingsDto
  /** a move nobody is asked about: a deleted round has no changes worth keeping */
  bypass: <A>(move: () => A) => A
}) {
  const api = useApi(assessmentApi)
  const query = useApiQuery(assessmentApi)
  const queryClient = useQueryClient()
  const navigate = usePageNavigate()
  const { moment } = useWhen()
  const [asking, setAsking] = useState<'end' | 'reopen' | 'delete' | null>(null)
  const [refused, setRefused] = useState<string | null>(null)
  const params = { batchId: batch.id }
  const standing = standingOf(batch.status, batch.currentPhaseId)
  const { lastStage, unsettled } = settings.ending
  const ready = lastStage?.entered === true && unsettled === 0

  // the plan answers with its own reasons; anything else is a sentence of ours
  const said = (
    error: UseCaseApiFailure<
      Effect.Error<
        ReturnType<typeof api.assessment.setBatchStatus | typeof api.assessment.deleteBatch>
      >
    >,
  ) => {
    const refusals = refusalsOf(error)
    if (refusals.length > 0) {
      return refusals.map((refusal) => planRefusalWords(refusal.reason)).join(' ')
    }
    switch (error._tag) {
      case 'ASSESSMENT_BATCH_NOT_FOUND':
        return m.error_batchNotFound()
      case 'ASSESSMENT_BATCH_NO_PARTICIPANTS':
        return m.error_batchNoParticipants()
      case 'ASSESSMENT_BATCH_STATUS_INVALID':
        return m.error_batchStatusInvalid({
          refusal: selectKey(error.refusal ?? 'other'),
          openRounds: error.openRounds ?? 0,
        })
      case 'ASSESSMENT_PLAN_INVALID':
        return m.error_planInvalid()
      default:
        return assertNever(error)
    }
  }
  const settled = () => queryClient.invalidateQueries({ queryKey: query.assessment.key() })
  const failed = (error: Parameters<typeof said>[0]) => {
    setAsking(null)
    setRefused(said(error))
    // whatever stood in the way is what the page should be showing
    void settled()
  }
  const move = useApiMutation({
    mutationFn: (
      payload:
        | { readonly status: 'archived' }
        | { readonly status: 'active'; readonly reason: string; readonly displayName: string },
    ) =>
      api.assessment.setBatchStatus({
        params,
        payload:
          payload.status === 'archived'
            ? payload
            : {
                status: 'active',
                reason: payload.reason,
                phase: { displayName: payload.displayName },
                // the new stage begins now: there is nothing it waits for,
                // and the plan is where it would be given a time
                plannedEntryAt: null,
              },
      }),
    onMutate: () => setRefused(null),
    onSuccess: async (_, { status }) => {
      toast.success(status === 'archived' ? m.toast_batchArchived() : m.toast_batchReopened())
      await settled()
      setAsking(null)
    },
    onError: failed,
  })
  const remove = useApiMutation({
    mutationFn: () => api.assessment.deleteBatch({ params }),
    onMutate: () => setRefused(null),
    onSuccess: () => {
      toast.success(m.toast_batchDeleted())
      setAsking(null)
      bypass(() => navigate('assessment/batches', { replace: true }))
      void settled()
    },
    onError: failed,
  })

  return (
    <div>
      <Steps standing={standing} settings={settings} />
      <Feedback message={refused} />
      {(standing === 'active' || standing === 'pending') && (
        <section aria-labelledby="settings-end" {...stylex.props(styles.act)}>
          <h3 id="settings-end" {...stylex.props(styles.title)}>
            {m.action_archive()}
          </h3>
          <p {...stylex.props(styles.says)}>{m.settings_endSays()}</p>
          <ul {...stylex.props(styles.conditions)}>
            <Condition
              name={m.settings_endLastStage()}
              state={lastStage?.entered === true ? 'met' : 'unmet'}
            >
              {lastStage === null
                ? m.settings_endNoStage()
                : lastStage.at === null
                  ? m.settings_endStageUnset({ name: lastStage.name })
                  : m.settings_endStageAt({
                      name: lastStage.name,
                      at: moment(Date.parse(lastStage.at)),
                    })}
            </Condition>
            <Condition name={m.settings_endSettled()} state={unsettled === 0 ? 'met' : 'unmet'}>
              {unsettled === 0
                ? m.settings_endNoneOpen()
                : m.settings_endOpen({ count: unsettled })}
            </Condition>
            <UiSlot token={endingAdviceSlot} context={{ batchId: batch.id }} />
          </ul>
          <Button
            disabled={!ready || !batch.manageable}
            onClick={() => setAsking('end')}
            className={stylex.props(styles.key).className}
          >
            {m.action_archive()}
          </Button>
        </section>
      )}
      {standing === 'archived' && (
        <section aria-labelledby="settings-reopen" {...stylex.props(styles.act)}>
          <h3 id="settings-reopen" {...stylex.props(styles.title)}>
            {m.action_reopen()}
          </h3>
          <p {...stylex.props(styles.says)}>{m.action_reopenBody()}</p>
          <Button
            variant="outline"
            disabled={!batch.manageable}
            onClick={() => setAsking('reopen')}
            className={stylex.props(styles.key).className}
          >
            {m.action_reopen()}
          </Button>
        </section>
      )}
      {standing === 'draft' && (
        <section aria-labelledby="settings-delete" {...stylex.props(styles.act)}>
          <h3 id="settings-delete" {...stylex.props(styles.title)}>
            {m.action_delete()}
          </h3>
          <p {...stylex.props(styles.says)}>{m.settings_deleteSays()}</p>
          <Button
            variant="outline"
            disabled={!batch.manageable}
            onClick={() => setAsking('delete')}
            className={stylex.props(styles.key).className}
          >
            {m.action_delete()}
          </Button>
        </section>
      )}

      <ConfirmDialog
        open={asking === 'end'}
        title={m.action_archive()}
        description={m.settings_endConfirm()}
        confirmLabel={m.action_archive()}
        cancelLabel={commonMessages.action_cancel()}
        pending={move.isPending}
        onConfirm={() => move.mutate({ status: 'archived' })}
        onCancel={() => setAsking(null)}
      />
      <ConfirmDialog
        open={asking === 'delete'}
        title={m.action_delete()}
        description={m.settings_deleteConfirm()}
        confirmLabel={m.action_delete()}
        cancelLabel={commonMessages.action_cancel()}
        pending={remove.isPending}
        tone="destructive"
        onConfirm={() => remove.mutate()}
        onCancel={() => setAsking(null)}
      />
      <ReopenDialog
        open={asking === 'reopen'}
        pending={move.isPending}
        onCancel={() => setAsking(null)}
        onReopen={(input) => move.mutate({ status: 'active', ...input })}
      />
    </div>
  )
}
