import type { Orm } from '@qualy/plugin-database/server'
import { Context, Layer, type Effect } from 'effect'
import { ExtensionPoint, Plugin, type PluginFeature } from '@qualy/plugin-kit'
import type { Text } from '@qualy/text'
import type { DataClass, ModelKind } from './profiles.ts'

// The gateway's face for the plugins that call it: each declares, ahead of
// time, what it uses a model for, what kinds of data that sends, and what the
// ability may do.
//
// The declarations are the terms an institution is shown before it opens
// anything. Nothing is sent for an ability nobody declared or nobody opened,
// and one that comes to say something new waits until it is confirmed again.

const CODE = /^[a-z][a-z0-9-]*(?:\.[a-z0-9-]+)+$/

/** something the terms name: known by its id, said by its label */
export interface AiTerm {
  readonly id: string
  readonly label: Text
}

/** a kind of data a model is sent */
export interface AiData extends AiTerm {
  /** how sensitive it is, which decides the providers it may reach */
  readonly class: DataClass
}

export interface AiRetention extends AiTerm {
  /** an ISO 8601 period: `P3Y` */
  readonly duration: string
}

/**
 * Something an ability can do beyond reading.
 *
 * It says what doing it means, and no more. That a person decides on it, and
 * whether they may let it run for the rest of a conversation, follows from
 * these two facts and is not a plugin's to ask for.
 */
export interface AiOperation extends AiTerm {
  /** how a person takes it back, in one sentence; null where they cannot */
  readonly undo: Text | null
  /** whether it touches only what is the person's own, or others' as well */
  readonly reach: 'own' | 'shared'
}

/** Whether a person has to decide on it every single time. */
export const alwaysAsked = (operation: Pick<AiOperation, 'undo' | 'reach'>): boolean =>
  operation.undo === null || operation.reach === 'shared'

/**
 * One of the questions an ability asks, where they are not all for the same
 * kind of model or do not all carry the same data.
 *
 * Which model answers it is the deployment's to say. An institution is told
 * of every provider these reach, and a step is held to what its own data may
 * be sent to: words to look a rule up by go where a certificate may not.
 */
export interface AiStep {
  /** within the ability: `read`, `order` */
  readonly id: string
  readonly kind: ModelKind
  /** which of the ability's data it is sent, by id; all of it where that is not said */
  readonly data?: readonly string[]
  /** whether the ability does its work without this one, only less well, where no model serves it */
  readonly optional?: boolean
}

interface Declared {
  readonly code: string
  readonly name: Text
  readonly purpose: AiTerm
  readonly data: readonly AiData[]
}

/** how often something was done, on the days it was done at all */
export type OnDays = readonly { readonly day: string; readonly count: number }[]

/** What a service was used for over some days, as whoever keeps its conversations counts it. */
export interface AiUse {
  /** each time somebody asked for something, and how many of them there were */
  readonly days: OnDays
  readonly people: number
  readonly abilities: readonly {
    readonly code: string
    /** each time it was used to answer somebody, however often within that */
    readonly days: OnDays
    readonly people: number
    /** what was done with it, by the ids of its operations */
    readonly operations: readonly { readonly id: string; readonly count: number }[]
  }[]
}

/** What an institution turns on before any ability; a product has one. */
export interface AiService extends Declared {
  readonly kind: 'service'
  readonly permission: string
  readonly retention: readonly AiRetention[]
  /**
   * What an institution has used it for since a day began, counted by days in
   * a time zone. Numbers and no words of anybody's.
   */
  readonly used?: (asked: {
    readonly tenantId: string
    readonly since: Date
    readonly zone: string
  }) => Effect.Effect<AiUse, never, Orm>
  readonly onCloseCapability?: (
    tenantId: string,
    code: string,
    userId?: string,
  ) => Effect.Effect<void, never, Orm>
  readonly onDisable?: (tenantId: string) => Effect.Effect<void, never, Orm>
}

/**
 * An ability the assistant uses in a conversation, for somebody who is there:
 * with the service's own model, and kept as long as the conversation.
 */
export interface AiConversation extends Declared {
  readonly kind: 'conversation'
  /** a drawing of the shared icon set, by its name */
  readonly icon?: string
  /** who may use it; what each tool reads and does its owner checks as well */
  readonly permission: string
  readonly operations: readonly AiOperation[]
  /** what it asks besides the conversation itself, of other models */
  readonly steps?: readonly AiStep[]
}

/**
 * An ability that works with nobody there to ask: it is sent something, it
 * answers, and it does nothing else.
 */
export interface AiBackground extends Declared {
  readonly kind: 'background'
  /** a drawing of the shared icon set, by its name */
  readonly icon?: string
  /** how long what it produced is kept */
  readonly retention: readonly AiRetention[]
  /** its questions, where there is more than one kind; every call then names one of them */
  readonly steps?: readonly AiStep[]
  /**
   * What must hold for the data of each single call, where an institution
   * having opened the ability is not enough. What it is, and whether it
   * holds, only the plugin knows: each call brings the check, and the gateway
   * asks it before sending and again before handing over the answer.
   */
  readonly basis?: AiTerm
  /**
   * An institution closed it, or the service it belongs to: whatever is still
   * to be done is dropped and what was said is said no more, in the same
   * transaction. Opening it again brings none of it back.
   */
  readonly onClose?: (tenantId: string) => Effect.Effect<void, never, Orm>
}

