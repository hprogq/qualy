'use client'
import { useState } from 'react'
import * as stylex from '@stylexjs/stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { Field } from '@qualy/ui/admin'
import { Badge } from '@qualy/ui/badge'
import { Button } from '@qualy/ui/button'
import { Input } from '@qualy/ui/input'
import { NativeSelect } from '@qualy/ui/native-select'
import { Textarea } from '@qualy/ui/textarea'
import * as m from '#messages'

// The parameters a model proposed for a formula not written yet, for its
// author to settle: every parameter's identifier, words, kind, options and
// bounds can be changed, removed or added to, and each suggested case is
// confirmed - its expectation corrected first if need be - or left out.
// Only what is settled here goes to the generation.

const styles = stylex.create({
  stack: { display: 'flex', flexDirection: 'column', gap: 12 },
  parameter: {
    display: 'grid',
    gap: 8,
    gridTemplateColumns: {
      default: 'repeat(4, minmax(0, 1fr))',
      '@media (max-width: 899.98px)': 'minmax(0, 1fr)',
    },
    paddingBlock: 10,
    borderTopWidth: { default: 1, ':first-child': 0 },
    borderTopStyle: 'solid',
    borderTopColor: tokens.divider,
  },
  wide: { gridColumn: { default: '1 / -1', '@media (max-width: 899.98px)': 'auto' } },
  actions: { display: 'flex', flexWrap: 'wrap', justifyContent: 'flex-end', gap: 8 },
  subtitle: { margin: 0, fontSize: 13, fontWeight: 600 },
  quiet: { margin: 0, fontSize: 13, color: tokens.mutedForeground },
  caseRow: { display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 8, fontSize: 13 },
  expected: { width: 96 },
  list: { margin: 0, paddingInlineStart: 18, fontSize: 13, lineHeight: 1.7 },
})

type Kind = 'choice' | 'integer' | 'decimal' | 'boolean'

export type ParameterSpec = {
  readonly name: string
  readonly kind: Kind
  readonly title: string
  readonly description: string
  readonly options: readonly { readonly key: string; readonly label: string }[]
  readonly minimum: string | null
  readonly maximum: string | null
  readonly maxScale: number | null
}

export type SuggestedCase = {
  readonly name: string
  readonly values: readonly { readonly parameter: string; readonly value: string }[]
  readonly expected: string
}

export type Proposal = {
  readonly scope: string
  readonly contract: {
    readonly parameters: readonly ParameterSpec[]
    readonly outputMaxScale: number
  }
  readonly suggestedCases: readonly SuggestedCase[]
  readonly excluded: readonly { readonly rule: string; readonly reason: string }[]
  readonly pending: readonly {
    readonly kind: 'assumption' | 'ambiguity'
    readonly about: string
    readonly detail: string
  }[]
}

export type Settled = {
  readonly scope: string
  readonly contract: Proposal['contract']
  readonly cases: readonly SuggestedCase[]
}

const KIND = {
  choice: m.formula_kindChoice,
  integer: m.formula_kindInteger,
  decimal: m.formula_kindDecimal,
  boolean: m.formula_kindBoolean,
} as const

/** a choice's options as a person edits them: one per line, the key then the words */
const optionsText = (options: ParameterSpec['options']) =>
  options.map((option) => `${option.key} ${option.label}`).join('\n')

const optionsOf = (text: string): ParameterSpec['options'] =>
  text
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line !== '')
    .map((line) => {
      const at = line.search(/\s/)
      return at < 0
        ? { key: line, label: line }
        : { key: line.slice(0, at), label: line.slice(at).trim() }
    })

const orNull = (text: string) => (text.trim() === '' ? null : text.trim())

const blank: ParameterSpec = {
  name: '',
  kind: 'integer',
  title: '',
  description: '',
  options: [],
  minimum: '1',
  maximum: '10',
  maxScale: null,
}

