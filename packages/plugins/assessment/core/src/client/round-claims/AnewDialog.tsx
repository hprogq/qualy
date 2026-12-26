import { useMemo, useState } from 'react'
import * as stylex from '@stylexjs/stylex'
import { applyAssignment, type AtomicSchema, displayTitle } from '@qualy/value-schema'
import { formatPlatformFailure as formatError, useLocale } from '@qualy/web-i18n'
import * as commonMessages from '@qualy/web-i18n/messages'
import { usePickerWords } from '@qualy/web-i18n/picker-words'
import { useApi, useApiMutation, useApiQuery, useLoadFailure } from '@qualy/web-runtime'
import { useQuery } from '@qualy/web-runtime/query'
import { AtomicValueField } from '@qualy/web-value-form/InputValueForm'
import { draftsFromFields, type FieldDraft, materializeFields } from '@qualy/web-value-form/model'
import { AsyncSection, Feedback, Field, FormDialog } from '@qualy/ui/admin'
import { Button } from '@qualy/ui/button'
import { Textarea } from '@qualy/ui/textarea'
import { toast } from '@qualy/ui/toast'
import { ToggleGroup, ToggleGroupItem } from '@qualy/ui/toggle-group'
import { useIsMobile } from '@qualy/ui/use-mobile'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { OutlineForm } from '@qualy/ui/outline'
import { assessmentApi } from '../api.ts'
import type { EntryDto } from '../entry/model.ts'
import { recognitionRows } from '../entry/recognition-values.ts'
import { sayEntryFailure } from '../entry/refusals.ts'
import { recognitionProblemText } from '../review/recognition.ts'
import { subjectOf } from './deeds.ts'
import type { ClaimDto } from './use-round-claims.ts'
import * as m from '#messages'

// Determining a concluded claim anew, by whoever holds that power: whether it
// passes, what it is determined as beside what it stands as now, and why. It
// takes effect at once, so what follows is said before it is done.

const styles = stylex.create({
  footer: { display: 'flex', justifyContent: 'flex-end', gap: 8 },
  conclusion: { display: 'flex', flexDirection: 'column', gap: 7 },
  name: { fontWeight: 500 },
  values: {
    borderWidth: 1,
    borderStyle: 'solid',
    borderColor: tokens.border,
    borderRadius: 10,
  },
  value: {
    display: 'grid',
    gridTemplateColumns: {
      default: '120px minmax(0, 1fr) 196px',
      [breakpoints.phone]: 'minmax(0, 1fr) auto',
    },
    alignItems: 'center',
    columnGap: 12,
    rowGap: 6,
    minHeight: 50,
    paddingBlock: 7,
    paddingInlineStart: 14,
    paddingInlineEnd: 10,
    borderBlockEndWidth: { default: 1, ':last-child': 0 },
    borderBlockEndStyle: 'solid',
    borderBlockEndColor: tokens.divider,
  },
  field: { color: tokens.mutedForeground, overflowWrap: 'anywhere' },
  now: { minWidth: 0, overflowWrap: 'anywhere' },
  control: {
    minWidth: 0,
    gridColumnStart: { default: 'auto', [breakpoints.phone]: '1' },
    gridColumnEnd: { default: 'auto', [breakpoints.phone]: '-1' },
  },
  problem: { margin: 0, fontSize: 13, lineHeight: '19px', color: tokens.danger },
  note: { margin: 0, fontSize: 13, lineHeight: '20px', color: tokens.surfaceMutedForeground },
  ends: { margin: 0, fontSize: 13, lineHeight: '20px', color: tokens.warningForeground },
})

type Conclusion = 'approve' | 'reject'

