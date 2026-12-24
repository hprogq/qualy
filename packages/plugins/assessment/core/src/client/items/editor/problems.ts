import type { ItemOptions } from '../options.ts'
import { coverageKeyOf } from './coverage.ts'
import {
  areaOf,
  areasOf,
  type EditorArea,
  type EditorProblem,
  mergedProblems,
} from './draft/problem.ts'
import { problemsFromIssues, type ServerIssue } from './draft/server-issues.ts'
import { problemsOf } from './draft/checks.ts'
import type { Contract, Draft } from './draft/shape.ts'

// Everything between a composition and a save, whoever found it: this
// screen as it is typed, the server reading the same composition, and the
// round's own people where a step has nobody to do it.
//
// The form shows it row by row and the list beside the form shows it part by
// part, so both read it here. The list's first drawing comes from what the
// page already had in hand, before the form has said anything, and must come
// out the same.

/** the steps some unit has nobody for, which waits for people and stops nothing */
export const staffingProblems = (
  stages: Draft['stages'],
  /** how many units have nobody, for one level and its roles; zero while unknown */
  uncovered: (key: string) => number,
): readonly EditorProblem[] =>
  stages.flatMap((stage): EditorProblem[] => {
    const key = coverageKeyOf(stage)
    const count = key === null ? 0 : uncovered(key)
    return count === 0
      ? []
      : [
          {
            block: stage.chain === 'normal' ? 'review' : 'escalation',
            code: 'stage-uncovered',
            entity: { kind: 'stage', key: stage.key },
            subject: stage.label,
            tone: 'pending',
            values: { count },
          },
        ]
  })

/** all of it for one composition, each thing said once */
export const standingProblems = ({
  draft,
  options,
  contract,
  contractRefused,
  issues,
  uncovered,
  locale,
}: {
  draft: Draft
  options: ItemOptions
  contract: Contract | null
  contractRefused: boolean
  /** the server's reading of the same composition */
  issues: readonly ServerIssue[]
  uncovered: (key: string) => number
  locale: string
}): readonly EditorProblem[] =>
  mergedProblems(
    mergedProblems(
      problemsOf({ draft, options, contract, contractRefused, locale }),
      problemsFromIssues({ draft, contract, locale, issues }).placed,
    ),
    staffingProblems(draft.stages, uncovered),
  )

export type Tone = 'ok' | 'pending' | 'error'

/** the parts of a question's form, and what each still wants */
export type Outline = readonly { readonly area: EditorArea; readonly tone: Tone }[]

export const outlineOf = (mode: Draft['mode'], problems: readonly EditorProblem[]): Outline =>
  areasOf(mode).map((area) => {
    const here = problems.filter((one) => areaOf(one) === area)
    return {
      area,
      tone: here.some((one) => one.tone === 'error') ? 'error' : here.length > 0 ? 'pending' : 'ok',
    }
  })