export function FormulaProposalEditor({
  proposal,
  pending,
  onGenerate,
}: {
  proposal: Proposal
  pending: boolean
  onGenerate: (settled: Settled) => void
}) {
  const [parameters, setParameters] = useState(proposal.contract.parameters)
  // a choice's options are edited as text and read back only when generating
  const [optionTexts, setOptionTexts] = useState(() =>
    proposal.contract.parameters.map((one) => optionsText(one.options)),
  )
  const [outputScale, setOutputScale] = useState(proposal.contract.outputMaxScale)
  const [scope, setScope] = useState(proposal.scope)
  const [cases, setCases] = useState(() =>
    proposal.suggestedCases.map((one) => ({ one, chosen: false, expected: one.expected })),
  )

  const edit = (index: number, change: Partial<ParameterSpec>) =>
    setParameters((now) => now.map((one, at) => (at === index ? { ...one, ...change } : one)))

  const settled = (): Settled => ({
    scope,
    contract: {
      parameters: parameters.map((one, index) => ({
        ...one,
        options: one.kind === 'choice' ? optionsOf(optionTexts[index] ?? '') : [],
        minimum: one.kind === 'integer' || one.kind === 'decimal' ? one.minimum : null,
        maximum: one.kind === 'integer' || one.kind === 'decimal' ? one.maximum : null,
        maxScale: one.kind === 'decimal' ? (one.maxScale ?? 2) : null,
      })),
      outputMaxScale: outputScale,
    },
    cases: cases
      .filter((row) => row.chosen)
      .map((row) => ({ ...row.one, expected: row.expected.trim() })),
  })

  return (
    <div {...stylex.props(styles.stack)} data-testid="formula-proposal">
      <p {...stylex.props(styles.subtitle)}>{m.formula_proposalTitle()}</p>
      <p {...stylex.props(styles.quiet)}>{m.formula_proposalHint()}</p>
      <Field label={m.formula_scope()}>
        {(id) => (
          <Textarea
            id={id}
            value={scope}
            rows={2}
            maxLength={500}
            onChange={(event) => setScope(event.currentTarget.value)}
          />
        )}
      </Field>
      <div>
        {parameters.map((one, index) => (
          <div key={index} {...stylex.props(styles.parameter)} data-testid="formula-parameter">
            <Field label={m.formula_parameterName()}>
              {(id) => (
                <Input
                  id={id}
                  value={one.name}
                  maxLength={40}
                  onChange={(event) => edit(index, { name: event.currentTarget.value })}
                />
              )}
            </Field>
            <Field label={m.formula_parameterTitle()}>
              {(id) => (
                <Input
                  id={id}
                  value={one.title}
                  maxLength={60}
                  onChange={(event) => edit(index, { title: event.currentTarget.value })}
                />
              )}
            </Field>
            <Field label={m.formula_parameterKind()}>
              {(id) => (
                <NativeSelect
                  id={id}
                  value={one.kind}
                  onChange={(event) => edit(index, { kind: event.currentTarget.value as Kind })}
                >
                  {(['choice', 'integer', 'decimal', 'boolean'] as const).map((kind) => (
                    <option key={kind} value={kind}>
                      {KIND[kind]()}
                    </option>
                  ))}
                </NativeSelect>
              )}
            </Field>
            <Field label={m.formula_parameterDescription()}>
              {(id) => (
                <Input
                  id={id}
                  value={one.description}
                  maxLength={200}
                  onChange={(event) => edit(index, { description: event.currentTarget.value })}
                />
              )}
            </Field>
            {one.kind === 'choice' ? (
              <div {...stylex.props(styles.wide)}>
                <Field label={m.formula_parameterOptions()}>
                  {(id) => (
                    <Textarea
                      id={id}
                      value={optionTexts[index] ?? ''}
                      rows={3}
                      onChange={(event) => {
                        const text = event.currentTarget.value
                        setOptionTexts((now) => now.map((one, at) => (at === index ? text : one)))
                      }}
                    />
                  )}
                </Field>
              </div>
            ) : null}
            {one.kind === 'integer' || one.kind === 'decimal' ? (
              <>
                <Field label={m.formula_parameterMinimum()}>
                  {(id) => (
                    <Input
                      id={id}
                      value={one.minimum ?? ''}
                      onChange={(event) =>
                        edit(index, { minimum: orNull(event.currentTarget.value) })
                      }
                    />
                  )}
                </Field>
                <Field label={m.formula_parameterMaximum()}>
                  {(id) => (
                    <Input
                      id={id}
                      value={one.maximum ?? ''}
                      onChange={(event) =>
                        edit(index, { maximum: orNull(event.currentTarget.value) })
                      }
                    />
                  )}
                </Field>
              </>
            ) : null}
            {one.kind === 'decimal' ? (
              <Field label={m.formula_parameterScale()}>
                {(id) => (
                  <NativeSelect
                    id={id}
                    value={String(one.maxScale ?? 2)}
                    onChange={(event) =>
                      edit(index, { maxScale: Number(event.currentTarget.value) })
                    }
                  >
                    {[0, 1, 2, 3, 4].map((scale) => (
                      <option key={scale} value={scale}>
                        {scale}
                      </option>
                    ))}
                  </NativeSelect>
                )}
              </Field>
            ) : null}
            <div {...stylex.props(styles.actions, styles.wide)}>
              <Button
                size="xs"
                variant="ghost"
                onClick={() => {
                  setParameters((now) => now.filter((_, at) => at !== index))
                  setOptionTexts((now) => now.filter((_, at) => at !== index))
                }}
              >
                {m.formula_parameterRemove()}
              </Button>
            </div>
          </div>
        ))}
      </div>
      <div {...stylex.props(styles.actions)}>
        <Button
          size="sm"
          variant="outline"
          onClick={() => {
            setParameters((now) => [...now, blank])
            setOptionTexts((now) => [...now, ''])
          }}
        >
          {m.formula_parameterAdd()}
        </Button>
      </div>
      <Field label={m.formula_outputScale()}>
        {(id) => (
          <NativeSelect
            id={id}
            value={String(outputScale)}
            onChange={(event) => setOutputScale(Number(event.currentTarget.value))}
          >
            {[0, 1, 2, 3, 4].map((scale) => (
              <option key={scale} value={scale}>
                {scale}
              </option>
            ))}
          </NativeSelect>
        )}
      </Field>
      {proposal.pending.length === 0 ? null : (
        <div>
          <p {...stylex.props(styles.subtitle)}>{m.formula_pending()}</p>
          <ul {...stylex.props(styles.list)}>
            {proposal.pending.map((item, index) => (
              <li key={index}>
                <Badge variant="outline">
                  {item.kind === 'assumption'
                    ? m.formula_pendingAssumption()
                    : m.formula_pendingAmbiguity()}
                </Badge>{' '}
                {item.about}：{item.detail}
              </li>
            ))}
          </ul>
        </div>
      )}
      {cases.length === 0 ? null : (
        <div {...stylex.props(styles.stack)}>
          <p {...stylex.props(styles.subtitle)}>{m.formula_confirmCases()}</p>
          <p {...stylex.props(styles.quiet)}>{m.formula_confirmCasesHint()}</p>
          {cases.map((row, index) => (
            <label key={index} {...stylex.props(styles.caseRow)} data-testid="formula-case">
              <input
                type="checkbox"
                checked={row.chosen}
                onChange={(event) => {
                  const chosen = event.currentTarget.checked
                  setCases((now) => now.map((one, at) => (at === index ? { ...one, chosen } : one)))
                }}
              />
              <span>
                {row.one.name}（
                {row.one.values.map((value) => `${value.parameter}=${value.value}`).join('，')}）
              </span>
              <Input
                aria-label={m.formula_caseExpected()}
                value={row.expected}
                className={stylex.props(styles.expected).className}
                onChange={(event) => {
                  const expected = event.currentTarget.value
                  setCases((now) =>
                    now.map((one, at) => (at === index ? { ...one, expected } : one)),
                  )
                }}
              />
            </label>
          ))}
        </div>
      )}
      <div {...stylex.props(styles.actions)}>
        <Button
          data-testid="formula-generate"
          disabled={pending || parameters.length === 0}
          onClick={() => onGenerate(settled())}
        >
          {m.formula_generate()}
        </Button>
      </div>
    </div>
  )
}
