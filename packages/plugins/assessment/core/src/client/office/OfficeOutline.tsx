'use client'

import { authTerms } from '@qualy/auth-contract/terms'
import { DownloadIcon, PlusIcon, UploadIcon } from 'lucide-react'
import { useTerm } from '@qualy/plugin-settings/client/terms'
import { Bone, OutlineTable } from '@qualy/ui/outline'
import {
  FolioOutline,
  HandBlock,
  HandHead,
  OutlineKey,
  OutlineSeek,
} from '../outline/FolioOutline.tsx'
import { HandListOutline } from '../outline/HandListOutline.tsx'
import { HandUntil, KnownUntil } from '../times/KnownUntil.tsx'
import type { OfficePlace } from './reads.ts'
import * as m from '#messages'

// What the office recorded, before it is here.

export function OfficeOutline({
  place,
  quiet = false,
}: {
  place: Pick<OfficePlace, 'view' | 'itemId' | 'tab'>
  /** the section it stands in says already that it waits */
  quiet?: boolean
}) {
  const hint = m.office_seek({ number: useTerm(authTerms.businessNumber) })
  const acts = place.view === 'acts'
  const names = [
    m.office_list(),
    ...(place.itemId === null ? [] : [m.office_open()]),
    m.office_revoked(),
  ]
  const chosen =
    place.tab === 'records'
      ? 0
      : place.tab === 'open' && place.itemId !== null
        ? 1
        : names.length - 1
  return (
    <FolioOutline
      quiet={quiet}
      page={m.record_tab()}
      contents={m.office_contents()}
      note={<Bone w={62} h={18} />}
      title={acts ? m.office_acts() : place.itemId === null ? m.office_all() : undefined}
      crumb={place.itemId !== null && !acts}
      {...(acts
        ? {}
        : {
            legend: 1,
            tabs: { names, chosen },
            known: <KnownUntil code="assessment.entry.record" />,
          })}
      foot={!acts}
      tools={
        <>
          <OutlineSeek hint={hint} wide={310} />
          <OutlineKey icon={DownloadIcon} name={m.records_export()} />
          <OutlineKey icon={UploadIcon} name={m.office_import()} />
          <OutlineKey icon={PlusIcon} name={m.office_record()} main />
        </>
      }
      hand={
        <HandHead name={m.record_tab()}>
          <HandUntil code="assessment.entry.record" />
          <HandBlock row>
            <OutlineSeek hint={hint} />
          </HandBlock>
          <HandListOutline />
        </HandHead>
      }
    >
      <OutlineTable
        facts={!acts && place.tab === 'records'}
        columns={[
          { name: m.records_participant(), width: 186, lead: 'box', beside: true },
          ...(place.itemId === null ? [{ name: m.records_question(), width: 158 }] : []),
          { name: m.office_content(), width: 218 },
          { name: m.office_recordedAt(), width: 130 },
          { name: m.records_score(), width: 88, figure: true },
          { name: m.office_state(), width: 160, lead: 'ring' as const },
        ]}
      />
    </FolioOutline>
  )
}
