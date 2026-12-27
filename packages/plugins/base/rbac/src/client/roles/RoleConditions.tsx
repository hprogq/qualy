import * as stylex from '@stylexjs/stylex'
import { FolioBody, FolioNote, FolioPart } from '@qualy/ui/folio'
import { Switch } from '@qualy/ui/switch'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { TickCards } from '@qualy/web-table/tick-cards'
import type { ListOrAny } from '@qualy/web-table/use-list-or-any'
import { isKept, peopleOf, type Role, type RoleRules } from '../rules/role-rules.ts'
import type { RoleDrafts } from '../rules/use-role-drafts.ts'
import type { OnHeld } from './AllRoles.tsx'
import * as m from '#messages'

// Who may hold one role, and where.

const styles = stylex.create({
  any: {
    display: 'flex',
    minHeight: 32,
    alignItems: 'center',
    gap: 10,
    fontSize: 13,
    color: tokens.surfaceMutedForeground,
    cursor: 'pointer',
  },
  quiet: { color: tokens.mutedForeground },
})

function Half({
  role,
  name,
  note,
  any,
  anySays,
  ruled = false,
  all,
  people,
  half,
  mayTurn,
  onHeld,
}: {
  role: Role
  name: string
  note?: string
  /** what the switch says that takes whatever there is */
  any: string
  anySays: string
  ruled?: boolean
  all: readonly { readonly id: string; readonly name: string }[]
  people: Role['byUserType']
  half: ListOrAny
  mayTurn: boolean
  onHeld: OnHeld
}) {
  const open = half.open(role.id)
  return (
    <FolioPart
      ruled={ruled}
      last={ruled}
      name={name}
      {...(note === undefined ? {} : { note })}
      {...(mayTurn
        ? {
            tools: (
              <label {...stylex.props(styles.any)}>
                {any}
                <Switch
                  aria-label={any}
                  checked={open}
                  onCheckedChange={() => half.turnOpen(role.id)}
                />
              </label>
            ),
          }
        : {})}
    >
      {open ? (
        <span {...stylex.props(styles.quiet)}>{anySays}</span>
      ) : !mayTurn && all.every(({ id }) => !half.on(role.id, id)) ? (
        <span {...stylex.props(styles.quiet)}>{m.role_none()}</span>
      ) : (
        <TickCards
          label={name}
          cards={all.map((one) => {
            const many = peopleOf(people, one.id)
            return {
              key: one.id,
              name: one.name,
              on: half.on(role.id, one.id),
              moved: half.moved(role.id, one.id),
              many,
              why:
                many === 0
                  ? undefined
                  : m.role_heldBy({ count: many, name: one.name, role: role.name }),
            }
          })}
          onTurn={
            mayTurn
              ? (id) => {
                  const many = peopleOf(people, id)
                  if (many > 0 && half.on(role.id, id)) {
                    onHeld(role, { name: all.find((one) => one.id === id)!.name, people: many })
                  } else half.turn(role.id, id)
                }
              : undefined
          }
        />
      )}
    </FolioPart>
  )
}

export function RoleConditions({
  role,
  rules,
  drafts,
  onHeld,
}: {
  role: Role
  rules: RoleRules
  drafts: RoleDrafts
  onHeld: OnHeld
}) {
  const mayTurn = rules.capabilities.canManage && !isKept(role)
  return (
    <FolioBody data-testid="role-conditions">
      {isKept(role) ? (
        <FolioNote>{m.role_keptConditions()}</FolioNote>
      ) : (
        <>
          <Half
            role={role}
            name={m.role_userTypes()}
            any={m.role_anyType()}
            anySays={m.role_anyTypeSays()}
            all={rules.userTypes}
            people={role.byUserType}
            half={drafts.kinds}
            mayTurn={mayTurn}
            onHeld={onHeld}
          />
          {role.kind === 'org' && (
            <Half
              ruled
              role={role}
              name={m.role_orgTypes()}
              note={m.role_orgTypesNote()}
              any={m.role_anyUnit()}
              anySays={m.role_anyUnitSays()}
              all={rules.orgTypes}
              people={role.byOrgType}
              half={drafts.places}
              mayTurn={mayTurn}
              onHeld={onHeld}
            />
          )}
        </>
      )}
    </FolioBody>
  )
}
