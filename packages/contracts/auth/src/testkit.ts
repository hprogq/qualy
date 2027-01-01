import { Effect, Layer } from 'effect'
import { Places, type InstitutionNamed } from './place.ts'

/** the institutions a command may be told of, for a suite that runs one: a command is at no address itself */
export const placesOf = (
  institutions: readonly InstitutionNamed[] | Places['Service']['institutions'],
): Layer.Layer<Places> =>
  Layer.succeed(Places, {
    here: Effect.die(new Error('a command is at no address')),
    addressOf: () => undefined,
    institutions: Effect.isEffect(institutions) ? institutions : Effect.succeed(institutions),
  })
