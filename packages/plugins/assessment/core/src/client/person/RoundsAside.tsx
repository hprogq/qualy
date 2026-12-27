'use client'
import * as stylex from '@stylexjs/stylex'
import { AsidePart } from '@qualy/ui/folio'
import { linkStyles } from '@qualy/ui/link-styles'
import type { PersonContext } from '@qualy/ui-contract'
import { useApiQuery } from '@qualy/web-runtime'
import { useQuery } from '@qualy/web-runtime/query'
import { ROUNDS_SIDE } from '../../person-sides.ts'
import { assessmentApi } from '../api.ts'
import { LATEST, personRecordsRead } from './reads.ts'
import { RoundLines } from './RoundLines.tsx'
import * as m from '#messages'

/** the rounds somebody last took part in; nothing where there are none */
export default function RoundsAside({
  context: { userId, onSection },
}: {
  context: PersonContext
}) {
  const query = useApiQuery(assessmentApi)
  const read = useQuery(
    query.assessment.listUserBatches.queryOptions(personRecordsRead(userId, 1, LATEST)),
  )
  const items = read.data?.items ?? []
  if (items.length === 0) return null
  return (
    <AsidePart
      name={m.person_batchesTab()}
      tools={
        <button
          type="button"
          onClick={() => onSection(ROUNDS_SIDE)}
          {...stylex.props(linkStyles.link)}
        >
          {m.person_all()}
        </button>
      }
    >
      <RoundLines items={items} />
    </AsidePart>
  )
}
