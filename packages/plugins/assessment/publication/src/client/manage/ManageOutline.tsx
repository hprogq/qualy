'use client'

import * as stylex from '@stylexjs/stylex'
import { state_loading } from '@qualy/web-i18n/messages'
import { ScreenFill } from '@qualy/web-runtime'
import { AtWidth } from '@qualy/ui/at-width'
import { Folio, FolioBody, FolioSheet } from '@qualy/ui/folio'
import {
  Bone,
  Outline,
  OutlineForm,
  OutlineRing,
  OutlineRows,
  OutlineStrip,
  OutlineTable,
  Wave,
} from '@qualy/ui/outline'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { EventsOutline } from './EventsTab.tsx'
import { type ManageTab, TABS } from './tabs.ts'
import * as m from '#messages'

// A publication somebody manages, before it is here.

const styles = stylex.create({
  whole: { flexBasis: '0%' },
  head: {
    paddingBlock: { default: '4px 10px', [breakpoints.phone]: '10px 8px' },
    paddingInline: { default: 36, [breakpoints.phone]: 16 },
  },
  row: {
    display: 'flex',
    minHeight: { default: 36, [breakpoints.phone]: 44 },
    alignItems: 'center',
    gap: 18,
  },
  // of when it is, when it is on show and who has seen it: under the name on a phone
  fact: { display: 'flex', height: 22, alignItems: 'center', gap: 12 },
  // the round under it, its stages over the strip and their days beneath
  over: { display: 'flex', height: 20, alignItems: 'center', marginBlockStart: 10, gap: 64 },
  days: { display: 'flex', height: 20, alignItems: 'center', marginBlockStart: 2, gap: 72 },
  strip: { height: 16, marginBlockStart: 2, overflow: 'hidden' },
  tabs: {
    display: 'flex',
    height: 50,
    alignItems: 'center',
    gap: { default: 26, [breakpoints.phone]: 20 },
    paddingInline: { default: 36, [breakpoints.phone]: 16 },
    borderBlockEndWidth: 1,
    borderBlockEndStyle: 'solid',
    borderBlockEndColor: tokens.border,
    fontSize: { default: 14, [breakpoints.phone]: 15 },
    color: tokens.surfaceMutedForeground,
    whiteSpace: 'nowrap',
  },
  tab: { display: 'flex', height: '100%', alignItems: 'center' },
  tabOn: {
    fontWeight: 600,
    color: tokens.foreground,
    boxShadow: `inset 0 -2px 0 ${tokens.foreground}`,
  },
  band: {
    display: 'flex',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: { default: 'flex-start', [breakpoints.phone]: 'center' },
    columnGap: 50,
    rowGap: 18,
    paddingBlock: { default: 17, [breakpoints.phone]: 15 },
    paddingInline: { default: 36, [breakpoints.phone]: 16 },
    backgroundColor: { default: tokens.surfaceInset, [breakpoints.phone]: 'transparent' },
  },
  lies: {
    display: 'flex',
    minWidth: 0,
    flexGrow: 1,
    flexBasis: { default: 420, [breakpoints.phone]: '100%' },
    flexDirection: 'column',
  },
  whom: { display: 'flex', height: 30, alignItems: 'center' },
  names: { display: 'flex', height: 22, alignItems: 'center', justifyContent: 'flex-end', gap: 26 },
  lie: { display: 'flex', height: 33, alignItems: 'center', gap: 16 },
  // on a phone the unit is a field of its own, and every strip has its words over it
  unit: {
    display: 'flex',
    boxSizing: 'border-box',
    width: '100%',
    height: 50,
    alignItems: 'center',
    paddingInline: 16,
    borderWidth: 1,
    borderStyle: 'solid',
    borderColor: tokens.border,
    borderRadius: 11,
    backgroundColor: tokens.surface,
  },
  lieHand: { height: 61 },
  lieWords: { display: 'flex', height: 26, alignItems: 'center', gap: 16 },
  toEnd: { marginInlineStart: 'auto' },
  tools: { display: 'flex', alignItems: 'center', gap: 10, paddingBlockEnd: 8 },
  pieces: { minWidth: 0, flexGrow: 1 },
  list: { paddingBlockStart: 10, paddingInline: { default: 36, [breakpoints.phone]: 0 } },
  checks: { display: 'flex', minHeight: 0, flexGrow: 1 },
  kinds: {
    display: 'flex',
    boxSizing: 'border-box',
    width: { default: 316, [breakpoints.phone]: '100%' },
    flexShrink: 0,
    flexDirection: 'column',
    gap: 8,
    paddingBlock: 18,
    paddingInline: { default: 26, [breakpoints.phone]: 4 },
    borderInlineEndWidth: { default: 1, [breakpoints.phone]: 0 },
    borderInlineEndStyle: 'solid',
    borderInlineEndColor: tokens.divider,
    backgroundColor: { default: tokens.surfaceInset, [breakpoints.phone]: 'transparent' },
  },
  kind: { display: 'flex', height: 56, alignItems: 'center', gap: 12, paddingInline: 12 },
  words: { display: 'flex', flexGrow: 1, flexDirection: 'column', gap: 8 },
  // beside the kinds, where there is room for both
  beside: {
    display: { default: 'flex', [breakpoints.phone]: 'none' },
    minWidth: 0,
    flexGrow: 1,
    flexDirection: 'column',
    paddingBlock: 24,
    paddingInline: '28px 36px',
  },
  found: { display: 'flex', minWidth: 0, flexDirection: 'column', gap: 14 },
  fields: {
    display: 'flex',
    flexDirection: 'column',
    gap: 26,
    paddingBlock: 26,
    paddingInline: { default: 36, [breakpoints.phone]: 16 },
  },
})

