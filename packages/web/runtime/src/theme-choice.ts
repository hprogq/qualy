// Which appearance this browser was told to use (docs/adr/0012-rsc-data-mode.md).
//
// It is kept in the browser's storage, where the first script of every page reads it
// before anything is painted, and said to the server in a cookie, as the width of the
// window and the time zone are. The colours need no server: they follow the root. What
// does is whatever says which of them was chosen, and that was drawn as nobody's choice
// until the page had taken over.
//
// Free of React and of the browser: the server reads a request with it.

export type ThemeChoice = 'light' | 'dark' | 'system'

export const THEME_KEY = 'qualy.theme'
export const THEME_COOKIE = 'qualy-theme'

/** what was chosen, where somebody chose: anything else is the system's to say */
export const themeChoiceOf = (said: string | null | undefined): ThemeChoice =>
  said === 'light' || said === 'dark' ? said : 'system'

/** what a browser keeps of it for the server; the first script of a page writes the same (early-document.ts) */
export const themeCookie = (choice: ThemeChoice): string =>
  `${THEME_COOKIE}=${choice}; Path=/; Max-Age=31536000; SameSite=Lax`
