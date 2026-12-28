'use client'
import * as stylex from '@stylexjs/stylex'
import { ChevronRightIcon, LogOutIcon } from 'lucide-react'
import { AsyncSection } from '@qualy/ui/admin'
import { AtWidth } from '@qualy/ui/at-width'
import { FolioPage, FolioSheet, HandCard, handGlyph, HandPage, HandRow } from '@qualy/ui/folio'
import { NamedIcon } from '@qualy/ui/named-icon'
import { Bone, Words } from '@qualy/ui/outline'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import {
  accountNavigation,
  accountNavigationFigure,
  filedEntries,
  navigationGroups,
  type ResolvedNavigationItem,
} from '@qualy/ui-contract'
import * as commonMessages from '@qualy/web-i18n/messages'
import {
  PageLink,
  ScreenFill,
  UiSlot,
  useApiQuery,
  useLoadFailure,
  usePageTitle,
  useUiCollection,
} from '@qualy/web-runtime'
import { useQuery } from '@qualy/web-runtime/query'
import { Link } from 'react-router'
import { authApi } from '../api.ts'
import { PersonFigure } from './PersonFigure.tsx'
import { ProfileSheet } from './ProfileSheet.tsx'
import { safetyOf } from './safety.ts'
import { safetySays } from './safety-words.ts'
import { SafetyRing } from './SafetyRing.tsx'
import { useSignOut } from './use-sign-out.tsx'
import * as m from '#messages'

// The first page of the reader's own account. Where the sections stand beside
// it, it is the first of them; in the hand it is the sections themselves,
// under who the reader is, every one of them a page away.

const styles = stylex.create({
  who: { display: 'flex', alignItems: 'center', gap: 14, paddingBlock: '6px 8px' },
  words: { minWidth: 0, flexGrow: 1 },
  name: { margin: 0, fontSize: 19, lineHeight: '28px', fontWeight: 600, letterSpacing: '-0.015em' },
  under: { display: 'block', fontSize: 13, lineHeight: '19px', color: tokens.mutedForeground },
  tile: {
    overflow: 'hidden',
    borderRadius: 14,
    borderWidth: 1,
    borderStyle: 'solid',
    borderColor: tokens.border,
    backgroundColor: tokens.surface,
  },
  safety: {
    display: 'flex',
    alignItems: 'center',
    gap: 16,
    padding: 16,
    color: 'inherit',
    textDecoration: 'none',
    backgroundColor: { default: 'transparent', ':active': tokens.hoverSurface },
    outline: 'none',
    boxShadow: { default: 'none', ':focus-visible': `inset 0 0 0 2px ${tokens.focusRing}` },
  },
  score: { display: 'block', fontSize: 16, lineHeight: '24px', fontWeight: 600 },
  onward: { width: 17, height: 17, flexShrink: 0, color: tokens.mutedForeground },
})

function Safety() {
  const query = useApiQuery(authApi)
  const own = useQuery(query.self.getSelf.queryOptions()).data
  const ways = useQuery(query.self.listSelfEntrances.queryOptions()).data
  if (own === undefined || ways === undefined) return null
  const safety = safetyOf(own, ways.entrances)
  return (
    <div {...stylex.props(styles.tile)}>
      <PageLink
        page="auth/account-security"
        unavailable={null}
        className={stylex.props(styles.safety).className}
      >
        <SafetyRing safety={safety} size={64} />
        <span {...stylex.props(styles.words)}>
          <span {...stylex.props(styles.score)}>{m.safety_title()}</span>
          <span {...stylex.props(styles.under)}>{safetySays(safety)}</span>
        </span>
        <ChevronRightIcon aria-hidden {...stylex.props(styles.onward)} />
      </PageLink>
    </div>
  )
}

function Sections({
  heading,
  items,
}: {
  heading?: string | undefined
  items: readonly ResolvedNavigationItem[]
}) {
  return (
    <HandCard leads name={heading} label={m.account_sections()}>
      {items.map(({ id, label, icon, target }) => (
        <HandRow
          key={id}
          lead={<NamedIcon name={icon} className={stylex.props(handGlyph).className} />}
          name={label}
          figure={<UiSlot token={accountNavigationFigure} context={{ navigationId: id }} />}
          link={(key) => (
            <Link
              to={target.kind === 'page' ? target.path : target.href}
              data-section={id}
              {...key}
            />
          )}
        />
      ))}
    </HandCard>
  )
}

function Home() {
  const query = useApiQuery(authApi)
  const failures = useLoadFailure()
  const entries = useUiCollection(accountNavigation)
  const groups = useUiCollection(navigationGroups)
  const { ask, confirmation } = useSignOut()
  const read = useQuery(query.self.getSelf.queryOptions())
  const own = read.data
  return (
    <HandPage data-testid="account-home">
      <AsyncSection
        pending={read.isPending}
        error={read.isError ? failures.of(read.error) : null}
        retrying={read.isFetching}
        loadingLabel={commonMessages.state_loading()}
        retryLabel={commonMessages.action_retry()}
        onRetry={() => void read.refetch()}
        skeleton={
          <div aria-hidden {...stylex.props(styles.who)}>
            <Bone w={56} h={56} round />
            <div {...stylex.props(styles.words)}>
              <Words w={92} h={15} xstyle={styles.name} />
              <Words w={132} h={10} xstyle={styles.under} />
            </div>
          </div>
        }
      >
        {own !== undefined && (
          <div {...stylex.props(styles.who)}>
            <PersonFigure name={own.displayName} size={56} />
            <div {...stylex.props(styles.words)}>
              <h1 {...stylex.props(styles.name)}>{own.displayName}</h1>
              {own.businessNo !== null && (
                <span {...stylex.props(styles.under)}>{own.businessNo}</span>
              )}
              {own.unit !== null && <span {...stylex.props(styles.under)}>{own.unit.name}</span>}
            </div>
          </div>
        )}
      </AsyncSection>
      <Safety />
      {filedEntries(entries, groups).map(({ id, label, items }) => (
        <Sections key={id} heading={label} items={items} />
      ))}
      <HandCard>
        <HandRow
          stays
          lead={<LogOutIcon aria-hidden {...stylex.props(handGlyph)} />}
          name={m.action_signOut()}
          onPick={ask}
        />
      </HandCard>
      {confirmation}
    </HandPage>
  )
}

export default function AccountHomePage() {
  usePageTitle(m.account_home())
  return (
    <>
      <ScreenFill />
      <AtWidth below={768}>
        <FolioPage title={m.account_home()} opened="">
          <FolioSheet alone>
            <Home />
          </FolioSheet>
        </FolioPage>
      </AtWidth>
      <AtWidth from={768}>
        <FolioPage title={m.account_profile()} opened="">
          <ProfileSheet />
        </FolioPage>
      </AtWidth>
    </>
  )
}
