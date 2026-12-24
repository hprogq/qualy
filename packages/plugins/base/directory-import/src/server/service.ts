import { Effect } from 'effect'
import { importBasics } from './basics.ts'
import { makeCommitting } from './committing.ts'
import { importDeps } from './deps.ts'
import { makeHistory } from './history.ts'
import { makePlanning } from './planning.ts'
import { makePreparing } from './preparing.ts'
import { makeReversing } from './reversing.ts'
import { importSource } from './source.ts'

// People in bulk: a spreadsheet in, a whole import out or nothing, and
// afterwards the history of what it did and the two ways to undo parts of
// it. The preview and the commit share one plan; the commit runs it again
// under the tenant lock and compares what it found with what the reader
// confirmed, so a tree or a roster that moved in between is a question put
// back to them rather than a difference written into the database.

export const make = Effect.gen(function* () {
  const deps = yield* importDeps
  const basics = importBasics(deps)
  const source = importSource(deps)
  const planning = makePlanning(deps, basics, source)
  return {
    ...makePreparing(deps, basics, source, planning),
    ...makeCommitting(deps, basics, source, planning),
    ...makeHistory(deps, basics),
    ...makeReversing(deps, basics),
  }
})

export type DirectoryImportShape = Effect.Success<typeof make>
