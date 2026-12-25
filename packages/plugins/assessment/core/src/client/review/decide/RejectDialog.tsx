import * as stylex from '@stylexjs/stylex'
import { type ReactNode, useEffect, useRef, useState } from 'react'
import { Field, FormDialog } from '@qualy/ui/admin'
import { Button } from '@qualy/ui/button'
import { Checkbox } from '@qualy/ui/checkbox'
import { Kbd, KbdGroup } from '@qualy/ui/kbd'
import { Textarea } from '@qualy/ui/textarea'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { useLocale } from '@qualy/web-i18n'
import * as commonMessages from '@qualy/web-i18n/messages'
import { usePickerWords } from '@qualy/web-i18n/picker-words'
import * as m from '#messages'
import { answerOf, displayValueOf, fieldsOf } from '../../entry/model.ts'
import { DraftNote } from '../DraftNote.tsx'
import type { ReviewDto } from '../model.ts'
import { useFinePointer } from '../pointer.ts'
import { type DraftReceipt, stageDraftId, useLocalDraft } from '../use-draft.ts'
import { DecisionSheet } from './DecisionSheet.tsx'
import { FieldRow } from './FieldRow.tsx'
import { type OfferedReason, ReasonPicker } from './ReasonPicker.tsx'
import { decideStyles, recognitionStyles } from './styles.ts'
import { materializeSuggestion, suggestionDraftInvalid, suggestionDraftsOf } from './suggestion.ts'
import { type WordedDecision, WORDS_MAX } from './worded.ts'

// Refusing a claim, with a reason and, where it helps, what it should say.

// The two decisions that carry a word: sending back, and escalating. Each
// dialog collects the word (and the picked reason when the batch configured
// a list), and hands one staged decision back to the workbench - the same
// undo window applies to these as to a plain approval.

/**
 * Each verdict key's resting ground, named once.
 *
 * Named because it is written twice - the solid wears it, and the lift has to
 * restate it - and two copies of a colour are two colours waiting to differ.
 */
const RESTING = {
  approve: `color-mix(in oklab, ${tokens.success} 80%, black)`,
  reject: `color-mix(in oklab, ${tokens.danger} 80%, black)`,
  escalate: `color-mix(in oklab, ${tokens.primary} 90%, transparent)`,
} as const

const styles = stylex.create({
  rejectSolid: {
    backgroundColor: RESTING.reject,
    color: 'white',
  },
  rejectLift: {
    backgroundColor: {
      default: RESTING.reject,
      ':hover': `color-mix(in oklab, ${tokens.danger} 70%, black)`,
    },
  },
  suggestToggle: {
    display: 'flex',
    alignItems: 'center',
    gap: 8,
    fontSize: 14,
    fontWeight: 500,
  },
  suggestGrid: {
    display: 'grid',
    gridTemplateColumns: '8rem minmax(0, 1fr) minmax(0, 1fr)',
    alignItems: 'center',
    columnGap: 16,
    rowGap: 8,
    borderTopWidth: 1,
    borderTopStyle: 'solid',
    borderTopColor: tokens.border,
    paddingTop: 12,
  },
  gridFoot: {
    gridColumn: 'span 3 / span 3',
    paddingTop: 4,
  },
})

/**
 * Sending a submission back (1c): a picked reason, a required word, and -
 * when the reviewer has something concrete to offer - a field-by-field
 * suggestion beside what was filed. The suggestion may rearrange answers,
 * never grow the evidence, so attachment fields are not here at all.
 */
