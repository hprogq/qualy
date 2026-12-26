import { useState } from 'react'
import * as stylex from '@stylexjs/stylex'
import { formatPlatformFailure as formatError } from '@qualy/web-i18n'
import * as commonMessages from '@qualy/web-i18n/messages'
import { Feedback, Field, FormDialog } from '@qualy/ui/admin'
import { Button } from '@qualy/ui/button'
import { Textarea } from '@qualy/ui/textarea'
import { toast } from '@qualy/ui/toast'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import type { ResponseRule } from '../../review/terms.ts'
import { DeadlineChoice } from '../deadline/DeadlineChoice.tsx'
import { deadlineSet, useDeadline, withinSent } from '../deadline/use-deadline.ts'
import { entryRefusalReason, sayEntryFailure } from '../entry/refusals.ts'
import type { Subject } from './deeds.ts'
import { useSeveral } from './use-several.ts'
import * as m from '#messages'

// Sending claims back to be put right, or having them looked at again: how
// many there are and how they stand, why, until when, and what follows. One
// claim is told by itself; what could not be done afterwards is told claim by
// claim, and not lost in a count.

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
  refused: {
    display: 'flex',
    maxHeight: 320,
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
    paddingBlock: 9,
    paddingInline: 12,
    borderBlockEndWidth: { default: 1, ':last-child': 0 },
    borderBlockEndStyle: 'solid',
    borderBlockEndColor: tokens.divider,
    fontSize: 14,
    lineHeight: '20px',
  },
  why: { fontSize: 13, color: tokens.mutedForeground },
})

/** so many take long enough for somebody to wonder how far it got */
const LONG = 50

interface Kind {
  readonly one: () => string
  readonly title: (count: number) => string
  readonly key: (count: number) => string
  readonly reason: () => string
  readonly hint: () => string
  readonly done: (count: number) => string
  readonly left: (count: number) => string
  readonly notDone: (inputs: { readonly done: number; readonly count: number }) => string
}

const KINDS: Readonly<Record<'return' | 'reopen', Kind>> = {
  return: {
    one: () => m.staff_returnEntry(),
    title: (count) => m.records_returnMany({ count }),
    key: (count) => m.records_returnKey({ count }),
    reason: () => m.records_returnReason(),
    hint: () => m.records_returnHint(),
    done: (count) => m.records_returned({ count }),
    left: (count) => m.records_returnLeft({ count }),
    notDone: (inputs) => m.records_returnPart(inputs),
  },
  reopen: {
    one: () => m.staff_reopenTitle(),
    title: (count) => m.records_reopenMany({ count }),
    key: (count) => m.records_reopenKey({ count }),
    reason: () => m.records_reopenReason(),
    hint: () => m.records_reopenHint(),
    done: (count) => m.records_reopened({ count }),
    left: (count) => m.records_reopenLeft({ count }),
    notDone: (inputs) => m.records_reopenPart(inputs),
  },
}

export function SendDialog({
  open,
  batchId,
  kind,
  on,
  others,
  rule,
  onClose,
  onDone,
}: {
  open: boolean
  batchId: string
  kind: 'return' | 'reopen'
  on: readonly Subject[]
  /** how many of the claims somebody took cannot have it done to them */
  others: number
  /** how the round gives somebody time; null where it sets no deadlines */
  rule: ResponseRule | null
  onClose: () => void
  /** some of them were dealt with: whatever lists claims has to be read again */
  onDone: () => void
}) {
  const [reason, setReason] = useState('')
  const deadline = useDeadline(kind === 'return' ? rule : null)
  const words = KINDS[kind]
  const { act, sent } = useSeveral(batchId, onDone)
  const [sole] = on
  const one = on.length === 1 && others === 0
  const standing = (stands: Subject['stands']) => on.filter((each) => each.stands === stands).length
  const passed = standing('passed')
  const counts = [
    passed > 0 ? m.records_ofPassed({ count: passed }) : null,
    standing('refused') > 0 ? m.records_ofRefused({ count: standing('refused') }) : null,
    standing('review') > 0 ? m.records_ofReview({ count: standing('review') }) : null,
  ].filter((each) => each !== null)
  const refused = act.data?.results.filter((each) => each.refused !== null) ?? []
  const done = (act.data?.results.length ?? 0) - refused.length
  // where some of it could not be done the dialog stays and says which
  const told = act.data !== undefined && (refused.length > 0 || act.data.stopped !== null)
  const why = (code: string) =>
    code === 'entry-not-found'
      ? m.records_gone()
      : (entryRefusalReason(code) ?? m.entry_refuseOther)()
  const send = () =>
    act.mutate(
      {
        kind,
        entryIds: on.map((each) => each.entryId),
        reason: reason.trim(),
        ...withinSent(deadline),
      },
      {
        onSuccess: ({ results, stopped }) => {
          if (stopped !== null || results.some((each) => each.refused !== null)) return
          toast.success(words.done(results.length))
          onClose()
        },
      },
    )
  if (told)
    return (
      <FormDialog
        open={open}
        title={words.notDone({ done, count: on.length - done })}
        onClose={onClose}
        footer={
          <div {...stylex.props(styles.footer)}>
            <Button onClick={onClose}>{commonMessages.action_close()}</Button>
          </div>
        }
      >
        <ul data-testid="not-done" {...stylex.props(styles.refused)}>
          {refused.map(({ entryId, refused: code }) => (
            <li key={entryId} {...stylex.props(styles.one)}>
              {on.find((each) => each.entryId === entryId)?.says}
              <div {...stylex.props(styles.why)}>{why(code!)}</div>
            </li>
          ))}
        </ul>
        {act.data?.stopped != null && <Feedback message={formatError(act.data.stopped)} />}
      </FormDialog>
    )
  const notes = [
    kind === 'return' && passed > 0 ? m.records_returnUncounts() : null,
    kind === 'reopen' ? m.records_reopenRoute() : null,
    kind === 'reopen' ? m.records_reopenKeeps() : null,
    others > 0 ? words.left(others) : null,
  ].filter((each) => each !== null)
  return (
    <FormDialog
      open={open}
      title={one ? words.one() : words.title(on.length)}
      description={one ? sole?.says : counts.join(m.records_comma())}
      onClose={onClose}
      footer={
        <div {...stylex.props(styles.footer)}>
          <Button variant="outline" onClick={onClose}>
            {commonMessages.action_cancel()}
          </Button>
          <Button
            disabled={act.isPending || reason.trim() === '' || !deadlineSet(deadline)}
            onClick={send}
          >
            {act.isPending && on.length > LONG
              ? m.records_progress({ done: sent, count: on.length })
              : one
                ? words.one()
                : words.key(on.length)}
          </Button>
        </div>
      }
    >
      <Field label={words.reason()} hint={words.hint()} required>
        {(id, control) => (
          <Textarea
            id={id}
            {...control}
            rows={3}
            autoFocus
            maxLength={kind === 'return' ? 500 : 2000}
            value={reason}
            onChange={(event) => setReason(event.target.value)}
          />
        )}
      </Field>
      {deadline !== null && rule !== null && (
        <DeadlineChoice
          deadline={deadline}
          overdue={m.deadline_overdueReturn()}
          noTime={m.deadline_noTimeToReturn({ min: rule.terms.min })}
        />
      )}
      {notes.length > 0 && (
        <ul {...stylex.props(styles.notes)}>
          {notes.map((note) => (
            <li key={note}>{note}</li>
          ))}
        </ul>
      )}
      <Feedback message={act.error === null ? null : sayEntryFailure(act.error, { formatError })} />
    </FormDialog>
  )
}
