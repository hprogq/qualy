import { HttpApiBuilder } from 'effect/http-api'
import { charterHandlers } from './charters.ts'
import { clauseHandlers } from './clauses.ts'
import { dictionaryHandlers } from './dictionaries.ts'
import { local } from './handler.ts'
import { pointHandlers } from './points.ts'
import { readingHandlers } from './reading.ts'

export const basisApiHandlers = HttpApiBuilder.group(local, 'assessmentBasis', (handlers) =>
  handlers.handleAll({
    ...pointHandlers,
    ...charterHandlers,
    ...clauseHandlers,
    ...dictionaryHandlers,
    ...readingHandlers,
  }),
)
