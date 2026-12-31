import { LOOKUP_REF } from '../../../../scoring/score-table.ts'
import type { Question } from '../../editor/use-question.ts'
import type { Mode } from '../../editor/draft/shape.ts'
import { problemWords } from '../../editor/words.ts'
import type { Lists, ParameterRow } from './lists.ts'
import * as m from '#messages'

// Who gives a value, said the way the question is handled: by whoever
// reviews what participants file, by staff who record it themselves, or by
// the participants where nobody reviews what they file.

export interface FieldWords {
  /** the first list, by what the question is scored by */
  readonly parameters: string
  readonly parameter: string
  readonly unnamed: string
  readonly parametersSay: string
  /** the same in the hand, where it is not ticked but set */
  readonly parametersHand: string
  /** the column of what is not the same for every claim */
  readonly given: string
  /** and what a tick in it does */
  readonly givenBy: string
  readonly givenAll: string
  readonly judgedSay: string
  readonly judgedHand: string
  readonly starts: string
  readonly startsNot: string
  readonly filedSay: string
  readonly linked: string
}

export const fieldWords = (
  { draft, calculators, chosenCalculator }: Question,
  lists: Lists,
  chosen: boolean,
): FieldWords => {
  const { mode, participant, administrative } = draft
  const direct = mode === 'direct'
  const filed = participant || !administrative
  const table = chosenCalculator.ref === LOOKUP_REF
  const method = calculators.find(({ ref }) => ref === chosenCalculator.ref)?.label ?? ''
  const givenBy = direct
    ? m.setup_byParticipant()
    : filed
      ? m.setup_byReviewer()
      : m.setup_byStaff()
  return {
    parameters: table ? m.setup_conditions() : m.setup_parametersOf({ method }),
    parameter: table ? m.setup_condition() : m.setup_parameter(),
    unnamed: table ? m.items_conditionUnnamed() : m.items_fieldUnnamed(),
    parametersSay: !chosen
      ? m.setup_parametersLater({ method })
      : mode === 'automatic'
        ? m.setup_parametersFixed()
        : direct
          ? m.setup_parametersDirect()
          : filed
            ? m.setup_parametersReviewed()
            : m.setup_parametersStaff(),
    parametersHand: !chosen
      ? m.setup_parametersLater({ method })
      : mode === 'automatic'
        ? m.setup_parametersFixed()
        : m.setup_parametersSet({ by: givenBy }),
    given: direct ? m.setup_givenFiled() : m.setup_givenJudged(),
    givenBy,
    givenAll: m.setup_givenAll({ by: givenBy }),
    judgedSay:
      lists.judged.length === 0
        ? m.setup_judgedNone({ given: m.setup_givenJudged() })
        : filed
          ? m.setup_judgedReviewed()
          : m.setup_judgedStaff(),
    judgedHand:
      lists.judged.length === 0
        ? m.setup_judgedLater({ by: givenBy })
        : m.setup_judgedBy({ by: givenBy }),
    starts: filed ? m.setup_judgedStarts() : m.setup_judgedStartsStaff(),
    startsNot: filed ? m.setup_judgedAlone() : m.setup_judgedAloneStaff(),
    filedSay: filed ? m.setup_filedSay() : m.setup_filedStaff(),
    linked: direct ? m.setup_filedScores() : m.question_linked(),
  }
}

/** the lists there are, whichever of them is read */
export type Tab = 'parameters' | 'judged' | 'filed'

/** which of them a question has, by how it is handled and scored */
export const fieldTabs = (
  mode: Mode,
  { given, parameters, judged, filed }: Lists,
  words: FieldWords,
): readonly { readonly tab: Tab; readonly name: string; readonly count: number }[] => [
  ...(given
    ? [{ tab: 'parameters' as const, name: words.parameters, count: parameters.length }]
    : []),
  ...(given && mode === 'review'
    ? [{ tab: 'judged' as const, name: m.items_recognitionTag(), count: judged.length }]
    : []),
  ...(mode === 'automatic'
    ? []
    : [{ tab: 'filed' as const, name: m.items_fieldTag(), count: filed.length }]),
]

/** what is only missing, which nobody is told off for before a save was tried without it */
const MISSING = /-(unnamed|required|unlinked|unset)$/

/** what a row says under its name: which values it takes, or what is wrong with that */
export const saysOf = (
  { says, whole, problem }: Pick<ParameterRow, 'says' | 'whole' | 'problem'>,
  attempted = false,
) =>
  problem === undefined || (!attempted && MISSING.test(problem.code))
    ? { says, whole }
    : {
        says: /^(field|recognition)-unnamed$/.test(problem.code)
          ? m.setup_nameHint()
          : problemWords(problem),
        tone: problem.tone === 'error' ? ('wrong' as const) : ('due' as const),
      }
