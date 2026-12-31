import { Context, Effect, Layer } from 'effect'
import type { Audit } from '@qualy/audit-contract/effect'
import {
  AssessmentConfigurationAccess,
  AssessmentItemCandidates,
  BasisChanges,
  QuestionParts,
} from '@qualy/plugin-assessment/plugin'
import type { Orm } from '@qualy/plugin-database/server'
import type { Documents } from '@qualy/plugin-documents/server'
import type { Llm, LlmFeatures } from '@qualy/plugin-llm/server'
import type { Secrets } from '@qualy/plugin-secrets/plugin'
import type { Storage } from '@qualy/plugin-storage/server'
import { Rbac } from '@qualy/rbac-contract/effect'
import { libraryContext } from '../charters/context.ts'
import { makeRoundReach } from '../charters/round-reach.ts'
import { makeDictionaryAccess } from './access.ts'
import { type BindingMethods, makeBinding } from './binding.ts'
import { type EditingMethods, makeEditing } from './editing.ts'
import { type FromClauseMethods, makeFromClause } from './from-clause.ts'
import { type ImportingMethods, makeImporting } from './importing.ts'
import { type LookupMethods, makeLookup } from './looking.ts'
import { makePublishing, type PublishingMethods } from './publishing.ts'
import { makeSources, type SourceMethods } from './sources.ts'
import { makeViewing, type ViewingMethods } from './viewing.ts'

/**
 * The dictionaries of an institution, for whoever keeps them, whoever runs a
 * round, and whatever looks something up in one.
 */
export class Dictionaries extends Context.Service<
  Dictionaries,
  ViewingMethods &
    SourceMethods &
    EditingMethods &
    FromClauseMethods &
    ImportingMethods &
    PublishingMethods &
    BindingMethods &
    LookupMethods
>()('@qualy/plugin-assessment-basis/Dictionaries') {}

const make = Effect.gen(function* () {
  const context = yield* libraryContext
  const rbac = yield* Rbac
  const rounds = yield* AssessmentConfigurationAccess
  const reach = makeRoundReach(context, rounds, yield* AssessmentItemCandidates)
  const access = makeDictionaryAccess(context, rbac)
  return Dictionaries.of({
    ...makeViewing(context, access, rounds),
    ...makeSources(context, access),
    ...makeEditing(context, access),
    ...makeFromClause(context),
    ...makeImporting(context),
    ...makePublishing(context, rbac, access),
    ...makeBinding(context, rounds, reach, yield* BasisChanges, yield* QuestionParts),
    ...(yield* makeLookup(context, rounds, reach)),
  })
})

export const dictionariesLayer: Layer.Layer<
  Dictionaries,
  never,
  | Orm
  | Rbac
  | Audit
  | Storage
  | Documents
  | Secrets
  | Llm
  | LlmFeatures
  | AssessmentConfigurationAccess
  | AssessmentItemCandidates
  | BasisChanges
  | QuestionParts
> = Layer.effect(Dictionaries, make)
