import { Context, Effect, Layer } from 'effect'
import { type Checking, checkingOf } from './checks.ts'
import { servicesOf } from './common.ts'
import { type Deciding, decidingOf } from './deciding.ts'
import { type Exporting, exportingOf } from './exporting.ts'
import { type Making, makingOf } from './making.ts'
import { type Choosing, choosingOf } from './moments.ts'
import { type Reading, readingOf } from './reading.ts'
import { type Showing, showingOf } from './showing.ts'

/**
 * What a round came to at a moment, taken once and shown when and to whom an
 * administrator decides.
 *
 * `choosing` is about the moment it is taken of, `making` takes the copy and
 * answers for it, `deciding` is everything about a publication that may be
 * decided again; `reading`, `checking` and `exporting` are what whoever
 * publishes reads of it, looks over and takes out, and `showing` is what the
 * people in it see.
 */
export class Publications extends Context.Service<
  Publications,
  {
    readonly choosing: Choosing
    readonly making: Making
    readonly deciding: Deciding
    readonly reading: Reading
    readonly checking: Checking
    readonly exporting: Exporting
    readonly showing: Showing
  }
>()('@qualy/plugin-assessment-publication/Publications') {}

export const publicationsLayer = Layer.effect(
  Publications,
  Effect.map(servicesOf, (services) => ({
    choosing: choosingOf(services),
    making: makingOf(services),
    deciding: decidingOf(services),
    reading: readingOf(services),
    checking: checkingOf(services),
    exporting: exportingOf(services),
    showing: showingOf(services),
  })),
)
