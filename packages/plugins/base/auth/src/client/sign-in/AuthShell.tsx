import type { ReactNode } from 'react'
import { motion, MotionConfig } from 'motion/react'
import { useEntryMotion } from '@qualy/ui/reveal'
import * as stylex from '@stylexjs/stylex'
import { CheckIcon, ChevronDownIcon, GlobeIcon, MonitorIcon, MoonIcon, SunIcon } from 'lucide-react'
import { useTheme, type ThemeChoice } from '@qualy/web-runtime'
import { localeNames, useLocale } from '@qualy/web-i18n'
import { useChooseLocale } from '../locale-choice.tsx'
import { supportedLocales } from '@qualy/i18n-contract'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@qualy/ui/dropdown-menu'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { useColophon } from '@qualy/ui/screen'
import { Sheaf } from '@qualy/ui/sheaf'
import { sheaf } from '@qualy/ui/sheaf/widths.stylex'
import * as m from '#messages'

// The frame every page a visitor reaches before signing in stands in: one sheet
// of paper with more of them behind it, and in the middle of it whatever the page
// asks. At its lower edge is what goes for the whole visit rather than for one way
// in, and under that the deployment's records.

const styles = stylex.create({
  key: {
    display: 'inline-flex',
    height: { default: 36, [sheaf.hand]: 44 },
    minWidth: { default: 36, [sheaf.hand]: 44 },
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
    paddingInline: { default: 9, [sheaf.hand]: 0 },
    borderWidth: 0,
    borderRadius: 9,
    backgroundColor: { default: 'transparent', ':hover': tokens.hoverSurface },
    fontFamily: 'inherit',
    fontSize: 13,
    color: { default: tokens.surfaceMutedForeground, ':hover': tokens.foreground },
    cursor: 'pointer',
  },
  icon: { width: { default: 16, [sheaf.hand]: 20 }, height: { default: 16, [sheaf.hand]: 20 } },
  // a phone's bar has room for what it is, and the menu says which
  roomy: { display: { default: 'inline-flex', [sheaf.hand]: 'none' } },
  itemCheck: { width: 14, height: 14, marginInlineStart: 'auto' },
  itemIcon: { width: 15, height: 15 },
  lightOnly: { display: tokens.lightOnly },
  darkOnly: { display: tokens.darkOnly },
  foot: {
    display: 'flex',
    flexDirection: 'column',
    gap: 'clamp(9px, calc(var(--sheaf-tall) * 0.019), 15px)',
  },
})

/** the language, chosen from the corner, each named in its own language */
function LanguageMenu() {
  const locale = useLocale()
  const { choose: setLocale, confirmation } = useChooseLocale()

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <button
            type="button"
            // named by what it is and then by the language it shows
            aria-label={`${m.preference_language()} ${localeNames[locale]}`}
            {...stylex.props(styles.key)}
          >
            <GlobeIcon strokeWidth={1.7} aria-hidden {...stylex.props(styles.icon)} />
            <span {...stylex.props(styles.roomy)}>{localeNames[locale]}</span>
            <ChevronDownIcon size={13} aria-hidden {...stylex.props(styles.roomy)} />
          </button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          {supportedLocales.map((candidate) => (
            <DropdownMenuItem key={candidate} onSelect={() => setLocale(candidate)}>
              {localeNames[candidate]}
              {candidate === locale && (
                <CheckIcon aria-hidden {...stylex.props(styles.itemCheck)} />
              )}
            </DropdownMenuItem>
          ))}
        </DropdownMenuContent>
      </DropdownMenu>
      {confirmation}
    </>
  )
}

/** the appearance, chosen from the corner beside the language */
function ThemeMenu() {
  const { choice, setChoice } = useTheme()

  const options: { value: ThemeChoice; label: string; icon: typeof SunIcon }[] = [
    { value: 'light', label: m.preference_themeLight(), icon: SunIcon },
    { value: 'dark', label: m.preference_themeDark(), icon: MoonIcon },
    { value: 'system', label: m.preference_themeSystem(), icon: MonitorIcon },
  ]
  // The corner says how the page looks, not which rule made it look so: a
  // lone monitor there read as a display setting. Which rule is in the menu.
  // Both are drawn and the scheme on the root shows one: a page a server drew
  // cannot know the reader's scheme, and the root already does before any
  // script runs, so the corner is right from the first frame.
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          aria-label={m.preference_appearance()}
          data-testid="sign-in-theme"
          {...stylex.props(styles.key)}
        >
          <SunIcon strokeWidth={1.7} aria-hidden {...stylex.props(styles.icon, styles.lightOnly)} />
          <MoonIcon strokeWidth={1.7} aria-hidden {...stylex.props(styles.icon, styles.darkOnly)} />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        {options.map((option) => (
          <DropdownMenuItem key={option.value} onSelect={() => setChoice(option.value)}>
            <option.icon aria-hidden {...stylex.props(styles.itemIcon)} />
            {option.label}
            {option.value === choice && (
              <CheckIcon aria-hidden {...stylex.props(styles.itemCheck)} />
            )}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

export function AuthShell({
  children,
  footer,
  waiting = false,
}: {
  children: ReactNode
  /** what is asked once for the whole visit */
  footer?: ReactNode
  /** something was pressed, and the page is on its way to another */
  waiting?: boolean
}) {
  const enter = useEntryMotion()
  const Colophon = useColophon()
  return (
    // these pages move with a library of their own, and are asked for less here
    <MotionConfig reducedMotion="user">
      <Sheaf
        data-testid="auth-shell"
        waiting={waiting}
        tools={
          <>
            <ThemeMenu />
            <LanguageMenu />
          </>
        }
        foot={
          footer === undefined && Colophon === null ? undefined : (
            <div {...stylex.props(styles.foot)}>
              {footer}
              {Colophon !== null && (
                <footer>
                  <Colophon align="spread" />
                </footer>
              )}
            </div>
          )
        }
      >
        {/* What the page asks arrives rather than appears: a page reached from
            another one in this frame keeps the frame still and brings in only
            what changed. */}
        <motion.div
          initial={enter ? { opacity: 0, y: 6 } : false}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.3, ease: [0.2, 0.8, 0.2, 1] }}
        >
          {children}
        </motion.div>
      </Sheaf>
    </MotionConfig>
  )
}
