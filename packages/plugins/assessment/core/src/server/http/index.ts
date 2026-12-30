import { HttpApiBuilder } from 'effect/http-api'
import { accessHandlers } from './access.ts'
import { administrativeHandlers } from './administrative.ts'
import { batchHandlers, watchBatchHandler } from './batches.ts'
import { entryHandlers } from './entries.ts'
import { local } from './handler.ts'
import { itemHandlers } from './items.ts'
import { myHandlers } from './mine.ts'
import { officeHandlers } from './office.ts'
import { phaseHandlers } from './phases.ts'
import { reviewHandlers } from './reviews.ts'
import { rosterHandlers } from './roster.ts'
import { roundClaimHandlers } from './round-claims.ts'
import { roundHandlers } from './rounds.ts'
import { settingsHandlers } from './settings.ts'
import { statisticsHandlers } from './statistics.ts'

export const assessmentApiHandlers = HttpApiBuilder.group(local, 'assessment', (handlers) =>
  handlers
    .handleAll({
      ...batchHandlers,
      ...roundHandlers,
      ...settingsHandlers,
      ...phaseHandlers,
      ...accessHandlers,
      ...rosterHandlers,
      ...itemHandlers,
      ...entryHandlers,
      ...myHandlers,
      ...reviewHandlers,
      ...roundClaimHandlers,
      ...administrativeHandlers,
      ...officeHandlers,
      ...statisticsHandlers,
    })
    .handleRaw('watchBatch', watchBatchHandler),
)
