'use client'
import { useState } from 'react'
import * as stylex from '@stylexjs/stylex'
import { ChevronRightIcon } from 'lucide-react'
import type { ReviewBasisContext } from '@qualy/plugin-assessment/surfaces'
import { Words } from '@qualy/ui/outline'
import { LoadFailure, useLoadFailure } from '@qualy/web-runtime'
import { clauseName } from '../charter/clause-names.ts'
import { byCharter, type ReadClause } from '../reading/use-question-basis.ts'
import { benchStyles as styles } from './bench-styles.ts'
import { ClaimPoints } from './ClaimPoints.tsx'
import { clausePiece } from './clause-piece.ts'
import { LookUp } from './LookUp.tsx'
import { clauseId, firstOf, pointId, type Uses } from './points-by-use.ts'
import { type ClaimBasis as Basis, useClaimBasis } from './use-claim-basis.ts'
import * as m from '#messages'

// What the claim on the desk is judged by, besides the rule on its question:
// the points that had a part in it, the clauses and the lists, each of them
// a press away from all there is of it.

function Clauses({
  clauses,
  uses,
  context,
}: {
  readonly clauses: readonly ReadClause[]
  readonly uses: Uses
  readonly context: ReviewBasisContext
}) {
  return byCharter(clauses).map((own) => (
    <div key={own[0]!.charterId}>
      <div {...stylex.props(styles.of)}>
        <span title={own[0]!.charter} {...stylex.props(styles.name)}>
          {own[0]!.charter}
        </span>
        <span {...stylex.props(styles.many)}>{m.claim_clauses({ count: own.length })}</span>
      </div>
      {own.map((clause) => {
        const piece = clausePiece(clause)
        const on = context.opened === piece
        const use = uses.get(clauseId(clause))
        return (
          <button
            key={clause.id}
            type="button"
            aria-pressed={on}
            data-testid="claim-clause"
            onClick={() => context.open({ key: piece, name: clause.charter })}
            {...stylex.props(styles.press, styles.clause, on && styles.clauseOn)}
          >
            <span {...stylex.props(styles.number, on && styles.numberOn)}>
              {clauseName(clause)}
            </span>
            <span {...stylex.props(styles.name)}>{clause.topic || clause.body}</span>
            {use !== undefined && context.mark(use)}
          </button>
        )
      })}
    </div>
  ))
}

type Page = 'points' | 'adding' | Basis['dictionaries'][number]

export default function ClaimBasis({ context }: { context: ReviewBasisContext }) {
  const { instanceId, item, uses, changes, part, mark } = context
  const { data, isError, error, refetch, isFetching } = useClaimBasis(instanceId, item.id, changes)
  const failure = useLoadFailure()
  const [page, setPage] = useState<Page | null>(null)
  const back = () => setPage(null)
  if (data === undefined) {
    return part({
      name: m.points_title(),
      children: isError ? (
        <LoadFailure
          size="section"
          failure={failure.of(error)}
          onRetry={() => void refetch()}
          retrying={isFetching}
        />
      ) : (
        <Words w={220} />
      ),
    })
  }
  const { points, clauses, dictionaries, manages } = data
  const all = [...points.question.points, ...points.round.points]
  return (
    <>
      {(all.length > 0 || manages) &&
        part({
          name: m.points_title(),
          tools: (
            <button
              type="button"
              onClick={() => setPage(all.length === 0 ? 'adding' : 'points')}
              {...stylex.props(styles.more)}
            >
              {all.length === 0 ? m.point_add() : m.claim_wholeList({ count: all.length })}
              <ChevronRightIcon aria-hidden {...stylex.props(styles.glyph)} />
            </button>
          ),
          children:
            all.length === 0 ? (
              <p {...stylex.props(styles.quiet)}>{m.claim_noPoints()}</p>
            ) : (
              <ul {...stylex.props(styles.list)}>
                {firstOf(all, uses).map((point) => {
                  const use = uses.get(pointId(point))
                  return (
                    <li key={point.id} {...stylex.props(styles.used)}>
                      {use === undefined ? (
                        <span aria-hidden {...stylex.props(styles.dot)} />
                      ) : (
                        mark(use)
                      )}
                      <span {...stylex.props(styles.text)}>{point.text}</span>
                    </li>
                  )
                })}
              </ul>
            ),
        })}
      {clauses.length > 0 &&
        part({
          name: m.reading_title(),
          children: <Clauses clauses={clauses} uses={uses} context={context} />,
        })}
      {dictionaries.length > 0 &&
        part({
          name: m.dictionaries_title(),
          children: dictionaries.map((dictionary) => (
            <button
              key={dictionary.id}
              type="button"
              data-testid="claim-dictionary"
              onClick={() => setPage(dictionary)}
              {...stylex.props(styles.press, styles.of, styles.line)}
            >
              <span title={dictionary.name} {...stylex.props(styles.name)}>
                {dictionary.name}
              </span>
              <span {...stylex.props(styles.many)}>{m.rows_many({ count: dictionary.rows })}</span>
              <ChevronRightIcon aria-hidden {...stylex.props(styles.glyph)} />
            </button>
          )),
        })}
      {page === null ? null : page === 'points' || page === 'adding' ? (
        <ClaimPoints
          context={context}
          basis={data}
          first={page === 'adding' ? 'adding' : 'list'}
          onBack={back}
        />
      ) : (
        <LookUp context={context} dictionary={page} onBack={back} />
      )}
    </>
  )
}
