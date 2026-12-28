import * as stylex from '@stylexjs/stylex'
import { supportedLocales } from '@qualy/i18n-contract'
import { Button } from '@qualy/ui/button'
import { Input } from '@qualy/ui/input'
import { waveAt, Words } from '@qualy/ui/outline'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { layout } from '@qualy/ui/theme/layout.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { localeNames } from '@qualy/web-i18n'
import type { TermView } from '../api.ts'
import type { TermDrafts } from './use-term-drafts.ts'
import * as m from '#messages'

// A term beside the words it goes by: a line to each language there is, so
// that another language is another line and nothing else.

const PHONE = '@container folio (max-width: 759.98px)'
const COLUMNS = '88px minmax(0, 1fr) minmax(96px, 150px)'

const styles = stylex.create({
  head: {
    position: 'sticky',
    insetBlockStart: 0,
    zIndex: 1,
    display: { default: 'grid', [PHONE]: 'none', [breakpoints.phone]: 'none' },
    gridTemplateColumns: 'minmax(180px, 300px) minmax(0, 1fr)',
    columnGap: 32,
    height: 38,
    alignItems: 'center',
    paddingInline: 28,
    borderBlockEndWidth: 1,
    borderBlockEndStyle: 'solid',
    borderBlockEndColor: tokens.border,
    fontSize: 13,
    fontWeight: 500,
    backgroundColor: tokens.surfaceInset,
  },
  columns: { display: 'grid', gridTemplateColumns: COLUMNS, columnGap: 16 },
  term: {
    display: 'grid',
    gridTemplateColumns: {
      default: 'minmax(180px, 300px) minmax(0, 1fr)',
      [PHONE]: 'minmax(0, 1fr)',
      [breakpoints.phone]: 'minmax(0, 1fr)',
    },
    columnGap: 32,
    rowGap: 14,
    paddingBlock: 18,
    paddingInline: { default: 28, [breakpoints.phone]: layout.pageGutter },
    borderBlockEndWidth: 1,
    borderBlockEndStyle: 'solid',
    borderBlockEndColor: tokens.divider,
    fontSize: 14,
    lineHeight: '22px',
  },
  about: { minWidth: 0 },
  name: { margin: 0, fontSize: 15, lineHeight: '22px', fontWeight: 600 },
  says: {
    margin: 0,
    marginBlockStart: 4,
    fontSize: 13,
    lineHeight: '20px',
    color: tokens.surfaceMutedForeground,
  },
  seen: {
    margin: 0,
    marginBlockStart: 8,
    fontSize: 13,
    lineHeight: '20px',
    color: tokens.mutedForeground,
  },
  back: { marginBlockStart: 6, marginInlineStart: -10 },
  words: { display: 'flex', minWidth: 0, flexDirection: 'column', gap: 10 },
  line: {
    display: 'grid',
    gridTemplateColumns: { default: COLUMNS, [breakpoints.phone]: 'minmax(0, 1fr)' },
    alignItems: 'center',
    columnGap: 16,
    rowGap: 5,
  },
  tongue: { color: tokens.surfaceMutedForeground },
  own: {
    minWidth: 0,
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
    fontSize: 13,
    color: tokens.mutedForeground,
  },
  // the field is there whatever goes into it
  box: {
    boxSizing: 'border-box',
    height: { default: 36, [breakpoints.phone]: 44 },
    borderWidth: 1,
    borderStyle: 'solid',
    borderColor: tokens.border,
    borderRadius: tokens.radiusMd,
  },
  // a heading says it over the column; without one the line says it itself
  ownIs: { display: { default: 'none', [PHONE]: 'inline', [breakpoints.phone]: 'inline' } },
})

export function TermsHead() {
  return (
    <div aria-hidden {...stylex.props(styles.head)}>
      <span>{m.column_term()}</span>
      <span {...stylex.props(styles.columns)}>
        <span>{m.column_language()}</span>
        <span>{m.column_word()}</span>
        <span>{m.column_default()}</span>
      </span>
    </div>
  )
}

export function TermLines({ term, drafts }: { term: TermView; drafts: TermDrafts }) {
  const chosen = supportedLocales.some((locale) => drafts.wordOf(term, locale).trim() !== '')
  return (
    <section
      aria-label={term.label}
      data-testid="term"
      data-term={term.id}
      {...stylex.props(styles.term)}
    >
      <div {...stylex.props(styles.about)}>
        <h3 {...stylex.props(styles.name)}>{term.label}</h3>
        {term.description !== null && <p {...stylex.props(styles.says)}>{term.description}</p>}
        {term.seenIn !== null && (
          <p {...stylex.props(styles.seen)}>{m.terminology_seenIn({ places: term.seenIn })}</p>
        )}
        {chosen && (
          <Button
            variant="ghost"
            size="sm"
            disabled={drafts.saving}
            onClick={() => drafts.reset(term)}
            className={stylex.props(styles.back).className}
          >
            {m.terminology_reset()}
          </Button>
        )}
      </div>
      <div {...stylex.props(styles.words)}>
        {supportedLocales.map((locale) => {
          const own = term.defaults[locale] ?? ''
          return (
            <label key={locale} lang={locale} {...stylex.props(styles.line)}>
              <span {...stylex.props(styles.tongue)}>{localeNames[locale]}</span>
              <Input
                value={drafts.wordOf(term, locale)}
                placeholder={own}
                maxLength={term.maxLength}
                disabled={drafts.saving}
                data-moved={drafts.isMoved(term, locale) || undefined}
                onChange={(event) => drafts.write(term, locale, event.currentTarget.value)}
              />
              <span title={own} {...stylex.props(styles.own)}>
                <span {...stylex.props(styles.ownIs)}>{m.terminology_defaultIs()}</span>
                {own}
              </span>
            </label>
          )
        })}
      </div>
    </section>
  )
}

/**
 * The terms before their words are here, each with a line to every language. How many
 * there are is known on every page, and no more of them are drawn: a reader took the
 * languages that stood there again and again for a page drawn twice.
 */
export function TermsWait({ terms }: { terms: number }) {
  return (
    <div aria-hidden>
      {Array.from({ length: terms }, (_, at) => (
        <div key={at} {...stylex.props(styles.term, waveAt(at))}>
          <div {...stylex.props(styles.about)}>
            <Words w={[64, 88, 72][at % 3]!} h={12} xstyle={styles.name} />
            <Words w={[168, 140, 184][at % 3]!} h={9} xstyle={styles.says} />
            <Words w={[196, 164, 212][at % 3]!} h={9} xstyle={styles.seen} />
          </div>
          <div {...stylex.props(styles.words)}>
            {supportedLocales.map((locale) => (
              <div key={locale} lang={locale} {...stylex.props(styles.line)}>
                <span {...stylex.props(styles.tongue)}>{localeNames[locale]}</span>
                <span {...stylex.props(styles.box)} />
                <Words w={62} h={9} xstyle={styles.own} />
              </div>
            ))}
          </div>
        </div>
      ))}
    </div>
  )
}
