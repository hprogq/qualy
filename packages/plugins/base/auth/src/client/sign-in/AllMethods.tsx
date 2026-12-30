import * as stylex from '@stylexjs/stylex'
import { SearchIcon } from 'lucide-react'
import { useMemo, useState } from 'react'
import type { LoginMethod } from '@qualy/auth-contract/login'
import { noAutofill } from '@qualy/ui/autofill'
import { Turning } from '@qualy/ui/sheaf'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { useLocale } from '@qualy/web-i18n'
import * as m from '#messages'
import { goingTo } from './gapped.ts'
import { LoginMethodGlyph } from './glyph.tsx'
import { pageStyles } from './page-styles.ts'
import { BackButton, Stay } from './parts.tsx'

// Every way in there is, to be found by name.

/** past this many, the full list can be searched */
const SEARCHABLE = 8

const styles = stylex.create({
  headingRow: { display: 'flex', alignItems: 'baseline', gap: 12 },
  count: {
    flexShrink: 0,
    whiteSpace: 'nowrap',
    fontSize: 13.5,
    color: tokens.mutedForeground,
    fontVariantNumeric: 'tabular-nums',
  },
  search: {
    display: 'flex',
    height: 44,
    alignItems: 'center',
    gap: 8,
    marginTop: 24,
    paddingInline: 13,
    borderRadius: 12,
    backgroundColor: tokens.surfaceMuted,
    color: tokens.mutedForeground,
  },
  searchInput: {
    flex: 1,
    minWidth: 0,
    height: 42,
    borderWidth: 0,
    outline: 'none',
    backgroundColor: 'transparent',
    fontFamily: 'inherit',
    fontSize: 'var(--q-input-fz)',
    color: tokens.foreground,
  },
  list: {
    display: 'grid',
    gridTemplateColumns: 'repeat(2, minmax(0, 1fr))',
    gap: 4,
    marginTop: 16,
    marginInline: -8,
    maxHeight: 312,
    overflowX: 'hidden',
    overflowY: 'auto',
    scrollbarWidth: 'thin',
  },
  listItem: {
    display: 'flex',
    minWidth: 0,
    height: 48,
    alignItems: 'center',
    gap: 10,
    paddingInline: 8,
    borderWidth: 0,
    borderRadius: 10,
    backgroundColor: { default: 'transparent', ':hover': tokens.surfaceMuted },
    fontFamily: 'inherit',
    fontSize: 14,
    color: tokens.foreground,
    textAlign: 'start',
    cursor: 'pointer',
  },
  listGlyph: {
    display: 'inline-flex',
    width: 32,
    height: 32,
    flexShrink: 0,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 9,
    backgroundColor: tokens.surface,
    boxShadow: `inset 0 0 0 1px ${tokens.border}`,
  },
  under: {
    display: 'flex',
    minHeight: 28,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
    marginTop: 8,
    marginBottom: -36,
    fontSize: 13,
    color: tokens.mutedForeground,
  },
  noMatch: {
    margin: 0,
    marginTop: 8,
    paddingBlock: 20,
    textAlign: 'center',
    fontSize: 13.5,
    color: tokens.mutedForeground,
  },
})

/** every way in that is not listed in full, two to a row, searchable when there are many */
export function AllMethods({
  last,
  methods,
  onBack,
  onChoose,
  going = null,
  onStay,
}: {
  last: string | null
  methods: readonly LoginMethod[]
  onBack: () => void
  onChoose: (method: LoginMethod) => void
  /** the one that was taken and leads elsewhere, while the browser gets there */
  going?: string | null
  onStay: () => void
}) {
  const locale = useLocale()
  const leaving = methods.find(({ code }) => code === going)
  const [search, setSearch] = useState('')
  const shown = useMemo(() => {
    const wanted = search.trim().toLowerCase()
    return wanted === ''
      ? methods
      : methods.filter((method) => method.name.toLowerCase().includes(wanted))
  }, [methods, search])
  return (
    <div data-testid="sign-in-all" {...stylex.props(pageStyles.panel)}>
      <BackButton label={m.login_back()} onClick={onBack} />
      <div {...stylex.props(styles.headingRow)}>
        <h1 {...stylex.props(pageStyles.title, pageStyles.underBack)}>{m.login_others()}</h1>
        <span {...stylex.props(styles.count)}>
          {m.login_othersCount({ count: methods.length })}
        </span>
      </div>
      {methods.length > SEARCHABLE && (
        <label {...stylex.props(styles.search)}>
          <SearchIcon size={16} aria-hidden />
          <input
            {...noAutofill}
            type="search"
            aria-label={m.login_search()}
            placeholder={m.login_search()}
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            {...stylex.props(styles.searchInput)}
          />
        </label>
      )}
      <div {...stylex.props(styles.list)}>
        {shown.map((method) => (
          <button
            key={method.code}
            type="button"
            data-testid="sign-in-listed"
            {...(going === null
              ? {}
              : method.code === going
                ? { 'aria-disabled': true }
                : { disabled: true })}
            {...stylex.props(
              styles.listItem,
              going !== null && method.code !== going && pageStyles.waits,
            )}
            onClick={() => {
              if (going === null) onChoose(method)
            }}
          >
            <span aria-hidden {...stylex.props(styles.listGlyph)}>
              {method.code === going ? (
                <Turning />
              ) : (
                <LoginMethodGlyph
                  code={method.code}
                  name={method.name}
                  icon={method.icon}
                  size={16}
                />
              )}
            </span>
            <span {...stylex.props(pageStyles.primaryName)}>{method.name}</span>
            {method.code === last && (
              <span {...stylex.props(pageStyles.last)}>{m.login_lastUsed()}</span>
            )}
          </button>
        ))}
      </div>
      {shown.length === 0 && <p {...stylex.props(styles.noMatch)}>{m.login_noMatch()}</p>}
      {leaving !== undefined && (
        <p {...stylex.props(styles.under)}>
          <span>{goingTo(leaving.name, locale)}</span>
          <Stay onStay={onStay} />
        </p>
      )}
    </div>
  )
}
