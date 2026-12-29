import { type ReactNode, useDeferredValue, useState } from 'react'
import * as stylex from '@stylexjs/stylex'
import { ChevronLeftIcon, ScrollTextIcon, SearchXIcon } from 'lucide-react'
import { Button } from '@qualy/ui/button'
import { Checkbox } from '@qualy/ui/checkbox'
import { HandWaits } from '@qualy/ui/folio'
import { generated } from '@qualy/ui/generated'
import { Nothing } from '@qualy/ui/nothing'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { useIsMobile } from '@qualy/ui/use-mobile'
import { WorkBody, WorkWindow } from '@qualy/ui/work-window'
import { LoadFailure, PageLink, useApiQuery, useLoadFailure } from '@qualy/web-runtime'
import { useQuery } from '@qualy/web-runtime/query'
import { Seek } from '@qualy/web-table/seek'
import { basisApi } from '../api.ts'
import { endOf, headsOthers, isTop, ownWords } from '../../charters/tree.ts'
import { clauseName, sectionName } from '../charter/clause-names.ts'
import { ClauseText } from '../kit/ClauseText.tsx'
import { Sparkle } from '../kit/Sparkle.tsx'
import { aboutWords } from './about-words.ts'
import type { Given } from './given.ts'
import {
  type BoundList,
  CLAUSES_MOST,
  type FoundClause,
  type RelatedClause,
  type RoundCharter,
  roundRead,
  useBinding,
  useRoundCharters,
} from './use-bound.ts'
import { useRelated } from './use-related.ts'
import * as m from '#messages'

// The clauses a question is to be judged by, chosen out of every charter the
// round may refer to: charter by charter, by words that stand in them, or out
// of what a model takes to have to do with the question. Nothing is chosen
// for anybody: what a model finds is ticked by whoever reads it.

