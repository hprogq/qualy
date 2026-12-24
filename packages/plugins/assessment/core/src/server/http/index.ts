import { HttpApiBuilder } from 'effect/http-api'
import { accessHandlers } from './access.ts'
import { administrativeHandlers } from './administrative.ts'
import { batchHandlers, watchBatchHandler } from './batches.ts'
import { entryHandlers } from './entries.ts'
import { local } from './handler.ts'
import { itemHandlers } from './items.ts'
import { phaseHandlers } from './phases.ts'
import { reviewHandlers } from './reviews.ts'
import { rosterHandlers } from './roster.ts'

export const assessmentApiHandlers = HttpApiBuilder.group(local, 'assessment', (handlers) =>
  handlers
    .handleAll({
      ...batchHandlers,
      ...phaseHandlers,
      ...accessHandlers,
      ...rosterHandlers,
      ...itemHandlers,
      ...entryHandlers,
      ...reviewHandlers,
      ...administrativeHandlers,
    })
    .handleRaw('watchBatch', watchBatchHandler),
)
