import * as stylex from '@stylexjs/stylex'
import { Trash2Icon } from 'lucide-react'
import { type ChoiceSchema, choiceLabel, kindOf } from '@qualy/value-schema'
import { ToggleGroup, ToggleGroupItem } from '@qualy/ui/toggle-group'
import { admittedSchemaOf, parameterSchemaOf } from '../../../editor/draft/schema.ts'
import { type FieldDraft, linkOf } from '../../../editor/draft/shape.ts'
import type { Question } from '../../../editor/use-question.ts'
import { problemWords, TYPE_LABEL } from '../../../editor/words.ts'
import { tableIn } from '../../../table/scoring.ts'
import { DateLimits } from './DateLimits.tsx'
import { FileLimits } from './FileLimits.tsx'
import { NAME_MOST, WORDS_MOST } from './JudgedForm.tsx'
import { OptionsList } from './OptionsList.tsx'
import { Chips, Ends, Form, FormFoot, Further, Labelled, Line, Linked, SmallKey } from './parts.tsx'
import { RangeForm } from './RangeForm.tsx'
import * as m from '#messages'

const styles = stylex.create({
  sign: { width: 14, height: 14 },
})

/** what whoever files a claim is asked: its name, what helps to fill it in, and which answers are taken */
export function FiledForm({
  question,
  fieldKey,
  materialRange,
  hand = false,
  onShow,
  onGone,
}: {
  question: Question
  fieldKey: string
  materialRange: { readonly start: string; readonly end: string }
  /** there is no line of its own to say on whether it has to be filled in */
  hand?: boolean
  /** leads to the determination it is the filing side of */
  onShow: (handle: string) => void
  onGone: () => void
}) {
  const { draft, contract, locale, storedOptionIds, problems, standing } = question
  const field = draft.fields.find(({ key }) => key === fieldKey)
  if (field === undefined) return null
  const link = linkOf(draft, contract, field.id)
  const parameter = link === undefined ? undefined : parameterSchemaOf(contract, link.parameter)
  const direct = draft.mode === 'direct'
  const put = (next: Partial<FieldDraft>) => question.patchField(field.key, { ...field, ...next })
  const problem = problems.find(
    ({ entity, code }) =>
      entity?.kind === 'field' && entity.key === field.key && code !== 'field-unnamed',
  )
  const wrong = problem === undefined ? undefined : problemWords(problem)
  const admitted =
    link === undefined || parameter === undefined
      ? undefined
      : admittedSchemaOf(link.recognition, parameter)
  const settled = tableIn(draft.scoring) !== null

  return (
    <Form testId="filed-form">
      <Labelled name={m.items_name()} single>
        <Line
          testId="filed-name"
          value={field.label}
          most={NAME_MOST}
          hint={m.setup_nameHint()}
          first={field.label.trim() === ''}
          onChange={(label) => {
            put({ label })
            // nobody names the determination apart where the form is the only place it is told
            if (direct && link !== undefined) question.patchRecognition(link.handle, { label })
          }}
        />
      </Labelled>
      <Labelled name={m.items_fieldHint()} single>
        <Line
          value={field.description}
          most={WORDS_MOST}
          hint={m.setup_filedHint()}
          onChange={(description) => put({ description })}
        />
      </Labelled>
      {admitted !== undefined && link !== undefined && parameter !== undefined ? (
        <>
          {direct && !settled ? (
            <RangeForm
              key={link.handle}
              name={m.setup_filedRange()}
              parameter={parameter}
              recognition={link.recognition}
              standing={standing.find(({ recognitionId }) => recognitionId === link.recognition.id)}
              materialRange={materialRange}
              onRefinement={(next) => question.setRefinement(link.handle, next)}
            />
          ) : (
            kindOf(admitted) === 'choice' && (
              <Labelled name={m.items_options()}>
                <Chips
                  still
                  chips={(admitted as ChoiceSchema).enum.map((value) => ({
                    value,
                    name: choiceLabel(admitted as ChoiceSchema, value, locale),
                    on: true,
                  }))}
                />
              </Labelled>
            )
          )}
          {!direct && (
            <Labelled name={m.items_recognitionTag()} sub={m.setup_rangeThere()}>
              <Linked name={link.recognition.label.trim() || m.items_fieldUnnamed()}>
                <SmallKey onClick={() => onShow(link.handle)}>{m.setup_see()}</SmallKey>
              </Linked>
            </Labelled>
          )}
        </>
      ) : (
        <Settings
          key={field.key}
          field={field}
          stored={storedOptionIds}
          wrong={wrong}
          materialRange={materialRange}
          onChange={put}
          onRetype={(type) => question.retypeField(field.key, type)}
        />
      )}
      {hand && !(direct && link !== undefined) && (
        <Labelled name={m.setup_demand()}>
          <ToggleGroup
            aria-label={m.setup_demand()}
            shape="field"
            value={field.required ? 'yes' : 'no'}
            onValueChange={(next) => next !== '' && put({ required: next === 'yes' })}
            fill
          >
            <ToggleGroupItem value="yes">{m.items_fieldRequired()}</ToggleGroupItem>
            <ToggleGroupItem value="no">{m.items_optional()}</ToggleGroupItem>
          </ToggleGroup>
        </Labelled>
      )}
      {link === undefined && (
        <FormFoot>
          <SmallKey
            danger
            onClick={() => {
              question.removeField(field.key)
              onGone()
            }}
          >
            <Trash2Icon aria-hidden {...stylex.props(styles.sign)} />
            {m.items_formRemove()}
          </SmallKey>
        </FormFoot>
      )}
    </Form>
  )
}

