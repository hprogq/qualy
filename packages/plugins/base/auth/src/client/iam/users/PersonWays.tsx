import { useState } from 'react'
import * as stylex from '@stylexjs/stylex'
import { authTerms } from '@qualy/auth-contract/terms'
import { useTerm } from '@qualy/plugin-settings/client/terms'
import { ConfirmDialog } from '@qualy/ui/admin'
import { linkStyles } from '@qualy/ui/link-styles'
import { Bone, waveAt, Words } from '@qualy/ui/outline'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { toast } from '@qualy/ui/toast'
import { assertNever } from '@qualy/web-i18n'
import * as commonMessages from '@qualy/web-i18n/messages'
import { useApi, useApiMutation } from '@qualy/web-runtime'
import { useWhen } from '@qualy/web-runtime/when'
import { authApi } from '../../api.ts'
import { LoginMethodGlyph } from '../../sign-in/glyph.tsx'
import type { PersonField } from './field-refusals.ts'
import type { PersonDetail } from './frame.ts'
import { PasswordDialog } from './PasswordDialog.tsx'
import { type Entrance, letsIn } from './ways.ts'
import * as m from '#messages'

// How one person comes in: every way there is, what it finds them by, and
// what is still wanting where it does not. How a way finds people and what may
// be written for them is its own to say; none is known here by name.

const styles = stylex.create({
  way: {
    display: 'grid',
    gridTemplateColumns: {
      default: '22px minmax(0, 1fr) auto',
      [breakpoints.phone]: '22px minmax(0, 1fr)',
    },
    alignItems: 'center',
    columnGap: 12,
    minHeight: 54,
    paddingBlock: 8,
    borderBlockEndWidth: { default: 1, ':last-child': 0 },
    borderBlockEndStyle: 'solid',
    borderBlockEndColor: tokens.divider,
  },
  seat: { display: 'grid', placeItems: 'center' },
  off: { color: tokens.mutedForeground },
  offGlyph: { opacity: 0.55 },
  words: { minWidth: 0 },
  name: { fontSize: 14, lineHeight: '20px' },
  strong: { fontWeight: 600 },
  under: {
    display: 'block',
    fontSize: 13,
    lineHeight: '19px',
    color: tokens.mutedForeground,
    overflowWrap: 'anywhere',
  },
  end: {
    display: 'flex',
    gridColumnStart: { default: 'auto', [breakpoints.phone]: 2 },
    flexDirection: { default: 'column', [breakpoints.phone]: 'row' },
    alignItems: { default: 'flex-end', [breakpoints.phone]: 'baseline' },
    columnGap: 14,
    fontSize: 13,
    lineHeight: '19px',
  },
  acts: { display: 'inline-flex', gap: 14 },
  none: { margin: 0, fontSize: 14, color: tokens.mutedForeground },
})