/** One use of AI, which an institution opens on its own. */
export type AiCapability = AiConversation | AiBackground
export type AiFeature = AiService | AiCapability

export const serviceIn = (catalog: readonly AiFeature[]): AiService | undefined =>
  catalog.find((item) => item.kind === 'service')

export const capabilitiesIn = (catalog: readonly AiFeature[]): readonly AiCapability[] =>
  catalog.filter((item) => item.kind !== 'service')

/** the questions an ability asks of models of its own */
export const stepsOf = (item: AiFeature): readonly AiStep[] =>
  item.kind === 'service' ? [] : (item.steps ?? [])

/** the kinds of data a step is sent, or the whole ability where it has none */
export const classesOf = (item: AiFeature, step?: AiStep): readonly DataClass[] =>
  item.data.flatMap(({ id, class: kind }) =>
    step?.data === undefined || step.data.includes(id) ? [kind] : [],
  )

/** how long anything is kept; a conversation's own terms say it for what is used in it */
export const retentionOf = (item: AiFeature): readonly AiRetention[] =>
  item.kind === 'conversation' ? [] : item.retention

/** the service, and every ability declared for it, in plugin order */
export class FeatureCatalog extends Context.Service<FeatureCatalog, readonly AiFeature[]>()(
  '@qualy/plugin-llm/Features',
) {}

export const AiDeclarations = ExtensionPoint.make<AiFeature>('@qualy/plugin-llm/features', {
  phase: 'prepare',
})

const PERIOD = /^P[1-9][0-9]*[DMY]$/
const STEP = /^[a-z][a-z0-9-]{0,30}$/

/** the declarations checked against each other; anything a tenant could not be told plainly is refused */
export const compileFeatures = (items: readonly AiFeature[]): readonly AiFeature[] => {
  const refuse = (what: string): never => {
    throw new Error(`AI declarations: ${what}`)
  }
  const ids = new Set<string>()
  const claim = (id: string, owner: string) => {
    if (!CODE.test(id) || id.length > 63) refuse(`${owner} names something "${id}"`)
    if (ids.has(id)) refuse(`"${id}" is declared twice`)
    ids.add(id)
  }
  const services = items.filter((item) => item.kind === 'service')
  if (services.length > 1) refuse(`${services.map((item) => item.code).join(' and ')} both serve`)
  for (const item of items) {
    const { code } = item
    claim(code, code)
    claim(item.purpose.id, code)
    if (!item.data.length) refuse(`${code} does not say what it reads`)
    for (const { id } of item.data) claim(id, code)
    if (item.kind !== 'background' && !item.permission) refuse(`${code} names no permission`)
    if (item.kind !== 'service' && !services.length) refuse(`${code} belongs to no service`)
    const steps = stepsOf(item)
    for (const [n, step] of steps.entries()) {
      if (!STEP.test(step.id)) refuse(`${code} has a step "${step.id}"`)
      if (steps.findIndex(({ id }) => id === step.id) !== n)
        refuse(`${code} has "${step.id}" twice`)
      const unknown = step.data?.find((id) => !item.data.some((known) => known.id === id))
      if (unknown !== undefined)
        refuse(`${code} sends "${unknown}" in ${step.id}, and does not declare it`)
      if (step.data?.length === 0) refuse(`${code} sends nothing in ${step.id}`)
    }
    if (item.kind === 'conversation') {
      for (const { id } of item.operations) claim(id, code)
      continue
    }
    if (!item.retention.length) refuse(`${code} does not say how long anything is kept`)
    for (const { id, duration } of item.retention) {
      claim(id, code)
      if (!PERIOD.test(duration)) refuse(`${id} is kept for "${duration}"`)
    }
    if (item.kind === 'service') continue
    if (item.basis) claim(item.basis.id, code)
    // somebody in a conversation decides what to bring into it; here nobody does
    else if (item.data.some((x) => x.class === 'personal'))
      refuse(`${code} reads about people with nobody there, and names no basis for it`)
  }
  return items
}

const declare = (feature: AiFeature): PluginFeature => Plugin.contribute(AiDeclarations, feature)

export const Ai = {
  declare,

  /**
   * An ability that works in the background. One the assistant uses in a
   * conversation is declared with the assistant, which writes this half too.
   */
  capability: (capability: Omit<AiBackground, 'kind'>): PluginFeature =>
    declare({ kind: 'background', ...capability }),

  provider: Plugin.provideExtension(AiDeclarations, {
    compile: (items) => Layer.succeed(FeatureCatalog, compileFeatures(items.map((x) => x.value))),
  }),
}
