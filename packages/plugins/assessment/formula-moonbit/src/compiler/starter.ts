import { inputOrder, kindOf, type ChoiceSchema, type InputSchema } from '@qualy/value-schema'
import { ENTRY } from './given.ts'
import { fieldName, memberName } from './names.ts'

/**
 * A formula to begin from: a line for every option of the first choice there
 * is, and without one the first parameter that says how much or whether.
 */
export const starterSource = (parameters: InputSchema): string => {
  const names = inputOrder(parameters)
  const first = (kind: string): string | undefined =>
    names.find((name) => kindOf(parameters.properties[name]!) === kind)
  const body = (): string => {
    const choice = first('choice')
    if (choice !== undefined) {
      const { enum: options } = parameters.properties[choice] as ChoiceSchema
      const arms = options.map((option) => `    ${memberName(option)} => dec("0")\n`)
      return `match given.${fieldName(choice)} {\n${arms.join('')}  }`
    }
    const decimal = first('decimal')
    if (decimal !== undefined) return `given.${fieldName(decimal)}`
    const integer = first('integer')
    if (integer !== undefined) return `whole(given.${fieldName(integer)})`
    const boolean = first('boolean')
    if (boolean === undefined) return 'dec("0")'
    return `if given.${fieldName(boolean)} {\n    dec("1")\n  } else {\n    dec("0")\n  }`
  }
  return `${ENTRY} {\n  ${body()}\n}\n`
}
