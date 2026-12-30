'use client'
import { useEffect, type ReactNode } from 'react'
import { preload } from 'react-dom'
import type { SupportedLocale } from '@qualy/i18n-contract'
import { earlyColumnWidths } from '@qualy/ui/column-widths-boot'
import { earlyLayoutPreferences } from '@qualy/ui/layout-preference-spec'
import { keepSayingWidth, settleWidthScript, type DrawnFor } from '@qualy/ui/drawn-width'
import { DrawnWidth } from '@qualy/ui/use-mobile'
import { UiProvider } from '@qualy/ui/provider'
import { SheafOpening } from '@qualy/ui/sheaf/opening'
import { primaryFont } from '@qualy/ui/primary-font'
import { DocumentLocaleContext } from '@qualy/web-i18n'
import {
  RequestOfDocument,
  type ThemeChoice,
  ThemeProvider,
  useTheme,
  useHydrating,
} from '@qualy/web-runtime'
import { THEME_COOKIE } from '@qualy/web-runtime/theme-choice'
import { bootstrapMessages } from '@qualy/web-i18n/bootstrap'
import * as m from '@qualy/web-i18n/messages'
import { releases } from '../release.ts'
import { ReleaseRecoveryGate } from '../release-ui.tsx'
import { DOCUMENT_ENTRANCE_KEY } from '@qualy/web-runtime/document-entrance'
import { earlyDocumentScript } from './early-document.ts'
import { earlyPressesScript } from './early-presses.ts'
import {
  SESSION_CHANNEL,
  SESSION_NOTICE_COOKIE,
  SESSION_NOTICE_SECURE_COOKIE,
  SESSION_NOTICE_STORAGE_KEY,
} from '@qualy/ui-contract/session-notice'
import '../app.css'

/** the scheme the page starts in, decided before any script of ours ran */
const SESSION_NOTICE = [
  SESSION_NOTICE_COOKIE,
  SESSION_NOTICE_SECURE_COOKIE,
  SESSION_CHANNEL,
  SESSION_NOTICE_STORAGE_KEY,
] as const
/**
 * React holds what follows the html back until 300 ms after the first paint
 * (`$RT` in react-dom's Fizz runtime), so that several late parts of a page
 * come in together rather than one after another. A document here has one part
 * that follows, the page itself, and it is shown when it is there: the moment
 * it keeps for the wait is never kept. Where react stops asking for it, this
 * does nothing.
 */
const REVEAL_AT_ONCE = `Object.defineProperty(self,'$RT',{get:function(){},set:function(){},configurable:true});`

const EARLY_DOCUMENT = `${REVEAL_AT_ONCE}(function(){var root=document.documentElement;if(${settleWidthScript})return;if(!(${earlyDocumentScript})(root,${JSON.stringify(DOCUMENT_ENTRANCE_KEY)},${JSON.stringify(SESSION_NOTICE)},${JSON.stringify(THEME_COOKIE)}))return;${earlyLayoutPreferences};${earlyColumnWidths};${earlyPressesScript}(root)})()`

// Plain selectors and colors: even a browser that cannot load the app must
// be able to draw this explanation. The script only changes <html>, whose
// pre-paint attributes are already intentionally outside React's ownership.
const BROWSER_NOTICE_CSS = `
[data-redrawing] body { display: none; }
#qualy-press-held { position: fixed; z-index: 2147483000; box-sizing: border-box; pointer-events: none; background: rgb(128 128 128 / 0.18); animation: qualy-press-held 120ms ease-out, qualy-press-waits 850ms ease-in-out 250ms infinite alternate; }
@keyframes qualy-press-held { from { opacity: 0; } }
@keyframes qualy-press-waits { to { opacity: 0.42; } }
@media (prefers-reduced-motion: reduce) { #qualy-press-held { animation: none; } }
#qualy-browser-notice { display: none; }
[data-browser-unsupported] #root { display: none; }
[data-browser-unsupported] #qualy-browser-notice { display: flex; position: fixed; inset: 0; width: 100%; max-width: none; margin: 0; padding: 24px; flex-direction: column; align-items: center; justify-content: center; background: #fafafa; color: #1b1b1b; }
.qualy-browser-notice { box-sizing: border-box; width: 100%; max-width: 34rem; margin: 18vh auto 0; padding: 24px; font: 16px/1.6 system-ui, sans-serif; text-align: center; }
.qualy-browser-notice h1 { margin: 0 0 8px; font-size: 22px; font-weight: 600; }
.qualy-browser-notice p { margin: 0; }
.qualy-scripts-off { position: fixed; left: 12px; right: 12px; bottom: 12px; width: auto; margin: 0 auto; padding: 10px 14px; z-index: 100; border: 1px solid #ddd; border-radius: 8px; background: #fafafa; color: #1b1b1b; pointer-events: none; }
.qualy-scripts-off h1 { margin-bottom: 2px; font-size: 16px; }
`.replaceAll('\n', '')

