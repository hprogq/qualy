import type { ProfileIssue } from '@qualy/value-schema'
import { patternIssues, patternWeightIssues } from '@qualy/value-schema/regex'
import { PROBLEMS_LIMIT, parameterIssues } from './language/index.ts'
import { PARAMETERS_LIMIT } from './limits.ts'

const bytes = (text: string): number => new TextEncoder().encode(text).length

/**
 * What keeps parameters from being kept, whoever hands them in: the page finds
 * the same before it sends them as the server does when they arrive.
 */
export const keptParameterIssues = (parameters: unknown): readonly ProfileIssue[] => {
  if (bytes(JSON.stringify(parameters) ?? '') > PARAMETERS_LIMIT) {
    return [{ path: '', reason: 'parameters-too-large' }]
  }
  const shape = parameterIssues(parameters)
  if (shape.length > 0) return shape.slice(0, PROBLEMS_LIMIT)
  // what the patterns weigh together first: it stops at the line, where the
  // dialect check compiles every one of them however heavy
  const weight = patternWeightIssues(parameters)
  return weight.length > 0 ? weight : patternIssues(parameters)
}
