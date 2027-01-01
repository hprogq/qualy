import { Effect, Layer, Schema as S } from 'effect'
import { Prompt } from 'effect/ai'
import type { Orm } from '@qualy/plugin-database/server'
import type { PluginFeature } from '@qualy/plugin-kit'
import { render, type Text } from '@qualy/text'
import type {
  AbilityTool,
  AbilityTools,
  OperationHandler,
  Outcome,
  ReadContext,
  ReadHandler,
  Ready,
  ToolContext,
} from './capability.ts'
import { givenOf } from './server/approvals.ts'
import { config } from './server/config.ts'
import { Conversations, makeConversations } from './server/conversations.ts'
import { encode } from './server/log.ts'
import { quoting } from './server/quotes.ts'
import { decodeParameters } from './server/tools.ts'

export { assistantFeature } from './index.ts'
export { Decided } from './actions.ts'
export { entities } from './db/entities.ts'
export { permissions } from './permissions.ts'
export { Conversations } from './server/conversations.ts'

/** what `Assistant.tools` carries into the assembly, for a suite that has none */
export const abilityIn = (feature: PluginFeature): AbilityTools =>
  (feature as unknown as { readonly value: AbilityTools }).value

/** the assistant over these abilities, configured the way a manifest would say it */
export const conversationsLayer = (abilities: readonly AbilityTools[], manifest: unknown = {}) =>
  Layer.effect(Conversations, makeConversations(abilities)).pipe(Layer.provide(config(manifest)))

type Given = Readonly<Record<string, unknown>>
type Asked = Omit<ToolContext, 'earlier' | 'file'> & Partial<Pick<ToolContext, 'earlier' | 'file'>>

/** the words of a person, for a tool that asks whether something is theirs */
export const quotedFrom = (...said: readonly string[]): ToolContext['quoted'] =>
  quoting(
    said.map((text) => ({
      role: 'user',
      parts: { ...encode(Prompt.make(text)) },
      artifact: null,
    })),
    { tools: new Map() },
  )

/**
 * The tools of one ability by their names, called as the platform calls them:
 * what a model sends is decoded, and what comes back is encoded, by what the
 * tool declares. For the suite of whoever wrote them, with no model and no
 * conversation; that everything around them holds is the platform's to prove.
 */
export const bench = Effect.fn('test.bench')(function* <Services = Orm>(feature: PluginFeature) {
  const { tools, bind } = abilityIn(feature)
  const handlers = yield* bind as Effect.Effect<Given, never, Services>
  const tool = <Kind extends AbilityTool['kind']>(name: string, kind: Kind) => {
    const [key, definition] =
      Object.entries(tools).find(([, one]) => one.tool.name === name && one.kind === kind) ?? []
    if (!key || !definition) throw new Error(`there is no ${kind} "${name}"`)
    return {
      handler: handlers[key],
      definition: definition as Extract<AbilityTool, { kind: Kind }>,
    }
  }
  const encoded = <A>(schema: S.Codec<A, unknown>, value: A) =>
    S.encodeEffect(schema)(value).pipe(Effect.orDie)
  /** nothing was asked of them before and no file was sent, unless a suite says so */
  const from = (context: Asked): ToolContext => ({
    earlier: () => [],
    file: () => undefined,
    ...context,
  })
  const operation = (name: string, given: Given) => {
    const { handler, definition } = tool(name, 'operation')
    return decodeParameters(definition.parameters, { note: 'Because.', ...given }).pipe(
      Effect.map((parameters) => ({
        definition,
        handler: handler as OperationHandler<unknown, unknown, unknown, unknown>,
        parameters: givenOf(parameters),
      })),
    )
  }
  const prepared = (name: string, given: Given, context: Asked) =>
    Effect.gen(function* () {
      const { definition, handler, parameters } = yield* operation(name, given)
      const ready = yield* handler.prepare(parameters, from(context))
      const all: readonly Ready<unknown, unknown, unknown>[] =
        ready === 'unchanged' ? [] : Array.isArray(ready) ? ready : [ready]
      return yield* Effect.forEach(all, ({ object, card, detail, commit }) =>
        Effect.gen(function* () {
          return {
            object,
            card: yield* encoded(definition.card, card),
            detail: definition.detail && (yield* encoded(definition.detail, detail)),
            commit: commit.pipe(
              Effect.flatMap(({ object, result }) =>
                Effect.map(encoded(definition.result, result), (result) => ({ object, result })),
              ),
            ),
          }
        }),
      )
    })
  return {
    read: (name: string, given: Given, context: Asked & Partial<ReadContext>) =>
      Effect.suspend(() => {
        const { handler, definition } = tool(name, 'read')
        return decodeParameters(definition.parameters, given).pipe(
          Effect.flatMap((parameters) =>
            (handler as ReadHandler<unknown, unknown>)(parameters, {
              locale: 'zh-CN',
              zone: 'UTC',
              ...from(context),
            }),
          ),
          Effect.flatMap((result) => encoded(definition.result, result)),
        )
      }),
    prepare: (name: string, given: Given, context: Asked) =>
      prepared(name, given, context).pipe(
        Effect.map((all) => {
          if (all.length > 1) throw new Error(`"${name}" came to ${all.length} things`)
          return all[0] ?? ('unchanged' as const)
        }),
      ),
    /** for an operation on several things at once, in the order of its card */
    prepareAll: prepared,
    standing: (name: string, given: Given, context: Asked) =>
      Effect.gen(function* () {
        const { handler, parameters } = yield* operation(name, given)
        if (!handler.standing) throw new Error(`nothing but its card does "${name}"`)
        return yield* handler.standing(parameters, from(context))
      }),
    /** for a thing that was made on its page out of one line of a card */
    made: (name: string, id: string, given: Given, context: Asked) =>
      Effect.gen(function* () {
        const { handler, parameters } = yield* operation(name, given)
        if (!handler.made) throw new Error(`no page makes anything of "${name}"`)
        return yield* handler.made(id, parameters, from(context))
      }),
    /** the words for a call, in the language given */
    say: (
      name: string,
      parameters: Given,
      outcome?: Outcome<unknown>,
      locale: 'zh-CN' | 'en-US' = 'zh-CN',
    ) => {
      const definition = Object.values(tools).find((one) => one.tool.name === name)
      const { doing, label, outcome: came, object } = definition!.say(parameters, outcome)
      const words = (one: Text) => render(one, { locale })
      return { doing: words(doing), label: words(label), outcome: came && words(came), object }
    },
  }
})
