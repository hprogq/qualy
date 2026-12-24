import * as stylex from '@stylexjs/stylex'
import { type ReactNode, useMemo, useState } from 'react'
import { Field, FormDialog } from '@qualy/ui/admin'
import { Button } from '@qualy/ui/button'
import { Input } from '@qualy/ui/input'
import { Kbd } from '@qualy/ui/kbd'
import { Textarea } from '@qualy/ui/textarea'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { type AtomicSchema, choiceLabel, declaredTitle, kindOf } from '@qualy/value-schema'
import { useList, useLocale } from '@qualy/web-i18n'
import * as commonMessages from '@qualy/web-i18n/messages'
import { usePickerWords } from '@qualy/web-i18n/picker-words'
import { ValueFieldsForm } from '@qualy/web-value-form/InputValueForm'
import { draftsFromFields, type FieldDraft, materializeFields } from '@qualy/web-value-form/model'
import * as m from '#messages'
import { fieldsOf } from '../../entry/model.ts'
import { DraftNote } from '../DraftNote.tsx'
import type { ReviewDto } from '../model.ts'
import { useFinePointer } from '../pointer.ts'
import { changedSeedKeys, recognitionProblemText } from '../recognition.ts'
import { type DraftReceipt, stageDraftId, useLocalDraft } from '../use-draft.ts'
import { DecisionSheet, FadedScroll } from './DecisionSheet.tsx'
import { FiledValues } from './FiledValues.tsx'
import { ScorePreview } from './ScorePreview.tsx'
import { decideStyles } from './styles.ts'
import { useDeterminationPreview } from './use-determination-preview.ts'
import { type WordedDecision, WORDS_MAX } from './worded.ts'

// Approving a claim: what it is determined as, and what that is worth.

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
  // Two halves that scroll on their own, in a body of one height: what was
  // filed on a tinted card to the left, what is determined to the right. The
  // filing must not leave the screen while a long form is filled in; what the
  // values come to and the word for the participant stay at the dialog's foot.
  columns: {
    display: 'grid',
    gridTemplateColumns: {
      default: 'minmax(0, 1fr)',
      [breakpoints.desktop]: 'minmax(0, 5fr) minmax(0, 6fr)',
    },
    columnGap: 24,
    rowGap: 20,
    height: { default: null, [breakpoints.desktop]: 'min(66dvh, 46rem)' },
  },
  half: { display: 'flex', minWidth: 0, minHeight: 0, flexDirection: 'column' },
  halfNoteInk: { color: tokens.surfaceMutedForeground },
  halfNoteWarn: { color: tokens.warning },
  halfNoteBad: { color: tokens.danger },
  // room for the focus ring of whatever stands at the edge, and for the bar
  halfInner: { paddingLeft: 2, paddingRight: 16, paddingBottom: 2 },
  fieldStack: { display: 'flex', flexDirection: 'column', gap: 14 },
  fieldOne: { display: 'flex', flexDirection: 'column', gap: 6 },
  fieldLocked: { opacity: 0.6 },
  afterFields: { marginTop: 16 },
  reasonBlock: {
    marginTop: 2,
    paddingTop: 14,
    borderTopWidth: 1,
    borderTopStyle: 'solid',
    borderTopColor: tokens.divider,
  },
  // under a determination typed away from the filing: what the filing said,
  // struck through, and the way back to it
  sourceLine: {
    display: 'flex',
    minWidth: 0,
    alignItems: 'baseline',
    gap: 8,
    margin: 0,
    fontSize: 12,
    lineHeight: 1.55,
    color: tokens.mutedForeground,
  },
  noShrink: { flexShrink: 0 },
  struck: { minWidth: 0, overflowWrap: 'anywhere', textDecorationLine: 'line-through' },
  resetLink: {
    flexShrink: 0,
    padding: 0,
    borderWidth: 0,
    backgroundColor: 'transparent',
    fontFamily: 'inherit',
    fontSize: 12,
    color: tokens.surfaceMutedForeground,
    cursor: 'pointer',
    textDecorationLine: 'underline',
    textUnderlineOffset: 2,
  },
  // a narrow window gives the whole width to what is being written
  filingNarrow: { display: { default: 'none', [breakpoints.desktop]: 'flex' } },
  // the dialog's foot: the score beside the word for the participant, and
  // under them what is still missing and the two keys
  foot: { display: 'flex', minWidth: 0, flexGrow: 1, flexDirection: 'column', gap: 10 },
  // what the values come to, under the form that produces them and always in view
  pinned: { flexShrink: 0, paddingTop: 12 },
  standingDot: {
    width: 7,
    height: 7,
    flexShrink: 0,
    borderRadius: 9999,
    backgroundColor: tokens.warning,
  },
  standingReady: { backgroundColor: tokens.success },
  standingWrong: { backgroundColor: tokens.danger },
  footNote: {
    display: 'inline-flex',
    alignItems: 'center',
    gap: 8,
    minWidth: 0,
    padding: 0,
    borderWidth: 0,
    backgroundColor: 'transparent',
    fontFamily: 'inherit',
    fontSize: 12.5,
    textAlign: 'left',
    color: tokens.mutedForeground,
    cursor: 'pointer',
    textDecorationLine: { default: 'none', ':hover': 'underline' },
    textUnderlineOffset: 2,
  },
  // The verdict solids: the semantic tokens mixed toward black stand in for
  // the fixed emerald and rose shades, hover a step darker, in both schemes.
  // The verdict keys paint their own ground, so they also owe their own
  // answer to a pointer - and their own silence when there is nothing to
  // press. `:hover` still matches a disabled button (only `:active` does
  // not), so a key that refuses every click was lighting up under the
  // cursor as though it were on offer. The lift is a separate style, worn
  // only while the key can be pressed.
  //
  // Each lift restates the resting ground it lifts FROM, and has to: styles
  // compose by property, not by property-and-condition, so a later one
  // saying `default: null` does not leave the earlier value standing - it
  // leaves the property unset, and the button falls back to the ground its
  // own variant paints. These three went black the moment they became
  // pressable, which is the moment somebody had finished filling the form.
  approveSolid: {
    backgroundColor: RESTING.approve,
    color: 'white',
  },
  approveLift: {
    backgroundColor: {
      default: RESTING.approve,
      ':hover': `color-mix(in oklab, ${tokens.success} 70%, black)`,
    },
  },
})

