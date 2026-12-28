import { Effect } from 'effect'
import { Tasks } from './server/service.ts'
import { work } from './server/runner.ts'

export { tasksLayer } from './server/service.ts'

/** does the work beside a test, for as long as the test's scope is open */
export const worker = Effect.asVoid(Effect.forkScoped(work))

/** the kinds somebody offered to do */
export const handled = Effect.gen(function* () {
  const { handlers } = yield* Tasks
  return (yield* handlers).map(({ kind }) => kind)
})
