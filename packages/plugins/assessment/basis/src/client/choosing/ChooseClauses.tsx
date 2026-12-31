'use client'
import { type ReactNode, useDeferredValue, useState } from 'react'
import { SearchXIcon } from 'lucide-react'
import { ChooseWindow } from '@qualy/ui/choose-window'
import { HandWaits } from '@qualy/ui/folio'
import { Nothing } from '@qualy/ui/nothing'
import { LoadFailure, useApiQuery, useLoadFailure, useOpenPage } from '@qualy/web-runtime'
import { useQuery } from '@qualy/web-runtime/query'
import { Seek } from '@qualy/web-table/seek'
import { aboutOf } from '../../charters/tree.ts'
import { basisApi } from '../api.ts'
import { clauseName } from '../charter/clause-names.ts'
import {
  ByCharter,
  CharterTitle,
  type ClauseLevel,
  ClauseLine,
  type ClauseLineOf,
  ClausesOfOne,
} from '../kit/ClauseLines.tsx'
import { labelled } from '../kit/edition-name.ts'
import { roundRead, useRoundCharters } from '../question/use-bound.ts'
import * as m from '#messages'

// Clauses to be handed on to somebody else, chosen out of the charters whoever
// chooses may read: those the round on the page may refer to, or all that come
// to them. Only what is in force is there. What a clause says is not handed
// on with it: whoever takes it reads that by the rights of the same person.

/** as many as are read together and still held apart */
const MOST = 40
const ROUND = 'assessment-batch'
const CHARTER = 'assessment-charter'

export interface ChosenClause {
  readonly id: string
  /** what it is called by itself: its number and what it is about */
  readonly name: string
  /** the round it was chosen in, which is why this reader may read it */
  readonly within?: { readonly type: string; readonly id: string } | undefined
}

interface Shelf {
  readonly charters: readonly {
    readonly id: string
    readonly title: string
    readonly unit: string
    readonly edition: string | null
  }[]
  readonly read: {
    readonly isPending: boolean
    readonly isError: boolean
    readonly error: unknown
    readonly isFetching: boolean
    readonly refetch: () => unknown
  }
}

/** the charters there are to choose from: of a round, or of the library */
function useShelf(batchId: string | undefined): Shelf {
  const query = useApiQuery(basisApi).assessmentBasis
  const round = useRoundCharters(batchId ?? '', batchId !== undefined)
  const own = useQuery({
    ...query.listCharters.queryOptions({ query: { limit: '100' } }),
    enabled: batchId === undefined,
    staleTime: 60_000,
  })
  return batchId === undefined
    ? {
        charters: (own.data?.items ?? []).flatMap(({ id, title, unit, withdrawn }) =>
          withdrawn ? [] : [{ id, title, unit: unit.name, edition: null }],
        ),
        read: own,
      }
    : {
        charters: (round.data?.charters ?? []).map((one) => ({
          id: one.id,
          title: one.title,
          unit: one.unit,
          edition: labelled(one),
        })),
        read: round,
      }
}

type Draw = (clause: ClauseLineOf, name: string, level: ClauseLevel) => ReactNode
interface Looked {
  readonly charterId: string
  readonly held: ReadonlyMap<string, unknown>
  readonly line: Draw
}

const isDenied = (error: unknown) =>
  typeof error === 'object' && error !== null && '_tag' in error && error._tag === 'ACCESS_DENIED'

/** what is said while something is on its way, and when it does not come */
function Coming({ read }: { read: Shelf['read'] }) {
  const failure = useLoadFailure()
  return read.isError ? (
    <LoadFailure
      size="section"
      failure={failure.of(read.error)}
      onRetry={() => void read.refetch()}
      retrying={read.isFetching}
    />
  ) : (
    <HandWaits end={false} />
  )
}

function RoundClauses({ batchId, charterId, held, line }: Looked & { batchId: string }) {
  const query = useApiQuery(basisApi).assessmentBasis
  const read = useQuery({
    ...query.listRoundCharterClauses.queryOptions({ params: { batchId, charterId }, query: {} }),
    staleTime: 60_000,
  })
  if (read.data === undefined) return <Coming read={read} />
  return <ClausesOfOne clauses={read.data.clauses.map(byId)} held={held} line={line} />
}

function LibraryClauses({ charterId, held, line }: Looked) {
  const query = useApiQuery(basisApi).assessmentBasis
  const charter = useQuery({
    ...query.getCharter.queryOptions({ params: { charterId } }),
    staleTime: 60_000,
  })
  const editionId = charter.data?.current?.id
  const read = useQuery({
    ...query.getCharterContent.queryOptions({ params: { charterId, editionId: editionId ?? '' } }),
    enabled: editionId !== undefined,
    staleTime: 60_000,
  })
  if (read.data === undefined) return <Coming read={charter.data === undefined ? charter : read} />
  return <ClausesOfOne clauses={read.data.clauses.map(byId)} held={held} line={line} />
}

/** only one edition is there to choose from, so a clause is known by what it is in that */
const byId = <One extends { readonly id: string }>(clause: One) => ({ ...clause, key: clause.id })

