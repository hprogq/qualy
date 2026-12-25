import * as stylex from '@stylexjs/stylex'
import { ChevronLeftIcon, ChevronRightIcon } from 'lucide-react'
import { useLoadFailure } from '@qualy/web-runtime'
import * as commonMessages from '@qualy/web-i18n/messages'
import { AsyncSection } from '@qualy/ui/admin'
import { Ring } from '@qualy/ui/ring'
import { Skeleton } from '@qualy/ui/skeleton'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import type { PublicationDetail } from '../api.ts'
import { CheckDetail } from './CheckDetail.tsx'
import type { ManageAt } from './place.ts'
import type { CheckKind } from './tabs.ts'
import type { Check, Checks } from './use-checks.ts'
import * as m from '#messages'

// What there is to look over, the list of it beside the one that is open. On
// a phone the list is the page and each opens in its place.

const styles = stylex.create({
  tab: { display: 'flex', minHeight: '100%', alignItems: 'stretch' },
  list: {
    boxSizing: 'border-box',
    display: 'flex',
    width: 316,
    flexShrink: 0,
    flexDirection: 'column',
    gap: 2,
    paddingBlock: '14px 24px',
    paddingInline: '26px 12px',
    borderInlineEndWidth: 1,
    borderInlineEndStyle: 'solid',
    borderInlineEndColor: tokens.divider,
    backgroundColor: tokens.surfaceInset,
  },
  detail: { minWidth: 0, flexGrow: 1, paddingBlock: '18px 40px', paddingInline: '28px 36px' },
  check: {
    boxSizing: 'border-box',
    display: 'flex',
    width: '100%',
    minHeight: 62,
    alignItems: 'center',
    gap: 12,
    paddingBlock: 8,
    paddingInline: '10px 14px',
    borderRadius: 11,
    textAlign: 'start',
    backgroundColor: { default: 'transparent', ':hover': tokens.hoverSurface },
    outline: 'none',
    boxShadow: { default: 'none', ':focus-visible': `0 0 0 2px ${tokens.focusRing}` },
    cursor: 'pointer',
  },
  on: {
    backgroundColor: { default: tokens.surface, ':hover': tokens.surface },
    boxShadow: {
      default: `0 0 0 1px ${tokens.border}, 0 1px 2px rgb(0 0 0 / 0.05)`,
      ':focus-visible': `0 0 0 2px ${tokens.focusRing}`,
    },
  },
  words: { minWidth: 0, flexGrow: 1 },
  name: { display: 'block', fontWeight: 500, overflowWrap: 'anywhere' },
  about: {
    display: 'block',
    fontSize: 12.5,
    lineHeight: '18px',
    color: tokens.mutedForeground,
    fontVariantNumeric: 'tabular-nums',
  },
  says: { flexShrink: 0, fontWeight: 600, fontVariantNumeric: 'tabular-nums' },
  // ---- on a phone ----
  page: { paddingBlock: '8px 24px', paddingInline: 16 },
  line: {
    minHeight: 70,
    gap: 13,
    paddingInline: 0,
    borderRadius: 0,
    borderBlockEndWidth: 1,
    borderBlockEndStyle: 'solid',
    borderBlockEndColor: tokens.divider,
  },
  chevron: { width: 17, height: 17, flexShrink: 0, color: tokens.mutedForeground },
  back: {
    display: 'flex',
    height: 44,
    alignItems: 'center',
    gap: 6,
    marginInlineStart: -4,
    padding: 0,
    font: 'inherit',
    color: tokens.surfaceMutedForeground,
    backgroundColor: 'transparent',
    borderRadius: 8,
    outline: 'none',
    boxShadow: { default: 'none', ':focus-visible': `0 0 0 2px ${tokens.focusRing}` },
    cursor: 'pointer',
  },
})

const PIECES = {
  ok: { pieces: ['settled'], faint: false },
  warn: { pieces: ['due', 'due'], faint: false },
  info: { pieces: ['past'], faint: false },
  wait: { pieces: ['ahead'], faint: false },
} as const satisfies Record<Check['state'], unknown>

const STATE: Readonly<Record<Check['state'], () => string>> = {
  ok: m.check_ok,
  warn: m.check_warn,
  info: m.check_info,
  wait: m.check_never,
}

export function ChecksTab({
  publication,
  checks,
  at,
  onRules,
  compact,
}: {
  publication: PublicationDetail
  checks: Checks
  at: ManageAt
  onRules: () => void
  compact: boolean
}) {
  const failures = useLoadFailure()
  const { read, checks: all } = checks
  // the first that is worth a look, or else what has changed since the last one
  const usual =
    all.find(({ state }) => state === 'warn')?.kind ??
    all.find(({ kind }) => kind === 'previous')?.kind ??
    'uncounted'
  const known = all.some(({ kind }) => kind === at.check) ? (at.check as CheckKind) : null
  const open = known ?? (compact ? null : usual)
  const lines = all.map((check) => {
    const { pieces, faint } = PIECES[check.state]
    return (
      <button
        key={check.kind}
        type="button"
        data-check={check.kind}
        data-state={check.state}
        {...(compact ? {} : { 'aria-pressed': check.kind === open })}
        onClick={() => at.go({ check: check.kind })}
        {...stylex.props(
          styles.check,
          compact && styles.line,
          !compact && check.kind === open && styles.on,
        )}
      >
        <Ring pieces={[...pieces]} faint={faint} size={20} label={STATE[check.state]()} />
        <span {...stylex.props(styles.words)}>
          <span {...stylex.props(styles.name)}>{check.name}</span>
          <span {...stylex.props(styles.about)}>{check.about}</span>
        </span>
        <span {...stylex.props(styles.says)}>{check.says}</span>
        {compact && <ChevronRightIcon aria-hidden {...stylex.props(styles.chevron)} />}
      </button>
    )
  })
  const detail = open !== null && (
    <CheckDetail
      key={`${publication.id} ${open}`}
      publication={publication}
      kind={open}
      checks={checks}
      onRules={onRules}
      compact={compact}
    />
  )
  return (
    <AsyncSection
      pending={read.isPending}
      error={read.isError && read.data === undefined ? failures.of(read.error) : null}
      retrying={read.isFetching}
      loadingLabel={commonMessages.state_loading()}
      retryLabel={commonMessages.action_retry()}
      onRetry={() => void read.refetch()}
      skeleton={
        <div {...stylex.props(styles.page)}>
          <Skeleton height={360} radius={10} />
        </div>
      }
    >
      {compact ? (
        <div role="tabpanel" aria-label={m.tab_checks()} {...stylex.props(styles.page)}>
          {open === null ? (
            lines
          ) : (
            <>
              <button
                type="button"
                onClick={() => at.go({ check: '' })}
                {...stylex.props(styles.back)}
              >
                <ChevronLeftIcon aria-hidden {...stylex.props(styles.chevron)} />
                {m.check_all()}
              </button>
              {detail}
            </>
          )}
        </div>
      ) : (
        <div role="tabpanel" aria-label={m.tab_checks()} {...stylex.props(styles.tab)}>
          <div role="group" aria-label={m.check_all()} {...stylex.props(styles.list)}>
            {lines}
          </div>
          <div {...stylex.props(styles.detail)}>{detail}</div>
        </div>
      )}
    </AsyncSection>
  )
}
