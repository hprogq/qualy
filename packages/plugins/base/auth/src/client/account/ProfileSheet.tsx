import * as stylex from '@stylexjs/stylex'
import { authTerms } from '@qualy/auth-contract/terms'
import { useTerm } from '@qualy/plugin-settings/client/terms'
import { AsyncSection } from '@qualy/ui/admin'
import {
  FolioAside,
  FolioBody,
  FolioHead,
  FolioPart,
  FolioSheet,
  FolioSplit,
} from '@qualy/ui/folio'
import { linkStyles } from '@qualy/ui/link-styles'
import { waveAt, Words } from '@qualy/ui/outline'
import { Tag } from '@qualy/ui/screen'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { accountAside } from '@qualy/ui-contract'
import * as commonMessages from '@qualy/web-i18n/messages'
import { UiSlot, useApiQuery, useLoadFailure } from '@qualy/web-runtime'
import { useQuery } from '@qualy/web-runtime/query'
import { UnitSteps } from '@qualy/web-table/unit-steps'
import { authApi } from '../api.ts'
import type { Own } from './own.ts'
import { Preferences } from './Preferences.tsx'
import { emailGoodFor } from './safety-words.ts'
import { type OwnActs, useOwnActs } from './use-own-acts.tsx'
import * as m from '#messages'

// Who the reader is, as the product has them on file: what the institution
// keeps of them, the address that is theirs to keep, and how the pages look
// and speak to them. Beside it, what the plugins keep of theirs in short.

const styles = stylex.create({
  facts: { margin: 0 },
  fact: {
    display: 'grid',
    gridTemplateColumns: {
      default: '104px minmax(0, 1fr)',
      [breakpoints.phone]: '84px minmax(0, 1fr)',
    },
    // at the first line of what may be several: engines differ on whose line a list's is
    alignItems: 'start',
    columnGap: 16,
    minHeight: 44,
    paddingBlock: 10,
    boxSizing: 'border-box',
    borderBlockEndWidth: { default: 1, ':last-child': 0 },
    borderBlockEndStyle: 'solid',
    borderBlockEndColor: tokens.divider,
  },
  what: { color: tokens.mutedForeground },
  value: { minWidth: 0, margin: 0, overflowWrap: 'anywhere' },
  strong: { fontWeight: 600 },
  quiet: { color: tokens.mutedForeground },
  mailbox: {
    display: 'flex',
    minHeight: 40,
    flexWrap: 'wrap',
    alignItems: 'center',
    columnGap: 10,
    rowGap: 6,
  },
  acts: {
    display: 'inline-flex',
    gap: 14,
    flexBasis: { default: 'auto', [breakpoints.phone]: '100%' },
    marginInlineStart: { default: 'auto', [breakpoints.phone]: 0 },
    fontSize: 13,
  },
  says: { margin: 0, fontSize: 13, lineHeight: '20px', color: tokens.mutedForeground },
})

function Mailbox({ own, acts }: { own: Own; acts: OwnActs }) {
  const act = (name: string, onPress: () => void) => (
    <button
      type="button"
      disabled={acts.pending}
      onClick={onPress}
      {...stylex.props(linkStyles.link)}
    >
      {name}
    </button>
  )
  return (
    <>
      <div data-testid="account-mailbox" {...stylex.props(styles.mailbox)}>
        {own.email === null ? (
          <span {...stylex.props(styles.quiet)}>{m.account_emailNone()}</span>
        ) : (
          <>
            {own.email}
            <Tag outline={!own.emailVerified}>
              {own.emailVerified ? m.users_emailVerified() : m.users_emailUnverified()}
            </Tag>
          </>
        )}
        <span {...stylex.props(styles.acts)}>
          {own.email !== null &&
            !own.emailVerified &&
            act(m.account_sendVerification(), acts.verify)}
          {act(own.email === null ? m.account_emailBind() : m.account_emailChange(), acts.email)}
        </span>
      </div>
      {!own.emailVerified && <p {...stylex.props(styles.says)}>{emailGoodFor(own)}</p>}
    </>
  )
}

