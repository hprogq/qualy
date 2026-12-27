import { ENUM_LABELS, kindOf, type NormalizedInputSchema } from '@qualy/value-schema'
import { parameterWordIssues } from '../../parameter-words.ts'
import { parameterReasonWords } from '../words/parameter-words.ts'

/** what of a parameter is written in the table, in the order it stands */
export const COLUMNS = ['title', 'name', 'kind', 'rules', 'hint'] as const
export type ParameterColumn = (typeof COLUMNS)[number]

/** what its author has yet to say of each parameter, by the cell it is said in */
export const wordProblems = (
  parameters: NormalizedInputSchema,
): ReadonlyMap<string, ReadonlyMap<ParameterColumn, string>> => {
  const problems = new Map<string, Map<ParameterColumn, string>>()
  for (const { path, reason } of parameterWordIssues(parameters)) {
    const [, name = '', what] = path.split('.')
    const at: ParameterColumn = what === ENUM_LABELS ? 'rules' : 'title'
    const said = problems.get(name) ?? new Map<ParameterColumn, string>()
    if (!said.has(at)) said.set(at, parameterReasonWords(reason))
    problems.set(name, said)
  }
  return problems
}

/** a yes or a no is held to nothing */
export const hasRules = (parameters: NormalizedInputSchema, name: string): boolean =>
  kindOf(parameters.properties[name]!) !== 'boolean'
