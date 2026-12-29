import { Duration, Effect } from 'effect'
import type { Orm, QueryFailed } from '@qualy/plugin-database/server'
import type { Documents } from '@qualy/plugin-documents/server'
import type { Secrets } from '@qualy/plugin-secrets/plugin'
import type { Storage } from '@qualy/plugin-storage/server'
import {
  type Task,
  type TaskFailed,
  type TaskHandler,
  type TaskPostponed,
} from '@qualy/plugin-tasks/server'
import { db } from '../charters/db.ts'
import { drawPages } from '../charters/drawing.ts'

// The pages of a file a dictionary was made of, as they look: each drawn once,
// for whoever holds the rows against it.

export const DRAW_SOURCE = 'assessment.dictionary.draw'

type Needs = Orm | Storage | Documents | Secrets

const drawing = Effect.fn('Dictionaries.draw')(function* ({ tenantId, subject }: Task) {
  const file = yield* db.query((k) =>
    k
      .selectFrom('DictionaryImport')
      .select(['attachmentId', 'createdBy'])
      .where('tenantId', '=', tenantId)
      .where('id', '=', subject)
      .executeTakeFirst(),
  )
  // it went with the dictionary it was of
  if (file === undefined) return
  yield* drawPages({ tenantId, attachmentId: file.attachmentId, ownerUserId: file.createdBy })
})

export const drawSourceHandler: TaskHandler<Needs> = {
  kind: DRAW_SOURCE,
  concurrency: 1,
  timeout: Duration.minutes(10),
  run: (task): Effect.Effect<void, TaskFailed | TaskPostponed | QueryFailed, Needs> =>
    drawing(task),
}
