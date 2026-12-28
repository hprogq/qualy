import { useMemo, useState } from 'react'
import * as stylex from '@stylexjs/stylex'
import { Field } from '@qualy/ui/admin'
import { Checkbox } from '@qualy/ui/checkbox'
import { toast } from '@qualy/ui/toast'
import { useList } from '@qualy/web-i18n'
import { TickCards } from '@qualy/web-table/tick-cards'
import { UnitPick } from '@qualy/web-table/unit-pick'
import { mayStand, pickedUnits, type PeopleFrame, type PersonLine } from '../frame.ts'
import { ChangeDialog, Effects } from './ChangeDialog.tsx'
import { useChange } from './use-change.ts'
import * as m from '#messages'

const styles = stylex.create({
  tick: { display: 'flex', alignItems: 'center', gap: 10, fontSize: 14, cursor: 'pointer' },
})

/** makes people of another kind, at another unit where that kind cannot stay */
export function RetypePeople({
  frame,
  people,
  open,
  onDone,
  onClose,
}: {
  frame: PeopleFrame
  people: readonly Pick<PersonLine, 'id' | 'displayName' | 'unit' | 'userType'>[]
  open: boolean
  onDone: () => void
  onClose: () => void
}) {
  const listed = useList()
  const [typeId, setTypeId] = useState<string | null>(null)
  const [unitId, setUnitId] = useState<string | null>(null)
  const [dropRoles, setDropRoles] = useState(false)
  const units = useMemo(() => pickedUnits(frame), [frame])
  const byId = useMemo(() => new Map(frame.units.map((unit) => [unit.id, unit])), [frame])
  const now = [...new Set(people.map(({ userType }) => userType.id))]
  const type = frame.userTypes.find(({ id }) => id === typeId)
  /** somebody stands where people of the new kind may not */
  const astray = type !== undefined && people.some(({ unit }) => !mayStand(type, byId.get(unit.id)))
  const change = useChange({
    people: people.map(({ id, displayName }) => ({ id, name: displayName })),
    change:
      type === undefined || (astray && unitId === null)
        ? null
        : { kind: 'type', userTypeId: type.id, unitId: astray ? unitId : null, dropRoles },
    onDone: (changed) => {
      toast.success(m.type_done({ count: changed, type: type?.name ?? '' }))
      onDone()
    },
  })
  const unfit = change.refusals.filter(({ refusal }) => refusal === 'roles').length
  const kinds = frame.orgTypes.filter(({ id }) => type?.stands?.includes(id) === true)
  const barred = (id: string): string | undefined => {
    const unit = byId.get(id)
    if (!mayStand(type, unit)) return m.move_unfit()
    return unit?.manageable === true ? undefined : m.move_beyond()
  }
  return (
    <ChangeDialog
      open={open}
      title={
        people.length === 1
          ? m.type_titleOne({ name: people[0]!.displayName })
          : m.type_title({ count: people.length })
      }
      act={m.type_act()}
      wants={type === undefined || (astray && unitId === null)}
      change={change}
      people={people.length}
      onClose={onClose}
    >
      <Field label={m.field_userType()}>
        {() => (
          <TickCards
            one
            label={m.field_userType()}
            cards={frame.userTypes
              .filter(({ id, assignable }) => assignable || now.includes(id))
              .map(({ id, name, assignable }) => ({
                key: id,
                name,
                on: typeId === null ? now.length === 1 && now[0] === id : id === typeId,
                disabled: !assignable || (now.length === 1 && now[0] === id),
                ...(assignable ? {} : { why: m.error_userTypeDisabled() }),
              }))}
            onTurn={(id) => {
              setTypeId(id === typeId ? null : id)
              setUnitId(null)
              setDropRoles(false)
            }}
          />
        )}
      </Field>
      {astray && (
        <Field
          required
          label={m.move_to()}
          hint={m.move_mayStand({
            types: type.name,
            kinds: listed(kinds.map(({ name }) => name)),
          })}
        >
          {() => (
            <UnitPick
              label={m.move_to()}
              units={units}
              chosen={unitId}
              height={220}
              may={(id) => barred(id) === undefined}
              why={barred}
              near={people.slice(0, 1).map(({ unit }) => unit.id)}
              onChoose={setUnitId}
            />
          )}
        </Field>
      )}
      {(unfit > 0 || dropRoles) && (
        <label {...stylex.props(styles.tick)}>
          <Checkbox checked={dropRoles} onCheckedChange={(next) => setDropRoles(next === true)} />
          {m.type_dropRoles({ type: type?.name ?? '' })}
        </label>
      )}
      {type !== undefined && <Effects under change={change} />}
    </ChangeDialog>
  )
}
