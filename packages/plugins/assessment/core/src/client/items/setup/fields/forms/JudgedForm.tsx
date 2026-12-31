import * as stylex from '@stylexjs/stylex'
import { PlusIcon } from 'lucide-react'
import { Choice } from '../../../Choice.tsx'
import { type FieldDraft } from '../../../editor/draft/shape.ts'
import type { Question } from '../../../editor/use-question.ts'
import { problemWords } from '../../../editor/words.ts'
import { tableIn } from '../../../table/scoring.ts'
import { Form, Keys, Labelled, Line, Linked, SmallKey } from './parts.tsx'
import { RangeForm } from './RangeForm.tsx'
import { freeFieldsFor, linkWith } from './linking.ts'
import * as m from '#messages'

/** as long as the name of a field may be, and the words that go with it */
export const NAME_MOST = 50
export const WORDS_MOST = 200
/** as many fields to link with as are offered each by a key of its own */
const KEYS = 3

const styles = stylex.create({
  sign: { width: 14, height: 14 },
  wide: { width: '100%' },
})

/** what whoever judges a claim settles: its name, what helps to settle it, what it may be, and where it starts from */
export function JudgedForm({
  question,
  handle,
  materialRange,
  onShow,
}: {
  question: Question
  handle: string
  materialRange: { readonly start: string; readonly end: string }
  /** leads to the field it starts from */
  onShow: (fieldId: string) => void
}) {
  const { draft, problems, standing } = question
  const recognition = question.recognitionOf(handle)
  const seat = question.parameterOf(handle)
  if (recognition === undefined || seat === undefined) return null
  const filed = draft.participant || !draft.administrative
  const own = draft.fields.find(({ id }) => id === recognition.fieldId)
  const free = own === undefined ? freeFieldsFor(question, handle) : []
  const named = (field: FieldDraft) => field.label.trim() || m.items_fieldUnnamed()
  const wrong = problems.find(
    ({ entity, tone, code }) =>
      entity?.kind === 'recognition' &&
      entity.handle === handle &&
      tone === 'error' &&
      code !== 'recognition-unnamed',
  )
  return (
    <Form testId="judged-form">
      <Labelled name={m.items_name()} single>
        <Line
          testId="judged-name"
          value={recognition.label}
          most={NAME_MOST}
          hint={m.setup_nameHint()}
          first={recognition.label.trim() === ''}
          onChange={(label) => question.patchRecognition(handle, { label })}
        />
      </Labelled>
      <Labelled name={m.items_recognitionDescription()} single>
        <Line
          value={recognition.description}
          most={WORDS_MOST}
          hint={m.setup_judgedHint()}
          onChange={(description) => question.patchRecognition(handle, { description })}
        />
      </Labelled>
      {/* what a condition of the table may be is said in the table */}
      {tableIn(draft.scoring) === null && (
        <RangeForm
          key={handle}
          name={m.setup_judgedRange()}
          parameter={seat.schema}
          recognition={recognition}
          standing={standing.find(({ recognitionId }) => recognitionId === recognition.id)}
          materialRange={materialRange}
          onRefinement={(next) => question.setRefinement(handle, next)}
        />
      )}
      <Labelled
        name={m.items_fieldTag()}
        sub={
          wrong !== undefined
            ? problemWords(wrong)
            : own === undefined
              ? undefined
              : (filed ? m.setup_startsFiled : m.setup_startsEntered)()
        }
        wrong={wrong !== undefined}
      >
        {own === undefined ? (
          <Keys>
            <SmallKey outlined onClick={() => question.linkNewField(handle)}>
              <PlusIcon aria-hidden {...stylex.props(styles.sign)} />
              {m.setup_linkNew()}
            </SmallKey>
            {free.length <= KEYS ? (
              free.map((field) => (
                <SmallKey key={field.id} onClick={() => linkWith(question, handle, field)}>
                  {m.setup_linkTo({ name: named(field) })}
                </SmallKey>
              ))
            ) : (
              <span {...stylex.props(styles.wide)}>
                <Choice
                  aria-label={m.setup_linkThere()}
                  value=""
                  placeholder={m.setup_linkThere()}
                  options={free.map((field) => ({ value: field.id, label: named(field) }))}
                  onChange={(next) => {
                    const field = free.find(({ id }) => id === next)
                    if (field !== undefined) linkWith(question, handle, field)
                  }}
                />
              </span>
            )}
          </Keys>
        ) : (
          <Linked name={named(own)}>
            <SmallKey onClick={() => onShow(own.id)}>{m.setup_see()}</SmallKey>
            <SmallKey onClick={() => question.unlink(handle)}>{m.setup_unlink()}</SmallKey>
          </Linked>
        )}
      </Labelled>
    </Form>
  )
}
