// The last usable screen must not need the application stylesheet, its
// widget provider, web fonts, or JavaScript. Both the router and the raw
// document use the same deliberately small, scoped stylesheet.
//
// It restates the product's own tokens (@qualy/ui styles/tokens.css), its error
// state and its buttons - 36 px tall, 12 px in, 8 px corners, the medium weight -
// for this page has to look exactly like the product's, without its sheet: the
// room above and below one part to two, the problem number at the foot of the
// screen after the room below the message and a little apart from it. Every document
// brings it along (last-resort.ts), so nothing is explained inside it.
import type { SupportedLocale } from '@qualy/i18n-contract'
import * as m from '@qualy/web-i18n/messages'
import { renderRequestId } from '@qualy/web-runtime/render-network-error'

const LOOK = `
[data-qualy-emergency] {
  --error-foreground: oklch(0.21 0.006 80);
  --error-background: oklch(0.99 0.001 80);
  --error-muted: oklch(0.52 0.003 80);
  --error-border: oklch(0 0 0 / 0.1);
  --error-input: oklch(1 0 0);
  --error-primary: oklch(0.21 0.006 80);
  --error-primary-foreground: oklch(0.985 0.003 80);
  box-sizing: border-box;
  display: flex;
  flex-direction: column;
  align-items: center;
  width: 100%;
  min-height: 100vh;
  min-height: 100dvh;
  padding: 40px 24px;
  color: var(--error-foreground);
  background: var(--error-background);
  font: 14px/1.5 'Inter', 'Inter stand-in', sans-serif;
  text-align: center;
}
[data-qualy-emergency]::before { content: ''; flex: 1 1 0; }
[data-qualy-emergency]::after { content: ''; flex: 2 1 0; }
html[data-mode="dark"] [data-qualy-emergency] {
  --error-foreground: oklch(0.93 0.004 80);
  --error-background: oklch(0.17 0.006 80);
  --error-muted: oklch(0.65 0.005 80);
  --error-border: oklch(1 0 0 / 0.1);
  --error-input: oklch(1 0 0 / 15%);
  --error-primary: oklch(0.93 0.004 80);
  --error-primary-foreground: oklch(0.17 0.006 80);
}
@media (prefers-color-scheme: dark) {
  html:not([data-mode="light"]) [data-qualy-emergency] {
    --error-foreground: oklch(0.93 0.004 80);
    --error-background: oklch(0.17 0.006 80);
    --error-muted: oklch(0.65 0.005 80);
    --error-border: oklch(1 0 0 / 0.1);
    --error-input: oklch(1 0 0 / 15%);
    --error-primary: oklch(0.93 0.004 80);
    --error-primary-foreground: oklch(0.17 0.006 80);
  }
}
[data-qualy-emergency] [data-slot="resource-state"] {
  display: flex;
  flex-direction: column;
  align-items: center;
  width: 100%;
  max-width: 28rem;
  gap: 8px;
}
[data-qualy-emergency] [data-emergency-mark] {
  display: block;
  flex-shrink: 0;
  width: 36px;
  height: 36px;
  margin-bottom: 8px;
  color: color-mix(in oklab, var(--error-muted) 75%, transparent);
}
[data-qualy-emergency] h1 {
  margin: 0;
  font-size: 20px;
  font-weight: 600;
  line-height: 1.4;
  outline: none;
  text-wrap: balance;
  overflow-wrap: anywhere;
}
[data-qualy-emergency] p {
  margin: 0;
  max-width: 26rem;
  color: var(--error-muted);
  font-size: 14px;
  line-height: 1.6;
  text-wrap: pretty;
  overflow-wrap: anywhere;
}
[data-qualy-emergency] [data-emergency-actions] {
  display: flex;
  flex-wrap: wrap;
  justify-content: center;
  gap: 8px;
  margin-top: 12px;
}
[data-qualy-emergency] [data-emergency-actions] > * {
  box-sizing: border-box;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  height: 36px;
  gap: 6px;
  padding: 0 12px;
  border: 1px solid var(--error-border);
  border-radius: 8px;
  color: var(--error-foreground);
  background: color-mix(in oklab, var(--error-input) 30%, transparent);
  font: inherit;
  font-size: 14px;
  font-weight: 500;
  line-height: 1;
  white-space: nowrap;
  text-decoration: none;
  cursor: pointer;
}
[data-qualy-emergency] [data-emergency-actions] > :hover {
  background: color-mix(in oklab, var(--error-input) 50%, transparent);
}
[data-qualy-emergency] [data-emergency-primary] {
  border-color: transparent;
  background: var(--error-primary);
  color: var(--error-primary-foreground);
}
[data-qualy-emergency] [data-emergency-actions] > [data-emergency-primary]:hover {
  background: color-mix(in oklab, var(--error-primary) 80%, transparent);
}
[data-qualy-emergency] [data-emergency-actions] > :focus-visible { outline-offset: 3px; }
[data-qualy-emergency] > [data-problem-reference] {
  order: 1;
  max-width: 100%;
  margin-top: 24px;
  color: var(--error-muted);
  font-size: 12px;
  overflow-wrap: anywhere;
}
[data-problem-reference] code { user-select: all; cursor: text; }
@media (max-width: 767.98px) {
  [data-qualy-emergency] { padding-inline: 16px; }
  [data-qualy-emergency] [data-emergency-actions] { width: 100%; flex-direction: column; align-items: stretch; }
}
`

