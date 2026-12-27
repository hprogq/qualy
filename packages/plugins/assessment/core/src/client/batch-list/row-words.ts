import * as m from '#messages'
import { dotDay } from '../batch/dates.ts'
import type { BatchCardRow } from '../batch/hero.ts'
import type { BatchStanding } from '../batch/standing.ts'
import { readableZone } from '@qualy/ui/instant'

// How a round's row words where the round is, and when the next thing happens.

/**
 * The stage column: where the batch is, or what it has of a plan. A batch
 * with no stages at all is one whose setting up is not finished.
 */
export function stageOf(row: BatchCardRow) {
  if (row.currentPhaseName !== null) return row.currentPhaseName
  return row.timeline.length > 0
    ? m.batch_stageCount({ total: row.timeline.length })
    : m.batch_stageIncomplete()
}

export type ListTime = { text: string; at: string | null; zone: string | undefined }

export function timeOf(
  row: BatchCardRow & { createdAt: string },
  standing: BatchStanding,
): ListTime {
  const zone = readableZone(row.timezone)
  const dated = (say: (date: string) => string, at: string): ListTime => ({
    text: say(dotDay(at, zone)),
    at,
    zone,
  })
  const timeline = row.timeline
  if (standing === 'archived') {
    // the last stage that was entered is the closest thing to a close the
    // plan records; a batch that never ran a stage ended when it was made
    const last = [...timeline].reverse().find((entry) => entry.entry.kind === 'entered')
    return dated((date) => m.batch_endedOn({ date }), last?.entry.at ?? row.createdAt)
  }
  if (standing === 'active') {
    const at = timeline.findIndex((entry) => entry.status === 'current')
    const next = timeline[at + 1]
    return next?.entry.kind === 'planned' && next.entry.at !== null
      ? dated((date) => m.batch_stageUntil({ date }), next.entry.at)
      : { text: m.flow_endPending(), at: null, zone }
  }
  const first = timeline.find((entry) => entry.entry.kind === 'planned' && entry.entry.at !== null)
  return first?.entry.at
    ? dated((date) => m.batch_startsOn({ date }), first.entry.at)
    : { text: m.batch_timeUnset(), at: null, zone }
}
