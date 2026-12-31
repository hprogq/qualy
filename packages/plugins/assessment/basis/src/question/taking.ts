import { Effect, Schema } from 'effect'
import { uuidInput } from '@qualy/api-kit/schema'
import {
  basisChanged,
  BasisChanges,
  QuestionPartRefused,
  type QuestionPartWriter,
} from '@qualy/plugin-assessment/plugin'
import { Charters } from '../charters/service.ts'
import { Dictionaries } from '../dictionaries/service.ts'
import { ReviewPoints } from '../points/service.ts'
import {
  CLAUSES_MOST,
  DICTIONARIES_MOST,
  POINT_LENGTH_MOST,
  POINTS_MOST,
  type SentBasis,
} from './words.ts'

// What a question goes by, taken with the question as it is saved.

const upTo = <S extends Schema.Top>(most: number, one: S) =>
  Schema.Array(one).check(Schema.isMaxLength(most))

const sentBasis = Schema.Struct({
  clauses: upTo(CLAUSES_MOST, uuidInput),
  open: upTo(CLAUSES_MOST, uuidInput),
  dictionaries: upTo(DICTIONARIES_MOST, Schema.Struct({ id: uuidInput, editionId: uuidInput })),
  points: upTo(
    POINTS_MOST,
    Schema.Struct({
      id: Schema.optional(uuidInput),
      kind: Schema.Literals(['condition', 'method']),
      text: Schema.String.check(Schema.isPattern(/\S/), Schema.isMaxLength(POINT_LENGTH_MOST)),
    }),
  ),
})

export const takeBasis: Effect.Effect<
  QuestionPartWriter,
  never,
  Charters | Dictionaries | ReviewPoints | BasisChanges
> = Effect.gen(function* () {
  const charters = yield* Charters
  const dictionaries = yield* Dictionaries
  const points = yield* ReviewPoints
  const changes = yield* BasisChanges
  return {
    put: Effect.fn('Basis.put')(function* (at, as, sent) {
      const wanted: SentBasis = yield* Schema.decodeUnknownEffect(sentBasis)(sent).pipe(
        Effect.mapError(
          () => new QuestionPartRefused({ issues: [{ path: '', reason: 'basis-invalid' }] }),
        ),
      )
      const changed = [
        yield* charters.goBy(as, at, { clauseIds: wanted.clauses, open: wanted.open }),
        yield* dictionaries.goBy(as, at, wanted.dictionaries),
        yield* points.goBy(as, at, wanted.points),
      ]
      // whoever works by it is told once, however much of it is different
      if (changed.includes(true)) {
        yield* basisChanged(at).pipe(Effect.provideService(BasisChanges, changes))
      }
    }),
  }
})
