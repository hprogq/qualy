import { HttpApiGroup } from 'effect/http-api'
import { peopleEndpoints } from './api/people.ts'
import { providerEndpoints } from './api/providers.ts'
import { userTypeEndpoints } from './api/user-types.ts'
import { userEndpoints } from './api/users.ts'

// The identity api this plugin serves, as definitions only. Each part of it -
// the shapes, and the endpoints that carry them - stands in api/ under what
// it is about.
//
// Paths are frozen (tools/tests/support/frozen-routes.ts). State is replaced
// through an idempotent subresource rather than an action segment, which is
// why enabling a type is a PUT on /status and not a POST to /enable.

export const identityApiGroup = HttpApiGroup.make('identity').add(
  ...providerEndpoints,
  ...userTypeEndpoints,
  ...userEndpoints,
  ...peopleEndpoints,
)

// who is signed in, which other plugins' pages ask as well
export { sessionApiGroup } from './api/session.ts'
