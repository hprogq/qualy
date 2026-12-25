import { type ReactNode, useMemo, useState } from 'react'
import * as stylex from '@stylexjs/stylex'
import { type KeptAccount, keptStatement, useWhen } from '@qualy/plugin-assessment/client/round'
import { useLoadFailure } from '@qualy/web-runtime'
import * as commonMessages from '@qualy/web-i18n/messages'
import { AsyncSection } from '@qualy/ui/admin'
import { FolioTabs } from '@qualy/ui/folio'
import { Skeleton } from '@qualy/ui/skeleton'
import { Tabs } from '@qualy/ui/tabs'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import type { Seen, SeenMine } from '../api.ts'
import { OwnBand } from './OwnBand.tsx'
import type { Neighbour } from './OwnRing.tsx'
import { PaperHead } from './PaperHead.tsx'
import { Parts } from './Parts.tsx'
import { PeopleList, PeopleTools } from './PeopleList.tsx'
import type { PaperAt } from './place.ts'
import { type PaperReader, usePeople, useStanding } from './source.ts'
import * as m from '#messages'

// A publication as the people in it have it before them, whatever was decided
// to be shown: what it is, then the reader's own result, then the others and
// what the result is made of. One page for every case: what is not shown is
// not there, and the rest stays where it is.

const styles = stylex.create({
  paper: {
    containerType: 'inline-size',
    containerName: 'paper',
    minHeight: '100%',
    fontSize: 14,
    lineHeight: '22px',
  },
  paperPhone: { fontSize: 15, lineHeight: '23px' },
  tabs: {
    display: 'flex',
    flexWrap: 'wrap',
    alignItems: 'center',
    columnGap: 12,
    minHeight: 56,
    paddingInline: 36,
  },
  tabsPhone: {
    minHeight: 0,
    marginBlockEnd: 6,
    paddingInline: 16,
    borderBlockEndWidth: 1,
    borderBlockEndStyle: 'solid',
    borderBlockEndColor: tokens.divider,
  },
  // with nothing to turn to it is what the rest of the page is called
  alone: { margin: 0, fontSize: 14, lineHeight: '22px', fontWeight: 600 },
  changes: { marginInlineStart: 6, fontWeight: 400, color: tokens.mutedForeground },
  // the tools of a phone stand under the line, not on it
  toolsPhone: { paddingInline: 16, paddingBlockEnd: 6 },
  hint: { marginInlineStart: 'auto', fontSize: 13, color: tokens.surfaceMutedForeground },
  hintPhone: { marginInlineStart: 0, paddingBlockEnd: 10 },
  bones: { display: 'flex', flexDirection: 'column', gap: 14, paddingInline: 36 },
  absent: { paddingInline: 24, paddingBlock: 72, textAlign: 'center' },
  absentTitle: { margin: 0, fontSize: 16, lineHeight: '26px', fontWeight: 600 },
  absentSays: { margin: 0, marginBlockStart: 4, color: tokens.mutedForeground },
})

const NOBODY: ReadonlyMap<number, Neighbour> = new Map()

/** how many of the ring's pieces are one person each; past it nobody is told on it */
const EACH = 120

