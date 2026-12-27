import type { ReactNode } from 'react'
import * as stylex from '@stylexjs/stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { useDocumentNow } from '@qualy/web-runtime'
import { useWhen } from '@qualy/web-runtime/when'
import type { OwnRole } from './own-roles.ts'
import * as m from '#messages'

// One role of the reader's own, under the unit it is held at: how far it
// reaches from there, and for how long.

const styles = stylex.create({
  held: {
    display: 'flex',
    boxSizing: 'border-box',
    minHeight: 42,
    flexWrap: 'wrap',
    alignItems: 'center',
    columnGap: 12,
    rowGap: 2,
    marginBlockStart: 7,
    paddingBlock: 8,
    paddingInline: 12,
    borderRadius: 9,
    fontSize: 14,
    lineHeight: '20px',
    backgroundColor: tokens.surfaceInset,
  },
  name: { fontWeight: 600 },
  soft: { color: tokens.mutedForeground },
  term: { marginInlineStart: 'auto', color: tokens.mutedForeground },
})

export function RoleLine({
  role,
  where,
}: {
  role: OwnRole
  /** where it is held, for one that stands under no unit */
  where?: ReactNode
}) {
  const now = useDocumentNow()
  const when = useWhen()
  const begins = role.validFrom === null ? null : Date.parse(role.validFrom)
  return (
    <div
      data-testid="account-role"
      data-confined={role.resource !== null}
      {...stylex.props(styles.held)}
    >
      <span {...stylex.props(styles.name)}>{role.roleName}</span>
      {where !== undefined && <span {...stylex.props(styles.soft)}>{where}</span>}
      {role.target.kind === 'org-node' && (
        <span {...stylex.props(styles.soft)}>
          {role.target.coverage === 'subtree' ? m.role_withBelow() : m.role_unitOnly()}
        </span>
      )}
      <span {...stylex.props(styles.term)}>
        {begins !== null && begins > now
          ? m.grants_validFrom({ when: when.day(begins) })
          : role.validUntil === null
            ? m.account_always()
            : m.role_untilDayOf({ day: when.dayUntil(Date.parse(role.validUntil)) })}
      </span>
    </div>
  )
}
