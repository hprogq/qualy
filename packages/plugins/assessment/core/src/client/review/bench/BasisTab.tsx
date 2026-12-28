import { lazy, type ReactNode, Suspense } from 'react'
import * as stylex from '@stylexjs/stylex'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { points } from '../../claims/words.ts'
import type { BasisDto, ReviewDto } from '../dto.ts'
import { useBasis } from './use-basis.ts'
import * as m from '#messages'

// What the claim is judged by: the rule its question states, what else the
// round agreed on, and the limits it stands under - how many a person may
// file, and how much their group counts for.

// a clause may have a table in it, which plain words never need
const Markdown = lazy(async () => {
  const { Markdown: component } = await import('@qualy/ui/markdown')
  return { default: component }
})

const styles = stylex.create({
  tab: { paddingBlockStart: 16, paddingBlockEnd: 16 },
  title: { margin: 0, fontSize: 13, lineHeight: '20px', fontWeight: 600 },
  rule: {
    margin: 0,
    marginBlockStart: 6,
    fontSize: { default: 14, [breakpoints.phone]: 15 },
    lineHeight: '22px',
    // a rule keeps the lines it was written in
    whiteSpace: 'pre-line',
    overflowWrap: 'anywhere',
    textWrap: 'pretty',
  },
  none: { color: tokens.mutedForeground },
  section: { marginBlockStart: 20 },
  list: { margin: 0, padding: 0, listStyleType: 'none' },
  point: {
    paddingBlock: 9,
    borderBlockStartWidth: { default: 1, ':first-child': 0 },
    borderBlockStartStyle: 'solid',
    borderBlockStartColor: tokens.divider,
    fontSize: { default: 14, [breakpoints.phone]: 15 },
    lineHeight: '22px',
    whiteSpace: 'pre-line',
    overflowWrap: 'anywhere',
    textWrap: 'pretty',
  },
  clause: { whiteSpace: 'normal' },
  clauseHead: {
    display: 'flex',
    alignItems: 'baseline',
    gap: 10,
    marginBlockEnd: 4,
    fontSize: { default: 13, [breakpoints.phone]: 14 },
    lineHeight: '20px',
  },
  clauseName: { flexShrink: 0, fontWeight: 600 },
  clauseSource: {
    minWidth: 0,
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
    color: tokens.mutedForeground,
  },
  limits: { margin: 0, marginBlockStart: 18 },
  limit: {
    display: 'flex',
    alignItems: 'baseline',
    gap: 14,
    paddingBlock: 8,
    borderBlockStartWidth: 1,
    borderBlockStartStyle: 'solid',
    borderBlockStartColor: tokens.divider,
    fontSize: { default: 13.5, [breakpoints.phone]: 14 },
    lineHeight: '20px',
  },
  name: { flexShrink: 0, maxWidth: '55%', color: tokens.mutedForeground },
  says: { minWidth: 0, margin: 0, marginInlineStart: 'auto', textAlign: 'end' },
  full: { color: tokens.warningForeground },
})

function Limit({ name, children }: { name: string; children: ReactNode }) {
  return (
    <div {...stylex.props(styles.limit)}>
      <dt {...stylex.props(styles.name)}>{name}</dt>
      <dd {...stylex.props(styles.says)}>{children}</dd>
    </div>
  )
}

/** points of one kind, or the clauses, under what they are called */
function Texts({ title, texts }: { title: string; texts: readonly BasisDto[] }) {
  if (texts.length === 0) return null
  return (
    <section {...stylex.props(styles.section)}>
      <h3 {...stylex.props(styles.title)}>{title}</h3>
      <ul {...stylex.props(styles.list)}>
        {texts.map(({ id, kind, name, source, text }) => (
          <li
            key={id}
            data-basis={kind}
            {...stylex.props(styles.point, kind === 'clause' && styles.clause)}
          >
            {(name !== null || source !== null) && (
              <div {...stylex.props(styles.clauseHead)}>
                {name !== null && <span {...stylex.props(styles.clauseName)}>{name}</span>}
                {source !== null && (
                  <span title={source} {...stylex.props(styles.clauseSource)}>
                    {source}
                  </span>
                )}
              </div>
            )}
            {kind === 'clause' ? (
              <Suspense fallback={text}>
                <Markdown>{text}</Markdown>
              </Suspense>
            ) : (
              text
            )}
          </li>
        ))}
      </ul>
    </section>
  )
}

export function BasisTab({ review }: { review: ReviewDto }) {
  const { context } = review
  const texts = useBasis(review)
  if (context === null) return null
  const of = (kind: BasisDto['kind']) => texts.filter((one) => one.kind === kind)
  const { worth, basis } = context
  const { materialRange: range, maxEntries, approved } = worth
  // approving this one would take the last of them
  const last = maxEntries !== null && approved >= maxEntries - 1
  return (
    <div data-testid="bench-basis" {...stylex.props(styles.tab)}>
      <h3 {...stylex.props(styles.title)}>{m.entry_basis()}</h3>
      <p {...stylex.props(styles.rule, basis === null && styles.none)}>
        {basis ?? m.bench_noBasis()}
      </p>
      <Texts title={m.bench_conditions()} texts={of('condition')} />
      <Texts title={m.bench_methods()} texts={of('method')} />
      <Texts title={m.bench_clauses()} texts={of('clause')} />
      <dl {...stylex.props(styles.limits)}>
        <Limit name={m.bench_range()}>
          {m.table_between({ least: range.start, most: range.end })}
        </Limit>
        <Limit name={m.bench_mostClaims()}>
          {maxEntries === null ? (
            m.bench_noLimit()
          ) : (
            <span {...stylex.props(last && styles.full)}>
              {m.bench_mostClaimsSaid({ most: maxEntries, approved })}
            </span>
          )}
        </Limit>
        {worth.groups.map(({ name, cap }, index) => (
          <Limit key={index} name={m.bench_groupMost({ group: name })}>
            {cap === null ? m.bench_noLimit() : m.entries_points({ value: points(cap) })}
          </Limit>
        ))}
      </dl>
    </div>
  )
}
