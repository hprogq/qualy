import * as stylex from '@stylexjs/stylex'
import { FolioBody, FolioPart, ToldNote } from '@qualy/ui/folio'
import { linkStyles } from '@qualy/ui/link-styles'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { TickCards } from '@qualy/web-table/tick-cards'
import {
  APPOINTS_BY,
  isKept,
  type Permission,
  type Role,
  type RoleRules,
} from '../rules/role-rules.ts'
import type { RoleDrafts } from '../rules/use-role-drafts.ts'
import { neverWords } from './words.ts'
import * as m from '#messages'

// Whom the holders of one role may appoint, and whose holders may appoint them.

const styles = stylex.create({
  quiet: { color: tokens.mutedForeground },
  line: { display: 'flex', minHeight: 32, alignItems: 'baseline', gap: 10, fontSize: 14 },
})

export function RoleAppoints({
  role,
  rules,
  permissions,
  drafts,
  onOpen,
}: {
  role: Role
  rules: RoleRules
  permissions: readonly Permission[]
  drafts: RoleDrafts
  onOpen: (roleId: string) => void
}) {
  const { roles, capabilities } = rules
  const { canAppoint, canManage } = capabilities
  const by = roles.filter((one) => one.id !== role.id && drafts.appoints(one, role.id))
  const code = APPOINTS_BY[role.kind]
  const permission = permissions.find((one) => one.code === code)?.name ?? ''
  const others = roles.filter((one) => one.id !== role.id && one.kind === role.kind && !isKept(one))
  const cards = others.map((one) => {
    const never = drafts.neverAppoints(role, one)
    return {
      key: one.id,
      name: one.name,
      on: drafts.appoints(role, one.id),
      moved: drafts.edges.has(role.id, one.id),
      disabled: never !== null,
      why: neverWords(never, role, one),
    }
  })
  return (
    <FolioBody data-testid="role-appoints">
      <FolioPart
        name={m.role_appoints()}
        {...(isKept(role) || !drafts.mayAppoint(role) ? {} : { note: m.role_appointsHere() })}
      >
        {isKept(role) ? (
          <span {...stylex.props(styles.quiet)}>{m.role_appointsAll()}</span>
        ) : !drafts.mayAppoint(role) ? (
          <ToldNote
            {...(canManage && canAppoint
              ? {
                  act: (
                    <button
                      type="button"
                      onClick={() => drafts.codes.turn(role.id, code)}
                      {...stylex.props(linkStyles.link)}
                    >
                      {m.role_addPermission()}
                    </button>
                  ),
                }
              : {})}
          >
            {m.role_appointsWithout({ permission })}
          </ToldNote>
        ) : others.length === 0 ? (
          <span {...stylex.props(styles.quiet)}>{m.role_noOthers()}</span>
        ) : !canAppoint && cards.every(({ on }) => !on) ? (
          <span {...stylex.props(styles.quiet)}>{m.role_none()}</span>
        ) : (
          <TickCards
            label={m.role_appoints()}
            cards={cards}
            onTurn={canAppoint ? (id) => drafts.edges.turn(role.id, id) : undefined}
          />
        )}
      </FolioPart>
      <FolioPart ruled last name={m.role_appointedBy()}>
        {by.map((one) => (
          <div key={one.id} {...stylex.props(styles.line)}>
            <button type="button" onClick={() => onOpen(one.id)} {...stylex.props(linkStyles.link)}>
              {one.name}
            </button>
            <span {...stylex.props(styles.quiet)}>{m.role_people({ count: one.people })}</span>
          </div>
        ))}
      </FolioPart>
    </FolioBody>
  )
}
