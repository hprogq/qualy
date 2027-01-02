'use client'

import * as stylex from '@stylexjs/stylex'
import { ArrowRightIcon, Building2Icon, WifiOffIcon } from 'lucide-react'
import { useEffect, useRef, useState, type MouseEvent } from 'react'
import { RECENT_TENANT_COOKIE, RECENT_TENANT_MAX_AGE } from '@qualy/auth-contract/recent-tenant'
import { Turning } from '@qualy/ui/sheaf'
import { sheaf } from '@qualy/ui/sheaf/widths.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import * as commonMessages from '@qualy/web-i18n/messages'
import { useFadedEnds } from '@qualy/ui/use-faded-ends'
import { useApiQuery } from '@qualy/web-runtime'
import { useQuery } from '@qualy/web-runtime/query'
import * as m from '#messages'
import { authApi } from './api.ts'
import { doorstep } from './password/form-styles.ts'
import { AuthShell } from './sign-in/AuthShell.tsx'
import { pageStyles } from './sign-in/page-styles.ts'
import { Block, NoMatch, SearchField } from './sign-in/parts.tsx'

// Which tenant is theirs, asked of whoever comes to the deployment's own
// address, in the frame the sign-in page stands in. Each tenant has an
// address of its own, and choosing one is going there: every one of them is a
// link, so it can be followed before the page's own code has arrived. This
// page signs nobody in and keeps nothing but the last choice, in this browser.

/** past this many, one is looked for by name */
const SEARCHABLE = 6

const styles = stylex.create({
  list: {
    display: 'flex',
    flexDirection: 'column',
    gap: { default: 11, [sheaf.hand]: 10 },
    margin: 0,
    marginTop: 'clamp(22px, calc(var(--sheaf-tall) * 0.041), 38px)',
    padding: 0,
    listStyleType: 'none',
  },
  // the rows are cut off by its edge, and the line around each is inside the row
  long: {
    gap: 8,
    marginTop: 12,
    maxHeight: 'clamp(228px, calc(var(--sheaf-tall) * 0.46), 404px)',
    overflowY: 'auto',
    overscrollBehavior: 'contain',
    scrollbarWidth: 'thin',
    borderRadius: 14,
  },
  row: {
    display: 'flex',
    minHeight: 68,
    boxSizing: 'border-box',
    alignItems: 'center',
    gap: 12,
    paddingBlock: 11,
    paddingInline: { default: 19, [sheaf.hand]: 18 },
    borderRadius: { default: 14, [sheaf.hand]: 15 },
    backgroundColor: { default: tokens.surface, ':hover': tokens.surfaceInset },
    boxShadow: {
      default: `inset 0 0 0 1px ${tokens.border}`,
      ':hover': `inset 0 0 0 1px color-mix(in srgb, ${tokens.foreground} 24%, transparent)`,
    },
    color: tokens.foreground,
    textDecoration: 'none',
    transitionProperty: 'background-color, box-shadow, opacity, transform',
    transitionDuration: '150ms',
    transform: { default: null, ':active': 'scale(0.99)' },
    outlineOffset: -2,
  },
  words: { display: 'flex', flex: 1, minWidth: 0, flexDirection: 'column', gap: 2 },
  name: {
    fontSize: { default: 16, [sheaf.hand]: 16.5 },
    lineHeight: '24px',
    fontWeight: 500,
    overflowWrap: 'anywhere',
  },
  address: {
    overflow: 'hidden',
    fontSize: 13,
    lineHeight: '19px',
    color: tokens.mutedForeground,
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
  },
  away: {
    display: 'inline-flex',
    width: 20,
    flexShrink: 0,
    justifyContent: 'center',
    opacity: { default: 0.45, [stylex.when.ancestor(':hover')]: 0.8 },
    transform: {
      default: null,
      [stylex.when.ancestor(':hover')]: 'translateX(3px)',
      '@media (prefers-reduced-motion: reduce)': 'none',
    },
    transitionProperty: 'opacity, transform',
    transitionDuration: '180ms',
  },
  turning: { opacity: 1, transform: 'none' },
})

export interface RenderedTenants {
  /** nothing where the server could not read them, and the page asks for itself */
  readonly tenants: readonly { readonly name: string; readonly address: string }[] | undefined
  /** the address chosen here before */
  readonly recent: string | null
}

/** without its scheme, as somebody would read it out */
const spoken = (address: string) => new URL(address).host

