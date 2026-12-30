import * as stylex from '@stylexjs/stylex'
import { ArrowRightIcon, CircleAlertIcon, Clock3Icon, EllipsisIcon, XIcon } from 'lucide-react'
import { AnimatePresence, motion, useReducedMotion } from 'motion/react'
import { type FocusEvent, type PointerEvent, type ReactNode, useState } from 'react'
import type { LoginMethod } from '@qualy/auth-contract/login'
import { Turning } from '@qualy/ui/sheaf'
import { sheaf } from '@qualy/ui/sheaf/widths.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { useLocale } from '@qualy/web-i18n'
import * as m from '#messages'
import { gapped, goingTo } from './gapped.ts'
import { LoginMethodGlyph } from './glyph.tsx'
import { EASE } from './model.ts'
import { pageStyles } from './page-styles.ts'
import { Stay } from './parts.tsx'
import { useNotice } from './use-notice.ts'

// The ways in this workspace leads with.
//
// One that leads elsewhere says so in the key that was pressed, for as long as
// the browser takes to get there, and beside it is the way to stay after all.

/** tiles in a row, the last of them the way to all of them when there are more */
const TILES = 6

const styles = stylex.create({
  seat: { position: 'relative', display: 'grid' },
  primary: {
    display: 'flex',
    minWidth: 0,
    height: { default: 57, [sheaf.hand]: 56 },
    alignItems: 'center',
    gap: { default: 13, [sheaf.hand]: 14 },
    paddingInline: { default: 19, [sheaf.hand]: 18 },
    borderWidth: 0,
    borderRadius: { default: 14, [sheaf.hand]: 15 },
    backgroundColor: { default: tokens.surface, ':hover:enabled': tokens.surfaceInset },
    boxShadow: {
      default: `inset 0 0 0 1px ${tokens.border}`,
      ':hover:enabled': `inset 0 0 0 1px color-mix(in srgb, ${tokens.foreground} 24%, transparent)`,
    },
    fontFamily: 'inherit',
    fontSize: { default: 16, [sheaf.hand]: 16.5 },
    fontWeight: 500,
    color: tokens.foreground,
    textAlign: 'start',
    cursor: 'pointer',
    transitionProperty: 'background-color, box-shadow, opacity, transform',
    transitionDuration: '150ms',
    transform: { default: null, ':active:enabled': 'scale(0.99)' },
  },
  // the tenant's recommendation, and only then: the page does not invent one
  recommended: {
    backgroundColor: {
      default: tokens.primary,
      ':hover:enabled': `color-mix(in oklab, ${tokens.primary} 88%, ${tokens.background})`,
    },
    boxShadow: 'none',
    color: tokens.primaryForeground,
  },
  primaryGlyph: { display: 'inline-flex', width: 22, justifyContent: 'center' },
  away: { display: 'inline-flex', flexShrink: 0, opacity: 0.45 },
  // on the key that is on its way, where its arrow was
  stay: {
    position: 'absolute',
    insetInlineEnd: 11,
    top: '50%',
    transform: 'translateY(-50%)',
    color: tokens.surfaceMutedForeground,
  },
  stayRecommended: { color: `color-mix(in oklab, ${tokens.primaryForeground} 82%, transparent)` },
  /** room for it, however long the name of where it goes */
  leaves: { paddingInlineEnd: 68 },
  demoRow: { display: 'flex', flexWrap: 'wrap', justifyContent: 'center', gap: 8, marginTop: 16 },
  demoChip: {
    height: 34,
    paddingInline: 15,
    borderRadius: tokens.radiusPill,
    borderWidth: 1,
    borderStyle: 'solid',
    borderColor: tokens.border,
    backgroundColor: { default: tokens.surface, ':hover': tokens.surfaceMuted },
    color: tokens.foreground,
    fontSize: 13,
    cursor: 'pointer',
    transitionProperty: 'background-color',
    transitionDuration: '150ms',
  },
  divider: {
    display: 'flex',
    alignItems: 'center',
    gap: 14,
    marginTop: 'clamp(20px, calc(var(--sheaf-tall) * 0.04), 38px)',
    fontSize: 13,
    lineHeight: '22px',
    color: tokens.mutedForeground,
  },
  rule: { flex: 1, height: 1, backgroundColor: tokens.divider },
  // Six of them reach from edge to edge of the keys above, box under corner; fewer
  // stand together in the middle.
  tiles: {
    '--tile': { default: '64px', [sheaf.hand]: 'min(58px, calc(100% / 6))' },
    position: 'relative',
    display: 'flex',
    justifyContent: 'center',
    columnGap: 'calc((100% - 6 * var(--tile)) / 5)',
    marginTop: 'clamp(11px, calc(var(--sheaf-tall) * 0.0185), 16px)',
    marginInline: { default: -8, [sheaf.hand]: -5 },
  },
  tile: {
    display: 'flex',
    width: 'var(--tile)',
    flexShrink: 0,
    flexDirection: 'column',
    alignItems: 'center',
    gap: 7,
    padding: 0,
    borderWidth: 0,
    backgroundColor: 'transparent',
    fontFamily: 'inherit',
    fontSize: { default: 12.5, [sheaf.hand]: 12 },
    lineHeight: { default: '18px', [sheaf.hand]: '17px' },
    color: { default: tokens.surfaceMutedForeground, ':hover:enabled': tokens.foreground },
    cursor: 'pointer',
    transitionProperty: 'color, opacity',
    transitionDuration: '150ms',
  },
  tileBox: {
    position: 'relative',
    display: 'inline-flex',
    width: 48,
    height: 48,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: { default: 13, [sheaf.hand]: 14 },
    backgroundColor: {
      default: tokens.surface,
      [stylex.when.ancestor(':hover:enabled')]: tokens.surfaceInset,
    },
    boxShadow: {
      default: `inset 0 0 0 1px ${tokens.border}`,
      [stylex.when.ancestor(':hover:enabled')]:
        `inset 0 0 0 1px color-mix(in srgb, ${tokens.foreground} 24%, transparent)`,
    },
    color: tokens.foreground,
    transitionProperty: 'background-color, box-shadow',
    transitionDuration: '150ms',
  },
  // a name of the tenant's own may be longer than the box over it is wide
  tileName: {
    display: '-webkit-box',
    maxWidth: '100%',
    overflow: 'hidden',
    WebkitBoxOrient: 'vertical',
    WebkitLineClamp: 2,
    textAlign: 'center',
    overflowWrap: 'anywhere',
  },
  // the way in this browser took last time, where there is no room to say so
  lastDot: {
    position: 'absolute',
    top: -3,
    right: -3,
    width: 10,
    height: 10,
    borderRadius: '50%',
    backgroundColor: tokens.foreground,
    boxShadow: `0 0 0 2px ${tokens.surface}`,
    pointerEvents: 'none',
  },
  // Under the row and no part of its height: nothing moves for it. It says what the
  // dot is of a tile that has one, and where a tile is leading that was pressed.
  under: {
    position: 'absolute',
    insetInline: 0,
    top: 'calc(100% + 8px)',
    display: 'flex',
    minHeight: 28,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
    fontSize: 13,
    color: tokens.mutedForeground,
    whiteSpace: 'nowrap',
  },
  noticeInfo: {
    backgroundColor: tokens.surfaceMuted,
    boxShadow: `inset 0 0 0 1px ${tokens.border}`,
  },
  noticeBody: { fontSize: 13.5, lineHeight: 1.6, color: tokens.mutedForeground },
  noticeClose: {
    display: 'inline-flex',
    width: 26,
    height: 26,
    flexShrink: 0,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 0,
    borderRadius: 7,
    backgroundColor: { default: 'transparent', ':hover': tokens.surfaceMuted },
    color: tokens.mutedForeground,
    cursor: 'pointer',
  },
})

