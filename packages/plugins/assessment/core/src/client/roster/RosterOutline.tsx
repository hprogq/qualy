'use client'

import { authTerms } from '@qualy/auth-contract/terms'
import { DownloadIcon, PlusIcon } from 'lucide-react'
import { useTerm } from '@qualy/plugin-settings/client/terms'
import { Bone, OutlineRows, OutlineStrip, OutlineTable } from '@qualy/ui/outline'
import {
  FolioOutline,
  HandBlock,
  HandHead,
  HandScope,
  OutlineKey,
  OutlineSeek,
  OutlineTabs,
} from '../outline/FolioOutline.tsx'
import type { RosterPlace } from './reads.ts'
import * as m from '#messages'

// The roster before its people are here.

const UNITS = [
  { w: 74, figure: true, tall: true },
  { w: 56 },
  ...[92, 104, 104, 100, 96].map((w, at) => ({ w, figure: true, head: at === 0, deep: at > 0 })),
  ...[64, 104, 108, 98, 104, 110, 96, 104].map((w, at) => ({
    w,
    figure: true,
    head: at === 0,
    deep: at > 0,
  })),
]

export function RosterOutline({
  place,
  quiet = false,
}: {
  place: Pick<RosterPlace, 'tab'>
  /** the section it stands in says already that it waits */
  quiet?: boolean
}) {
  const hint = m.people_findHint({ number: useTerm(authTerms.businessNumber) })
  const tabs = ['people', 'moved', 'removed'] as const
  const names = [m.people_list(), m.people_moved(), m.people_removed()]
  const changes = place.tab === 'changes'
  const chosen = Math.max(0, tabs.indexOf(place.tab as (typeof tabs)[number]))
  return (
    <FolioOutline
      quiet={quiet}
      page={m.people_title()}
      contents={m.people_units()}
      note={<Bone w={62} h={18} />}
      lines={UNITS}
      title={changes ? m.people_changes() : m.people_all()}
      legend={5}
      foot
      {...(changes ? {} : { tabs: { names, chosen } })}
      tools={
        <>
          <OutlineSeek hint={hint} wide={270} />
          <OutlineKey icon={DownloadIcon} name={m.records_export()} />
          <OutlineKey icon={PlusIcon} name={m.roster_addTitle()} main />
        </>
      }
      hand={
        <HandHead
          name={m.people_title()}
          bare
          keys={
            <>
              <OutlineKey icon={DownloadIcon} name={m.records_export()} bare />
              <OutlineKey icon={PlusIcon} name={m.people_addKey()} bare />
            </>
          }
        >
          <HandScope wide={104} />
          <HandBlock row room={8}>
            <OutlineSeek hint={hint} />
            <OutlineKey name={m.records_filter()} />
          </HandBlock>
          <HandBlock room={8}>
            <OutlineStrip legend={3} pieces={48} />
          </HandBlock>
          <HandBlock room={15}>
            <OutlineTabs names={[...names, m.people_changes()]} chosen={changes ? 3 : chosen} />
          </HandBlock>
          <OutlineRows height={62} />
        </HandHead>
      }
    >
      <OutlineTable
        facts={place.tab === 'people'}
        columns={[
          { name: m.records_participant(), width: 212, lead: 'box', beside: true },
          { name: m.records_unit(), width: 188 },
          { name: m.people_type(), width: 126 },
          { name: m.people_filed(), width: 100, beside: true },
          { name: m.people_state(), width: 172 },
          { width: 97, figure: true },
          { name: m.people_total(), width: 112, figure: true },
        ]}
      />
    </FolioOutline>
  )
}