function Facts({ own }: { own: Own }) {
  const number = useTerm(authTerms.businessNumber)
  const fact = (name: string, value: React.ReactNode) => (
    <div key={name} {...stylex.props(styles.fact)}>
      <dt {...stylex.props(styles.what)}>{name}</dt>
      <dd {...stylex.props(styles.value)}>{value}</dd>
    </div>
  )
  return (
    <dl data-testid="account-facts" {...stylex.props(styles.facts)}>
      {fact(m.account_name(), <span {...stylex.props(styles.strong)}>{own.displayName}</span>)}
      {fact(
        number,
        own.businessNo ?? (
          <span {...stylex.props(styles.quiet)}>{m.people_noNumber({ number })}</span>
        ),
      )}
      {fact(m.field_userType(), own.userType.name)}
      {own.unitLineage.length > 0 &&
        fact(
          m.person_placement(),
          <UnitSteps
            steps={own.unitLineage.map(({ id, name, typeName }, at, all) => ({
              id,
              name,
              kind: typeName,
              own: at === all.length - 1,
            }))}
          />,
        )}
    </dl>
  )
}

/** the same by name, before anybody knows who it is */
function FactsWait() {
  const number = useTerm(authTerms.businessNumber)
  return (
    <dl {...stylex.props(styles.facts)}>
      {[m.account_name(), number, m.field_userType(), m.person_placement()].map((name, at) => (
        <div key={name} {...stylex.props(styles.fact, waveAt(at))}>
          <dt {...stylex.props(styles.what)}>{name}</dt>
          <dd {...stylex.props(styles.value)}>
            <Words w={[76, 104, 64, 176][at]!} />
          </dd>
        </div>
      ))}
    </dl>
  )
}

/** the sheet about who the reader is; the page's own name is what a phone heads it with */
export function ProfileSheet() {
  const query = useApiQuery(authApi)
  const failures = useLoadFailure()
  const read = useQuery(query.self.getSelf.queryOptions())
  const own = read.data
  const acts = useOwnActs(own)
  return (
    <FolioSheet>
      <FolioHead ruled page={m.account_profile()} title={m.account_profile()} />
      <FolioSplit>
        <FolioBody data-testid="account-profile">
          <AsyncSection
            pending={read.isPending}
            error={read.isError ? failures.of(read.error) : null}
            retrying={read.isFetching}
            headingLevel={3}
            loadingLabel={commonMessages.state_loading()}
            retryLabel={commonMessages.action_retry()}
            onRetry={() => void read.refetch()}
            skeleton={
              <>
                <FolioPart name={m.account_basics()} note={m.account_basicsNote()}>
                  <FactsWait />
                </FolioPart>
                <FolioPart ruled name={m.users_email()}>
                  <div aria-hidden {...stylex.props(styles.mailbox)}>
                    <Words w={168} />
                  </div>
                </FolioPart>
                <FolioPart ruled last name={m.account_preferences()}>
                  <Words w={96} />
                </FolioPart>
              </>
            }
          >
            {own !== undefined && (
              <>
                <FolioPart name={m.account_basics()} note={m.account_basicsNote()}>
                  <Facts own={own} />
                </FolioPart>
                <FolioPart ruled name={m.users_email()}>
                  <Mailbox own={own} acts={acts} />
                </FolioPart>
                <FolioPart ruled last name={m.account_preferences()}>
                  <Preferences own={own} />
                </FolioPart>
              </>
            )}
          </AsyncSection>
        </FolioBody>
        <FolioAside label={m.account_aside()}>
          <UiSlot token={accountAside} />
        </FolioAside>
      </FolioSplit>
      {acts.dialogs}
    </FolioSheet>
  )
}
