import { makeRoundActs, type RoundActs } from './acts.ts'
import { type CheckingDeps, type CheckingMethods, makeChecking } from './checking.ts'
import { type ExportingDeps, type ExportingMethods, makeExporting } from './exporting.ts'
import { makeRoundClaimsReading, type RoundClaimsReading } from './reading.ts'
import { makeSeveral, type SeveralDeps, type SeveralMethods } from './several.ts'

// Everything the office asks about the claims of a round and may do about
// them, whoever filed them and whoever judged them.

export interface RoundClaimMethods
  extends RoundClaimsReading, RoundActs, CheckingMethods, SeveralMethods, ExportingMethods {}

export const makeRoundClaimMethods = (
  deps: CheckingDeps & SeveralDeps & ExportingDeps,
): RoundClaimMethods => ({
  ...makeRoundClaimsReading(deps),
  ...makeRoundActs(deps),
  ...makeChecking(deps),
  ...makeSeveral(deps),
  ...makeExporting(deps),
})