/**
 * Approving, with room for a word.
 *
 * The lightest of the four: no reason list, no suggestion grid, one
 * optional opinion. It exists so that approving is the same shape as every
 * other act - the act opens, says what it needs, and is confirmed - rather
 * than the one decision that fires on a bare press.
 */
export function ApproveDialog({
  open,
  review,
  draftStage,
  caution,
  initial,
  onClose,
  onConfirm,
}: {
  /** false while it animates shut; it keeps drawing what it was showing */
  open: boolean
  review: ReviewDto
  draftStage?: { route: string; stageId: string }
  /** a last quiet word above the act - faces that matter, still unread */
  caution?: ReactNode
  /**
   * What the last attempt said, when the rule sent it back: the reviewer's
   * own words and determination, returned to them to correct rather than
   * retyped from the seed
   */
  initial?: WordedDecision
  onClose: () => void
  onConfirm: (decision: WordedDecision, receipt?: Promise<DraftReceipt | null>) => void
}) {
  const locale = useLocale()
  const listJoin = useList()
  const words = usePickerWords()
  const fine = useFinePointer()
  const [comment, setComment] = useState(initial?.comment ?? '')

  // The determination, where the frozen contract asks for one. The wire
  // hands the fields as opaque ids with their frozen schemas; a sitting
  // that has already settled on a text shows it read-only, and approving
  // confirms that text verbatim. The mount key upstairs remakes this state
  // whenever the review or the locked text changes, so one claim's drafts
  // never leak into the next.
  const form = review.recognitionForm
  const fields = useMemo(
    () =>
      form === null
        ? []
        : form.fields.map((field) => ({ id: field.id, schema: field.schema as AtomicSchema })),
    [form],
  )
  const seed = useMemo(() => (form?.seed ?? {}) as Record<string, unknown>, [form])
  const filed = (form?.filed ?? {}) as Record<string, unknown>
  const sources = useMemo(() => (form?.sources ?? {}) as Record<string, string>, [form])
  const filedFields = useMemo(() => fieldsOf(review.form.formConfig), [review.form.formConfig])
  // the other way round, for the filing's side: which determinations read each filed field
  const linked = useMemo(() => {
    const found = new Map<string, string[]>()
    for (const field of fields) {
      const key = sources[field.id]
      if (key === undefined) continue
      found.set(key, [...(found.get(key) ?? []), declaredTitle(field.schema, locale) ?? field.id])
    }
    return found
  }, [fields, sources, locale])
  const locked = form?.locked ?? null
  const [drafts, setDrafts] = useState<Record<string, FieldDraft>>(() =>
    draftsFromFields(fields, locked?.values ?? initial?.recognition?.values ?? seed),
  )
  const [determinationReason, setDeterminationReason] = useState(initial?.recognition?.reason ?? '')
  // What the rule sent back outranks a stored draft. A settled sitting is
  // read-only and keeps nothing; a returned decision may be edited again.
  const blank = useMemo(
    () => draftsFromFields(fields, (locked?.values ?? seed) as Record<string, unknown>),
    [fields, locked, seed],
  )
  const draft = useLocalDraft<{
    comment: string
    reason: string
    values: Record<string, FieldDraft>
  }>({
    id: locked === null ? stageDraftId(review.id, 'approve', draftStage ?? review.chain) : null,
    value: { comment, reason: determinationReason, values: drafts },
    empty: (one) =>
      one.comment === '' &&
      one.reason === '' &&
      JSON.stringify(one.values) === JSON.stringify(blank),
    onRestore: (one) => {
      setComment(one.comment)
      setDeterminationReason(one.reason)
      setDrafts(one.values)
    },
  })
  const materialized = useMemo(() => materializeFields(fields, drafts), [fields, drafts])
  const changed =
    form !== null &&
    locked === null &&
    materialized.value !== null &&
    changedSeedKeys(seed, materialized.value).length > 0
  // emptiness disables quietly; only a value that is wrong gets a sentence
  const problems = useMemo(() => {
    const said = new Map<string, string>()
    for (const [id, reason] of materialized.issues) {
      if (reason === 'required') continue
      const schema = fields.find((field) => field.id === id)?.schema
      said.set(id, recognitionProblemText(schema, reason))
    }
    return said
  }, [materialized, fields])

  const ready =
    form === null ||
    locked !== null ||
    (materialized.value !== null && (!changed || determinationReason.trim() !== ''))

  // what these values would come to, said while they are typed: the same
  // judge and arithmetic the decision runs, a beat after the typing stops
  const preview = useDeterminationPreview(
    review.id,
    form === null
      ? null
      : locked !== null
        ? (locked.values as Record<string, unknown>)
        : materialized.value,
  )

  // values the rule will not take are stopped here, not after the press
  const blocked = preview.kind === 'refused' || preview.kind === 'issues'
  const confirm = () => {
    if (!ready || blocked) return
    const recognition =
      form === null
        ? undefined
        : locked !== null
          ? { values: locked.values as Record<string, unknown> }
          : {
              values: materialized.value!,
              ...(changed ? { reason: determinationReason.trim() } : {}),
            }
    const receipt = draft.snapshot()
    onConfirm(
      {
        comment: comment.trim(),
        ...(recognition === undefined ? {} : { recognition }),
      },
      receipt,
    )
  }

  const titleOf = (id: string) => {
    const field = fields.find((one) => one.id === id)
    return field === undefined ? id : (declaredTitle(field.schema, locale) ?? id)
  }
  // a filed value in the words the reviewer reads it in
  const sayFiled = (schema: AtomicSchema, value: unknown) =>
    typeof value === 'boolean'
      ? value
        ? m.recognition_yes()
        : m.recognition_no()
      : kindOf(schema) === 'choice'
        ? (choiceLabel(schema as never, String(value), locale) ?? String(value))
        : String(value)
  const movedIds = fields
    .filter((field) => {
      if (sources[field.id] === undefined || !Object.hasOwn(filed, field.id)) return false
      const now = materializeFields([field], drafts).value?.[field.id]
      return now !== undefined && JSON.stringify(now) !== JSON.stringify(filed[field.id])
    })
    .map((field) => field.id)
  const missingIds = [...materialized.issues]
    .filter(([id, reason]) => id !== '' && reason === 'required')
    .map(([id]) => id)
  const changedNames =
    changed && materialized.value !== null
      ? changedSeedKeys(seed, materialized.value).map(titleOf)
      : []
  const reach = (id: string) => {
    const row = document.querySelector(`[data-recognition="${CSS.escape(id)}"]`)
    row?.scrollIntoView({ block: 'center', behavior: 'smooth' })
    row?.querySelector<HTMLElement>('input, button, [tabindex]')?.focus({ preventScroll: true })
  }

  const determination = form !== null && (
    <div {...stylex.props(styles.fieldStack)} data-testid="recognition-form">
      {fields.map((field) => {
        const sourceKey = sources[field.id]
        const sourceLabel =
          sourceKey === undefined
            ? undefined
            : filedFields.find((one) => one.key === sourceKey)?.label
        const filedValue = Object.hasOwn(filed, field.id) ? filed[field.id] : undefined
        const moved = movedIds.includes(field.id)
        return (
          <div
            key={field.id}
            {...stylex.props(styles.fieldOne, locked !== null && styles.fieldLocked)}
            data-recognition={field.id}
            data-linked={sourceLabel !== undefined}
            data-moved={moved}
          >
            <ValueFieldsForm
              words={words}
              fields={[field]}
              drafts={drafts}
              onDraft={(id, draft) => setDrafts((current) => ({ ...current, [id]: draft }))}
              locale={locale}
              disabled={locked !== null}
              problems={problems}
              scope="recognition"
              asideOf={() =>
                locked !== null ? (
                  <span {...stylex.props(decideStyles.linkTag)}>{m.review_tagLocked()}</span>
                ) : sourceLabel !== undefined ? (
                  <span {...stylex.props(decideStyles.linkTag)} data-testid="recognition-source">
                    {m.review_tagLinked({ name: sourceLabel })}
                  </span>
                ) : undefined
              }
            />
            {moved && locked === null && (
              <p {...stylex.props(styles.sourceLine)}>
                <span {...stylex.props(styles.noShrink)}>{m.review_filedWas()}</span>
                <span {...stylex.props(styles.struck)}>{sayFiled(field.schema, filedValue)}</span>
                <button
                  type="button"
                  data-testid="recognition-reset"
                  {...stylex.props(styles.resetLink)}
                  onClick={() =>
                    setDrafts((current) => ({
                      ...current,
                      ...draftsFromFields([field], { [field.id]: filedValue }),
                    }))
                  }
                >
                  {m.review_resetToFiled()}
                </button>
              </p>
            )}
          </div>
        )
      })}
      {locked !== null && (
        <p {...stylex.props(styles.sourceLine)}>{m.review_recognitionLockedNote()}</p>
      )}
      {changed && (
        <div {...stylex.props(styles.reasonBlock)}>
          <Field
            label={m.review_recognitionReasonLabel()}
            required
            hint={m.review_adjustHint({ names: listJoin(changedNames) })}
          >
            {(id) => (
              <Input
                id={id}
                value={determinationReason}
                maxLength={WORDS_MAX}
                onChange={(event) => setDeterminationReason(event.target.value)}
              />
            )}
          </Field>
        </div>
      )}
    </div>
  )
  // Two different things are written here and they go to different readers:
  // the opinion is a word for the participant, the adjustment reason (above,
  // inside the determination) is kept with the determination for whoever
  // reads it next. Each says so under its own box.
  const commentField = (
    <Field label={m.review_comment()} hint={m.review_approveHint()}>
      {(id) => (
        <Textarea
          id={id}
          value={comment}
          rows={3}
          maxLength={WORDS_MAX}
          autoFocus={fine && form === null}
          onChange={(event) => setComment(event.target.value)}
        />
      )}
    </Field>
  )

  // Where the approval stands, in one line with a light before it: red for
  // something written that cannot be taken, amber for something still to
  // write, green once the key will work. Red first - a wrong value is the one
  // that will not resolve itself by carrying on down the form.
  const wrongId = [...problems.keys()][0]
  const standing: { tone: 'ready' | 'owed' | 'wrong'; words: string; at?: string } | null =
    form === null || locked !== null
      ? null
      : wrongId !== undefined
        ? {
            tone: 'wrong',
            words: m.review_summaryWrong({ count: problems.size }),
            at: wrongId,
          }
        : blocked
          ? { tone: 'wrong', words: m.review_standingRefused() }
          : missingIds[0] !== undefined
            ? {
                tone: 'owed',
                words: m.review_fillFirst({ name: titleOf(missingIds[0]) }),
                at: missingIds[0],
              }
            : !ready
              ? { tone: 'owed', words: m.review_standingReasonOwed() }
              : { tone: 'ready', words: m.review_standingReady() }

  if (!fine) {
    return (
      <DecisionSheet
        open={open}
        title={m.review_approve()}
        // in the middle of the escalation route approving is an opinion
        hint={(review.actions.approvalConcludes
          ? m.review_approveSheetHint
          : m.review_opinionFoot)()}
        slideLabel={m.review_slideApprove()}
        waiting={m.review_sheetFillFirst()}
        ready={ready}
        onClose={onClose}
        onConfirm={confirm}
      >
        <DraftNote
          draft={draft}
          onDiscard={() => {
            setComment('')
            setDeterminationReason('')
            setDrafts(blank)
          }}
        />
        {caution}
        {determination}
        {form !== null && <ScorePreview preview={preview} fields={fields} />}
        {commentField}
      </DecisionSheet>
    )
  }

  return (
    <FormDialog
      open={open}
      size={form === null ? 'default' : 'wide'}
      title={(review.actions.approvalConcludes
        ? m.review_approveTitle
        : m.review_approveOpinionTitle)({ name: review.participantName })}
      description={m.review_rejectSubtitle({
        item: review.itemTitle,
        no: review.revision.revisionNo,
      })}
      onClose={onClose}
      footer={
        <div {...stylex.props(styles.foot)}>
          <div {...stylex.props(decideStyles.footerRow)}>
            {standing !== null && (
              <button
                type="button"
                data-testid="approve-standing"
                data-standing={standing.tone}
                {...stylex.props(styles.footNote)}
                {...(standing.at === undefined
                  ? { disabled: true }
                  : { onClick: () => reach(standing.at!) })}
              >
                <span
                  aria-hidden
                  {...stylex.props(
                    styles.standingDot,
                    standing.tone === 'ready' && styles.standingReady,
                    standing.tone === 'wrong' && styles.standingWrong,
                  )}
                />
                {standing.words}
              </button>
            )}
            <span {...stylex.props(decideStyles.spacer)} />
            <Button variant="outline" onClick={onClose}>
              {commonMessages.action_cancel()}
              <Kbd>Esc</Kbd>
            </Button>
            <Button
              className={stylex.props(styles.approveSolid, styles.approveLift).className}
              disabled={!ready || blocked}
              onClick={confirm}
            >
              {m.review_approve()}
              <Kbd className={stylex.props(decideStyles.onSolid).className}>⌘↵</Kbd>
            </Button>
          </div>
        </div>
      }
    >
      <div
        {...stylex.props(decideStyles.panel)}
        onKeyDown={(event) => {
          if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) {
            event.preventDefault()
            // the page listens for this chord too; one press is one act
            event.stopPropagation()
            confirm()
          }
        }}
      >
        <DraftNote
          draft={draft}
          onDiscard={() => {
            setComment('')
            setDeterminationReason('')
            setDrafts(blank)
          }}
        />
        {caution}
        {form === null ? (
          commentField
        ) : (
          <div {...stylex.props(styles.columns)} data-testid="approve-columns">
            <FiledValues review={review} linked={linked} xstyle={styles.filingNarrow} />
            <section {...stylex.props(styles.half)}>
              <div {...stylex.props(decideStyles.halfHead)}>
                <p {...stylex.props(decideStyles.halfTitle)}>{m.review_recognitionSection()}</p>
                <span {...stylex.props(decideStyles.spacer)} />
                <p
                  {...stylex.props(decideStyles.halfNote)}
                  data-testid="recognition-summary"
                  data-count={fields.length}
                  data-moved={movedIds.length}
                  data-missing={missingIds.length}
                  data-wrong={problems.size}
                >
                  {m.review_summaryCount({ count: fields.length })}
                  {movedIds.length > 0 && (
                    <span {...stylex.props(styles.halfNoteInk)}>
                      {m.review_summaryDiffer({ count: movedIds.length })}
                    </span>
                  )}
                  {problems.size > 0 && (
                    <span {...stylex.props(styles.halfNoteBad)}>
                      {m.review_summaryWrong({ count: problems.size })}
                    </span>
                  )}
                  {missingIds.length > 0 && (
                    <span {...stylex.props(styles.halfNoteWarn)}>
                      {m.review_summaryMissing({ count: missingIds.length })}
                    </span>
                  )}
                </p>
              </div>
              {fine ? (
                <FadedScroll ground="surface">
                  <div {...stylex.props(styles.halfInner)}>
                    {determination}
                    <div {...stylex.props(styles.reasonBlock, styles.afterFields)}>
                      {commentField}
                    </div>
                  </div>
                </FadedScroll>
              ) : (
                determination
              )}
              <div {...stylex.props(styles.pinned)}>
                <ScorePreview preview={preview} fields={fields} />
              </div>
            </section>
          </div>
        )}
      </div>
    </FormDialog>
  )
}
