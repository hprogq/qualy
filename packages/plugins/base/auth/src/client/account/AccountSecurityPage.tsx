'use client'
import * as stylex from '@stylexjs/stylex'
import { KeyRoundIcon, MailIcon, XIcon } from 'lucide-react'
import { useSearchParams } from 'react-router'
import { AsyncSection } from '@qualy/ui/admin'
import { Button } from '@qualy/ui/button'
import {
  AsidePart,
  AsideWaits,
  FolioAside,
  FolioBody,
  FolioHead,
  FolioNote,
  FolioPage,
  FolioPart,
  FolioSheet,
  FolioSplit,
} from '@qualy/ui/folio'
import { linkStyles } from '@qualy/ui/link-styles'
import { Tag } from '@qualy/ui/screen'
import { formatPlatformFailure } from '@qualy/web-i18n'
import * as commonMessages from '@qualy/web-i18n/messages'
import {
  PageLink,
  ScreenFill,
  useApi,
  useApiQuery,
  useLoadFailure,
  usePageTitle,
  useRunApi,
} from '@qualy/web-runtime'
import { useQuery } from '@qualy/web-runtime/query'
import { authApi } from '../api.ts'
import { LatestAttempts } from '../records/LatestAttempts.tsx'
import { SessionsWaiting } from '../records/SessionLine.tsx'
import { AccountLine, AccountLinesWait } from './AccountLine.tsx'
import { mayTakePassword, type Own } from './own.ts'
import { OwnSessions } from './OwnSessions.tsx'
import { OwnWays } from './OwnWays.tsx'
import { LATEST, signInsRead } from './reads.ts'
import { safetyOf } from './safety.ts'
import { SafetyBand, SafetyWaits } from './SafetyBand.tsx'
import { type OwnActs, useOwnActs } from './use-own-acts.tsx'
import * as m from '#messages'

// How the reader comes in and how well that is kept: a score and what would
// raise it, their password and address, the ways that are open to them, and
// where they are signed in now. Binding an account elsewhere leaves for the
// other side and comes back here, with the reason in the address when it did
// not work.

/** what came back from binding an account elsewhere, until it has been read and put away */
function BindingRefused() {
  const api = useApi(authApi)
  const run = useRunApi()
  const [search, setSearch] = useSearchParams()
  const code = search.get('error')
  // only something shaped like a code is read from the address
  const failed = code !== null && /^[A-Z][A-Z0-9_]{2,63}$/.test(code) ? code : undefined
  const own =
    failed === 'AUTH_BINDING_SUBJECT_TAKEN'
      ? m.error_bindingSubjectTaken()
      : failed === 'AUTH_BINDING_ALREADY_BOUND'
        ? m.error_bindingAlreadyBound()
        : failed === 'AUTH_FLOW_REJECTED'
          ? m.error_flowRejected()
          : failed === 'AUTH_METHOD_UNAVAILABLE'
            ? m.error_methodUnavailable()
            : failed === 'AUTH_REAUTHENTICATION_REQUIRED'
              ? m.error_reauthenticationRequired()
              : undefined
  // what a driver refuses comes back here too, in the words it has for it
  const words = useQuery({
    queryKey: ['auth', 'binding-redirect-failure', failed],
    queryFn: () => run(api.auth.listLoginMethods({})),
    enabled: failed !== undefined && own === undefined,
  })
  if (failed === undefined) return null
  return (
    <FolioNote
      due
      data-testid="account-failure"
      act={
        <Button
          size="icon-xs"
          variant="ghost"
          aria-label={commonMessages.action_close()}
          onClick={() =>
            setSearch(
              (current) => {
                const next = new URLSearchParams(current)
                next.delete('error')
                return next
              },
              { replace: true },
            )
          }
        >
          <XIcon aria-hidden />
        </Button>
      }
    >
      {own ??
        words.data?.failureMessages?.[failed] ??
        (words.isPending
          ? commonMessages.state_loading()
          : formatPlatformFailure({ _tag: failed }))}
    </FolioNote>
  )
}

