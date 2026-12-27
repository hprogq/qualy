'use client'

import * as stylex from '@stylexjs/stylex'
import { DownloadIcon } from 'lucide-react'
import { state_loading } from '@qualy/web-i18n/messages'
import { ScreenFill } from '@qualy/web-runtime'
import { AtWidth } from '@qualy/ui/at-width'
import { Folio, FolioBody, FolioSheet } from '@qualy/ui/folio'
import {
  Bone,
  Outline,
  OutlineColumns,
  OutlineLegend,
  OutlineStrip,
  OutlineTable,
  type OutlineColumn,
  Wave,
} from '@qualy/ui/outline'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { OutlineKey, OutlineTabs } from '../outline/FolioOutline.tsx'
import { part } from './part-styles.ts'
import { STATISTICS_TABS, type StatisticsTab } from './reads.ts'
import * as m from '#messages'

// The figures of a round before they are worked out: each side of the page
// with its charts as the pieces they are made of.

const styles = stylex.create({
  part: { paddingInline: { default: 36, [breakpoints.phone]: 16 } },
  heading: { display: 'flex', minHeight: 32, alignItems: 'center', gap: 14 },
  facts: { display: 'flex', flexWrap: 'wrap', gap: 20, paddingBlock: '10px 14px' },
  // on a phone each of them has a line for its name and one for what it comes to
  factsHand: {
    display: 'grid',
    gridTemplateColumns: 'repeat(6, minmax(0, 1fr))',
    rowGap: 6,
    marginBlock: '6px 14px',
  },
  factHand: { display: 'flex', height: 42, flexDirection: 'column', gap: 8, paddingBlockStart: 5 },
  third: { gridColumn: 'span 2' },
  half: { gridColumn: 'span 3' },
  room: { height: 28 },
  names: { marginInlineStart: 'auto' },
  axis: { display: 'flex', justifyContent: 'space-between', paddingBlockStart: 10 },
  scale: { display: 'flex', height: 26, alignItems: 'center' },
  asked: { display: 'flex', flexDirection: 'column' },
  askedHand: { flexBasis: { default: null, [breakpoints.phone]: '100%' } },
  line: { display: 'flex', height: 32, alignItems: 'center', gap: 12 },
  lined: {
    height: 33,
    borderBlockEndWidth: 1,
    borderBlockEndStyle: 'solid',
    borderBlockEndColor: tokens.divider,
  },
  shares: { display: 'flex', gap: 8, paddingBlock: '8px 14px' },
  share: { flexGrow: 1, flexBasis: '0%' },
  asks: { marginBlockStart: 10 },
  close: {
    boxSizing: 'border-box',
    height: 72,
    marginBlockStart: 8,
    borderWidth: 1,
    borderStyle: 'solid',
    borderColor: tokens.divider,
    borderRadius: 10,
  },
  // the names of the groups over their pieces, and what the row is at its foot;
  // over both of them on a phone (GroupBands.tsx)
  bands: { display: 'flex', flexDirection: 'column', marginBlock: '10px 9px' },
  band: {
    display: 'grid',
    gridTemplateColumns: { default: '108px minmax(0, 1fr)', [breakpoints.phone]: '1fr' },
    gridTemplateRows: { default: '22px 24px', [breakpoints.phone]: '26px 24px 24px' },
    alignItems: 'end',
  },
  bandEmpty: { display: { default: 'block', [breakpoints.phone]: 'none' } },
  bandNames: { display: 'flex', height: 18, alignItems: 'center' },
  bandName: {
    display: 'flex',
    height: 16,
    order: { default: 0, [breakpoints.phone]: -1 },
    alignItems: 'center',
  },
  page: { fontSize: { default: 14, [breakpoints.phone]: 15 } },
  head: {
    paddingBlockStart: { default: 4, [breakpoints.phone]: 10 },
    paddingInline: { default: 36, [breakpoints.phone]: 16 },
    borderBlockEndWidth: 1,
    borderBlockEndStyle: 'solid',
    borderBlockEndColor: tokens.border,
  },
  row: {
    display: 'flex',
    minHeight: { default: 36, [breakpoints.phone]: 44 },
    alignItems: 'center',
    gap: 12,
  },
  title: {
    margin: 0,
    fontSize: { default: 24, [breakpoints.phone]: 22 },
    lineHeight: '36px',
    fontWeight: 600,
    letterSpacing: '-0.02em',
  },
  grow: { flexGrow: 1 },
  // up to when it counts, which on a desk stands beside the name
  dates: {
    display: { default: 'none', [breakpoints.phone]: 'flex' },
    height: 21,
    alignItems: 'center',
  },
  tabs: { marginBlockStart: 4 },
  pair: {
    display: { default: 'none', [breakpoints.phone]: 'grid' },
    gridTemplateColumns: 'repeat(2, minmax(0, 1fr))',
    gap: 8,
    marginBlockStart: 8,
  },
})

