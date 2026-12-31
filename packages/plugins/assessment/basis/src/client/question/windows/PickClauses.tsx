import { type ReactNode, useDeferredValue, useState } from 'react'
import * as stylex from '@stylexjs/stylex'
import { SearchXIcon } from 'lucide-react'
import { Button } from '@qualy/ui/button'
import { ChooseWindow } from '@qualy/ui/choose-window'
import { HandWaits } from '@qualy/ui/folio'
import { generated } from '@qualy/ui/generated'
import { Nothing } from '@qualy/ui/nothing'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { LoadFailure, useApiQuery, useLoadFailure } from '@qualy/web-runtime'
import { useQuery } from '@qualy/web-runtime/query'
import { Seek } from '@qualy/web-table/seek'
import { CLAUSES_MOST } from '../../../question/words.ts'
import { basisApi } from '../../api.ts'
import { clauseName } from '../../charter/clause-names.ts'
import {
  ByCharter,
  CharterTitle,
  ClauseLine,
  type ClauseLineOf,
  type ClauseLevel,
  ClausesOfOne,
} from '../../kit/ClauseLines.tsx'
import { labelled } from '../../kit/edition-name.ts'
import { Sparkle } from '../../kit/Sparkle.tsx'
import { type BoundClause, roundRead, useRoundCharters } from '../use-bound.ts'
import { useDescribed } from '../use-described.ts'
import { useRelated } from '../use-related.ts'
import { candidateOf, type WrittenQuestion } from '../written.ts'
import * as m from '#messages'

// The clauses a question is to be judged by, chosen out of every charter the
// round may refer to: charter by charter, by words that stand in them, or out
// of what a model takes to have to do with the question. Nothing is chosen
// for anybody: what a model finds is ticked by whoever reads it.

const styles = stylex.create({
  tell: { margin: 0, paddingBlockEnd: 12, fontSize: 13.5, color: tokens.mutedForeground },
  related: { display: 'inline-flex', alignItems: 'center', gap: 8 },
})

/** what a model finds, among the charters */
const RELATED = 'related'

/** the clauses of one charter, read once it is looked at */
function CharterClauses({
  batchId,
  charterId,
  editionId,
  held,
  line,
}: {
  batchId: string
  charterId: string
  /** the edition the question goes by already; missing for the one in force */
  editionId: string | undefined
  /** those that are chosen, by their keys */
  held: ReadonlyMap<string, unknown>
  line: (clause: ClauseLineOf, name: string, level: ClauseLevel) => ReactNode
}) {
  const query = useApiQuery(basisApi).assessmentBasis
  const failure = useLoadFailure()
  const { data, isError, error, refetch, isFetching } = useQuery({
    ...query.listRoundCharterClauses.queryOptions({
      params: { batchId, charterId },
      query: editionId === undefined ? {} : { edition: editionId },
    }),
    staleTime: 60_000,
  })
  if (data === undefined) {
    return isError ? (
      <LoadFailure
        size="section"
        failure={failure.of(error)}
        onRetry={() => void refetch()}
        retrying={isFetching}
      />
    ) : (
      <HandWaits end={false} />
    )
  }
  return <ClausesOfOne clauses={data.clauses} held={held} line={line} />
}

