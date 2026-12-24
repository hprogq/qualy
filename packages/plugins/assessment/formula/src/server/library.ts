import { Context, Effect, Layer } from 'effect'
import { withDatabase } from '@qualy/plugin-database/server'
import { makeAllowance } from './library/allowance.ts'
import { makeAuthority } from './library/authority.ts'
import { makeFunctions } from './library/functions.ts'
import { makeHistory } from './library/history.ts'
import { makeProving } from './library/proving.ts'
import { makePublications } from './library/publication.ts'
import { makeVersions } from './library/versions.ts'

// A person's own scoring formulas: the drafts they keep, how a draft is
// tried and what becomes of it once it is published. The parts live beside
// this file in library/, each with the rules it keeps; here is what the rest
// of the plugin may ask of them together.

const make = Effect.gen(function* () {
  const withDb = yield* withDatabase
  const authority = yield* makeAuthority
  const allowance = yield* makeAllowance
  const proving = yield* makeProving(authority, allowance)
  const functions = yield* makeFunctions(authority, allowance)
  const history = yield* makeHistory(authority, allowance)
  const versions = yield* makeVersions(authority)
  const publications = yield* makePublications(authority, allowance, proving)

  // the database is provided once, here: the parts stay plain effects that
  // join whatever transaction they are run in
  const provided =
    <Args extends readonly unknown[], A, E, R>(run: (...args: Args) => Effect.Effect<A, E, R>) =>
    (...args: Args) =>
      withDb(run(...args))

  return {
    /**
     * Whether this person may write scoring formulas at all.
     *
     * On the library because it is the library's own capability, and the
     * template surface needs the same answer: a template's only product
     * action is becoming one of your own formulas, so somebody who may not
     * write one has nothing to do there.
     */
    requireAuthor: provided(authority.requireAuthor),
    /**
     * Counts one draft write against this person's allowance: a copied
     * template is a draft written too, and draws on the same one.
     */
    chargeDraftWrite: allowance.chargeDraftWrite,
    evaluate: provided(proving.evaluate),
    listFunctions: provided(functions.listFunctions),
    createFunction: provided(functions.createFunction),
    getFunction: provided(functions.getFunction),
    updateDraft: provided(functions.updateDraft),
    setStatus: provided(functions.setStatus),
    deleteFunction: provided(functions.deleteFunction),
    listDraftRevisions: provided(history.listDraftRevisions),
    getDraftRevision: provided(history.getDraftRevision),
    restoreDraft: provided(history.restoreDraft),
    listVersions: provided(versions.listVersions),
    getVersion: provided(versions.getVersion),
    updateVersionInfo: provided(versions.updateVersionInfo),
    publication: provided(publications.publication),
    publish: provided(publications.publish),
  }
})

export class FormulaLibrary extends Context.Service<FormulaLibrary, Effect.Success<typeof make>>()(
  '@qualy/plugin-assessment-formula/FormulaLibrary',
) {}

export const layer = Layer.effect(FormulaLibrary, make)
