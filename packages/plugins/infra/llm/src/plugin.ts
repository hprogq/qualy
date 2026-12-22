import type { Orm } from '@qualy/plugin-database/server'
import { Context, Layer, type Effect } from 'effect'
import { ExtensionPoint, Plugin, type PluginFeature } from '@qualy/plugin-kit'
import type { Text } from '@qualy/text'
import type { DataClass, ModelProfile } from './profiles.ts'

// The gateway's face for the plugins that call it: each declares, ahead of
// time, what it will call a model for and what kind of data that sends.
//
// The declarations are what a tenant is told before it turns models on - the
// features in the notice - and the gateway sends nothing for a purpose
// nobody declared, or with a kind of data its declaration does not name. A
// plugin added to the assembly with a new purpose changes what the tenant
// confirmed, so the switch asks again.

export interface LlmPurpose {
  /** a dotted code the declaring plugin owns: `assessment-assist.item-proposal` */
  readonly code: string
  /** the one kind of data calls for this purpose carry */
  readonly dataClass: DataClass
  /** the feature's name in the notice */
  readonly label: Text
  /** what the feature sends, in one sentence, in the notice */
  readonly description: Text
}

export interface LlmPurposeDeclaration {
  readonly owner: string
  readonly purposes: readonly LlmPurpose[]
}

export interface RegisteredPurpose extends LlmPurpose {
  readonly owner: string
}

/** every purpose the assembly declared, in plugin order */
export class LlmPurposeCatalog extends Context.Service<
  LlmPurposeCatalog,
  readonly RegisteredPurpose[]
>()('@qualy/plugin-llm/LlmPurposeCatalog') {}

export const LlmPurposeDeclarations = ExtensionPoint.make<LlmPurposeDeclaration>(
  '@qualy/plugin-llm/purposes',
  { phase: 'prepare' },
)

const CODE = /^[a-z][a-z0-9-]*(?:\.[a-z0-9-]+)+$/

/** the declarations flattened with their owners, a code claimed twice or malformed refused */
export const compilePurposes = (
  declarations: readonly LlmPurposeDeclaration[],
): RegisteredPurpose[] => {
  const owners = new Map<string, string>()
  const catalog: RegisteredPurpose[] = []
  for (const declaration of declarations) {
    for (const purpose of declaration.purposes) {
      if (!CODE.test(purpose.code) || purpose.code.length > 63) {
        throw new Error(`model purpose "${purpose.code}" of ${declaration.owner} is malformed`)
      }
      if (purpose.dataClass === 'personal') {
        throw new Error(
          `model purpose ${purpose.code} of ${declaration.owner} declares personal data, which no model may receive`,
        )
      }
      const previous = owners.get(purpose.code)
      if (previous !== undefined) {
        throw new Error(
          `model purpose ${purpose.code} is declared by both ${previous} and ${declaration.owner}`,
        )
      }
      owners.set(purpose.code, declaration.owner)
      catalog.push({ ...purpose, owner: declaration.owner })
    }
  }
  return catalog
}

export const LlmPurposes = {
  /** declares what this plugin calls a model for */
  declare: (owner: string, purposes: readonly LlmPurpose[]): PluginFeature =>
    Plugin.contribute(LlmPurposeDeclarations, { owner, purposes }),

  /** the gateway's interpretation: the finished catalog, before any layer builds */
  provider: Plugin.provideExtension(LlmPurposeDeclarations, {
    compile: (declarations) =>
      Layer.succeed(
        LlmPurposeCatalog,
        compilePurposes(declarations.map((declaration) => declaration.value)),
      ),
  }),
}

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

interface Declared {
  readonly code: string
  readonly name: Text
  readonly permission: string
  readonly purpose: AiTerm
  readonly data: readonly AiData[]
}

/** What an institution turns on before any ability; a product has one. */
export interface AiService extends Declared {
  readonly kind: 'service'
  readonly retention: readonly AiRetention[]
  readonly advice: Text
  readonly onCloseCapability?: (
    tenantId: string,
    code: string,
    userId?: string,
  ) => Effect.Effect<void, never, Orm>
  readonly onDisable?: (tenantId: string) => Effect.Effect<void, never, Orm>
}

/**
 * One use of AI, which an institution opens on its own.
 *
 * `conversation`: the assistant works with it for somebody who is there,
 * under the service's own model and kept as long as the conversation.
 * `background`: it reads and answers with nobody watching, does nothing else,
 * and says itself how long what it produced is kept.
 */
export interface AiCapability extends Declared {
  readonly kind: 'conversation' | 'background'
  readonly operations: readonly AiOperation[]
  /** models it needs besides the one that answers for it */
  readonly models?: readonly ModelProfile[]
  readonly retention: readonly AiRetention[]
}

export type AiFeature = AiService | AiCapability

export const serviceIn = (catalog: readonly AiFeature[]): AiService | undefined =>
  catalog.find((item) => item.kind === 'service')

export const capabilitiesIn = (catalog: readonly AiFeature[]): readonly AiCapability[] =>
  catalog.filter((item) => item.kind !== 'service')

/** the service, and every ability declared for it, in plugin order */
export class FeatureCatalog extends Context.Service<FeatureCatalog, readonly AiFeature[]>()(
  '@qualy/plugin-llm/Features',
) {}

export const AiDeclarations = ExtensionPoint.make<AiFeature>('@qualy/plugin-llm/features', {
  phase: 'prepare',
})

const PERIOD = /^P[1-9][0-9]*[DMY]$/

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
    if (!item.permission) refuse(`${code} names no permission`)
    if (!item.data.length) refuse(`${code} does not say what it reads`)
    for (const { id } of [...item.data, ...item.retention]) claim(id, code)
    for (const { id, duration } of item.retention)
      if (!PERIOD.test(duration)) refuse(`${id} is kept for "${duration}"`)
    // what a conversation reads is kept with the conversation
    if (item.kind === 'conversation' && item.retention.length)
      refuse(`${code} is kept with its conversation and may not say how long`)
    if (item.kind !== 'conversation' && !item.retention.length)
      refuse(`${code} does not say how long anything is kept`)
    if (item.kind === 'service') continue
    if (!services.length) refuse(`${code} belongs to no service`)
    if (item.kind === 'background' && item.operations.length)
      refuse(`${code} acts with nobody there to ask`)
    for (const { id } of item.operations) claim(id, code)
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
  capability: (capability: Omit<AiCapability, 'kind' | 'operations'>): PluginFeature =>
    declare({ kind: 'background', operations: [], ...capability }),

  provider: Plugin.provideExtension(AiDeclarations, {
    compile: (items) => Layer.succeed(FeatureCatalog, compileFeatures(items.map((x) => x.value))),
  }),
}