function Kept({ own, acts }: { own: Own; acts: OwnActs }) {
  const key = (name: string, onPress: () => void) => (
    <Button variant="outline" size="sm" disabled={acts.pending} onClick={onPress}>
      {name}
    </Button>
  )
  return (
    <FolioPart name={m.account_kept()} data-testid="account-kept">
      {own.passwordStatus !== 'unavailable' && (
        <AccountLine
          data-kept="password"
          glyph={<KeyRoundIcon size={18} strokeWidth={1.8} />}
          name={m.account_password()}
          under={
            own.passwordStatus === 'set'
              ? m.account_passwordIsSet()
              : mayTakePassword(own)
                ? m.account_passwordIsUnset()
                : m.account_passwordNeedsEmail()
          }
          {...(mayTakePassword(own)
            ? {
                acts: key(
                  own.passwordStatus === 'set'
                    ? m.account_passwordChange()
                    : m.account_passwordSet(),
                  acts.password,
                ),
              }
            : {})}
        />
      )}
      <AccountLine
        data-kept="email"
        glyph={<MailIcon size={18} strokeWidth={1.8} />}
        name={m.users_email()}
        {...(own.email === null
          ? {}
          : {
              mark: (
                <Tag outline={!own.emailVerified}>
                  {own.emailVerified ? m.users_emailVerified() : m.users_emailUnverified()}
                </Tag>
              ),
            })}
        under={own.email ?? m.account_emailNone()}
        acts={key(own.email === null ? m.account_emailBind() : m.account_emailChange(), acts.email)}
      />
    </FolioPart>
  )
}

function Lately() {
  const query = useApiQuery(authApi)
  const latest = useQuery(query.self.listSelfSignIns.queryOptions(signInsRead(1, LATEST)))
  if (latest.isError && latest.data === undefined) return null
  return (
    <AsidePart
      first
      name={m.account_lately()}
      tools={
        <PageLink
          page="auth/account-activity"
          unavailable={null}
          className={stylex.props(linkStyles.link).className}
        >
          {m.panel_all()}
        </PageLink>
      }
    >
      {latest.data === undefined ? (
        <AsideWaits rows={LATEST} />
      ) : (
        <LatestAttempts items={latest.data.items} />
      )}
    </AsidePart>
  )
}

export default function AccountSecurityPage() {
  usePageTitle(m.account_security())
  const query = useApiQuery(authApi)
  const failures = useLoadFailure()
  const self = useQuery(query.self.getSelf.queryOptions())
  const found = useQuery(query.self.listSelfEntrances.queryOptions())
  const [own, ways] = [self.data, found.data?.entrances]
  const acts = useOwnActs(own)
  const failed = self.isError ? self.error : found.isError ? found.error : null
  return (
    <>
      <ScreenFill from="tablet" />
      <FolioPage title={m.account_security()} opened="">
        <FolioSheet>
          <FolioHead ruled page={m.account_security()} title={m.account_security()} />
          <FolioSplit>
            <FolioBody data-testid="account-security">
              <BindingRefused />
              <AsyncSection
                pending={own === undefined || ways === undefined}
                error={failed === null ? null : failures.of(failed)}
                retrying={self.isFetching || found.isFetching}
                headingLevel={3}
                loadingLabel={commonMessages.state_loading()}
                retryLabel={commonMessages.action_retry()}
                onRetry={() => {
                  void self.refetch()
                  void found.refetch()
                }}
                skeleton={
                  <>
                    <SafetyWaits />
                    <FolioPart name={m.account_kept()}>
                      <AccountLinesWait names={[m.account_password(), m.users_email()]} />
                    </FolioPart>
                    <FolioPart ruled name={m.account_logins()}>
                      <AccountLinesWait names={[null]} />
                    </FolioPart>
                    <FolioPart ruled last name={m.account_devices()}>
                      <SessionsWaiting />
                    </FolioPart>
                  </>
                }
              >
                {own !== undefined && ways !== undefined && (
                  <>
                    <SafetyBand safety={safetyOf(own, ways)} own={own} acts={acts} />
                    <Kept own={own} acts={acts} />
                    <OwnWays own={own} ways={ways} acts={acts} />
                    <OwnSessions />
                  </>
                )}
              </AsyncSection>
            </FolioBody>
            <FolioAside label={m.account_lately()}>
              <Lately />
            </FolioAside>
          </FolioSplit>
          {acts.dialogs}
        </FolioSheet>
      </FolioPage>
    </>
  )
}
