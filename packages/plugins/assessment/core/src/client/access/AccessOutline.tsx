'use client'

import { authTerms } from '@qualy/auth-contract/terms'
import { DownloadIcon, PlusIcon, UploadIcon } from 'lucide-react'
import { useTerm } from '@qualy/plugin-settings/client/terms'
import { OutlineRows, OutlineStrip, OutlineTable } from '@qualy/ui/outline'
import {
  FolioOutline,
  HandBlock,
  HandHead,
  HandScope,
  OutlineKey,
  OutlineSeek,
  OutlineTabs,
} from '../outline/FolioOutline.tsx'
import type { StaffPlace } from './reads.ts'
import * as m from '#messages'

// Who may do what in a round, before they are here.

const TABS = ['people', 'changes', 'temporary', 'duties'] as const
const UNITS = [
  { w: 60, figure: true, tall: true },
  { w: 56 },
  ...[58, 92, 78, 104, 96, 100, 88, 104, 92, 98].map((w, at) => ({
    w,
    figure: true,
    head: at === 0,
    deep: at > 0,
  })),
]

export function AccessOutline({
  place,
  quiet = false,
}: {
  place: Pick<StaffPlace, 'tab'>
  /** the section it stands in says already that it waits */
  quiet?: boolean
}) {
  const number = useTerm(authTerms.businessNumber)
  const hint = place.tab === 'duties' ? m.access_seekDuties() : m.access_seekPeople({ number })
  const names = [
    m.access_tabPeople(),
    m.access_tabChanges(),
    m.access_tabTemporary(),
    m.access_tabDuties(),
  ]
  const acts = place.tab === 'acts'
  const chosen = Math.max(0, TABS.indexOf(place.tab as (typeof TABS)[number]))
  return (
    <FolioOutline
      quiet={quiet}
      page={m.access_tab()}
      contents={m.access_units()}
      lines={UNITS}
      title={acts ? m.access_tabActs() : m.access_everybody()}
      {...(acts ? {} : { legend: 4, tabs: { names, chosen } })}
      foot
      tools={
        <>
          <OutlineSeek hint={hint} wide={270} />
          <OutlineKey icon={DownloadIcon} name={m.records_export()} />
          <OutlineKey icon={UploadIcon} name={m.access_import()} />
          <OutlineKey icon={PlusIcon} name={m.access_grant()} main />
        </>
      }
      hand={
        <HandHead
          name={m.access_tab()}
          bare
          keys={
            <>
              <OutlineKey icon={DownloadIcon} name={m.records_export()} bare />
              <OutlineKey icon={PlusIcon} name={m.access_grant()} bare />
            </>
          }
        >
          <HandScope wide={88} />
          <HandBlock row room={8}>
            <OutlineSeek hint={hint} />
            <OutlineKey name={m.records_filter()} />
          </HandBlock>
          <HandBlock room={8}>
            <OutlineStrip legend={2} pieces={48} />
          </HandBlock>
          <HandBlock room={15}>
            <OutlineTabs names={names} chosen={chosen} />
          </HandBlock>
          <OutlineRows height={96} ends={false} />
        </HandHead>
      }
    >
      {place.tab === 'duties' ? (
        <OutlineTable
          height={51}
          columns={[
            { name: m.access_columnUnit(), width: 240 },
            { name: m.access_columnStep(), width: 150 },
            { name: m.access_columnReviewers(), width: 206, beside: true },
            { name: m.access_columnCovers(), width: 74, figure: true },
            { name: m.access_columnWaiting(), width: 74, figure: true },
            { name: m.access_columnLongest(), width: 92 },
            { width: 100, figure: true },
          ]}
        />
      ) : place.tab === 'people' ? (
        <OutlineTable
          facts
          // what may be done and what may be seen have a name over their columns
          headHeight={93}
          height={42}
          columns={[
            { name: m.access_columnPerson(), width: 208, lead: 'box', beside: true },
            { name: m.access_columnPosts(), width: 256, beside: true },
            { name: m.access_columnUntil(), width: 122 },
            { name: m.access_groupDoing(), width: 200, lead: 'ring' },
            { name: m.access_groupSeeing(), width: 150, lead: 'ring' },
          ]}
        />
      ) : (
        <OutlineTable
          columns={[
            { name: m.access_columnPerson(), width: 208, beside: true },
            { width: 256 },
            { width: 206 },
            { width: 120 },
          ]}
        />
      )}
    </FolioOutline>
  )
}
