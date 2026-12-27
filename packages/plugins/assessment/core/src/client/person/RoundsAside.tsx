'use client'
import * as stylex from '@stylexjs/stylex'
import { AsidePart, AsideWaits } from '@qualy/ui/folio'
import { linkStyles } from '@qualy/ui/link-styles'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import type { PersonContext } from '@qualy/ui-contract'
import { useApiQuery } from '@qualy/web-runtime'
import { useQuery } from '@qualy/web-runtime/query'
import { ROUNDS_SIDE } from '../../person-sides.ts'
import { assessmentApi } from '../api.ts'
import { LATEST, personRecordsRead } from './reads.ts'
import { RoundLines } from './RoundLines.tsx'
import * as m from '#messages'

const styles = stylex.create({ none: { color: tokens.mutedForeground } })

/** the rounds somebody last took part in */
export default function RoundsAside({
  context: { userId, onSection },
}: {
  context: PersonContext
}) {
  const query = useApiQuery(assessmentApi)
  const read = useQuery(
    query.assessment.listUserBatches.queryOptions(personRecordsRead(userId, 1, LATEST)),
  )
  const items = read.data?.items
  if (read.isError && items === undefined) return null
  return (
    <AsidePart
      name={m.person_batchesTab()}
      {...(items === undefined || items.length === 0
        ? {}
        : {
            tools: (
              <button
                type="button"
                onClick={() => onSection(ROUNDS_SIDE)}
                {...stylex.props(linkStyles.link)}
              >
                {m.person_all()}
              </button>
            ),
          })}
    >
      {items === undefined ? (
        <AsideWaits rows={1} />
      ) : items.length === 0 ? (
        <span {...stylex.props(styles.none)}>{m.person_batchesEmpty()}</span>
      ) : (
        <RoundLines items={items} />
      )}
    </AsidePart>
  )
}
