import { type CommitMethods, makeCommitMethods } from './commit.ts'
import type { AdministrativeImportDeps } from './deps.ts'
import { makeImportJudging } from './judging.ts'
import { makeImportQuestion } from './question.ts'
import { makeImportReach } from './reach.ts'
import { makeSourceMethods, type SourceMethods } from './source.ts'

// Administrative facts in bulk: a workbook in, a whole import out or nothing,
// and afterwards the one way to take what is left of it back. What each import
// did is told with everything else the office did (office/acts.ts).
//
// Nothing here decides a fact a single record would decide differently. The
// writes and the withdrawals go through the same primitives the one-at-a-time
// doors use; what this module adds is reading a file, judging every row of it
// before any of it is written, and keeping the provenance.

export interface AdministrativeImportMethods extends SourceMethods, CommitMethods {}

export const makeAdministrativeImportMethods = (
  deps: AdministrativeImportDeps,
): AdministrativeImportMethods => {
  const question = makeImportQuestion(deps)
  const reach = makeImportReach(deps)
  return {
    ...makeSourceMethods(deps, question, reach),
    ...makeCommitMethods(deps, question, reach, makeImportJudging(deps, question, reach)),
  }
}
