'use client'
import { useState } from 'react'
import * as stylex from '@stylexjs/stylex'
import { ChevronRightIcon, ScrollTextIcon, Table2Icon } from 'lucide-react'
import type { ReviewBasisContext } from '@qualy/plugin-assessment/surfaces'
import { Words } from '@qualy/ui/outline'
import { LoadFailure, useLoadFailure } from '@qualy/web-runtime'
import { clauseName } from '../charter/clause-names.ts'
import { byCharter } from '../reading/use-question-basis.ts'
import { benchStyles as styles } from './bench-styles.ts'
import { ClaimPoints } from './ClaimPoints.tsx'
import { clausePiece, dictionaryPiece } from './pieces.ts'
import { dueFirst, pointId } from './points-by-use.ts'
import { useClaimBasis } from './use-claim-basis.ts'
import * as m from '#messages'

// What the claim on the desk is judged by, besides the rule on its question:
// every point there is, the lists its names are looked up in, and the clauses
// it goes by. A list and a clause open where the papers lie, where there is
// room to read them.

export default function ClaimBasis({ context }: { context: ReviewBasisContext }) {
  const { instanceId, item, found, looked, changes, part, point, opened, open } = context
  const { data, isError, error, refetch, isFetching } = useClaimBasis(instanceId, item.id, changes)
  const failure = useLoadFailure()
  const [editing, edit] = useState<'list' | 'adding' | null>(null)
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
  const number = new Map(all.map(({ id }, at) => [id, at + 1]))
  return (
    <>
      {(all.length > 0 || manages) &&
        part({
          name: m.points_title(),
          looked,
          tools: (
            <>
              {all.length > 0 && <span>{m.claim_pointsMany({ count: all.length })}</span>}
              {manages && (
                <button
                  type="button"
                  onClick={() => edit(all.length === 0 ? 'adding' : 'list')}
                  {...stylex.props(styles.more)}
                >
                  {(all.length === 0 ? m.point_add : m.claim_editPoints)()}
                </button>
              )}
            </>
          ),
          children:
            all.length === 0 ? (
              <p {...stylex.props(styles.quiet)}>{m.claim_noPoints()}</p>
            ) : (
              dueFirst(all, found).map((one) =>
                point({ id: pointId(one), text: one.text, number: number.get(one.id)! }),
              )
            ),
        })}
      {dictionaries.length > 0 &&
        part({
          name: m.dictionaries_title(),
          children: dictionaries.map((dictionary) => {
            const key = dictionaryPiece(dictionary)
            return (
              <button
                key={dictionary.id}
                type="button"
                aria-pressed={opened === key}
                data-testid="claim-dictionary"
                onClick={() => open({ key, name: dictionary.name })}
                {...stylex.props(styles.entry, styles.press, opened === key && styles.entryOn)}
              >
                <Table2Icon aria-hidden {...stylex.props(styles.icon)} />
                <span {...stylex.props(styles.entrySays)}>
                  <span {...stylex.props(styles.entryName)}>{dictionary.name}</span>
                  <span {...stylex.props(styles.entrySub)}>
                    {m.rows_many({ count: dictionary.rows })}
                  </span>
                </span>
                <ChevronRightIcon aria-hidden {...stylex.props(styles.goes)} />
              </button>
            )
          }),
        })}
      {clauses.length > 0 &&
        part({
          name: m.reading_title(),
          children: byCharter(clauses).map((own) => (
            <div key={own[0]!.charterId}>
              <div {...stylex.props(styles.entry)}>
                <ScrollTextIcon aria-hidden {...stylex.props(styles.icon)} />
                <span {...stylex.props(styles.entrySays)}>
                  <span {...stylex.props(styles.entryName)}>{own[0]!.charter}</span>
                  {own[0]!.code !== null && (
                    <span {...stylex.props(styles.entrySub)}>{own[0]!.code}</span>
                  )}
                </span>
              </div>
              {own.map((clause) => {
                const key = clausePiece(clause)
                const name = clauseName(clause)
                return (
                  <button
                    key={clause.id}
                    type="button"
                    aria-pressed={opened === key}
                    data-testid="claim-clause"
                    onClick={() => open({ key, name, sized: true })}
                    {...stylex.props(styles.clause, styles.press, opened === key && styles.entryOn)}
                  >
                    <span {...stylex.props(styles.number)}>{name}</span>
                    <span {...stylex.props(styles.topic)}>{clause.topic || clause.body}</span>
                    <ChevronRightIcon aria-hidden {...stylex.props(styles.goes)} />
                  </button>
                )
              })}
            </div>
          )),
        })}
      {editing !== null && (
        <ClaimPoints context={context} basis={data} first={editing} onBack={() => edit(null)} />
      )}
    </>
  )
}
