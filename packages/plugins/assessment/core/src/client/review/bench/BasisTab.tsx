import { type ReactNode, useCallback, useEffect, useLayoutEffect, useMemo, useState } from 'react'
import * as stylex from '@stylexjs/stylex'
import { ChevronDownIcon } from 'lucide-react'
import { hasTable, linesOf, Passage } from '@qualy/ui/passage'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { UiSlot } from '@qualy/web-runtime'
import {
  type BasisUse,
  type ReviewBasisPage,
  type ReviewBasisPart,
  type ReviewBasisPoint,
  reviewBasisSlot,
  type ReviewPiece,
} from '../../../surfaces.ts'
import { points } from '../../claims/words.ts'
import type { ReviewDto } from '../dto.ts'
import { foundOf } from './basis-uses.ts'
import { BasisPage } from './BasisPage.tsx'
import { calledOf } from './called.ts'
import { HintMark, Sparkle, type ShowSpots } from './HintMarks.tsx'
import type { Hints, HintTone } from './hints.ts'
import * as m from '#messages'

// What the claim is judged by, all of it to be seen: the rule its question
// states, whatever other plugins keep of it, each thing that has to hold with
// how it came out, and the limits the claim stands under. What has to be read
// at length opens where the papers lie.

const styles = stylex.create({
  away: { display: 'none' },
  part: {
    paddingBlock: '15px 14px',
    borderBlockEndWidth: { default: 1, ':last-child': 0 },
    borderBlockEndStyle: 'solid',
    borderBlockEndColor: tokens.divider,
    fontSize: { default: 14, [breakpoints.phone]: 16 },
    lineHeight: { default: '21px', [breakpoints.phone]: '25px' },
  },
  head: {
    display: 'flex',
    minHeight: { default: 18, [breakpoints.phone]: 24 },
    alignItems: 'center',
    gap: 6,
    marginBlockEnd: 7,
    color: tokens.mutedForeground,
  },
  title: {
    margin: 0,
    fontSize: { default: 12.5, [breakpoints.phone]: 14 },
    lineHeight: '18px',
    fontWeight: 500,
  },
  tools: {
    display: 'flex',
    alignItems: 'center',
    gap: 4,
    marginInlineStart: 'auto',
    fontSize: { default: 12.5, [breakpoints.phone]: 14 },
    lineHeight: '18px',
  },
  more: {
    display: 'inline-flex',
    minHeight: { default: 22, [breakpoints.phone]: 40 },
    alignItems: 'center',
    gap: 3,
    marginBlock: { default: -2, [breakpoints.phone]: -8 },
    marginInlineEnd: -5,
    paddingInline: 5,
    borderRadius: 6,
    fontSize: 'inherit',
    lineHeight: 'inherit',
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
    fontSize: { default: 13.5, [breakpoints.phone]: 15.5 },
    // a rule keeps the lines it was written in
    whiteSpace: 'pre-line',
    overflowWrap: 'anywhere',
    textWrap: 'var(--q-tidy-wrap)',
  },
  folded: {
    display: '-webkit-box',
    WebkitBoxOrient: 'vertical',
    WebkitLineClamp: 4,
    overflow: 'hidden',
  },
  // ---- one thing that has to hold ----
  point: {
    display: 'grid',
    boxSizing: 'border-box',
    width: 'calc(100% + 20px)',
    gridTemplateColumns: '18px minmax(0, 1fr)',
    columnGap: 8,
    marginInline: -10,
    paddingBlock: 6,
    paddingInline: 10,
    borderRadius: 9,
    fontSize: { default: 13.5, [breakpoints.phone]: 15.5 },
    lineHeight: { default: '21px', [breakpoints.phone]: '24px' },
    textAlign: 'start',
    scrollMarginBlock: 60,
  },
  pressed: {
    backgroundColor: { default: 'transparent', ':hover': tokens.hoverSurface },
    outline: 'none',
    boxShadow: { default: 'none', ':focus-visible': `inset 0 0 0 2px ${tokens.focusRing}` },
    cursor: 'pointer',
  },
  at: { backgroundColor: { default: tokens.surfaceMuted, ':hover': tokens.surfaceMuted } },
  // nobody could say: as wide as the others, and nothing that calls for anybody
  none: {
    display: 'grid',
    width: 16,
    height: { default: 22, [breakpoints.phone]: 24 },
    placeItems: 'center',
    '::before': {
      content: '""',
      width: 7,
      height: 7,
      boxSizing: 'border-box',
      borderWidth: 1.5,
      borderStyle: 'solid',
      borderColor: `color-mix(in oklab, ${tokens.mutedForeground} 50%, transparent)`,
      borderRadius: 4,
    },
  },
  number: {
    fontSize: { default: 12.5, [breakpoints.phone]: 14 },
    color: tokens.mutedForeground,
    fontVariantNumeric: 'tabular-nums',
  },
  text: { display: 'block', overflowWrap: 'anywhere', textWrap: 'var(--q-tidy-wrap)' },
  note: {
    display: 'block',
    marginBlockStart: 1,
    fontSize: { default: 13, [breakpoints.phone]: 14.5 },
    lineHeight: { default: '20px', [breakpoints.phone]: '21px' },
    color: tokens.mutedForeground,
    overflowWrap: 'anywhere',
  },
  // ---- the limits ----
  limits: {
    display: 'grid',
    gridTemplateColumns: 'fit-content(45%) minmax(0, 1fr)',
    columnGap: 22,
    rowGap: 6,
    margin: 0,
    fontSize: { default: 13.5, [breakpoints.phone]: 15 },
    lineHeight: '21px',
  },
  name: { color: tokens.mutedForeground, overflowWrap: 'anywhere' },
  says: { minWidth: 0, margin: 0, fontVariantNumeric: 'tabular-nums' },
  full: { color: tokens.warningForeground },
})