const TAB: Readonly<Record<ManageTab, () => string>> = {
  results: m.tab_results,
  checks: m.tab_checks,
  settings: m.tab_settings,
  events: m.tab_events,
}

/** what was found of one kind: how much of it, and whose */
export function FoundOutline() {
  return (
    <div {...stylex.props(styles.found)}>
      <Bone w={108} h={16} />
      <Bone w={186} h={11} />
      <OutlineTable
        flush
        columns={[
          { width: 90 },
          { width: 170 },
          { width: 200 },
          { width: 90 },
          { width: 130, figure: true },
        ]}
      />
    </div>
  )
}

/** the kinds of things to look over, and the first of them open */
export function ChecksOutline() {
  return (
    <div {...stylex.props(styles.checks)}>
      <div {...stylex.props(styles.kinds)}>
        {[92, 118, 104, 60, 60, 76].map((wide, at) => (
          <Wave key={at} at={at} xstyle={styles.kind}>
            <Bone w={20} h={20} round />
            <span {...stylex.props(styles.words)}>
              <Bone w={wide} />
              <Bone w={wide + 26} h={10} />
            </span>
            <Bone w={18} />
          </Wave>
        ))}
      </div>
      <div {...stylex.props(styles.beside)}>
        <FoundOutline />
      </div>
    </div>
  )
}

/** how everybody lies: a ring of the ranks, and a strip to each of them */
export function BandOutline() {
  return (
    <div {...stylex.props(styles.band)}>
      <AtWidth below={768}>
        <div {...stylex.props(styles.unit)}>
          <Bone w={74} h={13} />
          <Bone w={52} h={11} end />
        </div>
      </AtWidth>
      <AtWidth from={768}>
        <OutlineRing size={166} thick={24} />
      </AtWidth>
      <AtWidth below={768}>
        <OutlineRing size={154} thick={22} />
      </AtWidth>
      <div {...stylex.props(styles.lies)}>
        <AtWidth from={768}>
          <div {...stylex.props(styles.whom)}>
            <Bone w={132} h={15} />
          </div>
          <div {...stylex.props(styles.names)}>
            {[36, 36, 36, 36].map((wide, at) => (
              <Bone key={at} w={wide} h={10} />
            ))}
          </div>
          {[0, 1, 2, 3].map((row) => (
            <Wave key={row} at={row} xstyle={styles.lie}>
              <Bone w={56} />
              <Bone w={36} />
              <span {...stylex.props(styles.pieces)}>
                <OutlineStrip legend={0} pieces={44} />
              </span>
            </Wave>
          ))}
        </AtWidth>
        <AtWidth below={768}>
          {[0, 1, 2, 3].map((row) => (
            <Wave key={row} at={row} xstyle={styles.lieHand}>
              <div {...stylex.props(styles.lieWords)}>
                <Bone w={[30, 82, 56, 56][row]!} />
                <span {...stylex.props(styles.lieWords, styles.toEnd)}>
                  <Bone w={62} h={11} />
                  <Bone w={74} h={11} />
                </span>
              </div>
              <OutlineStrip legend={0} pieces={44} />
            </Wave>
          ))}
        </AtWidth>
      </div>
    </div>
  )
}

