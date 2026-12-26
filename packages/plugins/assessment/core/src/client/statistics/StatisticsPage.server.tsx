import { firstScreen } from '@qualy/web-rsc/first-screen'
import { settle } from '@qualy/web-rsc/queries'
import { renderRequest } from '@qualy/web-rsc/request'
import { batchIdOf, keyed, readBatch } from '../batch/batch-reads.server.ts'
import { holdsStanding } from '../batch/capabilities.ts'
import {
  FIRST_UNITS,
  frameRead,
  quotaRead,
  reviewsRead,
  spreadRead,
  statisticsPlaceOf,
  unitsRead,
} from './reads.ts'
import StatisticsPage from './StatisticsPage.tsx'
import { StatisticsPageOutline } from './StatisticsOutline.tsx'

// The statistics of a round as a server draws them
// (docs/adr/0012-rsc-data-mode.md): the side the address names, of whom and
// as of when it names, for a reader the batch says is told them - handed to
// the page, which asks for the rest as somebody moves about in it.

export default function Statistics({
  params = {},
}: {
  params?: Readonly<Record<string, string | undefined>>
}) {
  const place = statisticsPlaceOf((key) => renderRequest().url.searchParams.get(key))
  return firstScreen(<StatisticsPageOutline tab={place.tab} />, async () => {
    const page = <StatisticsPage />
    const batchId = batchIdOf(params)
    if (batchId === undefined) return { page }
    const subject = settle(await readBatch(batchId).exit)
    if (
      subject.kind !== 'answer' ||
      !holdsStanding(subject.value.batch.capabilities, 'statistics') ||
      subject.value.batch.status === 'draft'
    ) {
      return { page }
    }
    const frame = frameRead(batchId, place.tab === 'reviews' ? { source: null } : place)
    const side = () => {
      if (place.tab === 'items') {
        const items = quotaRead(batchId, place)
        return [
          keyed('getItemStatistics', items, (client) => client.assessment.getItemStatistics(items)),
        ]
      }
      if (place.tab === 'reviews') {
        const reviews = reviewsRead(batchId, place)
        return [
          keyed('getReviewStatistics', reviews, (client) =>
            client.assessment.getReviewStatistics(reviews),
          ),
        ]
      }
      const spread = spreadRead(batchId, place)
      const groups = quotaRead(batchId, place)
      const units = unitsRead(batchId, place, FIRST_UNITS)
      return [
        keyed('getScoreSpread', spread, (client) => client.assessment.getScoreSpread(spread)),
        keyed('getGroupStatistics', groups, (client) =>
          client.assessment.getGroupStatistics(groups),
        ),
        keyed('listUnitStatistics', units, (client) => client.assessment.listUnitStatistics(units)),
      ]
    }
    return {
      page,
      reads: [
        keyed('getStatistics', frame, (client) => client.assessment.getStatistics(frame)),
        ...side(),
      ],
    }
  })
}