const Part = ({ name, looked = false, tools, children }: ReviewBasisPart) => (
  <section aria-label={name} {...stylex.props(styles.part)}>
    <div {...stylex.props(styles.head)}>
      <h3 {...stylex.props(styles.title)}>{name}</h3>
      {looked && <Sparkle />}
      {tools !== undefined && <div {...stylex.props(styles.tools)}>{tools}</div>}
    </div>
    {children}
  </section>
)
const part = (own: ReviewBasisPart) => <Part {...own} />

/** the rule on the question: its first lines, and the rest at a press */
function Rule({ basis }: { basis: string }) {
  const [whole, setWhole] = useState(false)
  const [text, setText] = useState<HTMLParagraphElement | null>(null)
  const [more, setMore] = useState(false)
  // a table is only drawn once all of it is asked for
  const tabled = hasTable(basis)
  useLayoutEffect(() => {
    if (text === null || whole) return
    const look = () => setMore(text.scrollHeight > text.clientHeight + 1)
    look()
    const watched = new ResizeObserver(look)
    watched.observe(text)
    return () => watched.disconnect()
  }, [text, whole, basis])
  return (
    <Part
      name={m.entry_basis()}
      tools={
        (more || whole || tabled) && (
          <button
            type="button"
            aria-expanded={whole}
            onClick={() => setWhole(!whole)}
            {...stylex.props(styles.more)}
          >
            {(whole ? m.bench_foldRule : m.bench_wholeRule)()}
            <ChevronDownIcon aria-hidden {...stylex.props(styles.glyph, whole && styles.turned)} />
          </button>
        )
      }
    >
      {whole && tabled ? (
        <div {...stylex.props(styles.rule)}>
          <Passage text={basis} />
        </div>
      ) : (
        <p ref={setText} {...stylex.props(styles.rule, !whole && styles.folded)}>
          {linesOf(basis)}
        </p>
      )}
    </Part>
  )
}

/** how each came out: to be looked at, held to, or nothing anybody could say */
const CAME: Readonly<Record<BasisUse | 'none', { tone: HintTone; says: () => string }>> = {
  unmet: { tone: 'odd', says: m.bench_hintConditionUnmet },
  met: { tone: 'same', says: m.bench_hintConditionMet },
  used: { tone: 'same', says: m.bench_pointUsed },
  unclear: { tone: 'unsaid', says: m.bench_pointUnclear },
  none: { tone: 'unsaid', says: m.bench_pointUnsaid },
}

/**
 * One thing that has to hold. Where somebody looked at the claim before, all
 * of them are alike: each has a mark, and each is pressed to see where in the
 * material it stands, or that it stands nowhere.
 */