/** everybody it holds, with what each came to */
export function AccountsOutline() {
  return (
    <>
      <AtWidth from={768}>
        <OutlineTable
          flush
          columns={[
            { width: 56 },
            { width: 100 },
            { width: 110 },
            { width: 240 },
            { width: 120, figure: true },
            { width: 120, figure: true },
            { name: m.results_total(), width: 110, figure: true },
          ]}
        />
      </AtWidth>
      <AtWidth below={768}>
        <OutlineRows height={64} />
      </AtWidth>
    </>
  )
}

function Under({ tab }: { tab: ManageTab }) {
  if (tab === 'checks') return <ChecksOutline />
  if (tab === 'settings')
    return (
      <div {...stylex.props(styles.fields)}>
        <OutlineForm rows={4} />
      </div>
    )
  if (tab === 'events') return <EventsOutline />
  return (
    <>
      <BandOutline />
      <div {...stylex.props(styles.list)}>
        <AtWidth from={768}>
          <div {...stylex.props(styles.tools)}>
            <Bone w={248} h={36} />
            <Bone w={152} h={36} />
            <Bone w={114} h={36} />
            <Bone w={76} h={36} end />
          </div>
        </AtWidth>
        <AccountsOutline />
      </div>
    </>
  )
}

export function ManageOutline({ tab }: { tab: ManageTab }) {
  return (
    <Outline label={state_loading()} xstyle={styles.whole}>
      <ScreenFill from="tablet" />
      <Folio>
        <FolioSheet alone label={m.manage_title()}>
          <FolioBody>
            <div data-testid="list-pending">
              <div {...stylex.props(styles.head)}>
                <div {...stylex.props(styles.row)}>
                  <Bone w={128} h={24} />
                  <Bone w={46} h={20} />
                  <AtWidth from={768}>
                    <Bone w={188} h={11} />
                    <Bone w={196} h={11} />
                  </AtWidth>
                </div>
                <AtWidth below={768}>
                  {[142, 246, 118].map((wide) => (
                    <div key={wide} {...stylex.props(styles.fact)}>
                      <Bone w={50} h={11} />
                      <Bone w={wide} h={11} />
                    </div>
                  ))}
                </AtWidth>
                <div {...stylex.props(styles.over)}>
                  {[48, 46, 50].map((wide) => (
                    <Bone key={wide} w={wide} h={10} />
                  ))}
                </div>
                <div {...stylex.props(styles.strip)}>
                  <OutlineStrip legend={0} />
                </div>
                <div {...stylex.props(styles.days)}>
                  {[42, 40, 44].map((wide) => (
                    <Bone key={wide} w={wide} h={10} />
                  ))}
                </div>
              </div>
              <div {...stylex.props(styles.tabs)}>
                {TABS.map((one) => (
                  <span key={one} {...stylex.props(styles.tab, one === tab && styles.tabOn)}>
                    {TAB[one]()}
                  </span>
                ))}
              </div>
              <Under tab={tab} />
            </div>
          </FolioBody>
        </FolioSheet>
      </Folio>
    </Outline>
  )
}
