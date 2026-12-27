import { useState } from 'react'
import * as stylex from '@stylexjs/stylex'
import { type ChosenPeople, peoplePicker, type PeoplePickerContext } from '@qualy/ui-contract'
import { FolioTabs } from '@qualy/ui/folio'
import { Tabs } from '@qualy/ui/tabs'
import { layout } from '@qualy/ui/theme/layout.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { useIsMobile } from '@qualy/ui/use-mobile'
import { WorkBody, WorkWindow } from '@qualy/ui/work-window'
import { UiSlot } from '@qualy/web-runtime'
import type { Role } from '../rules/role-rules.ts'
import { AdministratorAsk, GivingFields } from './GivingFields.tsx'
import { useGiving } from './use-giving.ts'
import { givingKey } from './words.ts'
import * as m from '#messages'

// Giving one role to people: whom on the left; on the right where they hold
// it, how far it reaches and until when.

const styles = stylex.create({
  about: {
    minWidth: 0,
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
    fontSize: 14,
    color: tokens.surfaceMutedForeground,
  },
  tabs: {
    display: 'flex',
    flexShrink: 0,
    minHeight: 46,
    alignItems: 'center',
    paddingInline: layout.pageGutter,
    borderBlockEndWidth: 1,
    borderBlockEndStyle: 'solid',
    borderBlockEndColor: tokens.border,
  },
})

function Choosing({
  role,
  onDone,
  onClose,
}: {
  role: Role
  onDone: () => Promise<unknown>
  onClose: () => void
}) {
  const phone = useIsMobile()
  const [half, setHalf] = useState<'who' | 'what'>('who')
  const [chosen, setChosen] = useState<ChosenPeople>({
    count: 0,
    people: () => Promise.resolve([]),
  })
  const [asking, setAsking] = useState(false)
  const given = {
    id: role.id,
    name: role.name,
    kind: role.kind,
    administrator: role.systemKey !== null,
  }
  const giving = useGiving({
    role: given,
    count: chosen.count,
    people: chosen.people,
    onDone,
    onClose,
  })
  const types =
    role.holderPolicy.mode === 'unrestricted' || role.systemKey !== null
      ? {}
      : { userTypeIds: role.holderPolicy.userTypeIds }
  const whom = phone && half === 'who'
  return (
    <>
      <WorkBody
        tabs={
          phone && (
            <Tabs value={half} onValueChange={(next) => setHalf(next as 'who' | 'what')}>
              <div {...stylex.props(styles.tabs)}>
                <FolioTabs
                  label={m.role_giveTitle()}
                  chosen={half}
                  tabs={[
                    {
                      value: 'who',
                      name: m.role_whom(),
                      ...(chosen.count === 0 ? {} : { count: chosen.count }),
                    },
                    { value: 'what', name: m.role_what() },
                  ]}
                />
              </div>
            </Tabs>
          )
        }
        first={{
          name: m.role_whom(),
          width: 400,
          away: phone && !whom,
          body: (
            <UiSlot
              token={peoplePicker}
              context={
                {
                  title: m.role_whom(),
                  ...types,
                  onChange: (next) => {
                    setChosen(next)
                    giving.forget()
                  },
                } satisfies PeoplePickerContext
              }
            />
          ),
        }}
        second={{
          name: m.role_what(),
          away: whom,
          body: <GivingFields giving={giving} role={given} title={m.role_what()} />,
        }}
        foot={
          whom
            ? {
                says: null,
                ready: false,
                key: chosen.count === 0 ? m.role_next() : m.role_nextWith({ count: chosen.count }),
                disabled: chosen.count === 0,
                onAct: () => setHalf('what'),
              }
            : {
                says: giving.wants,
                ready: false,
                key: givingKey(giving),
                disabled: giving.wants !== null || giving.pending,
                onAct: () => (given.administrator ? setAsking(true) : void giving.act()),
              }
        }
        onClose={onClose}
      />
      <AdministratorAsk
        open={asking}
        role={given}
        giving={giving}
        onClose={() => setAsking(false)}
      />
    </>
  )
}

export function GiveRole({
  role,
  open,
  onDone,
  onClose,
}: {
  role: Role
  open: boolean
  onDone: () => Promise<unknown>
  onClose: () => void
}) {
  return (
    <WorkWindow
      open={open}
      testId="give-role"
      width="860px"
      title={m.role_giveTitle()}
      about={<span {...stylex.props(styles.about)}>{role.name}</span>}
      onClose={onClose}
    >
      <Choosing role={role} onDone={onDone} onClose={onClose} />
    </WorkWindow>
  )
}
