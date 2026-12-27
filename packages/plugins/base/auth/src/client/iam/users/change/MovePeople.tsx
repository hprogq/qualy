import { useMemo, useState } from 'react'
import * as stylex from '@stylexjs/stylex'
import { Field } from '@qualy/ui/admin'
import { Checkbox } from '@qualy/ui/checkbox'
import { toast } from '@qualy/ui/toast'
import { useList } from '@qualy/web-i18n'
import { UnitPick } from '@qualy/web-table/unit-pick'
import { mayStand, pickedUnits, type PeopleFrame, type PersonLine } from '../frame.ts'
import { ChangeDialog, Effects } from './ChangeDialog.tsx'
import { useChange } from './use-change.ts'
import * as m from '#messages'

const styles = stylex.create({
  tick: { display: 'flex', alignItems: 'center', gap: 10, fontSize: 14, cursor: 'pointer' },
})

/** puts people at another unit */
export function MovePeople({
  frame,
  people,
  open,
  onDone,
  onClose,
}: {
  frame: PeopleFrame
  people: readonly Pick<PersonLine, 'id' | 'displayName' | 'unit' | 'userType' | 'roles'>[]
  open: boolean
  onDone: () => void
  onClose: () => void
}) {
  const listed = useList()
  const [to, setTo] = useState<string | null>(null)
  const [dropRoles, setDropRoles] = useState(false)
  const units = useMemo(() => pickedUnits(frame), [frame])
  const byId = useMemo(() => new Map(frame.units.map((unit) => [unit.id, unit])), [frame])
  const types = [...new Set(people.map(({ userType }) => userType.id))].flatMap(
    (id) => frame.userTypes.find((type) => type.id === id) ?? [],
  )
  const from = [...new Set(people.map(({ unit }) => unit.id))]
  const barred = (id: string): string | undefined => {
    const unit = byId.get(id)
    if (from.length === 1 && id === from[0]) return m.move_here()
    if (!types.some((type) => mayStand(type, unit))) return m.move_unfit()
    return unit?.manageable === true ? undefined : m.move_beyond()
  }
  const kinds = frame.orgTypes.filter((kind) =>
    types.some(({ stands }) => stands === null || stands.includes(kind.id)),
  )
  const change = useChange({
    people: people.map(({ id, displayName }) => ({ id, name: displayName })),
    change: to === null ? null : { kind: 'move', unitId: to, dropRoles },
    onDone: (changed) => {
      toast.success(m.move_done({ count: changed, unit: byId.get(to!)?.name ?? '' }))
      onDone()
    },
  })
  const holding = people.some(({ roles }) => roles.length > 0)
  return (
    <ChangeDialog
      wide
      open={open}
      title={
        people.length === 1
          ? m.move_titleOne({ name: people[0]!.displayName })
          : m.move_title({ count: people.length })
      }
      {...(from.length === 1 ? { description: m.move_from({ unit: people[0]!.unit.name }) } : {})}
      act={m.people_move()}
      wants={to === null}
      change={change}
      people={people.length}
      onClose={onClose}
    >
      <Field
        required
        label={m.move_to()}
        {...(types.some(({ stands }) => stands !== null)
          ? {
              hint: m.move_mayStand({
                types: listed(types.map(({ name }) => name)),
                kinds: listed(kinds.map(({ name }) => name)),
              }),
            }
          : {})}
      >
        {() => (
          <UnitPick
            label={m.move_to()}
            units={units}
            chosen={to}
            height={260}
            may={(id) => barred(id) === undefined}
            why={barred}
            near={from.slice(0, 1)}
            onChoose={setTo}
          />
        )}
      </Field>
      {to !== null && holding && (
        <label {...stylex.props(styles.tick)}>
          <Checkbox checked={dropRoles} onCheckedChange={(next) => setDropRoles(next === true)} />
          {m.move_dropRoles()}
        </label>
      )}
      {to !== null && <Effects under change={change} />}
    </ChangeDialog>
  )
}
