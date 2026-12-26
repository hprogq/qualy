import * as stylex from '@stylexjs/stylex'
import { DownloadIcon } from 'lucide-react'
import { useList } from '@qualy/web-i18n'
import { Button } from '@qualy/ui/button'
import { FolioTabs } from '@qualy/ui/folio'
import { Tabs } from '@qualy/ui/tabs'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { useWhen } from '../batch/when.ts'
import { ChoiceMenu } from './ChoiceMenu.tsx'
import type { FrameDto } from './dto.ts'
import { STATISTICS_TABS, type StatisticsTab } from './reads.ts'
import { ScopeMenu } from './ScopeMenu.tsx'
import type { StatisticsAt } from './use-place.ts'
import type { Scope } from './use-scope.ts'
import * as m from '#messages'

// The head of the page: what is read, as of when and of whom, the key that
// takes a copy of it away, and its three sides.

const styles = stylex.create({
  head: {
    paddingBlockStart: 20,
    paddingInline: 36,
    borderBlockEndWidth: 1,
    borderBlockEndStyle: 'solid',
    borderBlockEndColor: tokens.border,
  },
  headPhone: { paddingBlockStart: 10, paddingInline: 16 },
  row: {
    display: 'flex',
    minHeight: 36,
    flexWrap: 'wrap',
    alignItems: 'center',
    columnGap: 12,
    rowGap: 10,
  },
  rowPhone: { minHeight: 44, flexWrap: 'nowrap' },
  title: {
    margin: 0,
    marginInlineEnd: 4,
    fontSize: 24,
    lineHeight: '36px',
    fontWeight: 600,
    letterSpacing: '-0.02em',
  },
  titlePhone: { flexGrow: 1, fontSize: 22, lineHeight: '32px' },
  // the one source there is, or the only one this side of it is ever told of
  fixed: {
    boxSizing: 'border-box',
    display: 'inline-flex',
    height: 34,
    alignItems: 'center',
    paddingInline: 12,
    borderRadius: 8,
    fontWeight: 500,
    backgroundColor: tokens.surfaceMuted,
  },
  fixedPhone: { width: '100%', height: 44, paddingInline: 14, borderRadius: 10, fontSize: 15 },
  about: {
    minWidth: 0,
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
    fontSize: 13,
    color: tokens.mutedForeground,
  },
  said: { color: tokens.foreground, fontVariantNumeric: 'tabular-nums' },
  gap: { flexGrow: 1 },
  pair: {
    display: 'grid',
    gridTemplateColumns: 'repeat(2, minmax(0, 1fr))',
    gap: 8,
    marginBlockStart: 8,
  },
  dates: { marginBlockStart: 8, whiteSpace: 'normal' },
  tabs: { display: 'flex', marginBlockStart: 4 },
  glyph: { width: 15, height: 15 },
})

const TAB: Readonly<Record<StatisticsTab, () => string>> = {
  scores: m.statistics_tabScores,
  items: m.statistics_tabItems,
  reviews: m.statistics_tabReviews,
}

/** the round as it stands, among the copies there are of it */
const LIVE = 'live'

export function StatisticsHead({
  frame,
  at,
  scope,
  asOf,
  onExport,
  compact,
}: {
  frame: FrameDto | undefined
  at: StatisticsAt
  scope: Scope
  /** as of when what is on the page is; undefined while nothing is */
  asOf: string | undefined
  onExport: () => void
  compact: boolean
}) {
  const when = useWhen()
  const listed = useList()
  const stamp = (moment: string) => when.moment(Date.parse(moment))
  const copies = frame?.copies ?? []
  // the reviews are always told of the round as it stands
  const live = at.tab === 'reviews' || copies.length === 0
  const name = copies.find(({ id }) => id === at.source)?.name ?? m.statistics_live()
  const source = live ? (
    <span {...stylex.props(styles.fixed, compact && styles.fixedPhone)}>{m.statistics_live()}</span>
  ) : (
    <ChoiceMenu
      testId="statistics-source"
      title={m.statistics_source()}
      label={m.statistics_sourceNow({ name })}
      value={at.source ?? LIVE}
      choices={[
        { value: LIVE, name: m.statistics_live(), about: m.statistics_liveAbout() },
        ...copies.map((copy) => ({
          value: copy.id,
          name: copy.name,
          about: `${m.statistics_asOf()} ${stamp(copy.asOf)}`,
        })),
      ]}
      onChoose={(value) => at.go({ source: value === LIVE ? null : value })}
      compact={compact}
      strong
    />
  )
  // one unit alone is nothing to choose among, unless another was chosen
  const whom = (scope.lines.length > 1 || (frame !== undefined && !scope.all)) && (
    <ScopeMenu scope={scope} compact={compact} />
  )
  const dates = (
    <span {...stylex.props(styles.about, compact && styles.dates)}>
      {asOf !== undefined && (
        <>
          {m.statistics_asOf()} <span {...stylex.props(styles.said)}>{stamp(asOf)}</span>
        </>
      )}
    </span>
  )
  const named = scope.names !== null && (
    <span title={listed(scope.names)} {...stylex.props(styles.about, compact && styles.dates)}>
      {m.statistics_scope()} <span {...stylex.props(styles.said)}>{listed(scope.names)}</span>
    </span>
  )
  const take = (
    <Button
      variant="outline"
      data-testid="statistics-export"
      disabled={frame === undefined || scope.people === 0}
      onClick={onExport}
    >
      <DownloadIcon aria-hidden {...stylex.props(styles.glyph)} />
      {m.statistics_export()}
    </Button>
  )
  return (
    <header {...stylex.props(styles.head, compact && styles.headPhone)}>
      {compact ? (
        <>
          <div {...stylex.props(styles.row, styles.rowPhone)}>
            <h1 {...stylex.props(styles.title, styles.titlePhone)}>{m.statistics_title()}</h1>
            {take}
          </div>
          <div {...stylex.props(whom !== false && styles.pair)}>
            {source}
            {whom}
          </div>
          {dates}
          {named}
        </>
      ) : (
        <div {...stylex.props(styles.row)}>
          <h1 {...stylex.props(styles.title)}>{m.statistics_title()}</h1>
          {source}
          {dates}
          {named}
          <span {...stylex.props(styles.gap)} />
          {whom}
          {take}
        </div>
      )}
      <div {...stylex.props(styles.tabs)}>
        <Tabs value={at.tab} onValueChange={(tab) => at.go({ tab: tab as StatisticsTab })}>
          <FolioTabs
            label={m.statistics_title()}
            chosen={at.tab}
            tabs={STATISTICS_TABS.map((tab) => ({ value: tab, name: TAB[tab]() }))}
          />
        </Tabs>
      </div>
    </header>
  )
}