function Body({
  seen,
  mine,
  reader,
  at,
  compact,
}: {
  seen: Seen
  mine: SeenMine
  reader: PaperReader
  at: PaperAt
  compact: boolean
}) {
  const failures = useLoadFailure()
  const { moment } = useWhen()
  const [near, setNear] = useState<number | null>(null)
  const { list, places, appeals } = { ...seen, places: mine.places }
  const kept: KeptAccount = mine
  const statement = useMemo(() => keptStatement(kept), [kept])
  const place = places.find(({ level }) => level === at.level) ?? places[0] ?? null
  const standing = useStanding(seen.id, reader, place?.level ?? null)
  const tab = list === null ? 'parts' : at.tab
  const people = usePeople(seen.id, reader, {
    level: place?.level ?? null,
    place: at,
    open: list !== null,
  })
  const found = people.data
  const order = list?.orders.find((one) => one === at.order) ?? list?.order
  // the lines are the pieces of the ring where the list is all of the unit, best first
  const whole =
    place !== null &&
    found !== undefined &&
    place.of <= EACH &&
    order === 'rank' &&
    at.q === '' &&
    at.unit === '' &&
    found.total === place.of &&
    !people.isPlaceholderData
  const first = whole ? (found.page - 1) * found.pageSize : 0
  const neighbours = useMemo(
    () =>
      whole
        ? new Map(
            found.items.map(({ displayName, place: of, total, self }, index) => [
              first + index,
              { name: displayName, place: of ?? first + index + 1, total, self },
            ]),
          )
        : NOBODY,
    [whole, found, first],
  )
  const changes = mine.previous?.moves.length ?? 0
  const parts = (
    <>
      {m.tab_parts()}
      {changes > 0 && (
        <span {...stylex.props(styles.changes)}>{m.tab_partsChanged({ count: changes })}</span>
      )}
    </>
  )
  const hint =
    reader.kind === 'own' && appeals.open
      ? appeals.until === null
        ? m.shown_appeals()
        : m.shown_appealsUntil({ at: moment(Date.parse(appeals.until)) })
      : seen.listOver
        ? m.shown_listOver()
        : null
  const tools = list !== null && tab === 'list' && (
    <PeopleTools list={list} people={found} at={at} compact={compact} />
  )
  return (
    <>
      <OwnBand
        mine={mine}
        statement={statement}
        place={place}
        standing={standing.data}
        stale={standing.isPlaceholderData}
        near={near}
        neighbours={neighbours}
        onNear={setNear}
        onLevel={(level) => at.go({ level })}
        compact={compact}
      />
      <Tabs
        value={tab}
        onValueChange={(next) => at.go({ tab: next === 'parts' ? 'parts' : 'list' })}
      >
        <div {...stylex.props(styles.tabs, compact && styles.tabsPhone)}>
          {list === null ? (
            <h3 {...stylex.props(styles.alone)}>{parts}</h3>
          ) : (
            <FolioTabs
              label={m.page_title()}
              chosen={tab}
              tabs={[
                { value: 'list', name: m.tab_people(), count: found?.total },
                { value: 'parts', name: parts },
              ]}
            />
          )}
          {!compact && tools}
          {tab === 'parts' && hint !== null && (
            <span
              data-testid="publication-hint"
              {...stylex.props(styles.hint, compact && styles.hintPhone)}
            >
              {hint}
            </span>
          )}
        </div>
        {compact && tools !== false && <div {...stylex.props(styles.toolsPhone)}>{tools}</div>}
      </Tabs>
      {tab === 'parts' ? (
        <Parts
          seen={seen}
          mine={mine}
          kept={kept}
          statement={statement}
          at={at}
          contests={reader.kind === 'own'}
          compact={compact}
        />
      ) : (
        <AsyncSection
          pending={people.isPending}
          error={
            people.isError && found === undefined
              ? failures.of(people.error, { missing: ['ASSESSMENT_PUBLICATION_NOT_FOUND'] })
              : null
          }
          retrying={people.isFetching}
          loadingLabel={commonMessages.state_loading()}
          retryLabel={commonMessages.action_retry()}
          onRetry={() => void people.refetch()}
          skeleton={
            <div {...stylex.props(styles.bones)}>
              {[96, 88, 92, 84, 90, 86].map((width) => (
                <Skeleton key={width} height={22} width={`${String(width)}%`} />
              ))}
            </div>
          }
        >
          {found !== undefined && list !== null && (
            <PeopleList
              list={list}
              people={found}
              stale={people.isPlaceholderData}
              at={at}
              near={near}
              nearAt={whole ? (index) => first + index : null}
              onNear={setNear}
              compact={compact}
            />
          )}
        </AsyncSection>
      )}
    </>
  )
}

export function Paper({
  seen,
  reader,
  at,
  choice,
  compact = false,
}: {
  seen: Seen
  reader: PaperReader
  at: PaperAt
  /** its name as the way to the others */
  choice?: ReactNode
  /** as it is on a phone */
  compact?: boolean
}) {
  return (
    <article
      data-testid="publication"
      data-state={seen.state}
      {...stylex.props(styles.paper, compact && styles.paperPhone)}
    >
      <PaperHead seen={seen} compact={compact} choice={choice} />
      {seen.mine === null ? (
        <div data-testid="publication-absent" {...stylex.props(styles.absent)}>
          <p {...stylex.props(styles.absentTitle)}>{m.shown_absent()}</p>
          <p {...stylex.props(styles.absentSays)}>{m.shown_absentHint()}</p>
        </div>
      ) : (
        <Body seen={seen} mine={seen.mine} reader={reader} at={at} compact={compact} />
      )}
    </article>
  )
}