export function AnewDialog({
  open,
  claim,
  entry,
  onClose,
  onDone,
}: {
  open: boolean
  claim: ClaimDto
  /** the claim itself: what was filed, and what it stands determined as */
  entry: EntryDto | undefined
  onClose: () => void
  onDone: () => void
}) {
  const api = useApi(assessmentApi)
  const query = useApiQuery(assessmentApi)
  const failures = useLoadFailure()
  const locale = useLocale()
  const pickers = usePickerWords()
  const phone = useIsMobile()
  const read = useQuery({
    ...query.assessment.getRecognitionContract.queryOptions({ params: { itemId: claim.itemId } }),
    enabled: open,
    staleTime: 60_000,
  })
  const [conclusion, setConclusion] = useState<Conclusion>('approve')
  const [reason, setReason] = useState('')
  const [problem, setProblem] = useState<string | null>(null)
  const [drafts, setDrafts] = useState<Record<string, FieldDraft> | null>(null)
  const contract = read.data?.contract ?? null
  const fields = useMemo(
    () =>
      (contract?.fields ?? []).map((field) => ({
        id: field.id,
        schema: field.schema as AtomicSchema,
      })),
    [contract],
  )
  const standing = entry?.recognition ?? null
  const passed = claim.state === 'settled'
  // It starts from what the claim stands determined as, so that a change is
  // one somebody made; where it was never determined, from what was filed.
  const started = useMemo(() => {
    if (standing !== null) return draftsFromFields(fields, standing.values)
    const payload = (entry?.currentRevision?.payload ?? {}) as Record<string, unknown>
    const carried = Object.fromEntries(
      (contract?.defaults ?? []).flatMap(({ recognitionId, payloadKey, assignment }) => {
        const filed = Object.hasOwn(payload, payloadKey) ? payload[payloadKey] : undefined
        if (filed === undefined || filed === null || filed === '') return []
        const value = applyAssignment(assignment, filed)
        return value === undefined || value === null ? [] : [[recognitionId, value] as const]
      }),
    )
    return draftsFromFields(fields, carried)
  }, [fields, contract, standing, entry])
  const shown = drafts ?? started
  const typed = useMemo(() => materializeFields(fields, shown), [fields, shown])
  const now = new Map(
    standing === null ? [] : recognitionRows(standing, locale).map((row) => [row.id, row.text]),
  )
  const changed = !passed || fields.some(({ id }) => (shown[id] ?? null) !== (started[id] ?? null))
  const ready =
    reason.trim() !== '' &&
    (conclusion === 'reject' ? passed : !read.isPending && typed.value !== null && changed)
  const act = useApiMutation({
    mutationFn: () =>
      api.assessment.redetermineEntry({
        params: { entryId: claim.entryId },
        payload: {
          decision: conclusion,
          reason: reason.trim(),
          ...(conclusion === 'approve' && typed.value !== null
            ? { recognition: { values: typed.value } }
            : {}),
        },
      }),
    onSuccess: () => {
      toast.success(m.staff_redetermined())
      onClose()
    },
    onError: (error) => setProblem(sayEntryFailure(error, { formatError })),
    onSettled: onDone,
  })
  return (
    <FormDialog
      open={open}
      waits={read.isPending}
      title={m.staff_redetermineTitle()}
      description={subjectOf(claim).says}
      onClose={onClose}
      footer={
        <div {...stylex.props(styles.footer)}>
          <Button variant="outline" onClick={onClose}>
            {commonMessages.action_cancel()}
          </Button>
          <Button
            disabled={act.isPending || !ready}
            onClick={() => {
              setProblem(null)
              act.mutate()
            }}
          >
            {m.records_anewKey()}
          </Button>
        </div>
      }
    >
      <AsyncSection
        pending={read.isPending && !read.isError}
        error={read.isError ? failures.of(read.error) : null}
        retrying={read.isFetching}
        loadingLabel={commonMessages.state_loading()}
        retryLabel={commonMessages.action_retry()}
        onRetry={() => void read.refetch()}
        skeleton={<OutlineForm rows={2} />}
      >
        {/* a claim that did not pass is only determined anew to pass it */}
        {passed && (
          <div {...stylex.props(styles.conclusion)}>
            <span {...stylex.props(styles.name)}>{m.staff_redetermineDecision()}</span>
            <ToggleGroup
              aria-label={m.staff_redetermineDecision()}
              fill
              size={phone ? 'touch' : 'sm'}
              value={conclusion}
              onValueChange={(next) => setConclusion(next as Conclusion)}
            >
              <ToggleGroupItem value="approve">{m.queue_actPass()}</ToggleGroupItem>
              <ToggleGroupItem value="reject">{m.queue_actRefuse()}</ToggleGroupItem>
            </ToggleGroup>
          </div>
        )}
        {conclusion === 'approve' && fields.length > 0 && (
          <div data-testid="anew-values" {...stylex.props(styles.values)}>
            {fields.map(({ id, schema }) => {
              const name = displayTitle(schema, id, locale)
              const said = typed.issues.get(id)
              const touched = (shown[id] ?? null) !== (started[id] ?? null)
              return (
                <div key={id} data-determination={id} {...stylex.props(styles.value)}>
                  <span {...stylex.props(styles.field)}>{name}</span>
                  <span {...stylex.props(styles.now)}>
                    {m.records_nowIs({ value: now.get(id) ?? m.records_nothingYet() })}
                  </span>
                  <div {...stylex.props(styles.control)}>
                    <AtomicValueField
                      hideLabel
                      label={name}
                      schema={schema}
                      name={id}
                      draft={shown[id]}
                      onDraft={(draft) => setDrafts({ ...shown, [id]: draft })}
                      locale={locale}
                      words={pickers}
                    />
                    {touched && said !== undefined && said !== 'required' && (
                      <p role="alert" {...stylex.props(styles.problem)}>
                        {recognitionProblemText(schema, said)}
                      </p>
                    )}
                  </div>
                </div>
              )
            })}
          </div>
        )}
        <Field label={m.records_anewReason()} hint={m.records_anewHint()} required>
          {(id, control) => (
            <Textarea
              id={id}
              {...control}
              rows={3}
              maxLength={500}
              placeholder={m.records_anewReasonHint()}
              value={reason}
              onChange={(event) => setReason(event.target.value)}
            />
          )}
        </Field>
        {entry?.openRound != null && (
          <p data-testid="ends-round" {...stylex.props(styles.ends)}>
            {m.staff_redetermineEndsRound()}
          </p>
        )}
        <p {...stylex.props(styles.note)}>
          {conclusion === 'reject' ? m.records_anewRefuses() : m.records_anewTakes()}
        </p>
        <Feedback message={problem} />
      </AsyncSection>
    </FormDialog>
  )
}
