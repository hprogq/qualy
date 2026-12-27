import { assertNever } from '@qualy/web-i18n'
import { useApiMutation, useApi, useRunApi } from '@qualy/web-runtime'
import { useState } from 'react'
import * as stylex from '@stylexjs/stylex'

import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { Feedback, FormDialog } from '@qualy/ui/admin'
import { Button } from '@qualy/ui/button'
import { toast } from '@qualy/ui/toast'
import { assessmentApi } from '../api.ts'
import { useWhen } from '@qualy/web-runtime/when'

import { EvidenceForm } from './EvidenceForm.tsx'
import type { EvidenceFieldSpec, EvidencePayload } from './evidence-spec.ts'
import { entryRefusalMessage } from './refusals.ts'
import { type EntryDto, type EntrySupplementDto } from './model.ts'
import * as commonMessages from '@qualy/web-i18n/messages'
import * as m from '#messages'

// Answering the reviewer's ask. The filing itself stays exactly as it was -
// the answer travels beside it, on the round that asked - which is why this
// dialog draws the ask's own pieces and nothing of the original form.

const styles = stylex.create({
  footer: {
    display: 'flex',
    justifyContent: 'flex-end',
    gap: 8,
  },
  body: {
    display: 'flex',
    flexDirection: 'column',
    gap: 16,
  },
  instructions: {
    borderLeftWidth: 2,
    borderLeftStyle: 'solid',
    borderLeftColor: tokens.border,
    paddingLeft: 10,
    fontSize: 14,
    lineHeight: 1.625,
  },
  due: {
    margin: 0,
    fontSize: 14,
    fontWeight: 500,
    color: tokens.warningForeground,
    fontVariantNumeric: 'tabular-nums',
  },
})

export function SupplementAnswerDialog({
  open,
  entry,
  supplement,
  onClose,
  onDone,
}: {
  /** false while it animates shut; it keeps drawing what it was showing */
  open: boolean
  entry: EntryDto
  supplement: EntrySupplementDto
  onClose: () => void
  onDone: () => void
}) {
  const api = useApi(assessmentApi)
  const run = useRunApi()
  const { moment } = useWhen()

  const [payload, setPayload] = useState<EvidencePayload>({})
  const [problem, setProblem] = useState<string | null>(null)

  // the ask's pieces drawn by the same form the filing uses, so a file
  // answer uploads and previews exactly like one
  const fields: readonly EvidenceFieldSpec[] = supplement.requirements.map((asked) => ({
    key: asked.key,
    type: asked.kind === 'file' ? 'attachment' : 'text',
    label: asked.label,
    required: asked.required,
    ...(asked.kind === 'file' ? { maxCount: 10 } : { maxLength: 2000 }),
  }))

  const doors = {
    prepare: (input: {
      batchId: string
      itemId: string
      filename: string
      declaredMime: string
      size: string
    }) => run(api.assessment.prepareAttachmentUpload({ payload: input })),
    complete: (reservationId: string) =>
      run(api.assessment.completeAttachmentUpload({ params: { reservationId } })),
  }

  const send = useApiMutation({
    mutationFn: () =>
      api.assessment.answerSupplement({
        params: { requestId: supplement.requestId },
        payload: { payload },
      }),
    onMutate: () => setProblem(null),
    onSuccess: () => {
      toast.success(m.entry_supplementSent())
      onDone()
    },
    onError: (error) => {
      let failure: string
      switch (error._tag) {
        case 'ASSESSMENT_BATCH_READ_ONLY':
          failure = m.error_batchReadOnly()
          break
        case 'ASSESSMENT_ENTRY_ACTION_REFUSED':
          failure = m.error_entryActionRefused()
          break
        case 'ASSESSMENT_ENTRY_PAYLOAD_INVALID':
          failure = m.error_entryPayloadInvalid()
          break
        case 'ASSESSMENT_REVIEW_CONFLICT':
          failure = m.error_reviewConflict()
          break
        case 'ASSESSMENT_REVIEW_NOT_FOUND':
          failure = m.error_reviewNotFound()
          break
        default:
          assertNever(error)
      }
      const refusal = entryRefusalMessage(error)
      setProblem(refusal === null ? failure : refusal())
    },
  })

  const [evidenceValid, setEvidenceValid] = useState(true)
  // a file still on its way up is not part of the answer yet
  const [uploading, setUploading] = useState(false)
  const ready = supplement.requirements.every((asked) => {
    if (!asked.required) return true
    const value = payload[asked.key]
    return asked.kind === 'file'
      ? Array.isArray(value) && value.length > 0
      : typeof value === 'string' && value.trim() !== ''
  })

  return (
    <FormDialog
      open={open}
      title={m.entry_supplementDialogTitle()}
      onClose={onClose}
      footer={
        <div {...stylex.props(styles.footer)}>
          <Button variant="outline" onClick={onClose}>
            {commonMessages.action_cancel()}
          </Button>
          <Button
            disabled={send.isPending || !ready || !evidenceValid || uploading}
            onClick={() => send.mutate()}
          >
            {m.entry_submit()}
          </Button>
        </div>
      }
    >
      <div {...stylex.props(styles.body)}>
        <p {...stylex.props(styles.instructions)}>{supplement.instructions}</p>
        {supplement.dueAt !== null && (
          <p {...stylex.props(styles.due)}>
            {m.deadline_at({ at: moment(Date.parse(supplement.dueAt)) })}
          </p>
        )}
        <EvidenceForm
          session={supplement.requestId}
          onValidityChange={setEvidenceValid}
          onBusyChange={setUploading}
          fields={fields}
          value={payload}
          onChange={setPayload}
          doors={doors}
          where={{ batchId: entry.batchId, itemId: entry.itemId }}
        />
        <Feedback message={problem} />
      </div>
    </FormDialog>
  )
}
