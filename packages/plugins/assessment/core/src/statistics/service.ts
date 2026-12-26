import type { Audit } from '@qualy/audit-contract/effect'
import { makeStatisticsAsking, type StatisticsDeps } from './asking.ts'
import { makeStatisticsExporting, type StatisticsExportingMethods } from './exporting.ts'
import { makeStatisticsFrame, type StatisticsFrameMethods } from './frame.ts'
import { makeReviewStatistics, type ReviewStatisticsMethods } from './reviewed.ts'
import { makeScoreStatistics, type ScoreStatisticsMethods } from './scores.ts'

// The statistics of a round, for whoever runs it and whoever was given them
// over some of its people (§32.121).

export interface StatisticsMethods
  extends
    StatisticsFrameMethods,
    ScoreStatisticsMethods,
    ReviewStatisticsMethods,
    StatisticsExportingMethods {}

export const makeStatisticsMethods = (
  deps: StatisticsDeps & { readonly audit: Pick<typeof Audit.Service, 'record'> },
): StatisticsMethods => {
  const asking = makeStatisticsAsking(deps)
  const reading = {
    ...makeStatisticsFrame(asking),
    ...makeScoreStatistics(asking),
    ...makeReviewStatistics(asking),
  }
  return { ...reading, ...makeStatisticsExporting(asking, reading, deps) }
}