const styles = stylex.create({
  seek: { flexShrink: 0, padding: '14px 14px 10px' },
  scroll: { minHeight: 0, flexGrow: 1, overflowY: 'auto', overscrollBehavior: 'contain' },
  charter: {
    display: 'flex',
    width: 'calc(100% - 16px)',
    minHeight: { default: 48, [breakpoints.phone]: 54 },
    boxSizing: 'border-box',
    alignItems: 'center',
    gap: 10,
    marginInline: 8,
    paddingBlock: 6,
    paddingInline: 12,
    borderWidth: 0,
    borderRadius: 9,
    fontSize: { default: 14, [breakpoints.phone]: 15 },
    lineHeight: '20px',
    textAlign: 'start',
    color: 'inherit',
    backgroundColor: { default: 'transparent', ':hover': tokens.hoverSurface },
    outline: 'none',
    boxShadow: { default: 'none', ':focus-visible': `inset 0 0 0 2px ${tokens.focusRing}` },
    cursor: 'pointer',
  },
  charterOn: { fontWeight: 600, backgroundColor: tokens.surfaceMuted },
  words: { minWidth: 0 },
  cut: { display: 'block', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' },
  under: {
    display: 'block',
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
    fontSize: 12.5,
    lineHeight: '18px',
    fontWeight: 400,
    color: tokens.mutedForeground,
  },
  many: {
    flexShrink: 0,
    minWidth: 20,
    boxSizing: 'border-box',
    marginInlineStart: 'auto',
    paddingInline: 6,
    borderRadius: 10,
    fontSize: 12,
    lineHeight: '20px',
    fontWeight: 600,
    textAlign: 'center',
    color: tokens.primaryForeground,
    backgroundColor: tokens.primary,
  },
  quietMany: { marginInlineStart: 'auto', fontSize: 13, color: tokens.mutedForeground },
  bar: {
    display: 'flex',
    boxSizing: 'border-box',
    minHeight: 58,
    flexShrink: 0,
    alignItems: 'center',
    gap: 10,
    paddingInline: { default: 24, [breakpoints.phone]: 12 },
    borderBlockEndWidth: 1,
    borderBlockEndStyle: 'solid',
    borderBlockEndColor: tokens.divider,
    fontSize: 14,
  },
  mark: { width: 16, height: 16, flexShrink: 0, color: tokens.mutedForeground },
  barName: {
    minWidth: 0,
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
    fontWeight: 600,
  },
  quiet: {
    minWidth: 0,
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
    color: tokens.mutedForeground,
  },
  spring: { flexGrow: 1 },
  link: {
    flexShrink: 0,
    color: 'inherit',
    textDecorationLine: 'underline',
    textDecorationColor: `color-mix(in oklab, ${tokens.foreground} 35%, transparent)`,
    textUnderlineOffset: 3,
  },
  chapter: {
    position: 'sticky',
    insetBlockStart: 0,
    zIndex: 1,
    margin: 0,
    paddingBlock: '12px 6px',
    paddingInline: { default: 24, [breakpoints.phone]: 16 },
    fontSize: 13,
    lineHeight: '20px',
    fontWeight: 600,
    color: tokens.surfaceMutedForeground,
    backgroundColor: tokens.surface,
  },
  clause: {
    display: 'grid',
    gridTemplateColumns: {
      default: '18px minmax(58px, max-content) minmax(0, 1fr)',
      [breakpoints.phone]: '18px minmax(0, 1fr)',
    },
    columnGap: 12,
    paddingBlock: 12,
    paddingInline: { default: 24, [breakpoints.phone]: 16 },
    borderBlockEndWidth: 1,
    borderBlockEndStyle: 'solid',
    borderBlockEndColor: tokens.divider,
    fontSize: { default: 14, [breakpoints.phone]: 15 },
    lineHeight: '22px',
    backgroundColor: { default: 'transparent', ':hover': tokens.hoverSurface },
    cursor: 'pointer',
    contentVisibility: 'auto',
    containIntrinsicSize: 'auto 80px',
  },
  // what stands under a clause begins where its words do
  level: (deep: number) => ({
    paddingInlineStart: 24 + deep * 34,
    paddingBlock: deep === 0 ? 12 : 7,
    borderBlockEndWidth: 0,
    borderBlockStartWidth: deep === 0 ? 1 : 0,
    borderBlockStartStyle: 'solid',
    borderBlockStartColor: tokens.divider,
  }),
  names: { fontWeight: 600 },
  numberIn: { fontWeight: 400 },
  tick: { display: 'grid', height: 22, placeItems: 'center' },
  number: { maxWidth: 130, fontWeight: 600, overflowWrap: 'anywhere' },
  said: { gridColumn: { default: 'auto', [breakpoints.phone]: 2 }, minWidth: 0 },
  subject: {
    display: 'flex',
    flexWrap: 'wrap',
    alignItems: 'center',
    columnGap: 10,
    fontSize: 13,
    lineHeight: '20px',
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

const RELATED = 'related'

interface Line extends Pick<
  FoundClause,
  'id' | 'key' | 'label' | 'path' | 'seat' | 'origin' | 'topic' | 'body'
> {
  /** the charter it is of, where clauses of several stand together */
  readonly charter?: string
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
  chosen,
  disabled,
  onTurn,
}: {
  readonly clause: Line
  readonly name: string
  readonly level?: Level | undefined
  readonly chosen: boolean
  readonly disabled: boolean
  readonly onTurn: () => void
}) {
  const about = clause.about === undefined ? undefined : aboutWords(clause.about)
  return (
    <label
      data-testid="pick-clause"
      data-deep={level?.deep}
      {...stylex.props(styles.clause, level !== undefined && styles.level(level.deep))}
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
      <span
        {...stylex.props(styles.number, level !== undefined && level.deep > 0 && styles.numberIn)}
      >
        {name}
      </span>
      <span {...stylex.props(styles.said)}>
        <span {...stylex.props(styles.subject)}>
          {(level === undefined || level.deep === 0) && clause.topic}
          {clause.charter !== undefined && <span>{m.titled({ title: clause.charter })}</span>}
        </span>
        <span {...stylex.props(level?.names === true && styles.names)}>
          <ClauseText body={clause.body} />
        </span>
        {about !== undefined && (
          <span {...stylex.props(styles.why)}>
            <Sparkle size={13} says={false} />
            {about}
          </span>
        )}
      </span>
    </label>
  )
}

/** the clauses of one charter under its chapters, each of them down to the last number */
function CharterClauses({
  batchId,
  charter,
  held,
  line,
}: {
  readonly batchId: string
  readonly charter: RoundCharter
  /** those that are chosen, by their keys */
  readonly held: ReadonlyMap<string, unknown>
  readonly line: (clause: Line, name: string, level: Level) => ReactNode
}) {
  const query = useApiQuery(basisApi).assessmentBasis
  const failure = useLoadFailure()
  const { data, isError, error, refetch, isFetching } = useQuery({
    ...query.listRoundCharterClauses.queryOptions({
      params: { batchId, charterId: charter.id },
    }),
    staleTime: 60_000,
  })
  const clauses = data?.clauses ?? []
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
  let over = 0
  return clauses.map((clause, at) => {
    if (clause.kind === 'section') {
      return (
        <h3 key={clause.id} {...stylex.props(styles.chapter)}>
          {sectionName(clause)}
        </h3>
      )
    }
    if (isTop(clauses, at)) over = clause.depth
    const under = clauses.slice(at + 1, endOf(clauses, at)).map(({ key }) => key)
    const within = clauses
      .slice(0, at)
      .some((one, n) => one.kind === 'clause' && endOf(clauses, n) > at && held.has(one.key))
    return line({ ...clause, body: ownWords(clause) }, clause.label || clauseName(clause), {
      deep: clause.depth - over,
      names: headsOthers(clauses, at),
      held: within ? 'with' : under.some((key) => held.has(key)) ? 'part' : null,
      under,
    })
  })
}

/** the clauses some words are found in, whatever charter they stand in */
function FoundClauses({
  batchId,
  words,
  line,
}: {
  readonly batchId: string
  readonly words: string
  readonly line: (charterId: string) => (clause: Line, name: string) => ReactNode
}) {
  const query = useApiQuery(basisApi).assessmentBasis
  const failure = useLoadFailure()
  const { data, isError, error, refetch, isFetching } = useQuery({
    ...query.findRoundClauses.queryOptions({ ...roundRead(batchId), query: { q: words } }),
    staleTime: 60_000,
    placeholderData: (before) => before,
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
  return data.clauses.length === 0 ? (
    <Nothing fills icon={SearchXIcon} title={m.pick_noMatch()} says={m.pick_noMatchHint()} />
  ) : (
    data.clauses.map((clause) => line(clause.charterId)(clause, clauseName(clause)))
  )
}

export function PickClauses({
  batchId,
  item,
  list,
  first,
  onClose,
}: Pick<Given, 'batchId' | 'item'> & {
  readonly list: BoundList
  /** where it begins: at the charters, or with what a model finds */
  readonly first: 'charters' | 'related'
  readonly onClose: () => void
}) {
  const phone = useIsMobile()
  const charters = useRoundCharters(batchId)
  const failure = useLoadFailure()
  const { bind } = useBinding(batchId, item.id)
  const [sought, setSought] = useState('')
  const words = useDeferredValue(sought.trim())
  const [open, setOpen] = useState<string | null>(first === 'related' ? RELATED : null)
  // a clause is the same one in every edition, so it is held by its key
  const [chosen, setChosen] = useState<ReadonlyMap<string, { id: string; charterId: string }>>(
    () => new Map(list.clauses.map(({ key, id, charterId }) => [key, { id, charterId }])),
  )
  const all = charters.data?.charters ?? []
  const assisted = charters.data?.assisted === true
  const showing = open ?? (phone ? null : (all[0]?.id ?? null))
  const charter = all.find(({ id }) => id === showing)
  const related = useRelated(batchId, item.id, showing === RELATED)
  const turn = (key: string, id: string, charterId: string, under: readonly string[] = []) =>
    setChosen((held) => {
      const next = new Map(held)
      if (!next.delete(key)) {
        // it says all of that itself
        for (const one of under) next.delete(one)
        next.set(key, { id, charterId })
      }
      return next
    })
  const line = (charterId: string) => (clause: Line, name: string, level?: Level) => (
    <ClauseLine
      key={clause.id}
      clause={clause}
      name={name}
      level={level}
      chosen={chosen.has(clause.key)}
      disabled={chosen.size >= CLAUSES_MOST}
      onTurn={() => turn(clause.key, clause.id, charterId, level?.under)}
    />
  )
  const manyOf = (charterId: string) =>
    [...chosen.values()].filter((one) => one.charterId === charterId).length
  const before = list.clauses.map(({ id }) => id)
  const after = [...chosen.values()].map(({ id }) => id)
  const same = before.length === after.length && before.every((id) => after.includes(id))

  const left = (
    <>
      <div {...stylex.props(styles.seek)}>
        <Seek whole label={m.pick_search()} sought={sought} onSeek={setSought} />
      </div>
      <div {...stylex.props(styles.scroll)}>
        {assisted && (
          <button
            type="button"
            aria-current={showing === RELATED && words === '' ? true : undefined}
            onClick={() => {
              setSought('')
              setOpen(RELATED)
            }}
            {...stylex.props(styles.charter, showing === RELATED && styles.charterOn)}
          >
            <Sparkle size={16} says={false} />
            <span {...stylex.props(showing !== RELATED && generated.ink)}>{m.pick_related()}</span>
            {related.data !== undefined && (
              <span {...stylex.props(styles.quietMany)}>{related.data.length}</span>
            )}
          </button>
        )}
        {charters.data === undefined ? (
          charters.isError ? (
            <LoadFailure
              size="section"
              failure={failure.of(charters.error)}
              onRetry={() => void charters.refetch()}
              retrying={charters.isFetching}
            />
          ) : (
            <HandWaits end={false} />
          )
        ) : (
          all.map(({ id, title, unit }) => {
            const many = manyOf(id)
            const on = id === showing && words === ''
            return (
              <button
                key={id}
                type="button"
                data-testid="pick-charter"
                aria-current={on ? true : undefined}
                onClick={() => {
                  setSought('')
                  setOpen(id)
                }}
                {...stylex.props(styles.charter, on && styles.charterOn)}
              >
                <span {...stylex.props(styles.words)}>
                  <span title={title} {...stylex.props(styles.cut)}>
                    {title}
                  </span>
                  <span {...stylex.props(styles.under)}>{unit}</span>
                </span>
                {many > 0 && <span {...stylex.props(styles.many)}>{many}</span>}
              </button>
            )
          })
        )}
      </div>
    </>
  )
  const back = phone && (
    <Button
      variant="ghost"
      size="icon-sm"
      aria-label={m.pick_back()}
      onClick={() => {
        setSought('')
        setOpen(null)
      }}
    >
      <ChevronLeftIcon aria-hidden />
    </Button>
  )
  const right =
    words !== '' ? (
      <>
        <div {...stylex.props(styles.bar)}>
          {back}
          <span {...stylex.props(styles.barName)}>{m.pick_found({ words })}</span>
        </div>
        <div {...stylex.props(styles.scroll)}>
          <FoundClauses batchId={batchId} words={words} line={line} />
        </div>
      </>
    ) : showing === RELATED ? (
      <>
        <div {...stylex.props(styles.bar)}>
          {back}
          <span {...stylex.props(styles.barName)}>{m.pick_relatedTitle()}</span>
          <span {...stylex.props(styles.quiet)}>{m.pick_relatedHint()}</span>
        </div>
        <div {...stylex.props(styles.scroll)}>
          {related.data !== undefined ? (
            related.data.length === 0 ? (
              <Nothing
                fills
                icon={SearchXIcon}
                title={m.pick_relatedNone()}
                says={m.pick_relatedNoneHint()}
              />
            ) : (
              related.data.map((clause) => line(clause.charterId)(clause, clauseName(clause)))
            )
          ) : related.refused !== null ? (
            <Nothing fills icon={SearchXIcon} title={related.refused}>
              <Button variant="outline" onClick={related.ask}>
                {m.pick_again()}
              </Button>
            </Nothing>
          ) : (
            <HandWaits end={false} />
          )}
        </div>
      </>
    ) : charter !== undefined ? (
      <>
        <div {...stylex.props(styles.bar)}>
          {back}
          <ScrollTextIcon aria-hidden {...stylex.props(styles.mark)} />
          <span title={charter.title} {...stylex.props(styles.barName)}>
            {charter.title}
          </span>
          {charter.code !== null && <span {...stylex.props(styles.quiet)}>{charter.code}</span>}
          <span {...stylex.props(styles.spring)} />
          <PageLink
            page="assessment-basis/charter"
            params={{ charterId: charter.id }}
            target="_blank"
            unavailable={null}
            className={stylex.props(styles.link).className}
          >
            {m.pick_openCharter()}
          </PageLink>
        </div>
        <div {...stylex.props(styles.scroll)}>
          <CharterClauses
            key={charter.id}
            batchId={batchId}
            charter={charter}
            held={chosen}
            line={line(charter.id)}
          />
        </div>
      </>
    ) : (
      charters.data !== undefined && (
        <Nothing fills icon={ScrollTextIcon} title={m.pick_none()} says={m.pick_noneHint()} />
      )
    )
  const second =
    words !== '' || showing !== null || (charters.data !== undefined && all.length === 0)
  return (
    <WorkWindow
      open
      testId="pick-clauses"
      width="1040px"
      title={m.pick_title()}
      about={<span {...stylex.props(styles.quiet)}>{item.title}</span>}
      onClose={onClose}
    >
      <WorkBody
        onClose={onClose}
        first={{
          name: m.library_title(),
          width: 300,
          body: left,
          away: phone && second,
        }}
        second={{ name: m.basis_clauses(), body: right, away: phone && !second }}
        foot={{
          says:
            chosen.size >= CLAUSES_MOST
              ? m.pick_full({ count: chosen.size })
              : m.pick_says({ count: chosen.size }),
          ready: !same,
          key: m.pick_go(),
          disabled: same || bind.isPending,
          onAct: () => bind.mutate({ token: list.token, clauseIds: after }, { onSuccess: onClose }),
        }}
      />
    </WorkWindow>
  )
}
