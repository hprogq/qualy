import { useState } from 'react'
import * as stylex from '@stylexjs/stylex'
import { PageLink, useApiQuery } from '@qualy/web-runtime'
import { useQuery } from '@qualy/web-runtime/query'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { assessmentApi } from '../../api.ts'
import { stageStaffingNote } from '../../review/stage-words.ts'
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
  one: {
    color: 'inherit',
    borderRadius: 4,
    outline: 'none',
    textDecorationLine: { default: 'none', ':hover': 'underline' },
    textUnderlineOffset: 3,
    boxShadow: { default: 'none', ':focus-visible': `0 0 0 2px ${tokens.focusRing}` },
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
  const { reviewers } = stage
  const named = whole ? reviewers : reviewers.slice(0, FEW)
  // two of one name are told apart by their numbers, and only then
  const twice = (name: string) => reviewers.filter((one) => one.name === name).length > 1
  return (
    <ul data-testid="whose-turn" {...stylex.props(styles.who)}>
      {named.map(({ id, name, businessNo }) => {
        const said = twice(name) && businessNo !== null ? `${name} ${businessNo}` : name
        return (
          <li key={id} data-testid="reviewer" title={businessNo ?? undefined}>
            <PageLink
              page="auth/user-detail"
              params={{ userId: id }}
              unavailable={<span>{said}</span>}
              {...stylex.props(styles.one)}
            >
              {said}
            </PageLink>
          </li>
        )
      })}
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
