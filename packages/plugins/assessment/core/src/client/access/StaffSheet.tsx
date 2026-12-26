import * as stylex from '@stylexjs/stylex'
import { FolioBody, FolioLine, FolioNotice, FolioSheet, FolioTabs } from '@qualy/ui/folio'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { Tabs } from '@qualy/ui/tabs'
import { ActsList } from './ActsList.tsx'
import { ChangesPanel } from './ChangesPanel.tsx'
import type { StaffDeed } from './deeds.ts'
import { DutiesPanel } from './DutiesPanel.tsx'
import { tabsOf } from './head-parts.tsx'
import type { StaffTab } from './reads.ts'
import { StaffHead } from './StaffHead.tsx'
import { StaffPeople } from './StaffPeople.tsx'
import { TemporaryPanel } from './TemporaryPanel.tsx'
import { unitOpen } from './units.ts'
import type { StaffGo } from './use-staff-go.ts'
import type { Staff } from './use-staff.ts'
import type { StaffOpened } from './use-open-staff.ts'
import * as m from '#messages'

// The staff of a unit, or everybody: what each may do, what the organization
// changed, whom the round brought in, and who reviews where.

const styles = stylex.create({
  tabs: { flexShrink: 0 },
  glyph: { width: 15, height: 15, flexShrink: 0 },
  see: {
    height: 24,
    paddingInline: 4,
    fontWeight: 600,
    color: 'inherit',
    textDecorationLine: 'underline',
    textDecorationColor: `color-mix(in oklab, ${tokens.warningForeground} 35%, transparent)`,
    textUnderlineOffset: 4,
  },
})

/** claims that cannot go on because nobody is there to review them */
export function StuckNotice({ work, go }: { work: Staff; go: StaffGo }) {
  const { place, contents, over } = work
  const told = contents.data
  if (over || told === undefined || told.stuck === 0) return null
  if (place.tab === 'duties' || place.tab === 'acts') return null
  return (
    <FolioNotice
      label={m.access_stuckShort({ claims: told.stuck })}
      notices={[
        {
          key: 'stuck',
          says: m.access_stuck({ units: told.vacant, claims: told.stuck }),
          act: { name: m.access_see(), go: () => go.toList('duties', { state: 'vacant' }) },
        },
      ]}
    />
  )
}

export function StaffSheet({
  work,
  go,
  opened,
  onDeed,
}: {
  work: Staff
  go: StaffGo
  opened: StaffOpened
  onDeed: (deed: StaffDeed) => void
}) {
  const { tab } = work.place
  const title = tab === 'acts' ? m.access_tabActs() : (unitOpen(work)?.name ?? m.access_everybody())
  const toPerson = (id: string) => opened.open({ kind: 'person', id })
  return (
    <FolioSheet label={title}>
      <StaffHead work={work} go={go} onDeed={onDeed} />
      {tab === 'acts' ? (
        <FolioBody data-testid="acts-body">
          <ActsList work={work} go={go} onOpen={(id) => opened.open({ kind: 'act', id })} />
        </FolioBody>
      ) : (
        <>
          <Tabs
            value={tab}
            onValueChange={(next) => go.toTab(next as StaffTab)}
            xstyle={styles.tabs}
          >
            <FolioLine tail={<StuckNotice work={work} go={go} />}>
              <FolioTabs label={m.access_tab()} chosen={tab} tabs={tabsOf(work)} />
            </FolioLine>
          </Tabs>
          {tab === 'people' ? (
            <StaffPeople work={work} go={go} label={title} onOpen={toPerson} onDeed={onDeed} />
          ) : tab === 'changes' ? (
            <ChangesPanel work={work} go={go} onOpen={toPerson} onDeed={onDeed} />
          ) : tab === 'temporary' ? (
            <TemporaryPanel work={work} go={go} onOpen={toPerson} onDeed={onDeed} />
          ) : (
            <DutiesPanel
              work={work}
              go={go}
              onOpen={(id) => opened.open({ kind: 'duty', id })}
              onDeed={onDeed}
            />
          )}
        </>
      )}
    </FolioSheet>
  )
}
