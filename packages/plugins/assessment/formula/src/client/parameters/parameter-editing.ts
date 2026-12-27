import type { Draft } from '../draft/use-draft.ts'
import type { FormulaLanguageClient } from '../language/index.ts'
import type { ParameterEdit } from './ParameterCard.tsx'
import {
  followRemoval,
  followRename,
  withCopy,
  withOrder,
  withoutParameter,
} from './parameter-form.ts'

/**
 * What can be done to a draft's parameters. The examples follow: what one says
 * of a parameter goes along with its name, and goes when it goes. So does the
 * source, where its language can tell every place that reads the parameter.
 */
export const parameterEditing = (draft: Draft, client: FormulaLanguageClient | null) => {
  /** the source after a parameter got another name; null where nothing in it is to be followed */
  const renamedIn = (source: string, was: string, name: string): string | null => {
    if (was === name || client?.renamed === undefined) return null
    const next = client.renamed({ source, parameters: draft.content.parameters }, was, name)
    return next === source ? null : next
  }
  return {
    onDone: ({ was, name, options, parameters }: ParameterEdit): void => {
      const source = was === null ? null : renamedIn(draft.content.source, was, name)
      const change = (examples: Draft['content']['examples']) => ({
        parameters,
        ...(was === null ? {} : { examples: followRename(examples, was, name, options) }),
      })
      if (source === null) return draft.edit((now) => change(now.examples))
      draft.rewrite((now) => ({ ...change(now.examples), source }))
    },
    onRemove: (name: string): void =>
      draft.edit((now) => ({
        parameters: withoutParameter(now.parameters, name),
        examples: followRemoval(now.examples, name),
      })),
    onMove: (from: number, to: number): void =>
      draft.edit((now) => ({ parameters: withOrder(now.parameters, from, to) })),
    /** the same again under it, by a name nobody has; the examples say of both what they said of the one */
    onCopy: (name: string): string => {
      const { parameters, copy } = withCopy(draft.content.parameters, name)
      draft.edit((now) => ({
        parameters,
        examples: now.examples.map((example) =>
          Object.hasOwn(example.input, name)
            ? { ...example, input: { ...example.input, [copy]: example.input[name] } }
            : example,
        ),
      }))
      return copy
    },
  }
}