/** which answers a field takes that belongs to nothing else, by its kind */
function Settings({
  field,
  stored,
  wrong,
  materialRange,
  onChange,
  onRetype,
}: {
  field: FieldDraft
  stored: ReadonlySet<string>
  wrong: string | undefined
  materialRange: { readonly start: string; readonly end: string }
  onChange: (next: Partial<FieldDraft>) => void
  onRetype: (type: 'integer' | 'decimal') => void
}) {
  const free = m.items_anyValue()
  switch (field.type) {
    case 'text':
      return (
        <>
          <Labelled name={m.setup_letters()} sub={wrong} wrong={wrong !== undefined}>
            <Ends
              accepts={/^\d{0,5}$/}
              ends={[
                {
                  name: m.setup_least(),
                  value: field.minLength,
                  hint: free,
                  onChange: (minLength) => onChange({ minLength }),
                },
                {
                  name: m.setup_most(),
                  value: field.maxLength,
                  hint: free,
                  onChange: (maxLength) => onChange({ maxLength }),
                },
              ]}
            />
          </Labelled>
          <Further name={m.items_fieldAdvanced()} open={field.pattern.trim() !== ''}>
            <Labelled name={m.items_fieldPattern()} sub={m.setup_patternSays()} single>
              <Line
                code
                value={field.pattern}
                most={500}
                hint={m.setup_patternFree()}
                onChange={(pattern) => onChange({ pattern })}
              />
            </Labelled>
          </Further>
        </>
      )
    case 'integer':
    case 'decimal':
      return (
        <>
          <Labelled name={m.items_numberKind()}>
            <ToggleGroup
              aria-label={m.items_numberKind()}
              shape="field"
              value={field.type}
              onValueChange={(next) =>
                next !== '' && next !== field.type && onRetype(next as 'integer' | 'decimal')
              }
              fill
            >
              <ToggleGroupItem value="integer">{TYPE_LABEL.integer()}</ToggleGroupItem>
              <ToggleGroupItem value="decimal">{m.setup_decimal()}</ToggleGroupItem>
            </ToggleGroup>
          </Labelled>
          <Labelled name={m.setup_numberRange()} sub={wrong} wrong={wrong !== undefined}>
            <Ends
              numeric={field.type === 'decimal' ? 'decimal' : 'numeric'}
              accepts={field.type === 'decimal' ? /^-?\d*\.?\d*$/ : /^-?\d*$/}
              ends={[
                {
                  name: m.items_fieldMinValue(),
                  value: field.min,
                  hint: free,
                  onChange: (min) => onChange({ min }),
                },
                {
                  name: m.items_fieldMaxValue(),
                  value: field.max,
                  hint: free,
                  onChange: (max) => onChange({ max }),
                },
              ]}
            />
          </Labelled>
          {field.type === 'decimal' && (
            <Labelled name={m.setup_scale()}>
              <Ends
                stacked
                accepts={/^(\d|1[0-8])?$/}
                ends={[
                  {
                    name: m.setup_scaleMost(),
                    value: field.maxScale,
                    hint: '2',
                    onChange: (maxScale) => onChange({ maxScale }),
                  },
                ]}
              />
            </Labelled>
          )}
        </>
      )
    case 'date':
      return (
        <DateLimits
          bounded
          materialRange={materialRange}
          within={field.inMaterialRange}
          from={field.min}
          until={field.max}
          onWithin={(inMaterialRange) => onChange({ inMaterialRange })}
          onFrom={(min) => onChange({ min })}
          onUntil={(max) => onChange({ max })}
        />
      )
    case 'choice':
      return (
        <OptionsList
          options={field.options}
          stored={stored}
          wrong={wrong}
          onChange={(options) => onChange({ options })}
        />
      )
    case 'attachment':
      return <FileLimits field={field} onChange={onChange} />
    case 'boolean':
      return null
  }
}
