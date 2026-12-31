import type { ReactNode } from 'react'
import * as stylex from '@stylexjs/stylex'
import { Checkbox } from '@qualy/ui/checkbox'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { endOf, headsOthers, isTop, ownWords } from '../../charters/tree.ts'
import type { ApiResult } from '@qualy/web-runtime/api'
import type { basisApi } from '../api.ts'
import { clauseName, sectionName } from '../charter/clause-names.ts'
import { aboutWords } from '../question/about-words.ts'
import type { FoundClause, RelatedClause } from '../question/use-bound.ts'
import { ClauseText } from './ClauseText.tsx'
import { Sparkle } from './Sparkle.tsx'
import * as m from '#messages'

// Clauses that somebody chooses from: each with its number, what it is about
// and what it says, those of one charter under its chapters.

const styles = stylex.create({
  from: {
    position: 'sticky',
    insetBlockStart: { default: -22, [breakpoints.phone]: -18 },
    zIndex: 2,
    margin: 0,
    paddingBlock: '10px 9px',
    fontSize: { default: 14, [breakpoints.phone]: 16 },
    lineHeight: '22px',
    fontWeight: 600,
    backgroundColor: tokens.surface,
  },
  edition: {
    marginInlineStart: 9,
    fontSize: 13,
    fontWeight: 400,
    color: tokens.mutedForeground,
  },
  chapter: {
    margin: 0,
    paddingBlock: '16px 8px',
    borderBlockStartWidth: 1,
    borderBlockStartStyle: 'solid',
    borderBlockStartColor: tokens.divider,
    fontSize: 13,
    lineHeight: '20px',
    fontWeight: 600,
    color: tokens.surfaceMutedForeground,
  },
  clause: {
    display: 'grid',
    gridTemplateColumns: {
      default: '18px minmax(58px, max-content) minmax(0, 1fr)',
      [breakpoints.phone]: '20px minmax(0, 1fr)',
    },
    columnGap: 14,
    paddingBlock: '12px 13px',
    borderBlockStartWidth: 1,
    borderBlockStartStyle: 'solid',
    borderBlockStartColor: tokens.divider,
    fontSize: { default: 14, [breakpoints.phone]: 16 },
    lineHeight: { default: '23px', [breakpoints.phone]: '26px' },
    cursor: 'pointer',
    contentVisibility: 'auto',
    containIntrinsicSize: 'auto 80px',
  },
  // what stands under a clause begins where its words do
  under: (deep: number) => ({
    paddingInlineStart: deep * 32,
    paddingBlock: 7,
    borderBlockStartWidth: 0,
  }),
  tick: { display: 'grid', height: 23, placeItems: 'center' },
  number: { maxWidth: 130, fontWeight: 600, overflowWrap: 'anywhere' },
  numberIn: { fontWeight: 400 },
  names: { fontWeight: 600 },
  said: { gridColumn: { default: 'auto', [breakpoints.phone]: 2 }, minWidth: 0 },
  topic: {
    display: 'block',
    fontSize: { default: 13, [breakpoints.phone]: 14 },
    lineHeight: '22px',
    color: tokens.mutedForeground,
  },
  why: {
    display: 'flex',
    alignItems: 'center',
    gap: 6,
    marginBlockStart: 4,
    fontSize: 13,
    lineHeight: '20px',
    color: tokens.surfaceMutedForeground,
  },
})

/** a clause as it stands in a list of them */
export interface ClauseLineOf extends Pick<
  FoundClause,
  'id' | 'key' | 'label' | 'path' | 'seat' | 'origin' | 'topic' | 'body'
> {
  readonly about?: RelatedClause['about']
}

/** how one of a charter's own clauses stands among the others */
export interface ClauseLevel {
  /** how many clauses it stands in */
  readonly deep: number
  /** its words only name what stands under it */
  readonly names: boolean
  /** what it stands under is chosen, and it with that; or some of what stands under it is */
  readonly held: 'with' | 'part' | null
  /** everything under it, which goes by it once it is chosen itself */
  readonly under: readonly string[]
}

