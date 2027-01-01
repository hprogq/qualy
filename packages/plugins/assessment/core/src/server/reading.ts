import { Effect, Layer } from 'effect'
import { AssessmentReading, AssessmentRoundMaking } from '../plugin.ts'
import { Assessment } from './index.ts'

// A round as its pages tell of it, handed to a neighbour (plugin.ts). The
// methods are the service's own: nothing is read another way for being told
// in words.

export const readingLayer = Layer.effect(
  AssessmentReading,
  Effect.map(Assessment, (assessment) => AssessmentReading.of(assessment)),
)

/** and one that is being set up */
export const roundMakingLayer = Layer.effect(
  AssessmentRoundMaking,
  Effect.map(Assessment, (assessment) => AssessmentRoundMaking.of(assessment)),
)