const figure = (name: string, width: number): OutlineColumn => ({ name, width, figure: true })

function Table({ columns }: { columns: readonly OutlineColumn[] }) {
  return <OutlineTable columns={columns} rows={9} flush />
}

/** the groups a total is made of: what they weigh, and how scores lie in each */
export function GroupsOutline() {
  return (
    <section {...stylex.props(part.part, styles.part)}>
      <div {...stylex.props(styles.heading)}>
        <h2 {...stylex.props(part.heading)}>{m.statistics_groups()}</h2>
      </div>
      <div {...stylex.props(styles.bands)}>
        {[0, 1].map((band) => (
          <div key={band} {...stylex.props(styles.band)}>
            <span {...stylex.props(styles.bandEmpty)} />
            <span {...stylex.props(styles.bandNames)}>
              <Bone w={82} h={10} />
            </span>
            <span {...stylex.props(styles.bandName)}>
              <Bone w={band === 0 ? 52 : 66} h={11} />
            </span>
            <OutlineStrip legend={0} />
          </div>
        ))}
      </div>
      <Table
        columns={[
          { name: m.statistics_group(), width: 219 },
          { name: m.statistics_lies(), width: 274 },
          figure(m.statistics_mean(), 137),
          figure(m.statistics_rate(), 82),
          figure(m.statistics_deviation(), 82),
          figure(m.statistics_full(), 104),
          figure(m.statistics_part(), 99),
          figure(m.statistics_moved(), 99),
        ]}
      />
    </section>
  )
}

function StepsOutline() {
  return (
    <section {...stylex.props(part.part, styles.part)}>
      <div {...stylex.props(styles.heading)}>
        <h2 {...stylex.props(part.heading)}>{m.statistics_steps()}</h2>
      </div>
      <Table
        columns={[
          { name: m.statistics_step(), width: 219 },
          figure(m.statistics_pending(), 88),
          figure(m.statistics_longest(), 116),
          { name: m.statistics_timeLies(), width: 286 },
          figure(m.statistics_median(), 110),
          figure(m.statistics_ninetieth(), 121),
          figure(m.statistics_judged(), 88),
          figure(m.statistics_passRate(), 82),
        ]}
      />
    </section>
  )
}

