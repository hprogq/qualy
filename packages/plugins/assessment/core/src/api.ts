import { HttpApiGroup } from 'effect/http-api'
import { accessEndpoints } from './api/access.ts'
import { administrativeEndpoints } from './api/administrative.ts'
import { officeEndpoints } from './api/office.ts'
import { batchEndpoints } from './api/batches.ts'
import { entryEndpoints } from './api/entries.ts'
import { itemEndpoints } from './api/items.ts'
import { myEndpoints } from './api/mine.ts'
import { phaseEndpoints } from './api/phases.ts'
import { reviewEndpoints } from './api/reviews.ts'
import { rosterEndpoints } from './api/roster.ts'
import { roundClaimEndpoints } from './api/round-claims.ts'
import { roundEndpoints } from './api/rounds.ts'
import { settingsEndpoints } from './api/settings.ts'
import { statisticsEndpoints } from './api/statistics.ts'

// The wire contract of this domain. Each part of it - the shapes, and the
// endpoints that carry them - stands in api/ under what it is about.

export const assessmentApiGroup = HttpApiGroup.make('assessment').add(
  ...batchEndpoints,
  ...roundEndpoints,
  ...settingsEndpoints,
  ...phaseEndpoints,
  ...accessEndpoints,
  ...rosterEndpoints,
  ...itemEndpoints,
  ...entryEndpoints,
  ...myEndpoints,
  ...reviewEndpoints,
  ...roundClaimEndpoints,
  ...administrativeEndpoints,
  ...officeEndpoints,
  ...statisticsEndpoints,
)
