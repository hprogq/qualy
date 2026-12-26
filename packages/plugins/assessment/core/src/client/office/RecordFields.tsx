import * as stylex from '@stylexjs/stylex'
import { useLocale } from '@qualy/web-i18n'
import * as commonMessages from '@qualy/web-i18n/messages'
import { usePickerWords } from '@qualy/web-i18n/picker-words'
import { useApi, useLoadFailure, useRunApi } from '@qualy/web-runtime'
import { AtomicValueField } from '@qualy/web-value-form/InputValueForm'
import { AsyncSection, Feedback, Field } from '@qualy/ui/admin'
import { Textarea } from '@qualy/ui/textarea'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { OutlineForm } from '@qualy/ui/outline'
import { assessmentApi } from '../api.ts'
import { EvidenceForm } from '../entry/EvidenceForm.tsx'
import type { ItemDto } from '../entry/model.ts'
import type { BatchDto } from '../phase/model.ts'
import type { Recording } from './use-recording.ts'
import * as m from '#messages'

// What is determined, on the right of the window: the question's own fields
// in the order it asks them, then why, and what each of those chosen gets.

const styles = stylex.create({
  title: {
    display: { default: 'block', [breakpoints.phone]: 'none' },
    margin: 0,
    marginBlockEnd: 12,
    fontSize: 14,
    lineHeight: '22px',
    fontWeight: 600,
  },
  form: { display: 'flex', flexDirection: 'column', gap: 20 },
  worth: {
    display: 'flex',
    minHeight: 44,
    alignItems: 'baseline',
    gap: 12,
    paddingBlockStart: 16,
    borderBlockStartWidth: 1,
    borderBlockStartStyle: 'solid',
    borderBlockStartColor: tokens.divider,
  },
  worthName: { color: tokens.mutedForeground },
  figure: {
    marginInlineStart: 'auto',
    fontSize: 18,
    fontWeight: 600,
    fontVariantNumeric: 'tabular-nums',
  },
  less: { color: tokens.danger },
  none: { fontSize: 14, fontWeight: 400, color: tokens.mutedForeground },
})

export function RecordFields({
  batch,
  item,
  recording,
  many,
}: {
  batch: BatchDto
  item: ItemDto
  recording: Recording
  /** how many people it is about: only one of them can have files */
  many: number
}) {
  const api = useApi(assessmentApi)
  const run = useRunApi()
  const failures = useLoadFailure()
  const locale = useLocale()
  const pickers = usePickerWords()
  const { contract, fields, starts, drafts, problems } = recording
  const determination = (id: string, label?: string) => {
    const field = fields.find((one) => one.id === id)
    const problem = problems.get(id)
    return field === undefined ? undefined : (
      <AtomicValueField
        key={id}
        required
        schema={field.schema}
        name={id}
        draft={drafts[id]}
        onDraft={(draft) => recording.setDraft(id, draft)}
        locale={locale}
        words={pickers}
        {...(label === undefined ? {} : { label })}
        {...(problem === undefined ? {} : { problem })}
      />
    )
  }
  const nameOf = (key: string) => recording.form.find((field) => field.key === key)?.label
  return (
    <AsyncSection
      pending={contract.isPending && !contract.isError}
      error={contract.isError && contract.data === undefined ? failures.of(contract.error) : null}
      retrying={contract.isFetching}
      loadingLabel={commonMessages.state_loading()}
      retryLabel={commonMessages.action_retry()}
      onRetry={() => void contract.refetch()}
      skeleton={
        <>
          <h3 {...stylex.props(styles.title)}>{m.office_content()}</h3>
          <OutlineForm rows={2} />
        </>
      }
    >
      <h3 {...stylex.props(styles.title)}>{m.office_content()}</h3>
      <div data-testid="record-fields" {...stylex.props(styles.form)}>
        <EvidenceForm
          session={`${item.id} ${item.currentRevision?.id ?? ''}`}
          fields={recording.form}
          value={recording.payload}
          onChange={recording.setPayload}
          onValidityChange={recording.setValid}
          onBusyChange={recording.setUploading}
          doors={{
            prepare: (input) => run(api.assessment.prepareAttachmentUpload({ payload: input })),
            complete: (reservationId) =>
              run(api.assessment.completeAttachmentUpload({ params: { reservationId } })),
          }}
          where={{ batchId: batch.id, itemId: item.id }}
          materialRange={batch.materialRange}
          {...(many > 1 ? { filesInstead: m.office_filesForOne() } : {})}
          // a field carried over as it is is asked as what it is determined as
          inPlace={Object.fromEntries(
            [...starts.values()].flatMap(({ payloadKey, recognitionId, assignment }) =>
              assignment.kind === 'direct'
                ? [[payloadKey, determination(recognitionId, nameOf(payloadKey))]]
                : [],
            ),
          )}
        />
        {recording.beside.map(({ id }) => determination(id))}
        <Field label={m.office_basis()} hint={m.office_basisSeen()} required>
          {(id, control) => (
            <Textarea
              id={id}
              {...control}
              rows={3}
              maxLength={500}
              placeholder={m.office_basisHint()}
              value={recording.basis}
              onChange={(event) => recording.setBasis(event.target.value)}
            />
          )}
        </Field>
        {fields.length > 0 && (
          <div
            data-testid="record-worth"
            aria-live="polite"
            aria-busy={recording.working}
            {...stylex.props(styles.worth)}
          >
            <span {...stylex.props(styles.worthName)}>{m.office_worthEach()}</span>
            <span
              {...stylex.props(
                styles.figure,
                recording.less && styles.less,
                recording.worth === null && styles.none,
              )}
            >
              {recording.worth ?? (recording.working ? m.office_working() : m.office_worthAfter())}
            </span>
          </div>
        )}
        <Feedback message={recording.problem} />
      </div>
    </AsyncSection>
  )
}