export function RejectDialog({
  open,
  review,
  draftStage,
  reasons,
  caution,
  initial,
  onClose,
  onConfirm,
}: {
  /** false while it animates shut; it keeps drawing what it was showing */
  open: boolean
  review: ReviewDto
  draftStage?: { route: string; stageId: string }
  reasons: readonly OfferedReason[]
  /** a last quiet word above the act - faces that matter, still unread */
  caution?: ReactNode
  /** what the last attempt said, when it came back unsent */
  initial?: WordedDecision
  onClose: () => void
  onConfirm: (decision: WordedDecision, receipt?: Promise<DraftReceipt | null>) => void
}) {
  const locale = useLocale()
  const pickerWords = usePickerWords()
  const fine = useFinePointer()
  const [reasonId, setReasonId] = useState(initial?.reasonId ?? '')
  const [comment, setComment] = useState(initial?.comment ?? '')
  const fields = fieldsOf(review.form.formConfig).filter((field) => field.type !== 'attachment')
  const filed = (review.revision.payload ?? {}) as Record<string, unknown>
  // advice goes to the person who filed, so it is offered only where this
  // rejection actually reaches them: a word that moves the round on to the
  // next judge carries none, and the server refuses the whole rejection
  // rather than quietly dropping the words somebody wrote
  const maySuggest = fields.length > 0 && review.actions.rejectionReturns
  // empty means "keep theirs": only what the reviewer actually typed becomes
  // part of the suggestion, so a box left alone never overwrites anything.
  // A send-back that came back unsent reopens with its advice as well as
  // its words: the fields it changed, as they were typed.
  const [suggested, setSuggested] = useState<Record<string, string>>(() =>
    suggestionDraftsOf(fields, filed, initial?.suggestedPayload),
  )
  const [suggesting, setSuggesting] = useState(() => Object.keys(suggested).length > 0)
  const commentBox = useRef<HTMLTextAreaElement | null>(null)
  // a reason switched off since it was picked is not one any more
  const reason = reasons.some((one) => one.id === reasonId) ? reasonId : ''
  const ready = comment.trim() !== '' && (reasons.length === 0 || reason !== '')
  const draft = useLocalDraft<{
    reasonId: string
    comment: string
    suggested: Record<string, string>
    suggesting: boolean
  }>({
    id: stageDraftId(review.id, 'reject', draftStage ?? review.chain),
    value: { reasonId, comment, suggested, suggesting },
    empty: (one) =>
      one.reasonId === '' && one.comment === '' && Object.keys(one.suggested).length === 0,
    onRestore: (one) => {
      setReasonId(one.reasonId)
      setComment(one.comment)
      setSuggested(one.suggested)
      setSuggesting(one.suggesting)
    },
  })
  const startAgain = () => {
    setReasonId('')
    setComment('')
    setSuggested({})
    setSuggesting(false)
  }

  // The dialog opens with the cursor in the box, so its keys are read from
  // the document rather than from the panel - a handler on the panel hears
  // nothing once focus moves anywhere else, and heard the letter twice while
  // it was inside. Bare digits belong to the reasons; ⌥ carries G and the
  // slot digits through, writing or not.
  useEffect(() => {
    if (!fine || !maySuggest) return
    const down = (event: KeyboardEvent) => {
      const typing =
        event.target instanceof HTMLElement && event.target.closest('input, textarea') !== null
      if (event.metaKey || event.ctrlKey) return
      if (event.key === 'g' || event.key === 'G' || event.code === 'KeyG') {
        if (!event.altKey && typing) return
        event.preventDefault()
        setSuggesting((on) => !on)
        return
      }
      if (!event.altKey) return
      const digit = event.code.startsWith('Digit') ? Number(event.code.slice(5)) : Number(event.key)
      if (Number.isInteger(digit) && digit >= 1 && digit <= fields.length) {
        event.preventDefault()
        setSuggesting(true)
        // the row has to exist before it can take the cursor
        requestAnimationFrame(() => {
          // the seat is the input itself, or the widget whose trigger is inside it
          const seat = document.querySelector<HTMLElement>(`[data-suggest-slot="${digit}"]`)
          const focusable =
            seat === null
              ? null
              : seat.matches('input, button, [tabindex]')
                ? seat
                : seat.querySelector<HTMLElement>('input, button, [tabindex]')
          focusable?.focus()
        })
      }
    }
    document.addEventListener('keydown', down)
    return () => document.removeEventListener('keydown', down)
  }, [fine, maySuggest, fields.length])

  // a typo in a suggestion must hold the door, never file as text where a
  // number belongs - and an all-empty grid stays "keep everything"
  const suggestionsInvalid =
    suggesting &&
    fields.some((field) => suggestionDraftInvalid(field, answerOf(suggested, field.key) ?? ''))
  const confirm = () => {
    if (!ready || suggestionsInvalid) return
    const changes = Object.fromEntries(
      fields
        .filter((field) => (answerOf(suggested, field.key) ?? '').trim() !== '')
        .map((field) => [field.key, materializeSuggestion(field, answerOf(suggested, field.key)!)]),
    )
    const receipt = draft.snapshot()
    onConfirm(
      {
        ...(reason === '' ? {} : { reasonId: reason }),
        comment: comment.trim(),
        ...(maySuggest && suggesting && Object.keys(changes).length > 0
          ? { suggestedPayload: { ...filed, ...changes } }
          : {}),
      },
      receipt,
    )
  }

  if (!fine) {
    return (
      <DecisionSheet
        open={open}
        title={m.review_reject()}
        hint={(review.actions.rejectionReturns ? m.review_rejectFoot : m.review_opinionFoot)()}
        slideLabel={m.review_slideReject()}
        waiting={m.review_sheetFillFirst()}
        ready={ready}
        onClose={onClose}
        onConfirm={confirm}
      >
        <DraftNote draft={draft} onDiscard={startAgain} />
        {caution}
        <ReasonPicker reasons={reasons} value={reason} onChange={setReasonId} />
        <Field required label={m.review_comment()} hint={m.review_commentHint()}>
          {(id) => (
            <Textarea
              aria-required
              id={id}
              value={comment}
              rows={3}
              maxLength={WORDS_MAX}
              onChange={(event) => setComment(event.target.value)}
            />
          )}
        </Field>
      </DecisionSheet>
    )
  }

  return (
    <FormDialog
      open={open}
      size="wide"
      restfulFocus={reasons.length > 0}
      title={(!review.actions.rejectionReturns
        ? m.review_rejectOpinionTitle
        : review.events.some((event) => event.kind === 'appealed' || event.kind === 'reopened')
          ? m.review_rejectRevisitTitle
          : m.review_rejectTitle)({ name: review.participantName })}
      description={m.review_rejectSubtitle({
        item: review.itemTitle,
        no: review.revision.revisionNo,
      })}
      onClose={onClose}
      footer={
        <div {...stylex.props(decideStyles.footerRow)}>
          <p {...stylex.props(recognitionStyles.quietNote)}>
            {(review.actions.rejectionReturns ? m.review_rejectFoot : m.review_opinionFoot)()}
          </p>
          <span {...stylex.props(decideStyles.spacer)} />
          <Button variant="outline" onClick={onClose}>
            {commonMessages.action_cancel()}
            <Kbd>Esc</Kbd>
          </Button>
          <Button
            disabled={!ready || suggestionsInvalid}
            className={stylex.props(styles.rejectSolid, ready && styles.rejectLift).className}
            onClick={confirm}
          >
            {m.review_rejectConfirm()}
            <Kbd className={stylex.props(decideStyles.onSolid).className}>⌘↵</Kbd>
          </Button>
        </div>
      }
    >
      <div
        {...stylex.props(decideStyles.panel)}
        onKeyDown={(event) => {
          // the panel answers for the submit chord and nothing else: the
          // suggestion keys are on the document, and a second handler for
          // them here toggled everything twice and so not at all
          if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) {
            event.preventDefault()
            // the page listens for this chord too; one press is one act
            event.stopPropagation()
            confirm()
          }
        }}
      >
        <DraftNote draft={draft} onDiscard={startAgain} />
        {caution}
        <ReasonPicker
          reasons={reasons}
          value={reason}
          onChange={(next) => {
            setReasonId(next)
            // the pick answers the first question; the cursor moves on to
            // the second so the hands never leave the keyboard
            commentBox.current?.focus()
          }}
        />
        <Field required label={m.review_comment()} hint={m.review_commentHint()}>
          {(id) => (
            <Textarea
              aria-required
              id={id}
              ref={commentBox}
              value={comment}
              rows={3}
              maxLength={WORDS_MAX}
              // With reasons to pick, the cursor waits: focus in the box
              // would swallow the digits that pick them. Without any, the
              // words are the first question and the cursor starts there.
              autoFocus={fine && reasons.length === 0}
              onChange={(event) => setComment(event.target.value)}
            />
          )}
        </Field>

        {maySuggest && (
          <div {...stylex.props(decideStyles.frame)}>
            <label {...stylex.props(styles.suggestToggle)}>
              <Checkbox
                checked={suggesting}
                onCheckedChange={(next) => setSuggesting(next === true)}
              />
              {m.review_suggestToggle()}
              <KbdGroup>
                <Kbd>⌥</Kbd>
                <Kbd>G</Kbd>
              </KbdGroup>
            </label>
            {suggesting && (
              <div {...stylex.props(styles.suggestGrid)}>
                <span {...stylex.props(decideStyles.quietNote)}>{m.review_suggestField()}</span>
                <span {...stylex.props(decideStyles.quietNote)}>{m.review_suggestTheirs()}</span>
                <span {...stylex.props(decideStyles.quietNote)}>{m.review_suggestMine()}</span>
                {fields.map((field, index) => (
                  <FieldRow
                    key={field.key}
                    slot={index + 1}
                    field={field}
                    original={displayValueOf(field, answerOf(filed, field.key), {
                      yes: m.recognition_yes(),
                      no: m.recognition_no(),
                    })}
                    value={answerOf(suggested, field.key) ?? ''}
                    keepLabel={m.review_suggestKeep()}
                    yesLabel={m.recognition_yes()}
                    noLabel={m.recognition_no()}
                    pickerWords={pickerWords}
                    locale={locale}
                    onChange={(next) =>
                      setSuggested((current) => ({ ...current, [field.key]: next }))
                    }
                  />
                ))}
                <p {...stylex.props(decideStyles.quietNote, styles.gridFoot)}>
                  {m.review_suggestHint()}
                </p>
              </div>
            )}
          </div>
        )}
      </div>
    </FormDialog>
  )
}
