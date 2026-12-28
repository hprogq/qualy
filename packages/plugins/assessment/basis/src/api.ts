import { HttpApiGroup } from 'effect/http-api'
import { charterEndpoints } from './api/charters.ts'
import { clauseEndpoints } from './api/clauses.ts'
import { dictionaryEndpoints } from './api/dictionaries.ts'
import { pointEndpoints } from './api/points.ts'
import { readingEndpoints } from './api/reading.ts'

// What the plugin answers, one file to each thing it keeps.

export const basisApiGroup = HttpApiGroup.make('assessmentBasis').add(
  ...pointEndpoints,
  ...charterEndpoints,
  ...clauseEndpoints,
  ...dictionaryEndpoints,
  ...readingEndpoints,
)
