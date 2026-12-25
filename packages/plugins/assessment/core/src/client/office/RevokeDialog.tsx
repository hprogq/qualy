import { useState } from 'react'
import * as stylex from '@stylexjs/stylex'
import { formatPlatformFailure as formatError } from '@qualy/web-i18n'
import * as commonMessages from '@qualy/web-i18n/messages'
import { useApi, useApiMutation, useRunApi } from '@qualy/web-runtime'
import type { ApiError, ApiResult } from '@qualy/web-runtime/api'
import { Feedback, Field, FormDialog } from '@qualy/ui/admin'
import { Button } from '@qualy/ui/button'
import { Textarea } from '@qualy/ui/textarea'
import { toast } from '@qualy/ui/toast'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { MAX_REVOKED } from '../../api/limits.ts'
import { assessmentApi } from '../api.ts'
import { sayEntryFailure } from '../entry/refusals.ts'
import { inParts } from '../in-parts.ts'
import { actAbout, actTitle } from './act-words.ts'
import type { OfficeDeed } from './deeds.ts'
import { whyRefused } from './refusal-words.ts'
import * as m from '#messages'

// Taking records back: one, several, or all that is left of what one act
// recorded. It always takes a reason, and the ones that could not be taken
// back are told by name.

const styles = stylex.create({
  footer: { display: 'flex', justifyContent: 'flex-end', gap: 8 },
  notes: {
    margin: 0,
    padding: 0,
    listStyle: 'none',
    fontSize: 13,
    lineHeight: '20px',
    color: tokens.surfaceMutedForeground,
  },
  refused: { margin: 0, padding: 0, maxHeight: 320, overflowY: 'auto', listStyle: 'none' },
  one: {
    paddingBlock: 9,
    borderBlockEndWidth: { default: 1, ':last-child': 0 },
    borderBlockEndStyle: 'solid',
    borderBlockEndColor: tokens.divider,
    lineHeight: '21px',
  },
  why: { fontSize: 13, color: tokens.mutedForeground },
})

type Revoke = Extract<OfficeDeed, { readonly kind: 'revoke' | 'revoke-act' }>
type Refused = ApiResult<typeof assessmentApi, 'assessment', 'revokeRecords'>['refused'][number]
type Failure =
  | ApiError<typeof assessmentApi, 'assessment', 'revokeRecords'>
  | ApiError<typeof assessmentApi, 'assessment', 'reverseAdministrativeRecord'>
  | ApiError<typeof assessmentApi, 'assessment', 'reverseAdministrativeImport'>

interface Done {
  readonly revoked: number
  readonly refused: readonly Refused[]
  /** what stopped it before all of them were dealt with */
  readonly stopped: unknown
}

const sayFailure = (error: Failure): string => {
  switch (error._tag) {
    case 'ASSESSMENT_ENTRY_ACTION_REFUSED':
      return sayEntryFailure(error, { formatError })
    case 'ASSESSMENT_BATCH_READ_ONLY':
      return m.error_batchReadOnly()
    case 'ASSESSMENT_ADMINISTRATIVE_IMPORT_NOT_FOUND':
    case 'ASSESSMENT_ADMINISTRATIVE_RECORD_NOT_FOUND':
      return m.office_actMissing()
    // some of it could not be taken back, so none of it was
    case 'ASSESSMENT_ADMINISTRATIVE_IMPORT_INVALID':
    case 'ASSESSMENT_ADMINISTRATIVE_RECORD_REFUSED':
      return m.office_actStands()
    case 'ASSESSMENT_BATCH_NOT_FOUND':
      return m.error_batchNotFound()
    default:
      return formatError(error)
  }
}

