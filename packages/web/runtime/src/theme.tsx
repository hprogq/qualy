import {
  use,
  startTransition,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react'
import { sharedContext } from './shared-context.ts'
import { THEME_KEY, type ThemeChoice, themeChoiceOf, themeCookie } from './theme-choice.ts'

// Light, dark, or whatever the machine prefers - the third is the default,
// because a product that ignores the system setting is a product that glows
// white at midnight. The choice lives in localStorage, and is said to the
// server for the documents it draws (theme-choice.ts).
//
// The resolved scheme is told to the document root three ways at once, and
// always together: `data-mode`, which the first frame's own style and the
// tokens read; the `dark` class, which the tokens read as well; and
// `color-scheme`, which the browser reads. The document's early script
// sets the same three before any script of ours runs, and this provider
// takes its first answer from what that script left rather than
// resolving the question a second time - two resolutions of one question
// once disagreed for one frame in a fresh browser, and the page painted
// light under a dark chrome.

export type { ThemeChoice }

interface ThemeState {
  /** what the person chose, including "follow the system" */
  choice: ThemeChoice
  /** what that resolves to right now, for a component that must know */
  resolved: 'light' | 'dark'
  setChoice: (choice: ThemeChoice) => void
}

const ThemeContext = sharedContext<ThemeState | null>('theme', null)

const systemPrefersDark = () =>
  typeof window !== 'undefined' && window.matchMedia('(prefers-color-scheme: dark)').matches

const storedChoice = (): ThemeChoice => {
  if (typeof window === 'undefined') return 'system'
  try {
    return themeChoiceOf(window.localStorage.getItem(THEME_KEY))
  } catch {
    // a browser that refuses storage still gets a theme: the system's
    return 'system'
  }
}

/** what the boot script resolved before any script of ours ran, if it did */
const bootResolved = (): 'light' | 'dark' | null => {
  if (typeof document === 'undefined') return null
  const mode = document.documentElement.dataset['mode']
  return mode === 'light' || mode === 'dark' ? mode : null
}

/** the root attributes owned by the product's resolved theme */
const applyMode = (mode: 'light' | 'dark') => {
  const root = document.documentElement
  root.dataset['mode'] = mode
  root.dataset['mantineColorScheme'] = mode
  root.classList.toggle('dark', mode === 'dark')
  root.style.colorScheme = mode
}

// A document a server drew knows what was chosen, where this browser has said so
// (`drawn`), and never what the system prefers. So the page's first frame says the
// same as its html while it hydrates, and a system that prefers dark follows straight
// after (docs/adr/0012-rsc-data-mode.md). The colours are right from the first frame
// regardless: they follow the root, which the boot script marked before anything was
// drawn. What waits is only what a component draws differently by a scheme nobody
// chose, such as an icon.

export function ThemeProvider({
  drawn = 'system',
  children,
}: {
  /** the choice the document was drawn for, as this browser told the server */
  drawn?: ThemeChoice | undefined
  children: ReactNode
}) {
  const [hydrating, setHydrating] = useState(true)
  useEffect(() => {
    // Adopt browser preferences without abandoning code-split server HTML.
    // The document boot script owns the root scheme until this commits.
    startTransition(() => setHydrating(false))
  }, [])
  const [choice, setChoiceState] = useState<ThemeChoice>(storedChoice)
  const [systemDark, setSystemDark] = useState(() => {
    // the boot script already answered the system's preference for this
    // page; a choice of one's own does not tell us what the system prefers
    const boot = choice === 'system' ? bootResolved() : null
    return boot === null ? systemPrefersDark() : boot === 'dark'
  })

  // following the system means following it as it changes, not only at boot
  useEffect(() => {
    const media = window.matchMedia('(prefers-color-scheme: dark)')
    const onChange = (event: MediaQueryListEvent) => setSystemDark(event.matches)
    media.addEventListener('change', onChange)
    return () => media.removeEventListener('change', onChange)
  }, [])

  const resolved = choice === 'system' ? (systemDark ? 'dark' : 'light') : choice

  // before the browser paints, and all three at once: a root that says
  // dark one way and light another paints a light page under a dark chrome.
  // Not while hydrating: the boot script already marked the root with the
  // scheme the reader has, and the server's guess must not overwrite it.
  useLayoutEffect(() => {
    if (hydrating) return
    const root = document.documentElement
    applyMode(resolved)
    // the browser's own chrome - Safari's tab bar, iOS's status bar - takes
    // the page's colour from here; it follows the ground token, whichever
    // scheme is on, so a switch made in the page reaches the chrome too
    const ground = getComputedStyle(root).getPropertyValue('--q-background').trim()
    if (ground !== '') {
      for (const meta of document.querySelectorAll('meta[name="theme-color"]')) {
        meta.setAttribute('content', ground)
      }
    }
  }, [resolved, hydrating])

  // A change of theme as one crossfade of the whole page rather than every
  // colour snapping at once: the browser pictures the page before, the new
  // scheme goes on the root inside the update - synchronously, because the
  // page does not render while the browser waits, so a frame awaited there
  // never comes and the transition times out with the page frozen - and the
  // browser fades between the two. Where it cannot, or where motion is not
  // wanted, the colours simply change.
  const setChoice = useCallback(
    (next: ThemeChoice) => {
      try {
        window.localStorage.setItem(THEME_KEY, next)
        // the next document is drawn by it
        document.cookie = themeCookie(next)
      } catch {
        // the choice still applies to this page; it will not be remembered
      }
      const start = (
        document as Document & {
          startViewTransition?: (update: () => void) => unknown
        }
      ).startViewTransition
      if (start === undefined || window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
        setChoiceState(next)
        return
      }
      start.call(document, () => {
        applyMode(next === 'system' ? (systemDark ? 'dark' : 'light') : next)
        setChoiceState(next)
      })
    },
    [systemDark],
  )

  const value = useMemo<ThemeState>(
    () =>
      hydrating
        ? { choice: drawn, resolved: drawn === 'dark' ? 'dark' : 'light', setChoice }
        : { choice, resolved, setChoice },
    [hydrating, drawn, choice, resolved, setChoice],
  )
  return <ThemeContext value={value}>{children}</ThemeContext>
}

export function useTheme(): ThemeState {
  const context = use(ThemeContext)
  if (!context) throw new Error('useTheme must be used inside a ThemeProvider')
  return context
}
