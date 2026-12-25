import { HttpApiGroup } from 'effect/http-api'
import { managedEndpoints } from './api/managed.ts'
import { seenEndpoints } from './api/seen.ts'

// Two readers, and nothing shared between them but the names of things.
// Whoever publishes reads the whole copy and decides what is shown; whoever is
// in it reads their own result and as much of the others' as was decided.

export const publicationApiGroup = HttpApiGroup.make('assessmentPublication').add(
  ...managedEndpoints,
  ...seenEndpoints,
)