export function PickClauses({
  open,
  batchId,
  assisted,
  held,
  first,
  question,
  onTake,
  onClose,
}: {
  /** false while it goes away */
  open: boolean
  batchId: string
  /** a model may be asked what has to do with the question */
  assisted: boolean
  /** the ones it goes by now */
  held: readonly BoundClause[]
  /** where it begins: at the charters, or with what a model finds */
  first: 'charters' | 'related'
  question: WrittenQuestion
  onTake: (clauses: readonly BoundClause[]) => void
  onClose: () => void
}) {
  const charters = useRoundCharters(batchId)
  const failure = useLoadFailure()
  const query = useApiQuery(basisApi).assessmentBasis
  const described = useDescribed(batchId)
  const [sought, setSought] = useState('')
  const words = useDeferredValue(sought.trim())
  const [looked, setLooked] = useState<string | null>(first === 'related' ? RELATED : null)
  // a clause is the same one in every edition, so it is held by its key
  const [chosen, setChosen] = useState<ReadonlyMap<string, { id: string; charterId: string }>>(
    () => new Map(held.map(({ key, id, charterId }) => [key, { id, charterId }])),
  )
  const all = charters.data?.charters ?? []
  /** the edition a charter is gone by in already: it is gone on by until somebody takes the later one */
  const heldIn = (id: string) => held.find(({ charterId }) => charterId === id)
  /** the first one it goes by already, or else the first there is */
  const begins = (all.find(({ id }) => heldIn(id) !== undefined) ?? all[0])?.id ?? null
  const at = words !== '' ? null : (looked ?? begins)
  const charter = all.find(({ id }) => id === at)
  const related = useRelated(batchId, () => candidateOf(question), at === RELATED)
  const found = useQuery({
    ...query.findRoundClauses.queryOptions({ ...roundRead(batchId), query: { q: words } }),
    enabled: words !== '',
    staleTime: 60_000,
    placeholderData: (before) => before,
  })
  const turn = (key: string, id: string, charterId: string, under: readonly string[] = []) =>
    setChosen((was) => {
      const next = new Map(was)
      if (!next.delete(key)) {
        // it says all of that itself
        for (const one of under) next.delete(one)
        next.set(key, { id, charterId })
      }
      return next
    })
  const line =
    (charterId: string, find: readonly string[] = []) =>
    (clause: ClauseLineOf, name: string, level?: ClauseLevel) => (
      <ClauseLine
        key={clause.id}
        clause={clause}
        name={name}
        level={level}
        find={find}
        chosen={chosen.has(clause.key)}
        disabled={chosen.size >= CLAUSES_MOST}
        onTurn={() => turn(clause.key, clause.id, charterId, level?.under)}
      />
    )
  const manyOf = (charterId: string) =>
    [...chosen.values()].filter((one) => one.charterId === charterId).length
  const before = held.map(({ id }) => id)
  const after = [...chosen.values()].map(({ id }) => id)
  const same = before.length === after.length && before.every((id) => after.includes(id))
  const take = () =>
    described.clauses(after, (clauses) => {
      // what may be read of a charter stays as it was said
      const whole = new Set(held.flatMap((one) => (one.open ? [one.charterId] : [])))
      onTake(clauses.map((clause) => ({ ...clause, open: whole.has(clause.charterId) })))
      onClose()
    })
  return (
    <ChooseWindow
      open={open}
      testId="pick-clauses"
      title={m.pick_title()}
      seek={<Seek whole label={m.pick_search()} sought={sought} onSeek={setSought} />}
      label={m.reading_title()}
      lines={[
        ...(assisted
          ? [
              {
                key: RELATED,
                name: (
                  <span {...stylex.props(styles.related)}>
                    <Sparkle size={15} says={false} />
                    <span {...stylex.props(generated.ink)}>{m.pick_related()}</span>
                  </span>
                ),
                says: m.pick_relatedSays(),
              },
            ]
          : []),
        ...all.map((one) => {
          const many = manyOf(one.id)
          return {
            key: one.id,
            name: one.title,
            tag: many > 0 ? m.pick_many({ count: many }) : undefined,
            says: m.basis_from({
              unit: one.unit,
              edition: labelled(heldIn(one.id)?.edition ?? one),
            }),
          }
        }),
      ]}
      at={at}
      onLook={(key) => {
        setSought('')
        setLooked(key)
      }}
      none={charters.isPending ? <HandWaits end={false} /> : m.pick_none()}
      detail={m.basis_clauses()}
      foot={{
        says: (chosen.size >= CLAUSES_MOST ? m.pick_full : m.pick_says)({ count: chosen.size }),
        ready: false,
        key: m.pick_go(),
        disabled: same || described.asking,
        onAct: take,
      }}
      onClose={onClose}
    >
      {words !== '' ? (
        found.data === undefined ? (
          found.isError ? (
            <LoadFailure
              size="section"
              failure={failure.of(found.error)}
              onRetry={() => void found.refetch()}
              retrying={found.isFetching}
            />
          ) : (
            <HandWaits end={false} />
          )
        ) : found.data.clauses.length === 0 ? (
          <Nothing small icon={SearchXIcon} title={m.pick_noMatch()} says={m.pick_noMatchHint()} />
        ) : (
          <ByCharter
            clauses={found.data.clauses}
            line={(clause) => line(clause.charterId, [words])(clause, clauseName(clause))}
          />
        )
      ) : at === RELATED ? (
        related.data !== undefined ? (
          related.data.length === 0 ? (
            <Nothing
              small
              icon={SearchXIcon}
              title={m.pick_relatedNone()}
              says={m.pick_relatedNoneHint()}
            />
          ) : (
            <>
              <p {...stylex.props(styles.tell)}>{m.pick_relatedHint()}</p>
              <ByCharter
                clauses={related.data}
                line={(clause) => line(clause.charterId)(clause, clauseName(clause))}
              />
            </>
          )
        ) : related.refused !== null ? (
          <Nothing small icon={SearchXIcon} title={related.refused}>
            <Button variant="outline" onClick={related.ask}>
              {m.pick_again()}
            </Button>
          </Nothing>
        ) : (
          <>
            <p role="status" {...stylex.props(styles.tell)}>
              {m.pick_relatedAsking()}
            </p>
            <HandWaits end={false} />
          </>
        )
      ) : charter !== undefined ? (
        <>
          <CharterTitle
            title={charter.title}
            edition={labelled(heldIn(charter.id)?.edition ?? charter)}
          />
          <CharterClauses
            key={charter.id}
            batchId={batchId}
            charterId={charter.id}
            editionId={heldIn(charter.id)?.editionId}
            held={chosen}
            line={line(charter.id)}
          />
        </>
      ) : charters.isError ? (
        <LoadFailure
          size="section"
          failure={failure.of(charters.error)}
          onRetry={() => void charters.refetch()}
          retrying={charters.isFetching}
        />
      ) : (
        charters.data !== undefined && (
          <Nothing small title={m.pick_none()} says={m.pick_noneHint()} />
        )
      )}
    </ChooseWindow>
  )
}
