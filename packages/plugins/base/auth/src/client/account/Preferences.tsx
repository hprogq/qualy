import * as stylex from '@stylexjs/stylex'
import { supportedLocales, type SupportedLocale } from '@qualy/i18n-contract'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { ToggleGroup, ToggleGroupItem } from '@qualy/ui/toggle-group'
import { localeNames, useLocale } from '@qualy/web-i18n'
import { type ThemeChoice, useTheme } from '@qualy/web-runtime'
import { useChooseLocale } from '../locale-choice.tsx'
import type { Own } from './own.ts'
import * as m from '#messages'

// How the pages look and speak: the language, kept with the account, and the
// look, kept by this browser. A look is chosen by what it looks like.

/** a page in small, as each look has it: its ground, its paper, the edge round it and its words */
const LOOKS = {
  light: { ground: '#f7f7f5', paper: '#ffffff', edge: '#e2e1dd', words: '#1d1c19' },
  dark: { ground: '#171614', paper: '#252421', edge: '#3b3935', words: '#efeeea' },
} as const

const styles = stylex.create({
  one: { display: 'flex', flexDirection: 'column', alignItems: 'flex-start', gap: 9 },
  next: { marginBlockStart: 20 },
  name: { fontSize: 14, color: tokens.surfaceMutedForeground },
  looks: {
    display: 'grid',
    width: '100%',
    gridTemplateColumns: 'repeat(3, minmax(0, 132px))',
    gap: 12,
  },
  look: {
    display: 'block',
    minWidth: 0,
    cursor: 'pointer',
    '--ring': {
      default: `inset 0 0 0 1px ${tokens.border}`,
      ':has(input:focus-visible)': `inset 0 0 0 2px ${tokens.focusRing}`,
    },
  },
  input: {
    position: 'absolute',
    width: 1,
    height: 1,
    margin: 0,
    opacity: 0,
    pointerEvents: 'none',
  },
  art: {
    position: 'relative',
    display: 'block',
    height: { default: 78, [breakpoints.phone]: 66 },
    overflow: 'hidden',
    borderRadius: 10,
  },
  ring: {
    position: 'absolute',
    inset: 0,
    borderRadius: 10,
    boxShadow: 'var(--ring)',
  },
  ringOn: { boxShadow: `inset 0 0 0 2px ${tokens.foreground}` },
  half: { position: 'absolute', insetBlock: 0, overflow: 'hidden' },
  left: (share: string) => ({ insetInlineStart: share, insetInlineEnd: 0 }),
  ground: (colour: string) => ({ backgroundColor: colour }),
  words: {
    position: 'absolute',
    insetInlineStart: 12,
    top: 12,
    width: 30,
    height: 5,
    borderRadius: 3,
  },
  paper: {
    position: 'absolute',
    insetInlineStart: 12,
    insetInlineEnd: 10,
    top: 27,
    bottom: -8,
    borderRadius: 6,
  },
  edge: (colour: string) => ({ boxShadow: `0 0 0 1px ${colour}` }),
  called: { display: 'block', marginBlockStart: 7, fontSize: 14 },
  calledOn: { fontWeight: 600 },
})

/** a page in small, from some way across to its end */
function Page({ look, from = '0' }: { look: keyof typeof LOOKS; from?: string }) {
  const { ground, paper, edge, words } = LOOKS[look]
  return (
    <span {...stylex.props(styles.half, styles.left(from), styles.ground(ground))}>
      <span {...stylex.props(styles.words, styles.ground(words))} />
      <span {...stylex.props(styles.paper, styles.ground(paper), styles.edge(edge))} />
    </span>
  )
}

/** the three looks as they are; held by this browser alone */
export function LookChoice() {
  const { choice, setChoice } = useTheme()
  const looks: readonly { readonly value: ThemeChoice; readonly name: string }[] = [
    { value: 'light', name: m.preference_themeLight() },
    { value: 'dark', name: m.preference_themeDark() },
    { value: 'system', name: m.preference_themeSystem() },
  ]
  return (
    <div role="radiogroup" aria-label={m.preference_appearance()} {...stylex.props(styles.looks)}>
      {looks.map(({ value, name }) => {
        const on = choice === value
        return (
          <label
            key={value}
            data-look={value}
            {...stylex.props(styles.look, stylex.defaultMarker())}
          >
            <input
              type="radio"
              name="look"
              checked={on}
              onChange={() => setChoice(value)}
              {...stylex.props(styles.input)}
            />
            <span aria-hidden {...stylex.props(styles.art)}>
              <Page look={value === 'dark' ? 'dark' : 'light'} />
              {value === 'system' && <Page look="dark" from="50%" />}
              <span {...stylex.props(styles.ring, on && styles.ringOn)} />
            </span>
            <span {...stylex.props(styles.called, on && styles.calledOn)}>{name}</span>
          </label>
        )
      })}
    </div>
  )
}

export function LanguageChoice({ own }: { own: Own }) {
  const locale = useLocale()
  const { choose, confirmation } = useChooseLocale({ savedLocale: own.preferredLocale })
  return (
    <>
      <ToggleGroup
        value={own.preferredLocale ?? locale}
        aria-label={m.preference_language()}
        onValueChange={(next) => next !== '' && choose(next as SupportedLocale)}
      >
        {supportedLocales.map((one) => (
          <ToggleGroupItem key={one} value={one}>
            {localeNames[one]}
          </ToggleGroupItem>
        ))}
      </ToggleGroup>
      {confirmation}
    </>
  )
}

export function Preferences({ own }: { own: Own }) {
  return (
    <div data-testid="account-preferences">
      <div {...stylex.props(styles.one)}>
        <span {...stylex.props(styles.name)}>{m.preference_language()}</span>
        <LanguageChoice own={own} />
      </div>
      <div {...stylex.props(styles.one, styles.next)}>
        <span {...stylex.props(styles.name)}>{m.preference_appearance()}</span>
        <LookChoice />
      </div>
    </div>
  )
}
