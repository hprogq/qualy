import { formulaChanges, type Tally } from '../../changes.ts'
import type { ParameterMark } from '../parameters/ParameterLines.tsx'
import { parameterChanges } from './parameter-diff.ts'
import type { Waiting } from './use-candidate-review.ts'
import * as m from '#messages'

/** what of the parameters is new or not what it was, for whoever lists them */
export const markedOf = (
  { proposal }: Pick<Waiting, 'proposal'>,
  locale: string,
): ReadonlyMap<string, ParameterMark> =>
  new Map(
    parameterChanges(
      proposal.base.parameters,
      proposal.formula.parameters,
      locale,
    ).parameters.flatMap(({ key, kind }) => (kind === 'removed' ? [] : [[key, kind] as const])),
  )

const touched = ({ added, changed, removed }: Tally): number => added + changed + removed

/** what a proposal touches, as few words as it takes */
export const countWords = ({
  proposal,
  rows,
}: Pick<Waiting, 'proposal' | 'rows'>): readonly string[] => {
  const changes = formulaChanges(proposal.base, proposal.formula)
  const examples = rows.filter(({ kind }) => kind !== 'keep').length
  return [
    ...(changes.code === 0 ? [] : [m.review_countCode({ count: changes.code })]),
    ...(touched(changes.parameters) === 0
      ? []
      : [m.review_countParameters({ count: touched(changes.parameters) })]),
    ...(examples === 0 ? [] : [m.review_countExamples({ count: examples })]),
  ]
}
