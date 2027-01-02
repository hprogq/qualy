import * as stylex from '@stylexjs/stylex'
import { ArrowLeftIcon, SearchIcon, XIcon } from 'lucide-react'
import { useRef, type ReactNode } from 'react'
import { Wordmark } from '@qualy/brand/wordmark'
import { noAutofill } from '@qualy/ui/autofill'
import { sheaf } from '@qualy/ui/sheaf/widths.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import * as commonMessages from '@qualy/web-i18n/messages'
import * as m from '#messages'
import { pageStyles } from './page-styles.ts'

// What the views of the sign-in page are both made of.

const styles = stylex.create({
  tenant: {
    fontSize: 16,
    lineHeight: '25px',
    color: tokens.surfaceMutedForeground,
  },
  underTenant: { marginTop: { default: 3, [sheaf.hand]: 2 } },
  // as wide as a space, by itself: that of a face that is still on its way is another
  gap: { display: 'inline-block', width: '0.23em' },
  // it stands on the line of the words before it, its tail under it as theirs would be
  product: { display: 'inline-block', verticalAlign: '-0.195em' },
  block: {
    display: 'flex',
    flexDirection: 'column',
    alignItems: 'flex-start',
    marginTop: 32,
    padding: '22px 20px 20px',
    borderRadius: 14,
    backgroundColor: tokens.surfaceInset,
    boxShadow: `inset 0 0 0 1px ${tokens.border}`,
  },
  blockIcon: {
    display: 'inline-flex',
    width: 40,
    height: 40,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 11,
    backgroundColor: tokens.surface,
    boxShadow: `inset 0 0 0 1px ${tokens.border}`,
  },
  blockTitle: { marginTop: 16, fontSize: 16, fontWeight: 600 },
  blockBody: { marginTop: 4, fontSize: 14, lineHeight: 1.6, color: tokens.mutedForeground },
  stay: {
    paddingBlock: 4,
    paddingInline: 8,
    borderWidth: 0,
    borderRadius: 8,
    backgroundColor: {
      default: 'transparent',
      ':hover': 'color-mix(in oklab, currentColor 9%, transparent)',
    },
    fontFamily: 'inherit',
    fontSize: 13,
    lineHeight: '20px',
    color: 'inherit',
    cursor: 'pointer',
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
    '::-webkit-search-cancel-button': { display: 'none' },
  },
  clear: {
    display: 'inline-flex',
    width: 28,
    height: 28,
    flexShrink: 0,
    alignItems: 'center',
    justifyContent: 'center',
    marginInlineEnd: -5,
    borderWidth: 0,
    borderRadius: 7,
    backgroundColor: 'transparent',
    color: { default: 'inherit', ':hover': tokens.foreground },
    cursor: 'pointer',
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

export function BackButton({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <button type="button" {...stylex.props(pageStyles.back)} onClick={onClick}>
      <ArrowLeftIcon size={15} aria-hidden />
      {label}
    </button>
  )
}

const NAME = 'Qualy'

/** what the page is called, with the product's name in it as it is drawn and not as it is typed */
function Named({ children: words }: { children: string }) {
  const at = words.indexOf(NAME)
  if (at < 0) return words
  return (
    <>
      {words.slice(0, at).trimEnd()}
      {words[at - 1] === ' ' && <span {...stylex.props(styles.gap)}> </span>}
      {/* its capital is as tall as those of the words beside it */}
      <Wordmark height={26} title={NAME} xstyle={styles.product} />
      {words.slice(at + NAME.length)}
    </>
  )
}

/** whose workspace this is, and what one is here for */
export function SignInHeader({
  tenant,
  picture = false,
}: {
  tenant: string | null | undefined
  /** drawn small on another page, which has a heading of its own */
  picture?: boolean
}) {
  const Title = picture ? 'p' : 'h1'
  const named = tenant !== null && tenant !== undefined
  return (
    <>
      {named && (
        <span data-testid="sign-in-tenant" {...stylex.props(styles.tenant)}>
          {tenant}
        </span>
      )}
      <Title
        {...stylex.props(pageStyles.title, pageStyles.titleFirst, named && styles.underTenant)}
      >
        <Named>{m.login_title()}</Named>
      </Title>
    </>
  )
}

/** takes back what is on its way elsewhere */
export function Stay({ onStay }: { onStay: () => void }) {
  return (
    <button type="button" {...stylex.props(styles.stay)} onClick={onStay}>
      {m.login_stay()}
    </button>
  )
}

/** a whole state in place of the ways in: nothing to choose, or nothing to show */
export function Block({
  testId,
  icon,
  tone,
  title,
  body,
  action,
}: {
  testId: string
  icon: ReactNode
  tone?: 'danger'
  title: string
  body: string
  action?: ReactNode
}) {
  return (
    <div data-testid={testId} {...stylex.props(styles.block)}>
      <span
        aria-hidden
        {...stylex.props(styles.blockIcon, tone === 'danger' && pageStyles.noticeDangerIcon)}
      >
        {icon}
      </span>
      <span {...stylex.props(styles.blockTitle)}>{title}</span>
      <span {...stylex.props(styles.blockBody)}>{body}</span>
      {action}
    </div>
  )
}

/** where a name is looked for among many */
export function SearchField({
  label,
  value,
  onChange,
}: {
  label: string
  value: string
  onChange: (value: string) => void
}) {
  const input = useRef<HTMLInputElement>(null)
  return (
    <label {...stylex.props(styles.search)}>
      <SearchIcon size={16} aria-hidden />
      <input
        {...noAutofill}
        ref={input}
        type="search"
        aria-label={label}
        placeholder={label}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        {...stylex.props(styles.searchInput)}
      />
      {value !== '' && (
        <button
          type="button"
          aria-label={commonMessages.action_clear()}
          {...stylex.props(styles.clear)}
          onClick={() => {
            onChange('')
            input.current?.focus()
          }}
        >
          <XIcon size={15} aria-hidden />
        </button>
      )}
    </label>
  )
}

/** that nothing is called what was looked for */
export function NoMatch({ children }: { children: string }) {
  return (
    <p role="status" {...stylex.props(styles.noMatch)}>
      {children}
    </p>
  )
}
