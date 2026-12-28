import { HttpApiGroup } from 'effect/http-api'
import { pointEndpoints } from './api/points.ts'

// What the plugin answers, one file to each thing it keeps.

export const basisApiGroup = HttpApiGroup.make('assessmentBasis').add(...pointEndpoints)