function Point({
  point: { id, text, number },
  looked,
  hints,
  at,
  onShow,
  onPlace,
}: {
  point: ReviewBasisPoint
  looked: boolean
  hints: Hints | null
  at: string | null
  onShow: ShowSpots
  onPlace: (id: string, number: number) => void
}) {
  useEffect(() => onPlace(id, number), [id, number, onPlace])
  const words = <span {...stylex.props(styles.text)}>{text}</span>
  if (!looked)
    return (
      <div data-doubt={id} {...stylex.props(styles.point)}>
        <span aria-hidden {...stylex.props(styles.number)}>
          {number}
        </span>
        <span>{words}</span>
      </div>
    )
  const hint = hints?.conditions.find((one) => one.basisId === id)
  const came = hint?.says ?? (hints?.used.includes(id) === true ? 'used' : 'none')
  const { tone, says } = CAME[came]
  const here = at === id
  const spots = hint?.at ?? []
  // what holds needs no words, and what does not says why
  const note = hint !== undefined && tone !== 'same' ? hint.note : ''
  return (
    <button
      type="button"
      data-doubt={id}
      data-condition={came}
      aria-current={here || undefined}
      title={spots.length > 0 ? m.bench_hintShow() : undefined}
      onClick={() => onShow(id, spots, tone)}
      {...stylex.props(styles.point, styles.pressed, here && styles.at)}
    >
      {tone === 'unsaid' ? (
        <span role="img" aria-label={says()} title={says()} {...stylex.props(styles.none)} />
      ) : (
        <HintMark tone={tone} says={says()} />
      )}
      <span>
        {words}
        {note !== '' && <span {...stylex.props(styles.note)}>{note}</span>}
        {here && spots.length === 0 && (
          <span {...stylex.props(styles.note)}>
            {(came === 'none' ? m.bench_pointUnsaid : m.bench_pointNowhere)()}
          </span>
        )}
      </span>
    </button>
  )
}

export function BasisTab({
  review,
  hints,
  at,
  onShow,
  onPlace,
  changes,
  opened,
  onOpen,
}: {
  review: ReviewDto
  hints: Hints | null
  /** which hint the reader is at */
  at: string | null
  onShow: ShowSpots
  /** told which one of all of them each thing is that is drawn here */
  onPlace: (id: string, number: number) => void
  /** another number each time what the round is judged by was changed */
  changes: number
  /** what of it lies open where the papers lie */
  opened: string | null
  onOpen: (piece: ReviewPiece) => void
}) {
  const { context, id, batchId, itemId, itemTitle } = review
  const [host, setHost] = useState<HTMLDivElement | null>(null)
  /** one part has the whole of the tab */
  const [paged, setPaged] = useState(false)
  const found = useMemo(() => foundOf(hints), [hints])
  /** somebody has said how each of them came out */
  const looked = (hints?.conditions.length ?? 0) > 0
  const page = useCallback(
    (own: ReviewBasisPage) => <BasisPage {...own} host={host} onHere={setPaged} />,
    [host],
  )
  if (context === null) return null
  const { worth, basis } = context
  const { materialRange: range, maxEntries, approved } = worth
  // approving this one would take the last of them
  const last = maxEntries !== null && approved >= maxEntries - 1
  const limit = (key: string, says: ReactNode) => [
    <dt key={`${key} name`} {...stylex.props(styles.name)}>
      {key}
    </dt>,
    <dd key={key} {...stylex.props(styles.says)}>
      {says}
    </dd>,
  ]
  return (
    <div data-testid="bench-basis">
      <div {...stylex.props(paged && styles.away)}>
        {basis !== null && basis.trim() !== '' && <Rule key={itemId} basis={basis} />}
        <UiSlot
          token={reviewBasisSlot}
          context={{
            instanceId: id,
            batchId,
            item: { id: itemId, title: itemTitle },
            called: calledOf(review),
            found,
            looked,
            changes,
            part,
            point: (point) => (
              <Point
                key={point.id}
                point={point}
                looked={looked}
                hints={hints}
                at={at}
                onShow={onShow}
                onPlace={onPlace}
              />
            ),
            page,
            opened,
            open: onOpen,
          }}
        />
        <Part name={m.bench_limits()}>
          <dl {...stylex.props(styles.limits)}>
            {limit(m.bench_range(), m.table_between({ least: range.start, most: range.end }))}
            {limit(
              m.bench_mostClaims(),
              maxEntries === null ? (
                m.bench_noLimit()
              ) : (
                <span {...stylex.props(last && styles.full)}>
                  {m.bench_mostClaimsSaid({ most: maxEntries, approved })}
                </span>
              ),
            )}
            {worth.groups.flatMap(({ name: group, cap }) =>
              cap === null
                ? []
                : limit(m.bench_groupMost({ group }), m.entries_points({ value: points(cap) })),
            )}
          </dl>
        </Part>
      </div>
      <div ref={setHost} />
    </div>
  )
}