/** what a side of the page is going to show, under the head that stays */
export function StatisticsOutline({ tab }: { tab: StatisticsTab }) {
  if (tab === 'items')
    return (
      <Outline label={state_loading()}>
        <section {...stylex.props(part.part, styles.part)}>
          <div {...stylex.props(styles.heading)}>
            <Bone w={104} h={32} />
            <Bone w={196} h={32} end />
          </div>
          <Table
            columns={[
              { name: m.statistics_item(), width: 230 },
              { name: m.statistics_filed(), width: 210, figure: true },
              { width: 260 },
              figure(m.statistics_taking(), 90),
              figure(m.statistics_passRate(), 90),
              figure(m.statistics_took(), 120),
              figure(m.statistics_perPerson(), 90),
            ]}
          />
        </section>
      </Outline>
    )
  const reviews = tab === 'reviews'
  return (
    <Outline label={state_loading()}>
      <section {...stylex.props(part.part, part.ruled, part.first, styles.part)}>
        <div {...stylex.props(part.chart)}>
          <div {...stylex.props(styles.heading)}>
            <h2 {...stylex.props(part.heading)}>
              {reviews ? m.statistics_progress() : m.statistics_spread()}
            </h2>
            {reviews ? (
              <span {...stylex.props(styles.names)}>
                <OutlineLegend names={3} />
              </span>
            ) : (
              <Bone w={42} />
            )}
          </div>
          {reviews ? (
            <div {...stylex.props(styles.room)} />
          ) : (
            <>
              <AtWidth from={768}>
                <div {...stylex.props(styles.facts)}>
                  {[74, 66, 78, 116, 122].map((wide) => (
                    <Bone key={wide} w={wide} h={11} />
                  ))}
                </div>
              </AtWidth>
              <AtWidth below={768}>
                <div {...stylex.props(styles.factsHand)}>
                  {[34, 36, 38, 48, 50].map((wide, at) => (
                    <span
                      key={wide}
                      {...stylex.props(styles.factHand, at < 3 ? styles.third : styles.half)}
                    >
                      <Bone w={wide} h={10} />
                      <Bone w={at < 3 ? 42 : 96} h={13} />
                    </span>
                  ))}
                </div>
              </AtWidth>
            </>
          )}
          <AtWidth from={768}>
            <OutlineColumns height={reviews ? 200 : 233} shape={reviews ? 'growing' : 'heap'} />
          </AtWidth>
          <AtWidth below={768}>
            <OutlineColumns height={170} shape={reviews ? 'growing' : 'heap'} />
          </AtWidth>
          <div {...stylex.props(styles.axis)}>
            {(reviews ? [72, 72] : [26, 26, 26, 26, 26]).map((wide, at) => (
              <Bone key={at} w={wide} h={10} />
            ))}
          </div>
          <div {...stylex.props(styles.scale)}>
            {reviews ? <Bone w={62} h={10} /> : <OutlineLegend names={3} />}
          </div>
        </div>
        <div {...stylex.props(part.beside, styles.asked, styles.askedHand)}>
          {!reviews && (
            <>
              <div {...stylex.props(styles.line)}>
                <Bone w={34} />
                <Bone w={128} h={32} end />
              </div>
              <Bone w="100%" h={40} xstyle={styles.asks} />
              <div {...stylex.props(styles.shares)}>
                {[0, 1, 2, 3].map((share) => (
                  <Bone key={share} w="22%" h={24} xstyle={styles.share} />
                ))}
              </div>
            </>
          )}
          {Array.from({ length: reviews ? 5 : 3 }, (_, row) => (
            <Wave key={row} at={row} xstyle={[styles.line, reviews && styles.lined]}>
              <Bone w={[42, 56, 48, 80, 92][row]!} h={11} />
              <Bone w={[58, 74, 44, 62, 72][row]!} end />
            </Wave>
          ))}
          {!reviews && <div {...stylex.props(styles.close)} />}
        </div>
      </section>
      {reviews ? <StepsOutline /> : <GroupsOutline />}
    </Outline>
  )
}

/** the whole page, before even its head can say what it is of */
export function StatisticsPageOutline({ tab }: { tab: StatisticsTab }) {
  const names = [m.statistics_tabScores(), m.statistics_tabItems(), m.statistics_tabReviews()]
  return (
    <>
      <ScreenFill from="tablet" />
      <Folio>
        <FolioSheet alone label={m.statistics_title()}>
          <FolioBody>
            <div {...stylex.props(styles.page)}>
              <header {...stylex.props(styles.head)}>
                <div {...stylex.props(styles.row)}>
                  <h1 {...stylex.props(styles.title)}>{m.statistics_title()}</h1>
                  <span {...stylex.props(styles.grow)} />
                  <OutlineKey icon={DownloadIcon} name={m.statistics_export()} />
                </div>
                <div {...stylex.props(styles.pair)}>
                  <Bone w="100%" h={44} />
                  <Bone w="100%" h={44} />
                </div>
                <div {...stylex.props(styles.dates)}>
                  <Bone w={168} h={11} />
                </div>
                <div {...stylex.props(styles.tabs)}>
                  <OutlineTabs names={names} chosen={STATISTICS_TABS.indexOf(tab)} />
                </div>
              </header>
              <StatisticsOutline tab={tab} />
            </div>
          </FolioBody>
        </FolioSheet>
      </Folio>
    </>
  )
}