export function ClauseLine({
  clause,
  name,
  level,
  find,
  chosen,
  disabled,
  onTurn,
}: {
  clause: ClauseLineOf
  name: string
  level?: ClauseLevel | undefined
  /** words somebody looks for */
  find: readonly string[]
  chosen: boolean
  disabled: boolean
  onTurn: () => void
}) {
  const deep = level?.deep ?? 0
  return (
    <label
      data-testid="pick-clause"
      data-deep={level?.deep}
      {...stylex.props(styles.clause, deep > 0 && styles.under(deep))}
    >
      <span {...stylex.props(styles.tick)}>
        <Checkbox
          aria-label={name}
          checked={
            level?.held === 'part' && !chosen ? 'indeterminate' : chosen || level?.held === 'with'
          }
          // what goes by the clause it stands in is not chosen by itself as well
          disabled={level?.held === 'with' || (disabled && !chosen)}
          onCheckedChange={onTurn}
        />
      </span>
      <span {...stylex.props(styles.number, deep > 0 && styles.numberIn)}>{name}</span>
      <span {...stylex.props(styles.said)}>
        {deep === 0 && clause.topic !== '' && (
          <span {...stylex.props(styles.topic)}>{clause.topic}</span>
        )}
        <span {...stylex.props(level?.names === true && styles.names)}>
          <ClauseText body={clause.body} find={find} />
        </span>
        {clause.about !== undefined && (
          <span {...stylex.props(styles.why)}>
            <Sparkle size={13} says={false} />
            {aboutWords(clause.about)}
          </span>
        )}
      </span>
    </label>
  )
}

type RoundClause = ApiResult<
  typeof basisApi,
  'assessmentBasis',
  'listRoundCharterClauses'
>['clauses'][number]

/** the clauses of one charter under its chapters, each of them down to the last number */
export function ClausesOfOne({
  clauses,
  held,
  line,
}: {
  clauses: readonly RoundClause[]
  /** those that are chosen, by their keys */
  held: ReadonlyMap<string, unknown>
  line: (clause: ClauseLineOf, name: string, level: ClauseLevel) => ReactNode
}) {
  let over = 0
  return clauses.map((clause, at) => {
    if (clause.kind === 'section') {
      return (
        <h4 key={clause.id} {...stylex.props(styles.chapter)}>
          {sectionName(clause)}
        </h4>
      )
    }
    if (isTop(clauses, at)) over = clause.depth
    const under = clauses.slice(at + 1, endOf(clauses, at)).map(({ key }) => key)
    const within = clauses
      .slice(0, at)
      .some((one, n) => one.kind === 'clause' && endOf(clauses, n) > at && held.has(one.key))
    // what it is about is said over it, and not once more in its words
    const deep = clause.depth - over
    const body = deep === 0 ? clause.body : ownWords(clause)
    return line({ ...clause, body }, clause.label || clauseName(clause), {
      deep,
      names: headsOthers(clauses, at),
      held: within ? 'with' : under.some((key) => held.has(key)) ? 'part' : null,
      under,
    })
  })
}

/** clauses of several charters, each under the name of its own */
export function ByCharter<One extends FoundClause>({
  clauses,
  line,
}: {
  clauses: readonly One[]
  line: (clause: One) => ReactNode
}) {
  return [...new Set(clauses.map(({ charterId }) => charterId))].map((id) => {
    const own = clauses.filter(({ charterId }) => charterId === id)
    return (
      <section key={id}>
        <h3 {...stylex.props(styles.from)}>{m.titled({ title: own[0]!.charter })}</h3>
        {own.map(line)}
      </section>
    )
  })
}

/** what stands over the clauses of one charter while they are read */
export const CharterTitle = ({ title, edition }: { title: string; edition: string | null }) => (
  <h3 {...stylex.props(styles.from)}>
    {m.titled({ title })}
    {edition !== null && <span {...stylex.props(styles.edition)}>{edition}</span>}
  </h3>
)
