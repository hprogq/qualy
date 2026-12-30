import type { Answered, Earlier } from '../capability.ts'
import type { Message } from './db.ts'
import { decode } from './log.ts'

// What an ability's tools were asked earlier in a conversation, and what they
// answered.
//
// A person decides on what was submitted in the end. What was tried and turned
// down on the way there is only in the conversation, and a tool may have to
// say of it what matters to them.

type Row = Pick<Message, 'role' | 'parts'>
interface Tools {
  readonly tools: ReadonlyMap<string, { readonly definition: { readonly ability: string } }>
}

const answeredIn = (rows: readonly Row[], own: (tool: string) => boolean): readonly Answered[] => {
  const asked = new Map<string, unknown>()
  return rows.flatMap(({ role, parts }) =>
    role === 'user'
      ? []
      : decode(parts).content.flatMap(({ content }) =>
          typeof content === 'string'
            ? []
            : content.flatMap((part) => {
                if (part.type === 'tool-call') {
                  if (own(part.name)) asked.set(part.id, part.params)
                  return []
                }
                // one that was asked for permission first has an answer only later
                if (part.type !== 'tool-result' || !asked.has(part.id)) return []
                const parameters = asked.get(part.id)
                asked.delete(part.id)
                return [{ tool: part.name, parameters, result: part.result }]
              }),
        ),
  )
}

/** of one ability alone, out of these rows, looked through once somebody wants to know */
export const earlierIn = (rows: readonly Row[], { tools }: Tools, ability: string): Earlier => {
  let answered: readonly Answered[] | undefined
  return () =>
    (answered ??= answeredIn(rows, (tool) => tools.get(tool)?.definition.ability === ability))
}
