import { useState } from 'react'
import * as stylex from '@stylexjs/stylex'

import { Field, FormDialog } from '@qualy/ui/admin'
import { Button } from '@qualy/ui/button'
import { Textarea } from '@qualy/ui/textarea'
import * as commonMessages from '@qualy/web-i18n/messages'
import type { ResponseRule, ResponseWithin } from '../../review/terms.ts'
import { DeadlineChoice } from '../deadline/DeadlineChoice.tsx'
import { deadlineSet, useDeadline, withinSent } from '../deadline/use-deadline.ts'
import * as m from '#messages'

// Why a running round changed.
//
// The api refuses a scoring-semantic change on a live round without one, and
// the sentence is read later by people reconstructing why a result moved. It
// is asked at the moment of saving rather than parked in the form, where it
// reads as one more optional field and is filled in with a shrug.

const styles = stylex.create({
  footer: {
    display: 'flex',
    justifyContent: 'flex-end',
    gap: 8,
  },
})

export function ReasonDialog({
  open,
  title,
  description,
  confirmLabel,
  busy,
  time,
  onConfirm,
  onClose,
}: {
  /** false while it animates shut; it keeps drawing what it was showing */
  open: boolean
  title: string
  description: string
  /**
   * The act, in its own words. Defaults to saving, which is what the
   * question editor is doing; a dialog that sends a claim back to somebody
   * is not saving anything, and a button that says so reads as the wrong
   * act at the moment of committing to it.
   */
  confirmLabel?: string
  busy: boolean
  /** the act gives somebody time to do something: how much, and what if they do not */
  time?: {
    /** how the round gives it; null where it sets no deadlines */
    readonly rule: ResponseRule | null
    readonly overdue: string
    readonly noTime: string
  }
  onConfirm: (reason: string, given: { readonly within?: ResponseWithin }) => void
  onClose: () => void
}) {
  const [reason, setReason] = useState('')
  const deadline = useDeadline(time?.rule ?? null)

  return (
    <FormDialog
      open={open}
      title={title}
      description={description}
      onClose={onClose}
      footer={
        <div {...stylex.props(styles.footer)}>
          <Button variant="outline" onClick={onClose}>
            {commonMessages.action_cancel()}
          </Button>
          <Button
            disabled={busy || reason.trim() === '' || !deadlineSet(deadline)}
            onClick={() => onConfirm(reason.trim(), withinSent(deadline))}
          >
            {confirmLabel ?? m.entry_save()}
          </Button>
        </div>
      }
    >
      <Field label={m.items_fieldReason()} required>
        {(id, control) => (
          <Textarea
            id={id}
            {...control}
            rows={3}
            autoFocus
            value={reason}
            onChange={(event) => setReason(event.target.value)}
          />
        )}
      </Field>
      {time !== undefined && deadline !== null && (
        <DeadlineChoice deadline={deadline} overdue={time.overdue} noTime={time.noTime} />
      )}
    </FormDialog>
  )
}
