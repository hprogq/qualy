import { useState } from 'react'
import { standingOf } from '../../batch/standing.ts'
import type { PaperQuestion } from './tree.ts'
import type { PaperWork } from './use-paper.ts'
import * as m from '#messages'

/** which of them are taken, and who may be: those that hold nothing unsaved to begin with */
export const usePicks = (questions: readonly PaperQuestion[]) => {
  const [turned, setTurned] = useState<ReadonlyMap<string, boolean>>(() => new Map())
  const isPicked = (one: PaperQuestion) => turned.get(one.id) ?? !one.unsaved
  const picked = questions.filter(isPicked)
  return {
    isPicked,
    picked,
    pick: (one: PaperQuestion, on: boolean) => setTurned((was) => new Map(was).set(one.id, on)),
    pickAll: (on: boolean) => setTurned(new Map(questions.map(({ id }) => [id, on]))),
    all:
      picked.length === 0
        ? false
        : picked.length === questions.length
          ? true
          : ('indeterminate' as const),
  }
}

/** what somebody should know of a question before it is put to use, or why it was not */
export const caveatsOf = (
  work: PaperWork,
  { id, unsaved }: PaperQuestion,
  refused: ReadonlyMap<string, string>,
): readonly string[] => {
  const why = refused.get(id)
  const routes = (work.alerts?.unreachable.routes ?? []).filter((one) => one.itemId === id)
  return [
    ...(why === undefined ? [] : [why]),
    ...(unsaved ? [m.items_publishSavedOnly()] : []),
    ...routes.map(({ route, participants: count }) =>
      (route === 'normal' ? m.items_structureReachNormal : m.items_structureReachEscalation)({
        count,
      }),
    ),
  ]
}

/** what comes of publishing, by whether the round is under way */
export const publishSays = ({ batch }: PaperWork): string =>
  (standingOf(batch.status, batch.currentPhaseId) === 'active'
    ? m.items_publishManyNow
    : m.items_publishManyLater)()