export function Home({
  last,
  header,
  methods,
  failed,
  failureMessages,
  onDismiss,
  onChoose,
  onMore,
  demoAccounts,
  onDemo,
  going = null,
  onStay,
}: {
  last: string | null
  header: ReactNode
  methods: readonly LoginMethod[]
  failed: { _tag: string; retryAfterSeconds: number } | undefined
  failureMessages?: Readonly<Record<string, string>>
  onDismiss: () => void
  onChoose: (method: LoginMethod) => void
  onMore: () => void
  demoAccounts: readonly { readonly label: string }[]
  onDemo: (index: number) => void
  /** the way in that was taken and leads elsewhere, while the browser gets there */
  going?: string | null
  onStay?: () => void
}) {
  const locale = useLocale()
  const still = useReducedMotion() === true
  const notice = useNotice(failed, failureMessages)
  const [tip, setTip] = useState<string | null>(null)
  const primary = methods.filter((method) => method.prominence === 'primary')
  const others = methods.filter((method) => method.prominence === 'secondary')
  const overflow = others.length > TILES
  const tiles = overflow ? others.slice(0, TILES - 1) : others
  const leaving = others.find(({ code }) => code === going)
  // Said for a pointer resting on the tile or a keyboard on it - not for a finger,
  // whose tap is a choice: the words flashed up and were gone with the page.
  const tipOf = (text: string) => ({
    onPointerEnter: (event: PointerEvent<HTMLElement>) => {
      if (event.pointerType === 'mouse') setTip(text)
    },
    onPointerLeave: () => setTip(null),
    onFocus: (event: FocusEvent<HTMLElement>) => {
      if (event.currentTarget.matches(':focus-visible')) setTip(text)
    },
    onBlur: () => setTip(null),
  })
  /** while one of them is on its way: it keeps the focus it was pressed with, and the rest answer nobody */
  const held = (code: string | null) =>
    going === null ? {} : code === going ? { 'aria-disabled': true } : { disabled: true }
  const choose = (method: LoginMethod) => {
    if (going === null) onChoose(method)
  }

  return (
    <div {...stylex.props(pageStyles.panel)}>
      {header}
      <AnimatePresence initial={false}>
        {notice !== undefined && failed !== undefined && (
          <motion.div
            key={failed._tag}
            role={notice.tone === 'info' ? 'status' : 'alert'}
            data-testid="sign-in-failure"
            data-code={failed._tag}
            data-tone={notice.tone}
            {...stylex.props(
              pageStyles.notice,
              notice.tone === 'info' ? styles.noticeInfo : pageStyles.noticeDanger,
            )}
            initial={{ opacity: 0, y: -6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -6 }}
            transition={{ duration: 0.22, ease: EASE }}
          >
            {notice.tone === 'info' ? (
              <Clock3Icon size={18} aria-hidden {...stylex.props(pageStyles.noticeIcon)} />
            ) : (
              <CircleAlertIcon
                size={18}
                aria-hidden
                {...stylex.props(pageStyles.noticeIcon, pageStyles.noticeDangerIcon)}
              />
            )}
            <span {...stylex.props(pageStyles.noticeWords)}>
              <span {...stylex.props(pageStyles.noticeTitle)}>{notice.title}</span>
              {notice.body !== null && (
                <span {...stylex.props(styles.noticeBody)}>{notice.body}</span>
              )}
            </span>
            <button
              type="button"
              aria-label={m.login_dismiss()}
              {...stylex.props(styles.noticeClose)}
              onClick={onDismiss}
            >
              <XIcon size={14} aria-hidden />
            </button>
          </motion.div>
        )}
      </AnimatePresence>

      {primary.length > 0 && (
        <div {...stylex.props(pageStyles.primaries)}>
          {primary.map((method) => {
            const leads = method.code === going
            return (
              <div key={method.code} {...stylex.props(styles.seat)}>
                <motion.button
                  type="button"
                  data-testid="sign-in-primary"
                  data-recommended={method.recommended}
                  data-last={method.code === last}
                  {...held(method.code)}
                  {...stylex.props(
                    styles.primary,
                    method.recommended && styles.recommended,
                    leads && styles.leaves,
                    going !== null && !leads && pageStyles.waits,
                  )}
                  initial="rest"
                  whileHover={still ? 'rest' : 'hover'}
                  whileFocus={still ? 'rest' : 'hover'}
                  onClick={() => choose(method)}
                >
                  <span {...stylex.props(styles.primaryGlyph)}>
                    {leads ? (
                      <Turning />
                    ) : (
                      <LoginMethodGlyph
                        code={method.code}
                        name={method.name}
                        icon={method.icon}
                        size={20}
                        // the recommended one is filled, the page's ground turned over
                        tone={method.recommended ? 'inverse' : 'plain'}
                      />
                    )}
                  </span>
                  <span {...stylex.props(pageStyles.primaryName)}>
                    {leads ? goingTo(method.name, locale) : method.name}
                  </span>
                  {!leads && method.code === last && (
                    <span data-testid="sign-in-last" {...stylex.props(pageStyles.last)}>
                      {m.login_lastUsed()}
                    </span>
                  )}
                  {/* on, whichever way it goes: the arrow leans that way under the pointer */}
                  {!leads && (
                    <motion.span
                      aria-hidden
                      {...stylex.props(styles.away)}
                      variants={{ rest: { x: 0, opacity: 0.45 }, hover: { x: 3, opacity: 0.8 } }}
                      transition={{ duration: 0.18, ease: EASE }}
                    >
                      <ArrowRightIcon size={18} strokeWidth={1.7} />
                    </motion.span>
                  )}
                </motion.button>
                {leads && onStay !== undefined && (
                  <span
                    {...stylex.props(styles.stay, method.recommended && styles.stayRecommended)}
                  >
                    <Stay onStay={onStay} />
                  </span>
                )}
              </div>
            )
          })}
        </div>
      )}

      {demoAccounts.length > 0 && (
        <>
          <div {...stylex.props(styles.divider)}>
            <span {...stylex.props(styles.rule)} />
            {m.login_demo()}
            <span {...stylex.props(styles.rule)} />
          </div>
          <div data-testid="sign-in-demo" {...stylex.props(styles.demoRow)}>
            {demoAccounts.map((account, index) => (
              <button
                key={account.label}
                type="button"
                data-testid="sign-in-demo-account"
                {...held(null)}
                {...stylex.props(styles.demoChip, going !== null && pageStyles.waits)}
                onClick={() => onDemo(index)}
              >
                {account.label}
              </button>
            ))}
          </div>
        </>
      )}

      {others.length > 0 && (
        <>
          <div {...stylex.props(styles.divider)}>
            <span {...stylex.props(styles.rule)} />
            {m.login_others()}
            <span {...stylex.props(styles.rule)} />
          </div>
          <div {...stylex.props(styles.tiles)}>
            {tiles.map((method) => {
              const signIn = m.login_signInWith({ name: gapped(method.name, locale) })
              const isLast = method.code === last
              const said = isLast ? m.login_lastUsedName({ name: signIn }) : signIn
              const leads = method.code === going
              return (
                <button
                  key={method.code}
                  type="button"
                  aria-label={said}
                  data-testid="sign-in-tile"
                  data-last={isLast}
                  {...held(method.code)}
                  {...stylex.props(
                    stylex.defaultMarker(),
                    styles.tile,
                    going !== null && !leads && pageStyles.waits,
                  )}
                  {...(isLast ? tipOf(said) : {})}
                  onClick={() => choose(method)}
                >
                  <span {...stylex.props(styles.tileBox)}>
                    {leads ? (
                      <Turning />
                    ) : (
                      <LoginMethodGlyph
                        code={method.code}
                        name={method.name}
                        icon={method.icon}
                        size={23}
                      />
                    )}
                    {isLast && <span aria-hidden {...stylex.props(styles.lastDot)} />}
                  </span>
                  <span aria-hidden {...stylex.props(styles.tileName)}>
                    {method.name}
                  </span>
                </button>
              )
            })}
            {overflow && (
              <button
                type="button"
                aria-label={m.login_allOthers({ count: others.length })}
                data-testid="sign-in-more"
                {...held(null)}
                {...stylex.props(
                  stylex.defaultMarker(),
                  styles.tile,
                  going !== null && pageStyles.waits,
                )}
                onClick={onMore}
              >
                <span {...stylex.props(styles.tileBox)}>
                  <EllipsisIcon size={20} aria-hidden />
                </span>
                <span aria-hidden {...stylex.props(styles.tileName)}>
                  {m.login_more()}
                </span>
              </button>
            )}
            <span {...stylex.props(styles.under)}>
              {leaving !== undefined ? (
                <>
                  <span>{goingTo(leaving.name, locale)}</span>
                  {onStay !== undefined && <Stay onStay={onStay} />}
                </>
              ) : (
                <AnimatePresence mode="wait" initial={false}>
                  {tip !== null && (
                    <motion.span
                      key={tip}
                      aria-hidden
                      style={{ display: 'inline-block' }}
                      initial={{ opacity: 0, y: -3 }}
                      animate={{ opacity: 1, y: 0 }}
                      exit={{ opacity: 0 }}
                      transition={{ duration: 0.15 }}
                    >
                      {tip}
                    </motion.span>
                  )}
                </AnimatePresence>
              )}
            </span>
          </div>
        </>
      )}
    </div>
  )
}
