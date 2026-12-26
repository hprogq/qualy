import { useState } from 'react'
import * as stylex from '@stylexjs/stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { useList } from '@qualy/web-i18n'
import { useApiQuery } from '@qualy/web-runtime'
import { useQuery } from '@qualy/web-runtime/query'
import { assessmentApi } from '../../api.ts'
import { stageStaffingNote } from '../../review/stage-words.ts'
import { PersonKey } from '../../people/PersonKey.tsx'
import * as m from '#messages'

// Whose hands a claim is in at the step it stands at, or why it is in
// nobody's: under that step, for whoever the round lets know. It says nothing
// where they may not, and where no round is open.

/** as many as are named before the others are asked for */
const FEW = 6

const styles = stylex.create({
  who: {
    display: 'flex',
    flexWrap: 'wrap',
    columnGap: 8,
    margin: 0,
    marginBlockStart: 2,
    padding: 0,
    listStyle: 'none',
    fontSize: 12.5,
    lineHeight: '18px',
    color: tokens.mutedForeground,
  },
  all: {
    padding: 0,
    color: tokens.surfaceMutedForeground,
    textDecorationLine: 'underline',
    textUnderlineOffset: 3,
    cursor: 'pointer',
  },
  nobody: { color: tokens.warningForeground },
})

export function WhoseTurn({ entryId }: { entryId: string }) {
  const query = useApiQuery(assessmentApi)
  const listed = useList()
  const [whole, setWhole] = useState(false)
  const tracking = useQuery({
    ...query.assessment.getReviewTracking.queryOptions({ params: { entryId } }),
    staleTime: 15_000,
    retry: false,
  }).data
  if (tracking?.available !== true) return null
  const [stage] = tracking.stages
  if (stage === undefined) return null
  const nobody = stageStaffingNote(stage)
  if (nobody !== null)
    return (
      <div data-testid="whose-turn" {...stylex.props(styles.who, styles.nobody)}>
        {nobody}
      </div>
    )
  const { reviewers, nodeName, roleNames } = stage
  const named = whole ? reviewers : reviewers.slice(0, FEW)
  // two of one name are told apart by their numbers, and only then
  const twice = (name: string) => reviewers.filter((one) => one.name === name).length > 1
  return (
    <ul data-testid="whose-turn" {...stylex.props(styles.who)}>
      {named.map((one) => (
        <li key={one.id} data-testid="reviewer">
          <PersonKey
            who={{ name: one.name, number: one.businessNo, userId: one.id }}
            role={m.records_reviewer()}
            as={[listed(roleNames), nodeName ?? ''].filter((word) => word !== '')}
            reviews
          >
            {twice(one.name) && one.businessNo !== null
              ? `${one.name} ${one.businessNo}`
              : one.name}
          </PersonKey>
        </li>
      ))}
      {named.length < reviewers.length && (
        <li>
          <button type="button" onClick={() => setWhole(true)} {...stylex.props(styles.all)}>
            {m.claims_everybodyAt({ count: reviewers.length })}
          </button>
        </li>
      )}
    </ul>
  )
}

/** the same where only their names are told, as whoever judges beside them is */
export function ReviewersNamed({ names }: { names: readonly string[] }) {
  if (names.length === 0) return null
  return (
    <ul data-testid="whose-turn" {...stylex.props(styles.who)}>
      {names.map((name, at) => (
        <li key={`${name}:${String(at)}`}>{name}</li>
      ))}
    </ul>
  )
}