export default function TenantsPage({ rendered }: { rendered?: RenderedTenants } = {}) {
  const query = useApiQuery(authApi)
  const listed = useQuery({
    ...query.auth.listTenants.queryOptions(),
    ...(rendered?.tenants === undefined ? {} : { initialData: { tenants: rendered.tenants } }),
  })
  const tenants = listed.data?.tenants ?? []
  const [search, setSearch] = useState('')
  const [going, setGoing] = useState<string | null>(null)
  const recent = rendered?.recent ?? null

  // a page restored from the back-forward cache is not still leaving
  useEffect(() => {
    const restored = (event: PageTransitionEvent) => {
      if (event.persisted) setGoing(null)
    }
    window.addEventListener('pageshow', restored)
    return () => window.removeEventListener('pageshow', restored)
  }, [])

  const wanted = search.trim().toLowerCase()
  const shown = tenants
    .filter(
      ({ name, address }) =>
        wanted === '' ||
        name.toLowerCase().includes(wanted) ||
        spoken(address).toLowerCase().includes(wanted),
    )
    // the one chosen before stands first, and the rest as they came
    .toSorted((a, b) => Number(b.address === recent) - Number(a.address === recent))

  const go = (event: MouseEvent, address: string) => {
    if (going !== null) return event.preventDefault()
    document.cookie = `${RECENT_TENANT_COOKIE}=${encodeURIComponent(address)}; path=/; max-age=${RECENT_TENANT_MAX_AGE}; samesite=lax${window.location.protocol === 'https:' ? '; secure' : ''}`
    // in another tab or window, this page stays as it is
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
    setGoing(address)
  }

  const many = tenants.length > SEARCHABLE
  const list = useRef<HTMLUListElement>(null)
  // one that scrolls says by its ends that it goes on
  useFadedEnds(list, !many)
  return (
    <AuthShell waiting={going !== null}>
      <div {...stylex.props(pageStyles.panel)}>
        <h1 {...stylex.props(pageStyles.title, pageStyles.titleFirst)}>{m.tenants_title()}</h1>
        {listed.isSuccess && tenants.length === 0 ? (
          <Block
            testId="tenants-none"
            icon={<Building2Icon size={18} />}
            title={m.tenants_noneTitle()}
            body={m.tenants_noneBody()}
          />
        ) : listed.isError && listed.data === undefined ? (
          <Block
            testId="tenants-unread"
            icon={<WifiOffIcon size={18} color="currentColor" />}
            tone="danger"
            title={m.tenants_failed()}
            body={m.login_methodsFailedHint()}
            action={
              <button
                type="button"
                {...stylex.props(pageStyles.retry)}
                disabled={listed.isFetching}
                onClick={() => void listed.refetch()}
              >
                {commonMessages.action_retry()}
              </button>
            }
          />
        ) : (
          <>
            <p {...stylex.props(doorstep.hint)}>{m.tenants_hint()}</p>
            {many && <SearchField label={m.tenants_search()} value={search} onChange={setSearch} />}
            <ul ref={list} {...stylex.props(styles.list, many && styles.long)}>
              {shown.map(({ name, address }) => (
                <li key={address}>
                  <a
                    href={address}
                    data-testid="tenant"
                    aria-disabled={going !== null || undefined}
                    onClick={(event) => go(event, address)}
                    {...stylex.props(
                      stylex.defaultMarker(),
                      styles.row,
                      going !== null && going !== address && pageStyles.waits,
                    )}
                  >
                    <span {...stylex.props(styles.words)}>
                      <span {...stylex.props(styles.name)}>{name}</span>
                      <span {...stylex.props(styles.address)}>{spoken(address)}</span>
                    </span>
                    {address === recent && tenants.length > 1 && (
                      <span {...stylex.props(pageStyles.last)}>{m.tenants_last()}</span>
                    )}
                    <span
                      aria-hidden
                      {...stylex.props(styles.away, going === address && styles.turning)}
                    >
                      {going === address ? (
                        <Turning />
                      ) : (
                        <ArrowRightIcon size={18} strokeWidth={1.7} />
                      )}
                    </span>
                  </a>
                </li>
              ))}
            </ul>
            {shown.length === 0 && tenants.length > 0 && <NoMatch>{m.tenants_noMatches()}</NoMatch>}
          </>
        )}
      </div>
    </AuthShell>
  )
}