export function RevokeDialog({
  open,
  batchId,
  deed,
  onClose,
  onDone,
}: {
  open: boolean
  batchId: string
  deed: Revoke
  onClose: () => void
  /** some of it was taken back: whatever lists records has to be read again */
  onDone: () => void
}) {
  const api = useApi(assessmentApi)
  const run = useRunApi()
  const [reason, setReason] = useState('')
  const act = useApiMutation<Done, Failure, string>({
    mutationFn: async (why): Promise<Done> => {
      if (deed.kind === 'revoke-act') {
        const { id, kind } = deed.act
        const payload = { reason: why }
        const { affectedCount } =
          kind === 'imported'
            ? await run(
                api.assessment.reverseAdministrativeImport({ params: { importId: id }, payload }),
              )
            : await run(
                api.assessment.reverseAdministrativeRecord({
                  params: { operationId: id },
                  payload,
                }),
              )
        return { revoked: affectedCount, refused: [], stopped: null }
      }
      const { done, stopped } = await inParts(
        deed.on.map(({ entryId }) => entryId),
        MAX_REVOKED,
        (entryIds) =>
          run(
            api.assessment.revokeRecords({
              params: { batchId },
              payload: { entryIds, reason: why },
            }),
          ),
      )
      return {
        revoked: done.reduce((sum, { revoked }) => sum + revoked, 0),
        refused: done.flatMap(({ refused }) => refused),
        stopped,
      }
    },
    // the form it was sent from says why, beside the words it was sent with
    onError: () => {},
    onSuccess: ({ revoked, refused, stopped }) => {
      if (refused.length > 0 || stopped !== null) return
      toast.success(m.office_revokedMany({ count: revoked }))
      onClose()
    },
    onSettled: onDone,
  })
  const many = deed.kind === 'revoke' ? deed.on.length : deed.act.left
  const sole = deed.kind === 'revoke' && deed.on.length === 1 ? deed.on[0] : undefined
  const questions = deed.kind === 'revoke' ? new Set(deed.on.map(({ itemId }) => itemId)) : null
  const contested = deed.kind === 'revoke' ? deed.on.filter((one) => one.contested).length : 0
  const others = deed.kind === 'revoke' ? deed.others : 0
  const title =
    deed.kind === 'revoke-act'
      ? deed.act.kind === 'imported'
        ? m.office_revokeImport()
        : m.office_revokeAct()
      : sole !== undefined
        ? m.office_revoke()
        : m.office_revokeMany({ count: many })
  const about =
    deed.kind === 'revoke-act'
      ? [`${actTitle(deed.act)}`, deed.act.itemTitle, actAbout(deed.act)]
          .filter((one) => one !== '')
          .join(m.records_comma())
      : (sole?.says ??
        (questions?.size === 1
          ? deed.on[0]!.itemTitle
          : m.office_onQuestions({ count: questions?.size ?? 0 })))
  const { data } = act
  // where some of it could not be done the dialog stays and says which
  if (data !== undefined && (data.refused.length > 0 || data.stopped !== null))
    return (
      <FormDialog
        open={open}
        title={m.office_revokedPart({ done: data.revoked, count: many - data.revoked })}
        onClose={onClose}
        footer={
          <div {...stylex.props(styles.footer)}>
            <Button onClick={onClose}>{commonMessages.action_close()}</Button>
          </div>
        }
      >
        <ul data-testid="not-done" {...stylex.props(styles.refused)}>
          {data.refused.map(({ entryId, why }) => (
            <li key={entryId} {...stylex.props(styles.one)}>
              {deed.kind === 'revoke' && deed.on.find((one) => one.entryId === entryId)?.says}
              <div {...stylex.props(styles.why)}>{whyRefused(why)}</div>
            </li>
          ))}
        </ul>
        {data.stopped != null && <Feedback message={formatError(data.stopped)} />}
      </FormDialog>
    )
  const notes = [
    m.office_revokeKeeps(),
    contested > 0 ? m.office_revokeEnds({ count: contested }) : null,
    others > 0 ? m.office_revokeLeaves({ count: others }) : null,
  ].filter((one) => one !== null)
  return (
    <FormDialog
      open={open}
      title={title}
      description={about}
      onClose={onClose}
      footer={
        <div {...stylex.props(styles.footer)}>
          <Button variant="outline" onClick={onClose}>
            {commonMessages.action_cancel()}
          </Button>
          <Button
            disabled={act.isPending || reason.trim() === ''}
            onClick={() => act.mutate(reason.trim())}
          >
            {sole !== undefined ? m.office_revoke() : m.office_revokeKey({ count: many })}
          </Button>
        </div>
      }
    >
      <Field label={m.office_whyRevoked()} required>
        {(id, control) => (
          <Textarea
            id={id}
            {...control}
            rows={3}
            autoFocus
            maxLength={500}
            placeholder={m.office_whyRevokedHint()}
            value={reason}
            onChange={(event) => setReason(event.target.value)}
          />
        )}
      </Field>
      <ul {...stylex.props(styles.notes)}>
        {notes.map((note) => (
          <li key={note}>{note}</li>
        ))}
      </ul>
      <Feedback message={act.error === null ? null : sayFailure(act.error)} />
    </FormDialog>
  )
}
