import * as stylex from '@stylexjs/stylex'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { useArrival } from '@qualy/ui/use-arrival'
import { PageLink } from '@qualy/web-runtime'
import type { FoundCharter } from '../api.ts'
import { FoundWords } from '../kit/FoundWords.tsx'
import { clauseName } from '../charter/clause-names.ts'
import * as m from '#messages'

// What was looked for in all of the library: the charters that have it, each
// with the clauses it stands in, and a press on one of those opens the charter
// where it stands.

const styles = stylex.create({
  sums: {
    boxSizing: 'border-box',
    margin: 0,
    paddingBlock: 9,
    paddingInline: { default: 28, [breakpoints.phone]: 16 },
    borderBlockEndWidth: 1,
    borderBlockEndStyle: 'solid',
    borderBlockEndColor: tokens.border,
    fontSize: 13,
    lineHeight: '22px',
    color: tokens.surfaceMutedForeground,
    backgroundColor: { default: tokens.surfaceInset, [breakpoints.phone]: 'transparent' },
    fontVariantNumeric: 'tabular-nums',
  },
  charter: {
    paddingBlock: '14px 15px',
    paddingInline: { default: 28, [breakpoints.phone]: 16 },
    borderBlockEndWidth: 1,
    borderBlockEndStyle: 'solid',
    borderBlockEndColor: tokens.divider,
  },
  head: {
    display: 'flex',
    flexWrap: { default: 'nowrap', [breakpoints.phone]: 'wrap' },
    alignItems: 'baseline',
    columnGap: 10,
    margin: 0,
    fontSize: 14.5,
    lineHeight: '24px',
    fontWeight: 600,
  },
  gone: { color: tokens.mutedForeground },
  code: { flexShrink: 0, fontSize: 13, fontWeight: 400, color: tokens.mutedForeground },
  link: {
    minWidth: 0,
    borderRadius: 4,
    color: 'inherit',
    textDecoration: { default: 'none', ':hover': 'underline' },
    textUnderlineOffset: 3,
    outline: 'none',
    boxShadow: { default: 'none', ':focus-visible': `0 0 0 2px ${tokens.focusRing}` },
  },
  hits: {
    display: 'grid',
    gridTemplateColumns: {
      default: 'minmax(0, 150px) minmax(0, 1fr)',
      [breakpoints.phone]: 'minmax(0, 1fr)',
    },
    columnGap: 14,
    margin: 0,
    marginBlockStart: 5,
    fontSize: 14,
    lineHeight: '23px',
  },
  hit: {
    display: 'grid',
    gridColumn: '1 / -1',
    gridTemplateColumns: 'subgrid',
    marginInline: -8,
    paddingBlock: 2,
    paddingInline: 8,
    borderRadius: 7,
    color: tokens.surfaceMutedForeground,
    textDecoration: 'none',
    backgroundColor: { default: 'transparent', ':hover': tokens.hoverSurface },
    outline: 'none',
    boxShadow: { default: 'none', ':focus-visible': `inset 0 0 0 2px ${tokens.focusRing}` },
  },
  where: {
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
    color: tokens.mutedForeground,
  },
  says: {
    minWidth: 0,
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: { default: 'nowrap', [breakpoints.phone]: 'normal' },
    color: tokens.foreground,
  },
  rest: {
    gridColumn: { default: '2', [breakpoints.phone]: '1' },
    justifySelf: 'start',
    marginBlockStart: 2,
    fontSize: 13,
    color: tokens.surfaceMutedForeground,
  },
})

export function FoundCharters({
  charters,
  total,
  clauses,
  words,
  search,
}: {
  readonly charters: readonly FoundCharter[]
  /** how many there are of both, over every page */
  readonly total: number
  readonly clauses: number
  readonly words: readonly string[]
  /** as somebody typed it, which their next page goes on with */
  readonly search: string
}) {
  const arrival = useArrival()
  return (
    <>
      <p role="status" {...stylex.props(styles.sums)}>
        {clauses === 0
          ? m.found_charters({ count: total })
          : m.found_clauses({ charters: total, clauses })}
      </p>
      <div data-testid="found" {...stylex.props(arrival)}>
        {charters.map(({ id, title, code, withdrawn, clauses: hits, many }) => (
          <section key={id} data-testid="found-charter" {...stylex.props(styles.charter)}>
            <h3 {...stylex.props(styles.head, withdrawn && styles.gone)}>
              <PageLink
                page="assessment-basis/charter"
                params={{ charterId: id }}
                className={stylex.props(styles.link).className}
              >
                <FoundWords text={title} words={words} />
              </PageLink>
              {code !== null && (
                <span {...stylex.props(styles.code)}>
                  <FoundWords text={code} words={words} />
                </span>
              )}
              {withdrawn && <span {...stylex.props(styles.code)}>{m.charter_withdrawn()}</span>}
            </h3>
            {hits.length > 0 && (
              <div {...stylex.props(styles.hits)}>
                {hits.map(({ id: clause, words: said, ...called }) => (
                  <PageLink
                    key={clause}
                    page="assessment-basis/charter"
                    params={{ charterId: id }}
                    search={{ clause, find: search }}
                    data-testid="found-clause"
                    className={stylex.props(styles.hit).className}
                  >
                    <span {...stylex.props(styles.where)}>{clauseName(called)}</span>
                    <span {...stylex.props(styles.says)}>
                      <FoundWords text={said} words={words} />
                    </span>
                  </PageLink>
                ))}
                {many > hits.length && (
                  <PageLink
                    page="assessment-basis/charter"
                    params={{ charterId: id }}
                    search={{ find: search }}
                    className={stylex.props(styles.link, styles.rest).className}
                  >
                    {m.found_rest({ count: many - hits.length })}
                  </PageLink>
                )}
              </div>
            )}
          </section>
        ))}
      </div>
    </>
  )
}