/** and what only a page with its scripts does: tries again where it stands, and copies the number */
export const emergencyCss = `${LOOK}
[data-qualy-emergency] [data-emergency-actions] > [aria-busy="true"] {
  opacity: .65;
  cursor: wait;
}
[data-qualy-emergency] [aria-busy="true"] svg { animation: qualy-emergency-spin .8s linear infinite; }
[data-qualy-emergency] [data-retry-shake="0"] { animation: qualy-emergency-shake-a .32s ease-out; }
[data-qualy-emergency] [data-retry-shake="1"] { animation: qualy-emergency-shake-b .32s ease-out; }
@keyframes qualy-emergency-spin { to { transform: rotate(360deg); } }
@keyframes qualy-emergency-shake-a { 25% { transform: translateX(-5px); } 55% { transform: translateX(4px); } 80% { transform: translateX(-2px); } }
@keyframes qualy-emergency-shake-b { 25% { transform: translateX(-5px); } 55% { transform: translateX(4px); } 80% { transform: translateX(-2px); } }
@media (prefers-reduced-motion: reduce) {
  [data-qualy-emergency] [data-retry-shake], [data-qualy-emergency] [aria-busy="true"] svg { animation: none; }
}
[data-qualy-emergency] [data-problem-reference] button {
  border: 0;
  border-radius: 4px;
  background: transparent;
  color: inherit;
  cursor: pointer;
  padding: 4px;
  margin-inline-start: 4px;
  vertical-align: middle;
}
`

const escapeHtml = (text: string) =>
  text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')

/** what is told on it, in the reader's language */
export interface EmergencyWords {
  readonly locale: SupportedLocale
  readonly title: string
  readonly hint: string
  /** the number to quote for it */
  readonly number: string | undefined
  /** where home is; none where that is here, or where nothing answers there either */
  readonly home: string | undefined
}

/**
 * What is in the html of a page that says something went wrong, with nothing of the
 * product's in it: for a server that could not draw a document, and for a document
 * whose code did not come (last-resort.ts). Its ways out are plain links, which need
 * no script.
 */
export const emergencyPage = ({ locale, title, hint, number, home }: EmergencyWords): string => {
  const at = { locale }
  const words = {
    title: escapeHtml(title),
    hint: escapeHtml(hint),
    retry: escapeHtml(m.action_retry({}, at)),
    home: escapeHtml(m.action_goHome({}, at)),
    number: escapeHtml(m.load_problemId({}, at)),
  }
  const reference =
    number === undefined
      ? ''
      : `<div data-problem-reference>${words.number} <code>${escapeHtml(number)}</code></div>`
  const away = home === undefined ? '' : `<a href="${escapeHtml(home)}">${words.home}</a>`
  const look = LOOK.replaceAll(/\n\s*/g, '')
  return `<head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light dark"><title>${words.title} - Qualy</title><style>body{margin:0}${look}</style></head><body><main data-qualy-emergency><div data-slot="resource-state"><svg data-emergency-mark aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M10.3 4.5 2.4 18a2 2 0 0 0 1.7 3h15.8a2 2 0 0 0 1.7-3L13.7 4.5a2 2 0 0 0-3.4 0Z"/><path d="M12 9v4m0 4h.01"/></svg><h1 tabindex="-1">${words.title}</h1><p>${words.hint}</p><nav data-emergency-actions><a href="" data-emergency-primary>${words.retry}</a>${away}</nav></div>${reference}</main></body>`
}

/** A document response when the renderer could not produce a router payload. */
export function unavailableDocument(
  locale: SupportedLocale,
  method: string,
  requestId: string,
): Response {
  const at = { locale }
  const page = emergencyPage({
    locale,
    title: m.load_unavailableTitle({}, at),
    hint: m.load_unavailableHint({}, at),
    number: renderRequestId(requestId),
    home: undefined,
  })
  return new Response(
    method === 'HEAD' ? null : `<!doctype html><html lang="${locale}">${page}</html>`,
    {
      status: 503,
      headers: {
        'cache-control': 'private, no-store',
        'content-type': 'text/html; charset=utf-8',
        'x-content-type-options': 'nosniff',
      },
    },
  )
}
