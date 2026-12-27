import { useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { authTerms } from '@qualy/auth-contract/terms'
import { useTerm } from '@qualy/plugin-settings/client/terms'
import { ConfirmDialog } from '@qualy/ui/admin'
import { Button } from '@qualy/ui/button'
import { FolioPart } from '@qualy/ui/folio'
import { toast } from '@qualy/ui/toast'
import { useLingering } from '@qualy/ui/use-lingering'
import { assertNever } from '@qualy/web-i18n'
import * as commonMessages from '@qualy/web-i18n/messages'
import { useApi, useApiMutation, useApiQuery, useSessionTransition } from '@qualy/web-runtime'
import { useWhen } from '@qualy/web-runtime/when'
import { authApi } from '../api.ts'
import { LoginMethodGlyph } from '../sign-in/glyph.tsx'
import { AccountLine } from './AccountLine.tsx'
import type { Own, OwnWay } from './own.ts'
import type { OwnActs } from './use-own-acts.tsx'
import * as m from '#messages'

// How the reader can come in: every way that is open to them, what it knows
// them by, and the accounts they bound themselves - theirs to bind where a way
// takes one, and to let go of as long as another way is left.

export function OwnWays({ own, ways, acts }: { own: Own; ways: readonly OwnWay[]; acts: OwnActs }) {
  const api = useApi(authApi)
  const query = useApiQuery(authApi)
  const queries = useQueryClient()
  const endSession = useSessionTransition()
  const when = useWhen()
  const number = useTerm(authTerms.businessNumber)
  const [releasing, setReleasing] = useState<OwnWay | null>(null)
  const asked = useLingering(releasing)
  const release = useApiMutation({
    mutationFn: (way: OwnWay) =>
      api.self.deleteSelfAuthBinding({ params: { providerId: way.providerId } }),
    onSuccess: async (answer) => {
      // the session this page runs in came in that way, and is over
      if (answer.signedOut) await endSession({ destination: { kind: 'page', page: 'auth/login' } })
      else await queries.invalidateQueries({ queryKey: query.self.key() })
    },
    onError: (error) => {
      switch (error._tag) {
        case 'AUTH_BINDING_NOT_FOUND':
          return void toast.error(m.error_bindingNotFound())
        case 'AUTH_BINDING_UNSUPPORTED':
          return void toast.error(m.error_bindingUnsupported())
        case 'AUTH_DEMO_ACCOUNT_LOCKED':
          return void toast.error(m.error_demoAccountLocked())
        case 'AUTH_LAST_WAY_IN':
          return void toast.error(m.error_lastWayIn())
        case 'USER_NOT_FOUND':
          return void toast.error(m.error_userNotFound())
        default:
          assertNever(error)
      }
    },
  })
  const says = ({ resolution, binding, bound }: OwnWay): string => {
    if (resolution?.mode === 'user-field') {
      const value = own[resolution.field]
      if (value === null)
        return resolution.field === 'email'
          ? m.ways_wantsEmail()
          : m.account_wantsNumber({ number })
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
    if (bound === null) return m.account_bindSays()
    const account = bound.displayLabel ?? bound.subject
    return account === null ? m.ways_bound() : m.ways_boundTo({ account })
  }
  return (
    <FolioPart ruled name={m.account_logins()} data-testid="account-ways">
      {ways.length === 0 && m.account_loginsEmpty()}
      {ways.map((way) => (
        <AccountLine
          key={way.providerId}
          data-way={way.type}
          data-bound={String(way.bound !== null)}
          glyph={<LoginMethodGlyph code={way.code} name={way.name} icon={way.icon} size={18} />}
          name={way.name}
          under={says(way)}
          acts={
            <>
              {way.lastSignInAt !== null && (
                <span>{m.account_usedAt({ when: when.lately(Date.parse(way.lastSignInAt)) })}</span>
              )}
              {way.bindHref !== null && (
                <Button
                  variant="outline"
                  size="sm"
                  disabled={acts.pending}
                  onClick={() => acts.bind(way)}
                >
                  {m.account_bind()}
                </Button>
              )}
              {way.unbindable && (
                <Button
                  variant="outline"
                  size="sm"
                  disabled={release.isPending}
                  onClick={() => setReleasing(way)}
                >
                  {m.account_unbind()}
                </Button>
              )}
            </>
          }
        />
      ))}
      <ConfirmDialog
        open={releasing !== null}
        tone="destructive"
        title={m.account_unbindTitle({ name: asked?.name ?? '' })}
        description={m.account_unbindBody({ current: asked?.thisSession === true ? 'yes' : 'no' })}
        confirmLabel={m.account_unbind()}
        cancelLabel={commonMessages.action_cancel()}
        pending={release.isPending}
        onCancel={() => setReleasing(null)}
        onConfirm={() => {
          const way = releasing
          setReleasing(null)
          if (way !== null) release.mutate(way)
        }}
      />
    </FolioPart>
  )
}