/** the clauses some words stand in, charter by charter */
function useFound(batchId: string | undefined, words: string) {
  const query = useApiQuery(basisApi).assessmentBasis
  const round = useQuery({
    ...query.findRoundClauses.queryOptions({ ...roundRead(batchId ?? ''), query: { q: words } }),
    enabled: batchId !== undefined && words !== '',
    staleTime: 60_000,
    placeholderData: (before) => before,
  })
  const own = useQuery({
    ...query.searchCharters.queryOptions({ query: { q: words, limit: '20' } }),
    enabled: batchId === undefined && words !== '',
    staleTime: 60_000,
    placeholderData: (before) => before,
  })
  return batchId === undefined
    ? {
        read: own,
        clauses: own.data?.items.flatMap(({ id: charterId, title: charter, clauses }) =>
          clauses.map(({ words: body, ...clause }) =>
            byId({ ...clause, body, charterId, charter, key: clause.id }),
          ),
        ),
      }
    : { read: round, clauses: round.data?.clauses.map(byId) }
}

export function ChooseClauses({
  open,
  held,
  act,
  onTake,
  onClose,
}: {
  /** false while it goes away */
  open: boolean
  held: readonly ChosenClause[]
  /** what its key is called, where choosing begins something at once */
  act: string | null
  onTake: (chosen: readonly ChosenClause[]) => void
  onClose: () => void
}) {
  const at = useOpenPage()
  const on = (type: string) =>
    [at?.object, at?.within, at?.object?.within].find((one) => one?.type === type)?.id
  const batchId = on(ROUND)
  const shelf = useShelf(batchId)
  const [sought, setSought] = useState('')
  const words = useDeferredValue(sought.trim())
  const [looked, setLooked] = useState<string | undefined>(() => on(CHARTER))
  const [chosen, setChosen] = useState<ReadonlyMap<string, ChosenClause>>(
    () => new Map(held.map((one) => [one.id, one])),
  )
  const found = useFound(batchId, words)
  const { charters, read } = shelf
  const charter = charters.find(({ id }) => id === looked) ?? charters[0]
  // the library is there for its keepers; to anybody else there is none to choose from
  const closed = isDenied(read.error)
  const waits = read.isPending && !closed
  const turn = (clause: ClauseLineOf, under: readonly string[]) =>
    setChosen((was) => {
      const next = new Map(was)
      if (!next.delete(clause.id)) {
        // it says all of that itself
        for (const one of under) next.delete(one)
        next.set(clause.id, {
          id: clause.id,
          name: [clauseName(clause), aboutOf(clause)].filter(Boolean).join(' '),
          ...(batchId === undefined ? {} : { within: { type: ROUND, id: batchId } }),
        })
      }
      return next
    })
  const full = chosen.size >= MOST
  const line =
    (find: readonly string[] = []) =>
    (clause: ClauseLineOf, name: string, level?: ClauseLevel) => (
      <ClauseLine
        key={clause.id}
        clause={clause}
        name={name}
        level={level}
        find={find}
        chosen={chosen.has(clause.id)}
        disabled={full}
        onTurn={() => turn(clause, level?.under ?? [])}
      />
    )
  return (
    <ChooseWindow
      open={open}
      testId="choose-clauses"
      title={m.pick_title()}
      seek={<Seek whole label={m.pick_search()} sought={sought} onSeek={setSought} />}
      label={m.reading_title()}
      lines={charters.map((one) => ({
        key: one.id,
        name: one.title,
        says:
          one.edition === null ? one.unit : m.basis_from({ unit: one.unit, edition: one.edition }),
      }))}
      at={words === '' ? (charter?.id ?? null) : null}
      onLook={(key) => {
        setSought('')
        setLooked(key)
      }}
      none={waits ? <HandWaits end={false} /> : m.pick_none()}
      detail={m.basis_clauses()}
      foot={{
        says: (full ? m.pick_full : m.choose_says)({ count: chosen.size }),
        ready: false,
        key: act ?? m.choose_go(),
        disabled: chosen.size === 0 && held.length === 0,
        onAct: () => {
          onTake([...chosen.values()])
          onClose()
        },
      }}
      onClose={onClose}
    >
      {words !== '' ? (
        found.clauses === undefined ? (
          <Coming read={found.read} />
        ) : found.clauses.length === 0 ? (
          <Nothing small icon={SearchXIcon} title={m.pick_noMatch()} says={m.pick_noMatchHint()} />
        ) : (
          <ByCharter
            clauses={found.clauses}
            line={(clause) => line([words])(clause, clauseName(clause))}
          />
        )
      ) : charter !== undefined ? (
        <>
          <CharterTitle title={charter.title} edition={charter.edition} />
          {batchId === undefined ? (
            <LibraryClauses key={charter.id} charterId={charter.id} held={chosen} line={line()} />
          ) : (
            <RoundClauses
              key={charter.id}
              batchId={batchId}
              charterId={charter.id}
              held={chosen}
              line={line()}
            />
          )}
        </>
      ) : waits || (read.isError && !closed) ? (
        <Coming read={read} />
      ) : (
        <Nothing small title={m.pick_none()} says={m.pick_noneHint()} />
      )}
    </ChooseWindow>
  )
}
