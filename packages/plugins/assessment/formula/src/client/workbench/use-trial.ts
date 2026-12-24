import { useEffect, useEffectEvent, useRef, useState } from 'react'
import { toast } from '@qualy/ui/toast'
import type { NormalizedInputSchema } from '@qualy/value-schema'
import { draftsFromStored, materializeInput, type FieldDraft } from '@qualy/web-value-form/model'
import type { ExampleOutcome } from '../../examples.ts'
import { canonicalJson, textMark } from '../draft/content.ts'
import type { TryRecord } from '../draft/try-records.ts'
import { tryFormula } from '../language/try-formula.ts'
import type { Compilation } from '../language/use-compilation.ts'
import { inputIssueWords } from '../words/report-words.ts'
import * as m from '#messages'

type Input = Readonly<Record<string, unknown>>

/** one formula tried on values somebody fills in, wherever the formula comes from */
export interface Trial {
  readonly parameters: NormalizedInputSchema
  readonly drafts: Readonly<Record<string, FieldDraft>>
  readonly fill: (name: string, draft: FieldDraft) => void
  readonly issues: ReadonlyMap<string, string> | undefined
  readonly running: boolean
  readonly run: () => void
  /** what the last run came to, and whether it still speaks for what is on screen */
  readonly result: {
    readonly outcome: ExampleOutcome
    readonly at: number
    readonly fresh: boolean
  } | null
  /** how the last press came out, stamped so that two in a row are told apart */
  readonly verdict: { readonly at: number; readonly kind: 'refused' | 'ran' | 'failed' } | null
  /** an example's values in place of the ones filled in */
  readonly load: (input: Input) => void
  /** a remembered run, as it was */
  readonly recall: (record: TryRecord) => void
}

/** what a run is about: the text and its parameters, as one short mark */
export const formulaMark = (source: string, parameters: NormalizedInputSchema): string =>
  textMark(canonicalJson([source, parameters]))

const why = (compilation: Compilation): string => {
  switch (compilation.state) {
    case 'blank':
      return m.editor_runNeedsSource()
    case 'missing':
      return m.compile_missing()
    case 'unavailable':
      return m.compile_unavailable()
    case 'working':
    case 'done':
      return m.editor_runNeedsCompile()
  }
}

export const useTrial = ({
  compilation,
  parameters,
  mark,
  onRan,
}: {
  readonly compilation: Compilation
  readonly parameters: NormalizedInputSchema
  /** `formulaMark` of what is on screen */
  readonly mark: string
  readonly onRan?: (ran: { readonly input: Input; readonly outcome: ExampleOutcome }) => void
}): Trial => {
  const [drafts, setDrafts] = useState<Readonly<Record<string, FieldDraft>>>({})
  const [issues, setIssues] = useState<ReadonlyMap<string, string>>()
  const [result, setResult] = useState<{
    readonly outcome: ExampleOutcome
    readonly at: number
    readonly mark: string | undefined
    readonly drafts: string
  } | null>(null)
  const [verdict, setVerdict] = useState<Trial['verdict']>(null)
  // a press made while the compiler is still at the last edit is kept, and
  // answered with the program that comes of it
  const [pressed, setPressed] = useState<Input | null>(null)
  const started = useRef<Input | null>(null)

  const answered = (kind: 'refused' | 'ran' | 'failed') => setVerdict({ at: Date.now(), kind })
  const start = useEffectEvent(() => {
    if (pressed === null || pressed === started.current || compilation.state === 'working') return
    started.current = pressed
    const program = compilation.state === 'done' ? compilation.compiled.program : null
    if (program === null) {
      setPressed(null)
      // a press that cannot run says why: silence reads as a broken button
      toast.info(why(compilation))
      answered('refused')
      return
    }
    const asked = canonicalJson(drafts)
    tryFormula(program, [{ input: pressed }]).then(
      ([outcome]) => {
        setPressed(null)
        setResult({ outcome: outcome!, at: Date.now(), mark, drafts: asked })
        // it ran; whether the formula liked its input is the result's to say
        answered(outcome!.outcome === 'amount' ? 'ran' : 'failed')
        onRan?.({ input: pressed, outcome: outcome! })
      },
      () => {
        setPressed(null)
        toast.error(m.compile_unavailable())
        answered('failed')
      },
    )
  })
  useEffect(() => start(), [pressed, compilation.state])

  const put = (next: Readonly<Record<string, FieldDraft>>) => {
    setDrafts(next)
    setIssues(undefined)
  }
  return {
    parameters,
    drafts,
    fill: (name, draft) => setDrafts((now) => ({ ...now, [name]: draft })),
    issues,
    running: pressed !== null,
    run: () => {
      if (pressed !== null) return
      const { value, issues: found } = materializeInput(parameters, drafts)
      if (value === null) {
        // Said twice on purpose. The fields mark themselves, but among many
        // they mark themselves somewhere the reader is not looking - so the
        // press answers where it was made, and a notice says how much there is
        // to go and find.
        setIssues(inputIssueWords(parameters, found))
        toast.error(m.editor_runNeedsFields({ count: found.size }))
        answered('refused')
        return
      }
      setIssues(undefined)
      setPressed({ ...value })
    },
    result:
      result === null
        ? null
        : {
            outcome: result.outcome,
            at: result.at,
            fresh: result.mark === mark && result.drafts === canonicalJson(drafts),
          },
    verdict,
    load: (input) => {
      put(draftsFromStored(parameters, input))
      setResult(null)
    },
    recall: ({ input, outcome, at, mark: ranOn }) => {
      const recalled = draftsFromStored(parameters, input)
      put(recalled)
      setResult({ outcome, at, mark: ranOn ?? mark, drafts: canonicalJson(recalled) })
    },
  }
}
