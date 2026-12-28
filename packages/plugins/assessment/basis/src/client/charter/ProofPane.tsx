import { type ReactNode, useEffect, useState } from 'react'
import * as stylex from '@stylexjs/stylex'
import { CheckIcon, ChevronDownIcon, ChevronUpIcon } from 'lucide-react'
import { Button } from '@qualy/ui/button'
import { Input } from '@qualy/ui/input'
import { Kbd } from '@qualy/ui/kbd'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { marks } from '@qualy/ui/theme/marks.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import type { Clause, Content, Doubt, PageOfPaper } from '../api.ts'
import { Bar, Work } from './Bar.tsx'
import type { Box } from './paper-places.ts'
import { boxOf, boxOfWords, ratioOf } from './paper-places.ts'
import { PaperPart } from './PaperPage.tsx'
import { pictureUrl } from './use-paper.ts'
import * as m from '#messages'

// Putting right what could not be read for sure, a place at a time: the place
// enlarged from the file itself, what each of the two who read it saw there,
// and all the others under it.

const styles = stylex.create({
  // it gives way before anything that is said beside it
  strip: {
    display: { default: 'flex', [breakpoints.phone]: 'none' },
    height: 18,
    minWidth: 0,
    flexShrink: 1000,
    alignItems: 'center',
    gap: 3,
    marginInline: '6px 2px',
  },
  piece: {
    minWidth: 3,
    flexBasis: 9,
    flexShrink: 1,
    height: 10,
    borderRadius: 2,
    backgroundColor: `color-mix(in oklab, ${tokens.foreground} 16%, transparent)`,
  },
  pieceDone: { backgroundColor: marks.settled },
  pieceHere: { height: 18, backgroundColor: tokens.foreground },
  card: {
    display: 'grid',
    gridTemplateColumns: 'minmax(0, 1fr)',
    paddingBlock: '20px 22px',
    paddingInline: { default: 24, [breakpoints.phone]: 16 },
    fontSize: 14,
    lineHeight: '22px',
  },
  where: { display: 'flex', alignItems: 'baseline', gap: 10, marginBlockEnd: 10 },
  whereName: { fontWeight: 600 },
  quiet: { color: tokens.mutedForeground },
  end: { marginInlineStart: 'auto', fontSize: 13 },
  ask: { margin: 0, marginBlock: '18px 8px', fontSize: 14, lineHeight: '22px', fontWeight: 600 },
  ways: { display: 'grid', gap: 8 },
  way: {
    display: 'flex',
    width: '100%',
    boxSizing: 'border-box',
    minHeight: 48,
    alignItems: 'center',
    gap: 12,
    paddingBlock: 10,
    paddingInline: 13,
    borderWidth: 0,
    borderRadius: tokens.radiusLg,
    fontSize: 15,
    lineHeight: '23px',
    textAlign: 'start',
    color: 'inherit',
    backgroundColor: { default: tokens.surface, ':hover': tokens.surfaceInset },
    outline: 'none',
    boxShadow: {
      default: `inset 0 0 0 1px ${tokens.border}`,
      ':focus-visible': `inset 0 0 0 2px ${tokens.focusRing}`,
    },
    cursor: 'pointer',
  },
  wayOn: { boxShadow: `inset 0 0 0 1.5px ${tokens.foreground}` },
  part: {
    paddingInline: 2,
    borderRadius: 3,
    fontWeight: 600,
    whiteSpace: 'pre-wrap',
    backgroundColor: `color-mix(in oklab, ${tokens.warning} 24%, transparent)`,
  },
  // nothing was read where the other read something
  gap: {
    display: 'inline-block',
    width: 18,
    height: 20,
    marginInline: 2,
    borderRadius: 3,
    verticalAlign: 'middle',
    backgroundColor: `color-mix(in oklab, ${tokens.warning} 24%, transparent)`,
  },
  gapSays: {
    flexShrink: 0,
    marginInlineStart: 'auto',
    fontSize: 13,
    color: tokens.mutedForeground,
  },
  keys: { display: 'flex', alignItems: 'center', gap: 8, marginBlockStart: 8 },
  own: { flexGrow: 1 },
  all: {
    margin: 0,
    padding: 0,
    listStyle: 'none',
    borderBlockStartWidth: 1,
    borderBlockStartStyle: 'solid',
    borderBlockStartColor: tokens.border,
  },
  one: {
    display: 'grid',
    width: '100%',
    gridTemplateColumns: {
      default: '20px 60px minmax(64px, max-content) minmax(0, 1fr)',
      [breakpoints.phone]: '20px 52px minmax(0, 1fr)',
    },
    alignItems: 'center',
    columnGap: 10,
    minHeight: { default: 38, [breakpoints.phone]: 48 },
    paddingBlock: 0,
    paddingInline: { default: 24, [breakpoints.phone]: 16 },
    borderWidth: 0,
    borderBlockEndWidth: 1,
    borderBlockEndStyle: 'solid',
    borderBlockEndColor: tokens.divider,
    fontSize: 13.5,
    lineHeight: '20px',
    textAlign: 'start',
    color: 'inherit',
    backgroundColor: { default: 'transparent', ':hover': tokens.hoverSurface },
    outline: 'none',
    boxShadow: { default: 'none', ':focus-visible': `inset 0 0 0 2px ${tokens.focusRing}` },
    cursor: 'pointer',
  },
  oneOn: { fontWeight: 600, backgroundColor: tokens.surfaceInset },
  desk: { display: { default: 'inline', [breakpoints.phone]: 'none' } },
  cut: { minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' },
  ok: { width: 15, height: 15, color: tokens.successForeground },
  dot: {
    display: 'block',
    width: 7,
    height: 7,
    marginInlineStart: 4,
    borderRadius: 4,
    backgroundColor: marks.due,
  },
  done: { margin: 0, paddingBlock: 28, paddingInline: 24, color: tokens.surfaceMutedForeground },
})

/** a piece to every place, where there are few enough to be told apart */
const STRIP_MOST = 30

export function ProofSteps({
  doubts,
  at,
  onGo,
}: {
  readonly doubts: readonly Doubt[]
  readonly at: number
  readonly onGo: (at: number) => void
}) {
  return (
    <>
      {doubts.length <= STRIP_MOST && (
        <span aria-hidden {...stylex.props(styles.strip)}>
          {doubts.map(({ id, settled }, n) => (
            <span
              key={id}
              {...stylex.props(
                styles.piece,
                settled !== null && styles.pieceDone,
                n === at && styles.pieceHere,
              )}
            />
          ))}
        </span>
      )}
      <Button
        variant="ghost"
        size="icon-sm"
        aria-label={m.proof_previous()}
        title={m.proof_previous()}
        disabled={at === 0}
        onClick={() => onGo(at - 1)}
      >
        <ChevronUpIcon aria-hidden />
      </Button>
      <Button
        variant="ghost"
        size="icon-sm"
        aria-label={m.proof_next()}
        title={m.proof_next()}
        disabled={at === doubts.length - 1}
        onClick={() => onGo(at + 1)}
      >
        <ChevronDownIcon aria-hidden />
      </Button>
    </>
  )
}

const sayReading = (reading: string) => (reading === '' ? m.proof_nothing() : reading)

/** the place as large as it takes to be read, with a line before it and one after */
function Enlarged({
  charterId,
  content,
  doubt,
  page,
}: {
  readonly charterId: string
  readonly content: Content
  readonly doubt: Doubt
  readonly page: PageOfPaper | undefined
}) {
  const of = content.pages.find(({ number }) => number === doubt.page)
  const line = boxOf(page, [doubt.line])
  if (of === undefined || line === null) return null
  const high = line[3] - line[1]
  const part: Box = [
    Math.max(0, line[0] - 14),
    Math.max(0, line[1] - high * 0.8),
    Math.min(1000, Math.max(line[2] + 14, line[0] + 420)),
    Math.min(1000, line[3] + high * 0.8),
  ]
  const words = boxOfWords(page, {
    line: doubt.line,
    before: doubt.before,
    reading: doubt.settled ?? doubt.readings[0] ?? '',
  })
  return (
    <PaperPart
      src={pictureUrl({ charterId, editionId: content.edition.id }, doubt.page, '2400')}
      at={part}
      ratio={ratioOf(of)}
      marks={words === null ? [] : [{ at: words, tone: 'later' }]}
    />
  )
}

/** one place, and what it may say */
function ProofCard({
  charterId,
  content,
  doubt,
  clause,
  name,
  page,
  busy,
  onSettle,
}: {
  readonly charterId: string
  readonly content: Content
  readonly doubt: Doubt
  readonly clause: Clause | undefined
  readonly name: string | undefined
  readonly page: PageOfPaper | undefined
  readonly busy: boolean
  readonly onSettle: (settled: string) => void
}) {
  const [own, setOwn] = useState('')
  const { before, after, readings, settled } = doubt
  const ways = [...new Set(readings)]
  return (
    <div data-testid="doubt" {...stylex.props(styles.card)}>
      <div {...stylex.props(styles.where)}>
        <span {...stylex.props(styles.whereName)}>{name ?? m.proof_outside()}</span>
        <span {...stylex.props(styles.quiet)}>{clause?.topic}</span>
        <span {...stylex.props(styles.quiet, styles.end)}>{m.page_name({ page: doubt.page })}</span>
      </div>
      <Enlarged charterId={charterId} content={content} doubt={doubt} page={page} />
      <h3 {...stylex.props(styles.ask)}>{m.proof_ask()}</h3>
      <div {...stylex.props(styles.ways)}>
        {ways.map((reading, n) => (
          <button
            key={reading}
            type="button"
            disabled={busy}
            aria-pressed={settled === reading}
            onClick={() => onSettle(reading)}
            {...stylex.props(styles.way, settled === reading && styles.wayOn)}
          >
            <Kbd>{String(n + 1)}</Kbd>
            <span>
              {before}
              {reading === '' ? (
                <span aria-hidden {...stylex.props(styles.gap)} />
              ) : (
                <span {...stylex.props(styles.part)}>{reading}</span>
              )}
              {after}
            </span>
            {reading === '' && <span {...stylex.props(styles.gapSays)}>{m.proof_nothing()}</span>}
          </button>
        ))}
      </div>
      <form
        {...stylex.props(styles.keys)}
        onSubmit={(event) => {
          event.preventDefault()
          if (own.trim() !== '' && !busy) onSettle(own.trim())
        }}
      >
        <span {...stylex.props(styles.own)}>
          <Input
            aria-label={m.proof_own()}
            placeholder={m.proof_ownPlaceholder()}
            value={own}
            maxLength={2000}
            onChange={(event) => setOwn(event.target.value)}
          />
        </span>
        <Button type="submit" variant="outline" disabled={busy || own.trim() === ''}>
          {m.common_confirm()}
        </Button>
      </form>
    </div>
  )
}

export function ProofPane({
  charterId,
  content,
  names,
  pages,
  at,
  busy,
  end,
  children,
  onGo,
  onSettle,
}: {
  readonly charterId: string
  readonly content: Content
  readonly names: ReadonlyMap<string, string>
  /** the lines of the pages the place at hand is on */
  readonly pages: ReadonlyMap<number, PageOfPaper>
  readonly at: number
  readonly busy: boolean
  /** what stands at the end of the bar */
  readonly end: ReactNode
  /** what is left to be done once the places are settled */
  readonly children?: ReactNode
  readonly onGo: (at: number) => void
  readonly onSettle: (doubt: Doubt, settled: string) => void
}) {
  const { doubts, clauses } = content
  const doubt = doubts[at]
  const clauseOf = ({ line }: Doubt) => clauses.find(({ lines }) => lines.includes(line))

  // the two readings are a key away, as they say themselves
  useEffect(() => {
    if (doubt === undefined || busy) return
    const press = (event: KeyboardEvent) => {
      const typing = (event.target as HTMLElement).closest('input, textarea, [contenteditable]')
      if (typing !== null || event.metaKey || event.ctrlKey || event.altKey) return
      const ways = [...new Set(doubt.readings)]
      const reading = ways[Number(event.key) - 1]
      if (reading === undefined) return
      event.preventDefault()
      onSettle(doubt, reading)
    }
    window.addEventListener('keydown', press)
    return () => window.removeEventListener('keydown', press)
  }, [doubt, busy, onSettle])

  return (
    <Work
      label={m.view_proof()}
      bar={
        <Bar
          title={m.view_proof()}
          {...(doubt === undefined ? {} : { note: m.proof_at({ at: at + 1, of: doubts.length }) })}
        >
          {doubt !== undefined && <ProofSteps doubts={doubts} at={at} onGo={onGo} />}
          {end}
        </Bar>
      }
    >
      {doubt === undefined ? (
        <p {...stylex.props(styles.done)}>{m.proof_none()}</p>
      ) : (
        <>
          <ProofCard
            key={doubt.id}
            charterId={charterId}
            content={content}
            doubt={doubt}
            clause={clauseOf(doubt)}
            name={names.get(clauseOf(doubt)?.id ?? '')}
            page={pages.get(doubt.page)}
            busy={busy}
            onSettle={(settled) => onSettle(doubt, settled)}
          />
          <ul {...stylex.props(styles.all)}>
            {doubts.map((one, n) => (
              <li key={one.id}>
                <button
                  type="button"
                  aria-current={n === at || undefined}
                  onClick={() => onGo(n)}
                  {...stylex.props(styles.one, n === at && styles.oneOn)}
                >
                  {one.settled !== null ? (
                    <CheckIcon
                      role="img"
                      aria-label={m.proof_settled()}
                      strokeWidth={2.4}
                      {...stylex.props(styles.ok)}
                    />
                  ) : (
                    <span role="img" aria-label={m.proof_open()} {...stylex.props(styles.dot)} />
                  )}
                  <span {...stylex.props(styles.quiet)}>{m.page_name({ page: one.page })}</span>
                  <span {...stylex.props(styles.cut, styles.desk)}>
                    {names.get(clauseOf(one)?.id ?? '')}
                  </span>
                  <span {...stylex.props(styles.cut)}>
                    {one.settled !== null
                      ? `${one.before}${one.settled}${one.after}`
                      : [...new Set(one.readings)].map(sayReading).join(' / ')}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </>
      )}
      {children}
    </Work>
  )
}
