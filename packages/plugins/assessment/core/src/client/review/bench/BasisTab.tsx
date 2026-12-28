import { type ReactNode, useCallback, useLayoutEffect, useMemo, useState } from 'react'
import * as stylex from '@stylexjs/stylex'
import { ChevronDownIcon } from 'lucide-react'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { UiSlot } from '@qualy/web-runtime'
import {
  type BasisUse,
  type ReviewBasisPage,
  type ReviewBasisPart,
  reviewBasisSlot,
  type ReviewPiece,
} from '../../../surfaces.ts'
import { points, titleOf } from '../../claims/words.ts'
import type { ReviewDto } from '../dto.ts'
import { usesOf } from './basis-uses.ts'
import { BasisPage } from './BasisPage.tsx'
import { HintMark, Sparkle } from './HintMarks.tsx'
import type { Hints } from './hints.ts'
import * as m from '#messages'

// What the claim is judged by: the rule its question states, whatever other
// plugins keep of it, and the limits it stands under - how many a person may
// file, and how much their group counts for.

const styles = stylex.create({
  tab: { paddingBlockStart: 16, paddingBlockEnd: 16 },
  away: { display: 'none' },
  part: {
    marginBlockStart: 16,
    paddingBlockStart: 14,
    borderBlockStartWidth: 1,
    borderBlockStartStyle: 'solid',
    borderBlockStartColor: tokens.divider,
    fontSize: { default: 14, [breakpoints.phone]: 15 },
    lineHeight: '22px',
  },
  head: {
    display: 'flex',
    minHeight: { default: 24, [breakpoints.phone]: 32 },
    alignItems: 'center',
    gap: 8,
  },
  title: {
    margin: 0,
    fontSize: { default: 13, [breakpoints.phone]: 14 },
    lineHeight: '20px',
    fontWeight: 600,
  },
  tools: { display: 'flex', alignItems: 'center', gap: 4, marginInlineStart: 'auto' },
  more: {
    display: 'inline-flex',
    minHeight: { default: 24, [breakpoints.phone]: 40 },
    alignItems: 'center',
    gap: 3,
    marginInlineStart: 'auto',
    marginInlineEnd: -5,
    paddingInline: 5,
    borderRadius: 6,
    fontSize: 13,
    lineHeight: '18px',
    color: { default: tokens.surfaceMutedForeground, ':hover': tokens.foreground },
    backgroundColor: { default: 'transparent', ':hover': tokens.hoverSurface },
    outline: 'none',
    boxShadow: { default: 'none', ':focus-visible': `0 0 0 2px ${tokens.focusRing}` },
    cursor: 'pointer',
  },
  glyph: { width: 14, height: 14 },
  turned: { rotate: '180deg' },
  rule: {
    margin: 0,
    marginBlockStart: 3,
    fontSize: { default: 14, [breakpoints.phone]: 15 },
    lineHeight: '22px',
    // a rule keeps the lines it was written in
    whiteSpace: 'pre-line',
    overflowWrap: 'anywhere',
    textWrap: 'pretty',
  },
  folded: {
    display: '-webkit-box',
    WebkitBoxOrient: 'vertical',
    WebkitLineClamp: 2,
    overflow: 'hidden',
  },
  none: { color: tokens.mutedForeground },
  used: {
    display: 'grid',
    width: 16,
    height: { default: 22, [breakpoints.phone]: 23 },
    placeItems: 'center',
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

/** the rule on the question: its first lines, and the rest at a press */
function Rule({ basis }: { basis: string | null }) {
  const [whole, setWhole] = useState(false)
  const [text, setText] = useState<HTMLParagraphElement | null>(null)
  const [more, setMore] = useState(false)
  useLayoutEffect(() => {
    if (text === null || whole) return
    const look = () => setMore(text.scrollHeight > text.clientHeight + 1)
    look()
    const watched = new ResizeObserver(look)
    watched.observe(text)
    return () => watched.disconnect()
  }, [text, whole, basis])
  return (
    <section>
      <div {...stylex.props(styles.head)}>
        <h3 {...stylex.props(styles.title)}>{m.entry_basis()}</h3>
        {(more || whole) && (
          <button
            type="button"
            aria-expanded={whole}
            onClick={() => setWhole(!whole)}
            {...stylex.props(styles.more)}
          >
            {(whole ? m.bench_foldRule : m.bench_wholeRule)()}
            <ChevronDownIcon aria-hidden {...stylex.props(styles.glyph, whole && styles.turned)} />
          </button>
        )}
      </div>
      <p
        ref={setText}
        {...stylex.props(styles.rule, !whole && styles.folded, basis === null && styles.none)}
      >
        {basis ?? m.bench_noBasis()}
      </p>
    </section>
  )
}

const Part = ({ name, tools, children }: ReviewBasisPart) => (
  <section aria-label={name} {...stylex.props(styles.part)}>
    <div {...stylex.props(styles.head)}>
      <h3 {...stylex.props(styles.title)}>{name}</h3>
      {tools !== undefined && <div {...stylex.props(styles.tools)}>{tools}</div>}
    </div>
    {children}
  </section>
)
const part = (own: ReviewBasisPart) => <Part {...own} />

const TONES = { met: 'same', unmet: 'odd', unclear: 'unsaid' } as const
const mark = (use: BasisUse) =>
  use === 'used' ? (
    <span role="img" aria-label={m.bench_hintUsed()} {...stylex.props(styles.used)}>
      <Sparkle />
    </span>
  ) : (
    <HintMark tone={TONES[use]} />
  )

export function BasisTab({
  review,
  hints,
  changes,
  opened,
  onOpen,
}: {
  review: ReviewDto
  hints: Hints | null
  /** another number each time what the round is judged by was changed */
  changes: number
  /** what of it lies open where the papers lie */
  opened: string | null
  onOpen: (piece: ReviewPiece) => void
}) {
  const { context, id, batchId, itemId, itemTitle, name } = review
  const [host, setHost] = useState<HTMLDivElement | null>(null)
  /** one part has the whole of the tab */
  const [paged, setPaged] = useState(false)
  const uses = useMemo(() => usesOf(hints), [hints])
  const page = useCallback(
    (own: ReviewBasisPage) => <BasisPage {...own} host={host} onHere={setPaged} />,
    [host],
  )
  if (context === null) return null
  const { worth, basis } = context
  const { materialRange: range, maxEntries, approved } = worth
  // approving this one would take the last of them
  const last = maxEntries !== null && approved >= maxEntries - 1
  return (
    <div data-testid="bench-basis">
      <div {...stylex.props(styles.tab, paged && styles.away)}>
        <Rule key={itemId} basis={basis} />
        <UiSlot
          token={reviewBasisSlot}
          context={{
            instanceId: id,
            batchId,
            item: { id: itemId, title: itemTitle },
            called: name.length === 0 ? null : titleOf(name, itemTitle),
            uses,
            mark,
            changes,
            part,
            page,
            opened,
            open: onOpen,
          }}
        />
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
          {worth.groups.map(({ name: group, cap }, index) => (
            <Limit key={index} name={m.bench_groupMost({ group })}>
              {cap === null ? m.bench_noLimit() : m.entries_points({ value: points(cap) })}
            </Limit>
          ))}
        </dl>
      </div>
      <div ref={setHost} />
    </div>
  )
}
