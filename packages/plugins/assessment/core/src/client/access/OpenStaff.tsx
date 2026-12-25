import { useRef } from 'react'
import { DetailFrame } from '../claims/sheet/DetailSheet.tsx'
import { ActFace } from './ActFace.tsx'
import type { StaffDeed } from './deeds.ts'
import { DutyFace } from './DutyFace.tsx'
import { PersonFace } from './PersonFace.tsx'
import type { StaffOpened } from './use-open-staff.ts'
import { useStaffGo } from './use-staff-go.ts'
import type { Staff } from './use-staff.ts'
import { TAB_WORD, unitWord } from './words.ts'
import * as m from '#messages'

/** what is open over the page, one thing after another in the same drawer */
export function OpenStaff({
  work,
  opened,
  onDeed,
}: {
  work: Staff
  opened: StaffOpened
  onDeed: (deed: StaffDeed) => void
}) {
  const go = useStaffGo()
  // the drawer goes away with whatever was in it still there
  const last = useRef(opened.opened)
  if (opened.opened !== null) last.current = opened.opened
  const at = last.current
  if (at === null) return null
  const { from } = opened
  const nameOf = () => {
    switch (from?.kind) {
      case 'person':
        return (
          work.people.data?.items.find(({ person }) => person.userId === from.id)?.person.name ??
          m.access_person()
        )
      case 'duty': {
        const duty = work.duties.data?.items.find(({ id }) => id === from.id)
        return duty === undefined ? TAB_WORD.duties() : unitWord(duty)
      }
      default:
        return TAB_WORD.acts()
    }
  }
  const up = from === null ? undefined : { name: nameOf(), onUp: opened.up }
  return (
    <DetailFrame
      open={opened.opened !== null}
      onClose={opened.close}
      rises
      narrow={at.kind === 'act'}
      data-testid="staff-drawer"
    >
      {at.kind === 'person' ? (
        <PersonFace work={work} opened={opened} userId={at.id} up={up} onDeed={onDeed} />
      ) : at.kind === 'duty' ? (
        <DutyFace work={work} opened={opened} dutyId={at.id} up={up} onDeed={onDeed} />
      ) : (
        <ActFace work={work} opened={opened} actId={at.id} go={go} />
      )}
    </DetailFrame>
  )
}
