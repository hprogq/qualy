import { useMemo, useState } from 'react'
import type { NormalizedInputSchema } from '@qualy/value-schema'
import { draftsFromStored, materializeInput, type FieldDraft } from '@qualy/web-value-form/model'
import type { Compilation } from '../language/use-compilation.ts'
import { amountOf, useOutcomes, type Case } from '../language/use-outcomes.ts'
import { amountWords } from '../words/amount-words.ts'
import { inputIssueWords, outcomeWords } from '../words/report-words.ts'
import * as m from '#messages'

// A formula tried on values somebody fills in. It is worked out by itself, as
// soon as every parameter has a value and again with every change: there is
// nothing to press. It knows nothing of the examples; one of them can lend it
// its values, and from then on they are its own.

export type Drafts = Readonly<Record<string, FieldDraft>>

const NOTHING: Drafts = {}

export type TrialResult =
  | {
      readonly kind: 'amount'
      readonly words: string
      /** it is about the formula and the values as they stand */
      readonly fresh: boolean
    }
  /** it came to no amount, or could not be worked out yet */
  | { readonly kind: 'said'; readonly words: string; readonly tone: 'quiet' | 'bad' }

export interface Trial {
  readonly parameters: NormalizedInputSchema
  readonly drafts: Drafts
  readonly fill: (name: string, draft: FieldDraft) => void
  /** the values of an example in place of the ones filled in */
  readonly load: (input: Readonly<Record<string, unknown>>) => void
  /** null while there is nothing to clear */
  readonly clear: (() => void) | null
  /** what is wrong with a value that was filled in, by its parameter */
  readonly wrong: ReadonlyMap<string, string>
  readonly result: TrialResult
}

const said = (words: string, tone: 'quiet' | 'bad' = 'quiet'): TrialResult => ({
  kind: 'said',
  words,
  tone,
})

/** why nothing can be worked out of this source; null where it can */
const heldBy = (compilation: Compilation): TrialResult | null => {
  switch (compilation.state) {
    case 'blank':
      return said(m.trial_blank())
    case 'missing':
    case 'unavailable':
      return said(m.trial_unavailable())
    case 'done':
      return compilation.compiled.program === null ? said(m.trial_faulty()) : null
    case 'working':
      return null
  }
}

export const useTrial = ({
  compilation,
  parameters,
  locale,
  begins = NOTHING,
}: {
  readonly compilation: Compilation
  readonly parameters: NormalizedInputSchema
  readonly locale: string
  /** what is filled in already, from a try of something much the same */
  readonly begins?: Drafts
}): Trial => {
  const [drafts, setDrafts] = useState<Drafts>(begins)
  const read = useMemo(() => materializeInput(parameters, drafts), [parameters, drafts])
  const cases = useMemo(
    (): readonly Case[] =>
      read.value === null ? [] : [{ key: 'trial', input: { ...read.value }, expected: '' }],
    [read],
  )
  const tried = useOutcomes(compilation, parameters, cases).get('trial')

  const wrong = useMemo(
    () =>
      inputIssueWords(
        parameters,
        new Map([...read.issues].filter(([, reason]) => reason !== 'required')),
      ),
    [parameters, read],
  )
  const result = ((): TrialResult => {
    const held = heldBy(compilation)
    if (held !== null) return held
    if (wrong.size > 0) return said(m.trial_wrong({ count: wrong.size }), 'bad')
    if (read.issues.size > 0) return said(m.trial_missing({ count: read.issues.size }))
    const outcome = tried?.outcome ?? null
    if (outcome === null || outcome.outcome === 'not-run') {
      return said(tried?.verdict === 'working' ? m.editor_running() : m.trial_unavailable())
    }
    const amount = amountOf(outcome)
    return amount === undefined
      ? said(outcomeWords(outcome, parameters, locale) ?? '', 'bad')
      : { kind: 'amount', words: amountWords(amount), fresh: tried!.fresh }
  })()

  return {
    parameters,
    drafts,
    fill: (name, draft) => setDrafts((now) => ({ ...now, [name]: draft })),
    load: (input) => setDrafts(draftsFromStored(parameters, input)),
    clear: Object.keys(drafts).length === 0 ? null : () => setDrafts({}),
    wrong,
    result,
  }
}
