import { useState } from 'react'
import * as stylex from '@stylexjs/stylex'
import { authTerms } from '@qualy/auth-contract/terms'
import { useTerm } from '@qualy/plugin-settings/client/terms'
import { Button } from '@qualy/ui/button'
import { FolioPart, ToldNote } from '@qualy/ui/folio'
import { linkStyles } from '@qualy/ui/link-styles'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { toast } from '@qualy/ui/toast'
import { type PersonContext, personPlaces, type PersonPlacesContext } from '@qualy/ui-contract'
import { assertNever, localeNames } from '@qualy/web-i18n'
import { PageLink, UiSlot, useApi, useApiMutation, usePageHref } from '@qualy/web-runtime'
import { UnitSteps } from '@qualy/web-table/unit-steps'
import { authApi } from '../../api.ts'
import type { PersonState } from '../state-words.ts'
import { EditPerson } from './EditPerson.tsx'
import type { PersonField } from './field-refusals.ts'
import type { PeopleFrame, PersonDetail } from './frame.ts'
import type { PeopleAct } from './PeopleDialogs.tsx'
import { PersonWays } from './PersonWays.tsx'
import type { Entrance } from './ways.ts'
import * as m from '#messages'

// Who somebody is: what they are known by, where they stand and what they hold
// there, and how they come in.

const styles = stylex.create({
  notes: { display: 'flex', flexDirection: 'column', gap: 10, marginBlockStart: 14 },
  field: {
    display: 'grid',
    gridTemplateColumns: {
      default: '92px minmax(0, 1fr) auto',
      [breakpoints.phone]: '78px minmax(0, 1fr)',
    },
    alignItems: 'baseline',
    columnGap: 14,
    minHeight: 34,
    paddingBlock: 6,
    fontSize: 14,
    lineHeight: '22px',
  },
  label: { color: tokens.mutedForeground },
  value: { minWidth: 0, margin: 0, overflowWrap: 'anywhere' },
  aside: { marginInlineStart: 8, color: tokens.mutedForeground },
  quiet: { color: tokens.mutedForeground },
  act: { gridColumnStart: { default: 'auto', [breakpoints.phone]: 2 }, margin: 0, fontSize: 13 },
  fields: { margin: 0 },
  tools: { display: 'inline-flex', gap: 8 },
})

