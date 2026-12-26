import { useState } from 'react'
import * as stylex from '@stylexjs/stylex'
import { authTerms } from '@qualy/auth-contract/terms'
import { useTerm } from '@qualy/plugin-settings/client/terms'
import { Button } from '@qualy/ui/button'
import { Popover, PopoverContent, PopoverTrigger } from '@qualy/ui/popover'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { useList } from '@qualy/web-i18n'
import { PageLink, useApiQuery } from '@qualy/web-runtime'
import { useQuery } from '@qualy/web-runtime/query'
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
    padding: 0,
    font: 'inherit',
    color: tokens.surfaceMutedForeground,
    borderRadius: 4,
    outline: 'none',
    textDecorationLine: 'underline',
    textDecorationColor: {
      default: `color-mix(in oklab, ${tokens.foreground} 22%, transparent)`,
      ':hover': tokens.foreground,
    },
    textUnderlineOffset: 3,
    boxShadow: { default: 'none', ':focus-visible': `0 0 0 2px ${tokens.focusRing}` },
    cursor: 'pointer',
  },
  // ---- who one of them is ----
  card: { gap: 10, padding: 16 },
  name: { fontSize: 16, lineHeight: '24px', fontWeight: 600 },
  facts: {
    display: 'grid',
    gridTemplateColumns: 'max-content minmax(0, 1fr)',
    columnGap: 14,
    rowGap: 6,
    margin: 0,
    fontSize: 13,
    lineHeight: '20px',
  },
  fact: { color: tokens.mutedForeground },
  value: {
    display: 'flex',
    minWidth: 0,
    flexWrap: 'wrap',
    columnGap: 8,
    margin: 0,
    overflowWrap: 'anywhere',
    fontVariantNumeric: 'tabular-nums',
  },
  ways: { display: { default: 'flex', ':empty': 'none' }, gap: 8, paddingBlockStart: 2 },
  all: {
    padding: 0,
    color: tokens.surfaceMutedForeground,
    textDecorationLine: 'underline',
    textUnderlineOffset: 3,
    cursor: 'pointer',
  },
  nobody: { color: tokens.warningForeground },
})

/** the round it is in, for the way to its own staff */
export interface RoundOf {
  readonly id: string
  /** the reader runs it, and opens its staff */
  readonly manages: boolean
}

export function WhoseTurn({ entryId, round }: { entryId: string; round?: RoundOf | undefined }) {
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
          <Reviewer
            {...one}
            said={
              twice(one.name) && one.businessNo !== null
                ? `${one.name} ${one.businessNo}`
                : one.name
            }
            as={[listed(roleNames), nodeName ?? ''].filter((word) => word !== '')}
            round={round}
          />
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

/** one of them by name, and who that is a press away */
function Reviewer({
  id,
  name,
  businessNo,
  said,
  as,
  round,
}: {
  id: string
  name: string
  businessNo: string | null
  /** the name as it is told apart from the others */
  said: string
  /** what they review here as: the role, and where they hold it */
  as: readonly string[]
  round: RoundOf | undefined
}) {
  const number = useTerm(authTerms.businessNumber)
  return (
    <Popover>
      <PopoverTrigger asChild>
        <button
          type="button"
          aria-label={m.claims_reviewerOpen({ name: said })}
          {...stylex.props(styles.one)}
        >
          {said}
        </button>
      </PopoverTrigger>
      <PopoverContent align="start" width={244} aria-label={name} xstyle={styles.card}>
        <div {...stylex.props(styles.name)}>{name}</div>
        <dl {...stylex.props(styles.facts)}>
          {businessNo !== null && (
            <>
              <dt {...stylex.props(styles.fact)}>{number}</dt>
              <dd {...stylex.props(styles.value)}>{businessNo}</dd>
            </>
          )}
          {as.length > 0 && (
            <>
              <dt {...stylex.props(styles.fact)}>{m.claims_reviewerAs()}</dt>
              <dd {...stylex.props(styles.value)}>
                {as.map((word) => (
                  <span key={word}>{word}</span>
                ))}
              </dd>
            </>
          )}
        </dl>
        <div {...stylex.props(styles.ways)}>
          {round?.manages === true && (
            <Button variant="outline" size="sm" asChild>
              <PageLink
                page="assessment/batch-access"
                params={{ batchId: round.id }}
                search={{ person: id }}
                unavailable={null}
              >
                {m.claims_reviewerAccess()}
              </PageLink>
            </Button>
          )}
          <Button variant="outline" size="sm" asChild>
            <PageLink page="auth/user-detail" params={{ userId: id }} unavailable={null}>
              {m.claims_reviewerUser()}
            </PageLink>
          </Button>
        </div>
      </PopoverContent>
    </Popover>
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
