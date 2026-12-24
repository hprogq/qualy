import { Context, Effect, Layer } from 'effect'
import { servicesOf } from './common.ts'
import { type Deciding, decidingOf } from './deciding.ts'
import { type Making, makingOf } from './making.ts'
import { type Reading, readingOf } from './reading.ts'
import { type Showing, showingOf } from './showing.ts'

/**
 * What a round came to at a moment, taken once and shown when and to whom an
 * administrator decides.
 *
 * `making` takes the copy and answers for it, `deciding` is everything about
 * a publication that may be decided again, `reading` is what whoever
 * publishes reads of it, and `showing` what the people in it do.
 */
export class Publications extends Context.Service<
  Publications,
  {
    readonly making: Making
    readonly deciding: Deciding
    readonly reading: Reading
    readonly showing: Showing
  }
>()('@qualy/plugin-assessment-publication/Publications') {}

export const publicationsLayer = Layer.effect(
  Publications,
  Effect.map(servicesOf, (services) => ({
    making: makingOf(services),
    deciding: decidingOf(services),
    reading: readingOf(services),
    showing: showingOf(services),
  })),
)