export function PersonGlance({
  detail,
  state,
  ways,
  frame,
  context,
  onAct,
  onChanged,
}: {
  detail: PersonDetail
  state: PersonState | undefined
  ways: { readonly entrances: readonly Entrance[]; readonly manageable: boolean } | undefined
  frame: PeopleFrame
  context: PersonContext
  onAct: (kind: PeopleAct['kind']) => void
  onChanged: () => Promise<unknown>
}) {
  const api = useApi(authApi)
  const number = useTerm(authTerms.businessNumber)
  const methods = usePageHref('auth/login-methods')
  const [editing, setEditing] = useState<'name' | PersonField | null>(null)
  const { user, accountManageable } = detail
  // the platform's own account is provisioned, and nobody's to change
  const system = detail.placement.mode === 'tenant-root'
  const mayEdit = user.manageable && !system
  const mayAccount = accountManageable && !system
  const verify = useApiMutation({
    mutationFn: () => api.identity.createUserEmailVerification({ params: { userId: user.id } }),
    onSuccess: ({ sent }) => {
      toast.success(sent ? m.glance_verifySent({ email: user.email ?? '' }) : m.glance_verified())
      if (!sent) void onChanged()
    },
    onError: (error) => {
      switch (error._tag) {
        case 'AUTH_EMAIL_MISSING':
          return void toast.error(m.error_emailMissing())
        case 'AUTH_MAIL_NOT_SENT':
          return void toast.error(m.error_mailNotSent())
        default:
          assertNever(error)
      }
    },
  })
  const unset = <span {...stylex.props(styles.quiet)}>{m.glance_unset()}</span>
  const units = detail.orgPath.map(({ id, name, orgTypeName }) => ({
    id,
    name,
    kind: orgTypeName,
  }))
  return (
    <>
      {(system || state === 'shut' || user.status === 'disabled') && (
        <div {...stylex.props(styles.notes)}>
          {system && <ToldNote>{m.glance_system()}</ToldNote>}
          {user.status === 'disabled' ? (
            <ToldNote
              act={
                mayAccount && (
                  <button
                    type="button"
                    onClick={() => onAct('on')}
                    {...stylex.props(linkStyles.link)}
                  >
                    {m.people_enable()}
                  </button>
                )
              }
            >
              {m.glance_disabled()}
            </ToldNote>
          ) : (
            state === 'shut' && (
              <ToldNote
                due
                data-testid="person-shut"
                act={
                  methods !== undefined && (
                    <PageLink
                      page="auth/login-methods"
                      className={stylex.props(linkStyles.link).className}
                    >
                      {m.glance_methods()}
                    </PageLink>
                  )
                }
              >
                {ways?.entrances.some(({ status, admits }) => status === 'active' && admits) ===
                false
                  ? m.glance_noWay({ type: user.userType.name })
                  : m.glance_shut()}
              </ToldNote>
            )
          )}
        </div>
      )}
      <FolioPart
        name={m.glance_basics()}
        tools={
          mayEdit && (
            <Button variant="outline" size="sm" onClick={() => setEditing('name')}>
              {m.glance_edit()}
            </Button>
          )
        }
      >
        <dl {...stylex.props(styles.fields)}>
          <div {...stylex.props(styles.field)}>
            <dt {...stylex.props(styles.label)}>{m.field_personName()}</dt>
            <dd {...stylex.props(styles.value)}>{user.displayName}</dd>
          </div>
          <div {...stylex.props(styles.field)}>
            <dt {...stylex.props(styles.label)}>{number}</dt>
            <dd {...stylex.props(styles.value)}>{user.businessNo ?? unset}</dd>
          </div>
          <div {...stylex.props(styles.field)}>
            <dt {...stylex.props(styles.label)}>{m.users_email()}</dt>
            <dd {...stylex.props(styles.value)}>
              {user.email ?? unset}
              {user.email !== null && (
                <span {...stylex.props(styles.aside)}>
                  {user.emailVerifiedAt === null
                    ? m.users_emailUnverified()
                    : m.users_emailVerified()}
                </span>
              )}
            </dd>
            {user.email !== null && user.emailVerifiedAt === null && mayAccount && (
              <dd {...stylex.props(styles.act)}>
                <button
                  type="button"
                  disabled={verify.isPending}
                  onClick={() => verify.mutate()}
                  {...stylex.props(linkStyles.link)}
                >
                  {m.glance_verify()}
                </button>
              </dd>
            )}
          </div>
          <div {...stylex.props(styles.field)}>
            <dt {...stylex.props(styles.label)}>{m.field_userType()}</dt>
            <dd {...stylex.props(styles.value)}>{user.userType.name}</dd>
            {mayAccount && (
              <dd {...stylex.props(styles.act)}>
                <button
                  type="button"
                  onClick={() => onAct('type')}
                  {...stylex.props(linkStyles.link)}
                >
                  {m.glance_change()}
                </button>
              </dd>
            )}
          </div>
          {detail.preferredLocale !== null && (
            <div {...stylex.props(styles.field)}>
              <dt {...stylex.props(styles.label)}>{m.glance_language()}</dt>
              <dd {...stylex.props(styles.value)}>{localeNames[detail.preferredLocale]}</dd>
            </div>
          )}
        </dl>
      </FolioPart>
      <UiSlot
        token={personPlaces}
        context={
          {
            ...context,
            units,
            onMove: mayAccount ? () => onAct('move') : undefined,
          } satisfies PersonPlacesContext
        }
        fallback={
          <FolioPart
            ruled
            name={m.people_unit()}
            tools={
              mayAccount && (
                <Button variant="outline" size="sm" onClick={() => onAct('move')}>
                  {m.people_move()}
                </Button>
              )
            }
          >
            <UnitSteps
              steps={units.map((unit, at) => ({ ...unit, own: at === units.length - 1 }))}
            />
          </FolioPart>
        }
      />
      <FolioPart ruled last name={m.glance_ways()}>
        {ways !== undefined && (
          <PersonWays
            detail={detail}
            entrances={ways.entrances}
            manageable={ways.manageable && !system}
            onFill={setEditing}
            onChanged={onChanged}
          />
        )}
      </FolioPart>
      {editing !== null && (
        <EditPerson
          detail={detail}
          frame={frame}
          focus={editing}
          onSaved={onChanged}
          onClose={() => setEditing(null)}
        />
      )}
    </>
  )
}
