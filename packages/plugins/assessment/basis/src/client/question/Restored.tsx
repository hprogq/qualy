import { useEffect, useRef } from 'react'
import type { QuestionBasisContext, QuestionBasisDesk } from '@qualy/plugin-assessment/surfaces'
import { type KeptBasis, PART } from '../../question/words.ts'
import { nextPoint } from './setup/use-writing.ts'
import { useDescribed } from './use-described.ts'
import { useDesk } from './use-desk.ts'

const NOTHING: KeptBasis = { clauses: [], dictionaries: [], points: [] }

/**
 * What an earlier version of a question went by, handed over as what was
 * changed. A version keeps what everything was called then; what it is now,
 * and what it says, is read again.
 */
export function Restored({
  context,
  kept,
  onPart,
  onEnd,
}: {
  context: QuestionBasisContext
  kept: Readonly<Record<string, unknown>>
  onPart: QuestionBasisDesk['onPart']
  onEnd: () => void
}) {
  const { value, put } = useDesk(context, { readOnly: false, onPart })
  const described = useDescribed(context.batchId)
  const began = useRef(false)
  const latest = useRef({ put, onEnd, described })
  latest.current = { put, onEnd, described }
  const known = value !== undefined
  useEffect(() => {
    if (!known || began.current) return
    began.current = true
    const { clauses, dictionaries, points } = (kept[PART] ?? NOTHING) as KeptBasis
    const open = new Set(clauses.flatMap((one) => (one.open ? [one.charterId] : [])))
    latest.current.described.both(
      {
        clauses: clauses.map(({ id }) => id),
        dictionaries: dictionaries.map(({ id, editionId }) => ({ id, editionId })),
      },
      (found) => {
        latest.current.put({
          clauses: found.clauses.map((one) => ({ ...one, open: open.has(one.charterId) })),
          dictionaries: found.dictionaries,
          points: points.map(({ id, kind, text }) => ({ key: nextPoint(), id, kind, text })),
        })
        latest.current.onEnd()
      },
      () => latest.current.onEnd(),
    )
  }, [known, kept])
  return null
}
