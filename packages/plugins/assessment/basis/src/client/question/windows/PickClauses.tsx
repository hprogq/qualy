import { type ReactNode, useDeferredValue, useState } from 'react'
import * as stylex from '@stylexjs/stylex'
import { SearchXIcon } from 'lucide-react'
import { Button } from '@qualy/ui/button'
import { Checkbox } from '@qualy/ui/checkbox'
import { ChooseWindow } from '@qualy/ui/choose-window'
import { HandWaits } from '@qualy/ui/folio'
import { generated } from '@qualy/ui/generated'
import { Nothing } from '@qualy/ui/nothing'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { LoadFailure, useApiQuery, useLoadFailure } from '@qualy/web-runtime'
import { useQuery } from '@qualy/web-runtime/query'
import { Seek } from '@qualy/web-table/seek'
import { endOf, headsOthers, isTop, ownWords } from '../../../charters/tree.ts'
import { CLAUSES_MOST } from '../../../question/words.ts'
import { basisApi } from '../../api.ts'
import { clauseName, sectionName } from '../../charter/clause-names.ts'
import { ClauseText } from '../../kit/ClauseText.tsx'
import { labelled } from '../../kit/edition-name.ts'
import { Sparkle } from '../../kit/Sparkle.tsx'
import { aboutWords } from '../about-words.ts'
import {
  type BoundClause,
  type FoundClause,
  type RelatedClause,
  roundRead,
  useRoundCharters,
} from '../use-bound.ts'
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
  related: { display: 'inline-flex', alignItems: 'center', gap: 8 },
})

/** what a model finds, among the charters */
const RELATED = 'related'

interface Line extends Pick<
  FoundClause,
  'id' | 'key' | 'label' | 'path' | 'seat' | 'origin' | 'topic' | 'body'
> {
  readonly about?: RelatedClause['about']
}

/** how one of a charter's own clauses stands among the others */
interface Level {
  /** how many clauses it stands in */
  readonly deep: number
  /** its words only name what stands under it */
  readonly names: boolean
  /** what it stands under is chosen, and it with that; or some of what stands under it is */
  readonly held: 'with' | 'part' | null
  /** everything under it, which goes by it once it is chosen itself */
  readonly under: readonly string[]
}

function ClauseLine({
  clause,
  name,
  level,
  find,
  chosen,
  disabled,
  onTurn,
}: {
  clause: Line
  name: string
  level?: Level | undefined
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

/** the clauses of one charter under its chapters, each of them down to the last number */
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
  line: (clause: Line, name: string, level: Level) => ReactNode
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
  const { clauses } = data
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
function ByCharter<One extends FoundClause>({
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
    (clause: Line, name: string, level?: Level) => (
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
          <h3 {...stylex.props(styles.from)}>
            {m.titled({ title: charter.title })}
            <span {...stylex.props(styles.edition)}>
              {labelled(heldIn(charter.id)?.edition ?? charter)}
            </span>
          </h3>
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
