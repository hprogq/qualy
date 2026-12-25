import { makeOfficeActs, type OfficeActsMethods } from './acts.ts'
import type { OfficeAsking, OfficeDeps } from './asking.ts'
import { makeOfficeExporting, type OfficeExporting } from './exporting.ts'
import { makeOfficeReading, type OfficeReading } from './reading.ts'
import { makeTargetsMethods, type TargetsMethods } from './targets.ts'

// What the office records in a round, as its page reads it. Recording and
// taking back are in administrative-record, files in administrative-import.

export interface OfficeMethods
  extends OfficeReading, OfficeActsMethods, TargetsMethods, OfficeExporting {}

export const makeOfficeMethods = (deps: OfficeDeps, asking: OfficeAsking): OfficeMethods => ({
  ...makeOfficeReading(deps, asking),
  ...makeOfficeActs(deps, asking),
  ...makeTargetsMethods(deps, asking),
  ...makeOfficeExporting(deps, asking),
})