const escapeNotice = (words: string) =>
  words.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')

/** Shared by a healthy document and its route error boundary. */
export function HtmlDocument({
  locale,
  releaseId,
  title,
  nonce,
  width,
  theme,
  requestId,
  children,
}: {
  locale: SupportedLocale
  releaseId: string
  title?: string | undefined
  nonce?: string | undefined
  /** the window this document is drawn for */
  width?: DrawnFor | undefined
  /** and the appearance its reader has chosen, as far as their browser has said */
  theme?: ThemeChoice | undefined
  /** the request it is drawn for, which is the number of what fails in it */
  requestId?: string | undefined
  children: ReactNode
}) {
  // The hint is for the document response, not for an already styled client route.
  if (import.meta.env.SSR)
    preload(primaryFont, { as: 'font', type: 'font/woff2', crossOrigin: 'anonymous' })
  return (
    <html
      lang={locale}
      data-locale={locale}
      data-release={releaseId}
      data-width={width?.said === true ? width.px : undefined}
      data-mantine-color-scheme="light"
      data-respect-reduced-motion="true"
      suppressHydrationWarning
    >
      <head>
        <meta charSet="UTF-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1.0, viewport-fit=cover" />
        <meta name="color-scheme" content="light dark" />
        <title>{title === undefined ? 'Qualy' : `${title} - Qualy`}</title>
        <link rel="icon" type="image/png" sizes="32x32" href="/favicon.png" />
        <link rel="icon" type="image/svg+xml" href="/favicon.svg" />
        <style>
          {
            '@layer theme, base, mantine, components, priority1, priority2, priority3, priority4, priority5;'
          }
        </style>
        <style>{BROWSER_NOTICE_CSS}</style>
        {/* Bootstrap belongs to document creation, never a client route render. */}
        <DocumentBootstrap nonce={nonce} />
        <WindowWidth />
        <HeardPresses />
        {/* The official runtime installs the new rules before disabling this
            first-paint sheet. Production uses the built entry stylesheet. */}
        {import.meta.env.DEV && (
          <>
            <link rel="stylesheet" href="/virtual:stylex.css" />
            <DevelopmentStyles />
          </>
        )}
      </head>
      <body>
        <aside id="qualy-browser-notice" className="qualy-browser-notice">
          <h1>{m.browser_unsupportedTitle({}, { locale })}</h1>
          <p>{m.browser_unsupportedHint({}, { locale })}</p>
        </aside>
        <noscript
          dangerouslySetInnerHTML={{
            __html: `<aside class="qualy-browser-notice qualy-scripts-off"><h1>${escapeNotice(m.browser_scriptsOffTitle({}, { locale }))}</h1><p>${escapeNotice(m.browser_scriptsOffHint({}, { locale }))}</p></aside>`,
          }}
        />
        <SheafOpening />
        <div id="root">
          <ReleaseRecoveryGate coordinator={releases} copy={bootstrapMessages}>
            <DocumentLocaleContext value={locale}>
              <DrawnWidth value={width}>
                <ThemeProvider drawn={theme}>
                  <WidgetBridge>
                    <RequestOfDocument id={requestId}>{children}</RequestOfDocument>
                  </WidgetBridge>
                </ThemeProvider>
              </DrawnWidth>
            </DocumentLocaleContext>
          </ReleaseRecoveryGate>
        </div>
      </body>
    </html>
  )
}

function DocumentBootstrap({ nonce }: { nonce: string | undefined }) {
  // Keep the hydration-only update local: updating HtmlDocument would interrupt
  // descendants whose client modules are still arriving during hydration.
  const hydrating = useHydrating()
  return hydrating ? (
    <script
      nonce={nonce}
      suppressHydrationWarning
      dangerouslySetInnerHTML={{ __html: EARLY_DOCUMENT }}
    />
  ) : null
}

/** a window made wider or narrower is the one the next document is drawn for */
function WindowWidth() {
  useEffect(keepSayingWidth, [])
  return null
}

/** from here on react hears what is pressed, and the page need not keep it (early-presses.ts) */
function HeardPresses() {
  useEffect(() => window.qualyPresses?.release(), [])
  return null
}

function DevelopmentStyles() {
  useEffect(() => {
    // Claim the first-paint resource before the runtime installs its live sheet.
    void import('virtual:stylex:runtime')
  }, [])
  return null
}

function WidgetBridge({ children }: { children: ReactNode }) {
  const { resolved } = useTheme()
  return <UiProvider scheme={resolved}>{children}</UiProvider>
}
