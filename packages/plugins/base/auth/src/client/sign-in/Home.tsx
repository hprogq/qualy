import * as stylex from '@stylexjs/stylex'
import { ArrowRightIcon, CircleAlertIcon, Clock3Icon, EllipsisIcon, XIcon } from 'lucide-react'
import { AnimatePresence, motion, useReducedMotion } from 'motion/react'
import { type FocusEvent, type PointerEvent, type ReactNode, useState } from 'react'
import type { LoginMethod } from '@qualy/auth-contract/login'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { useLocale } from '@qualy/web-i18n'
import * as m from '#messages'
import { gapped } from './gapped.ts'
import { LoginMethodGlyph } from './glyph.tsx'
import { EASE } from './model.ts'
import { pageStyles } from './page-styles.ts'
import { useNotice } from './use-notice.ts'

// The ways in this workspace leads with.

/** tiles in a row, the last of them the way to all of them when there are more */
const TILES = 6

const styles = stylex.create({
  sub: { margin: 0, marginTop: 8, fontSize: 14.5, lineHeight: 1.55, color: tokens.mutedForeground },
  primary: {
    display: 'flex',
    height: 50,
    alignItems: 'center',
    gap: 12,
    paddingInline: 16,
    borderWidth: 0,
    borderRadius: 12,
    backgroundColor: { default: tokens.background, ':hover': tokens.surfaceMuted },
    boxShadow: `inset 0 0 0 1px ${tokens.border}, 0 1px 2px rgb(0 0 0 / 0.04)`,
    fontFamily: 'inherit',
    fontSize: 15,
    fontWeight: 500,
    color: tokens.foreground,
    textAlign: 'start',
    cursor: 'pointer',
    transitionProperty: 'background-color, transform',
    transitionDuration: '150ms',
    transform: { default: null, ':active': 'scale(0.99)' },
  },
  // the tenant's recommendation, and only then: the page does not invent one
  recommended: {
    backgroundColor: {
      default: tokens.primary,
      ':hover': `color-mix(in oklab, ${tokens.primary} 88%, ${tokens.background})`,
    },
    boxShadow: '0 1px 2px rgb(0 0 0 / 0.12), inset 0 1px 0 rgb(255 255 255 / 0.08)',
    color: tokens.primaryForeground,
  },
  primaryGlyph: { display: 'inline-flex', width: 22, justifyContent: 'center' },
  away: { display: 'inline-flex', flexShrink: 0, opacity: 0.45 },
  tileSeat: { position: 'relative', display: 'inline-flex' },
  demoRow: { display: 'flex', flexWrap: 'wrap', justifyContent: 'center', gap: 8, marginTop: 16 },
  demoChip: {
    height: 32,
    paddingInline: 14,
    borderRadius: tokens.radiusPill,
    borderWidth: 1,
    borderStyle: 'solid',
    borderColor: tokens.border,
    backgroundColor: { default: tokens.background, ':hover': tokens.surfaceMuted },
    color: tokens.foreground,
    fontSize: 13,
    cursor: 'pointer',
    transitionProperty: 'background-color',
    transitionDuration: '150ms',
  },
  lastDot: {
    position: 'absolute',
    top: -3,
    right: -3,
    width: 10,
    height: 10,
    borderRadius: '50%',
    backgroundColor: tokens.foreground,
    boxShadow: `0 0 0 2px ${tokens.background}`,
    pointerEvents: 'none',
  },
  divider: {
    display: 'flex',
    alignItems: 'center',
    gap: 14,
    marginTop: 32,
    fontSize: 12.5,
    color: tokens.mutedForeground,
  },
  dividerAlone: { marginTop: 28 },
  rule: { flex: 1, height: 1, backgroundColor: tokens.divider },
  // six tiles and the gaps between them, which give way before the column does
  tiles: {
    display: 'flex',
    justifyContent: 'center',
    gap: 'min(10px, calc((100% - 264px) / 5))',
    marginTop: 18,
  },
  // a size under the main ways in: the same kind of thing, a step quieter
  // Hovered, it lifts a pixel. Its reach stays where it stood: a pointer
  // resting on the bottom edge was left behind by the lift, the tile came
  // down under it, and lifted again - a shudder for as long as the pointer
  // stayed. The reach runs a little below the tile and moves with it, so
  // the edge it rose from is still the tile's.
  tile: {
    position: 'relative',
    display: 'inline-flex',
    width: 44,
    height: 44,
    flexShrink: 0,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 0,
    borderRadius: 12,
    backgroundColor: { default: tokens.background, ':hover': tokens.surfaceMuted },
    boxShadow: {
      default: `inset 0 0 0 1px ${tokens.border}, 0 1px 2px rgb(0 0 0 / 0.04)`,
      ':hover': `inset 0 0 0 1px ${tokens.border}, 0 4px 10px -4px rgb(0 0 0 / 0.14)`,
    },
    color: tokens.foreground,
    cursor: 'pointer',
    transitionProperty: 'background-color, box-shadow, transform',
    transitionDuration: '150ms',
    transform: { default: null, ':hover': 'translateY(-1px)', ':active': 'translateY(0)' },
    '::after': {
      content: "''",
      position: 'absolute',
      inset: '0 0 -3px 0',
    },
  },
  moreTile: {
    backgroundColor: { default: tokens.surfaceMuted, ':hover': tokens.surfaceInset },
    boxShadow: 'none',
    color: tokens.mutedForeground,
  },
  tip: {
    height: 18,
    marginTop: 12,
    textAlign: 'center',
    fontSize: 13,
    color: tokens.mutedForeground,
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
}) {
  const locale = useLocale()
  const still = useReducedMotion() === true
  const notice = useNotice(failed, failureMessages)
  const [tip, setTip] = useState<string | null>(null)
  const primary = methods.filter((method) => method.prominence === 'primary')
  const others = methods.filter((method) => method.prominence === 'secondary')
  const overflow = others.length > TILES
  const tiles = overflow ? others.slice(0, TILES - 1) : others
  // Named under the row for a pointer resting on a tile or a keyboard on
  // it - not for a finger, whose tap is a choice: the name flashed up and was
  // covered at once by the page leaving.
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

  return (
    <div {...stylex.props(pageStyles.panel)}>
      {header}
      <p {...stylex.props(styles.sub)}>{m.login_choose()}</p>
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
          {primary.map((method) => (
            <motion.button
              key={method.code}
              type="button"
              data-testid="sign-in-primary"
              data-recommended={method.recommended}
              data-last={method.code === last}
              {...stylex.props(styles.primary, method.recommended && styles.recommended)}
              initial="rest"
              whileHover={still ? 'rest' : 'hover'}
              whileFocus={still ? 'rest' : 'hover'}
              onClick={() => onChoose(method)}
            >
              <span {...stylex.props(styles.primaryGlyph)}>
                <LoginMethodGlyph
                  code={method.code}
                  name={method.name}
                  icon={method.icon}
                  size={20}
                  // the recommended one is filled, the page's ground turned over
                  tone={method.recommended ? 'inverse' : 'plain'}
                />
              </span>
              <span {...stylex.props(pageStyles.primaryName)}>{method.name}</span>
              {method.code === last && (
                <span data-testid="sign-in-last" {...stylex.props(pageStyles.last)}>
                  {m.login_lastUsed()}
                </span>
              )}
              {/* on, whichever way it goes: the arrow leans that way under the pointer */}
              <motion.span
                aria-hidden
                {...stylex.props(styles.away)}
                variants={{ rest: { x: 0, opacity: 0.45 }, hover: { x: 3, opacity: 0.8 } }}
                transition={{ duration: 0.18, ease: EASE }}
              >
                <ArrowRightIcon size={16} />
              </motion.span>
            </motion.button>
          ))}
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
                {...stylex.props(styles.demoChip)}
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
          <div {...stylex.props(styles.divider, primary.length === 0 && styles.dividerAlone)}>
            <span {...stylex.props(styles.rule)} />
            {m.login_others()}
            <span {...stylex.props(styles.rule)} />
          </div>
          <div {...stylex.props(styles.tiles)}>
            {tiles.map((method) => {
              const signIn = m.login_signInWith({ name: gapped(method.name, locale) })
              const said = method.code === last ? m.login_lastUsedName({ name: signIn }) : signIn
              return (
                <span key={method.code} {...stylex.props(styles.tileSeat)}>
                  <button
                    type="button"
                    aria-label={said}
                    data-testid="sign-in-tile"
                    data-last={method.code === last}
                    {...stylex.props(styles.tile)}
                    {...tipOf(said)}
                    onClick={() => onChoose(method)}
                  >
                    <LoginMethodGlyph
                      code={method.code}
                      name={method.name}
                      icon={method.icon}
                      size={20}
                    />
                  </button>
                  {method.code === last && <span aria-hidden {...stylex.props(styles.lastDot)} />}
                </span>
              )
            })}
            {overflow && (
              <button
                type="button"
                aria-label={m.login_allOthers({ count: others.length })}
                data-testid="sign-in-more"
                {...stylex.props(styles.tile, styles.moreTile)}
                {...tipOf(m.login_allOthers({ count: others.length }))}
                onClick={onMore}
              >
                <EllipsisIcon size={20} aria-hidden />
              </button>
            )}
          </div>
          {/* the name of the tile under the pointer or the focus, in a line
              that is always there so nothing below it moves */}
          <span aria-hidden {...stylex.props(styles.tip)}>
            <AnimatePresence mode="wait" initial={false}>
              {tip !== null && (
                <motion.span
                  key={tip}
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
          </span>
        </>
      )}
    </div>
  )
}