export function PersonWays({
  detail,
  entrances,
  manageable,
  onFill,
  onChanged,
}: {
  detail: PersonDetail
  entrances: readonly Entrance[]
  manageable: boolean
  /** a field a way finds them by is wanting, and is filled in where they are edited */
  onFill: (field: PersonField) => void
  onChanged: () => Promise<unknown>
}) {
  const api = useApi(authApi)
  const when = useWhen()
  const number = useTerm(authTerms.businessNumber)
  const { user } = detail
  const [setting, setSetting] = useState<Entrance | null>(null)
  const [dropping, setDropping] = useState<Entrance | null>(null)
  const drop = useApiMutation({
    mutationFn: (entrance: Entrance) =>
      api.identity.deleteUserAuthBinding({
        params: { userId: user.id, providerId: entrance.providerId },
      }),
    onSettled: onChanged,
    onError: (error) => {
      switch (error._tag) {
        case 'AUTH_BINDING_NOT_FOUND':
          return void toast.error(m.error_bindingNotFound())
        case 'AUTH_DEMO_ACCOUNT_LOCKED':
          return void toast.error(m.error_demoAccountLocked())
        case 'SYSTEM_ACCOUNT_PROTECTED':
          return void toast.error(m.error_systemAccountProtected())
        default:
          assertNever(error)
      }
    },
  })
  // the ones out of service are somebody's only where they are bound to them
  const shown = entrances.filter(({ status, bound }) => status === 'active' || bound !== null)
  const missing = (field: PersonField) =>
    field === 'email' ? m.ways_wantsEmail() : m.ways_wantsNumber({ number })
  const says = (entrance: Entrance): string => {
    const { resolution, binding, bound } = entrance
    if (entrance.status === 'disabled') return m.ways_disabled()
    if (!entrance.admits) return m.ways_otherType({ type: user.userType.name })
    if (resolution?.mode === 'user-field') {
      const value = user[resolution.field]
      if (value === null) return missing(resolution.field)
      if (binding?.mode === 'managed')
        return bound?.hasCredential !== true
          ? m.ways_withoutPassword({ account: value })
          : bound.temporary
            ? m.ways_withTemporary({ account: value })
            : m.ways_withPassword({ account: value })
      return resolution.field === 'email'
        ? m.ways_byEmail({ value })
        : m.ways_byNumber({ number, value })
    }
    if (bound === null) return m.ways_unbound()
    const account = bound.displayLabel ?? bound.subject
    return account === null ? m.ways_bound() : m.ways_boundTo({ account })
  }
  const acts = (entrance: Entrance) => {
    if (!manageable) return null
    const { resolution, binding, bound } = entrance
    const wants =
      resolution?.mode === 'user-field' && entrance.admits && user[resolution.field] === null
        ? resolution.field
        : null
    const key = (name: string, onPress: () => void) => (
      <button key={name} type="button" onClick={onPress} {...stylex.props(linkStyles.link)}>
        {name}
      </button>
    )
    return [
      wants !== null &&
        key(wants === 'email' ? m.ways_fillEmail() : m.ways_fillNumber({ number }), () =>
          onFill(wants),
        ),
      binding?.mode === 'managed' &&
        entrance.admits &&
        wants === null &&
        key(bound?.hasCredential === true ? m.password_again() : m.password_set(), () =>
          setSetting(entrance),
        ),
      bound !== null &&
        key(binding?.mode === 'managed' ? m.ways_dropPassword() : m.ways_unbind(), () =>
          setDropping(entrance),
        ),
    ].filter((one) => one !== false)
  }
  if (shown.length === 0) return <p {...stylex.props(styles.none)}>{m.loginMethods_empty()}</p>
  return (
    <div data-testid="person-ways">
      {shown.map((entrance) => {
        const open = letsIn(entrance, user)
        const able = acts(entrance)
        return (
          <div
            key={entrance.providerId}
            data-way={entrance.type}
            data-open={open}
            {...stylex.props(styles.way, !open && styles.off)}
          >
            <span {...stylex.props(styles.seat, !open && styles.offGlyph)}>
              <LoginMethodGlyph
                code={entrance.code}
                name={entrance.name}
                icon={entrance.icon}
                size={18}
              />
            </span>
            <span {...stylex.props(styles.words)}>
              <span {...stylex.props(styles.name, open && styles.strong)}>{entrance.name}</span>
              <span {...stylex.props(styles.under)}>{says(entrance)}</span>
            </span>
            <span {...stylex.props(styles.end)}>
              {entrance.lastSignInAt !== null && (
                <span {...stylex.props(styles.off)}>
                  {when.lately(Date.parse(entrance.lastSignInAt))}
                </span>
              )}
              {able !== null && able.length > 0 && (
                <span {...stylex.props(styles.acts)}>{able}</span>
              )}
            </span>
          </div>
        )
      })}
      {setting !== null && (
        <PasswordDialog
          key={setting.providerId}
          userId={user.id}
          name={user.displayName}
          account={
            setting.resolution?.mode === 'user-field' ? (user[setting.resolution.field] ?? '') : ''
          }
          entrance={setting}
          onSaved={onChanged}
          onClose={() => setSetting(null)}
        />
      )}
      <ConfirmDialog
        open={dropping !== null}
        tone="destructive"
        title={
          dropping?.binding?.mode === 'managed'
            ? m.ways_dropPasswordTitle({ name: user.displayName })
            : m.ways_unbindTitle({ name: dropping?.name ?? '' })
        }
        description={
          dropping?.binding?.mode === 'managed' ? m.ways_dropPasswordSays() : m.ways_unbindSays()
        }
        confirmLabel={
          dropping?.binding?.mode === 'managed' ? m.ways_dropPassword() : m.ways_unbind()
        }
        cancelLabel={commonMessages.action_cancel()}
        pending={drop.isPending}
        onCancel={() => setDropping(null)}
        onConfirm={() => {
          const entrance = dropping
          setDropping(null)
          if (entrance !== null) drop.mutate(entrance)
        }}
      />
    </div>
  )
}

/** the same while the ways are being read; an organization has a few of them */
export function WaysWaiting({ rows = 3 }: { rows?: number }) {
  return (
    <div aria-hidden>
      {Array.from({ length: rows }, (_, row) => (
        <div key={row} {...stylex.props(styles.way, waveAt(row))}>
          <span {...stylex.props(styles.seat)}>
            <Bone w={18} h={18} />
          </span>
          <span {...stylex.props(styles.words)}>
            <span {...stylex.props(styles.name)}>
              <Words w={[84, 56, 70][row % 3]!} />
            </span>
            <span {...stylex.props(styles.under)}>
              <Words w={[148, 112, 132][row % 3]!} h={9} />
            </span>
          </span>
        </div>
      ))}
    </div>
  )
}
