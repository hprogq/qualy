import { type ReactNode, useEffect, useRef, useState } from 'react'
import * as stylex from '@stylexjs/stylex'
import { ChevronDownIcon, ChevronUpIcon, XIcon } from 'lucide-react'
import * as commonMessages from '@qualy/web-i18n/messages'
import { AtWidth } from '@qualy/ui/at-width'
import { useIsMobile } from '@qualy/ui/use-mobile'
import { Button } from '@qualy/ui/button'
import { Sheet, SheetContent, SheetTitle } from '@qualy/ui/sheet'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { layout } from '@qualy/ui/theme/layout.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import * as m from '#messages'

// The drawer one claim is read in, wherever it was opened from: what it is
// and how it stands at the top, what was filed on the left, the way it went
// on the right, and what may be done with it at the foot.
//
// Always the same size, whatever the claim holds, so that going from one to
// the next moves nothing but the words. On a phone the two halves take turns,
// and it is the whole screen, or most of it where it stands over a list.

const styles = stylex.create({
  panel: {
    // the widget gives a drawer its width as the basis of a flex item
    flexBasis: { default: 'min(928px, 100%)', [breakpoints.phone]: '100%' },
    width: { default: 'min(928px, 100%)', [breakpoints.phone]: '100%' },
    maxWidth: '100%',
    height: '100dvh',
    overflow: 'hidden',
    backgroundColor: tokens.surface,
    boxShadow: tokens.elevation3,
  },
  head: {
    flexShrink: 0,
    paddingBlockStart: { default: 14, [breakpoints.phone]: 8 },
    paddingBlockEnd: { default: 20, [breakpoints.phone]: 0 },
    paddingInlineStart: { default: 32, [breakpoints.phone]: layout.pageGutter },
    paddingInlineEnd: { default: 18, [breakpoints.phone]: 8 },
    borderBlockEndWidth: 1,
    borderBlockEndStyle: 'solid',
    borderBlockEndColor: tokens.border,
  },
  bar: {
    display: 'flex',
    minHeight: { default: 32, [breakpoints.phone]: 44 },
    alignItems: 'center',
    gap: 4,
  },
  path: {
    minWidth: 0,
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
    fontSize: 13,
    lineHeight: '20px',
    color: tokens.mutedForeground,
  },
  place: {
    flexShrink: 0,
    marginInlineStart: 'auto',
    paddingInlineStart: 12,
    paddingInlineEnd: 6,
    fontSize: 13,
    color: tokens.mutedForeground,
    fontVariantNumeric: 'tabular-nums',
  },
  key: {
    width: { default: 32, [breakpoints.phone]: 44 },
    height: { default: 32, [breakpoints.phone]: 44 },
    flexShrink: 0,
  },
  glyph: { width: 17, height: 17 },
  names: {
    display: 'flex',
    flexWrap: 'wrap',
    alignItems: 'center',
    columnGap: 18,
    rowGap: 14,
    marginBlockStart: 6,
  },
  titleSeat: { minWidth: 0, flexGrow: 1, flexShrink: 1, flexBasis: 220 },
  title: {
    fontSize: { default: 20, [breakpoints.phone]: 19 },
    lineHeight: { default: '28px', [breakpoints.phone]: '27px' },
    fontWeight: 600,
    letterSpacing: '-0.015em',
    overflowWrap: 'anywhere',
    textWrap: 'pretty',
  },
  // from below, for whoever reads it over a list: a strip of the list stays
  // in sight, and the way back is the strip, the key or a pull
  risen: {
    height: '91dvh',
    borderStartStartRadius: 18,
    borderStartEndRadius: 18,
  },
  grab: { flexShrink: 0, touchAction: 'none' },
  grabBar: { display: 'grid', height: 18, placeItems: 'center' },
  handle: {
    width: 36,
    height: 4,
    borderRadius: 2,
    backgroundColor: `color-mix(in oklab, ${tokens.foreground} 20%, transparent)`,
  },
  standing: {
    display: 'flex',
    flexWrap: 'wrap',
    alignItems: 'baseline',
    columnGap: 14,
    fontSize: 14,
    lineHeight: '22px',
  },
  state: { fontWeight: 500 },
  stateSettled: { color: tokens.successForeground },
  stateDue: { color: tokens.warningForeground },
  stateQuiet: { color: tokens.surfaceMutedForeground },
  facts: {
    display: 'flex',
    flexWrap: 'wrap',
    columnGap: { default: 30, [breakpoints.phone]: 26 },
    rowGap: 8,
    margin: 0,
    paddingInlineEnd: 6,
    // under the name on a phone, level with where the name begins
    flexBasis: { default: 'auto', [breakpoints.phone]: '100%' },
  },
  factName: { fontSize: 12.5, lineHeight: '18px', color: tokens.mutedForeground },
  factValue: {
    margin: 0,
    fontSize: 15,
    lineHeight: '24px',
    fontWeight: 600,
    whiteSpace: 'nowrap',
    fontVariantNumeric: 'tabular-nums',
  },
  factDue: { color: tokens.warningForeground },
  factLess: { color: tokens.danger },
  tabs: { display: 'flex', gap: 24, marginBlockStart: 12 },
  tab: {
    height: 44,
    padding: 0,
    fontSize: 15,
    color: tokens.mutedForeground,
    outline: 'none',
    boxShadow: { default: 'none', ':focus-visible': `inset 0 0 0 2px ${tokens.focusRing}` },
  },
  tabOpen: {
    fontWeight: 600,
    color: tokens.foreground,
    boxShadow: {
      default: `inset 0 -2px 0 ${tokens.foreground}`,
      ':focus-visible': `inset 0 0 0 2px ${tokens.focusRing}`,
    },
  },
  halves: {
    display: 'flex',
    minHeight: 0,
    flexGrow: 1,
    flexShrink: 1,
    flexBasis: '0%',
  },
  filed: {
    minWidth: 0,
    flexGrow: 1,
    flexShrink: 1,
    flexBasis: '0%',
    overflowY: 'auto',
    overscrollBehaviorY: 'contain',
    scrollbarWidth: 'thin',
    scrollbarColor: `${tokens.border} transparent`,
    paddingBlockStart: { default: 6, [breakpoints.phone]: 4 },
    paddingBlockEnd: { default: 28, [breakpoints.phone]: 24 },
    paddingInline: { default: 32, [breakpoints.phone]: layout.pageGutter },
  },
  trail: {
    boxSizing: 'border-box',
    width: { default: 324, [breakpoints.phone]: '100%' },
    flexShrink: 0,
    overflowY: 'auto',
    overscrollBehaviorY: 'contain',
    scrollbarWidth: 'thin',
    scrollbarColor: `${tokens.border} transparent`,
    paddingBlockStart: { default: 14, [breakpoints.phone]: 12 },
    paddingBlockEnd: 24,
    paddingInline: { default: 24, [breakpoints.phone]: layout.pageGutter },
    backgroundColor: { default: tokens.background, [breakpoints.phone]: tokens.surface },
    borderInlineStartWidth: { default: 1, [breakpoints.phone]: 0 },
    borderInlineStartStyle: 'solid',
    borderInlineStartColor: tokens.divider,
  },
  foot: {
    display: 'flex',
    flexShrink: 0,
    flexWrap: 'wrap',
    alignItems: 'center',
    columnGap: 8,
    rowGap: 6,
    boxSizing: 'border-box',
    minHeight: 60,
    paddingBlockStart: 11,
    paddingBlockEnd: { default: 11, [breakpoints.phone]: 'max(11px, env(safe-area-inset-bottom))' },
    paddingInlineStart: { default: 32, [breakpoints.phone]: layout.pageGutter },
    paddingInlineEnd: { default: 24, [breakpoints.phone]: layout.pageGutter },
    borderBlockStartWidth: 1,
    borderBlockStartStyle: 'solid',
    borderBlockStartColor: tokens.border,
  },
})

export interface SheetFact {
  readonly name: string
  readonly value: string
  /** said louder: little time is left, or points are taken away */
  readonly tone?: 'due' | 'less' | undefined
}

/** where the claim stands in the list it was opened from, and the way along it */
export interface SheetPlace {
  readonly at: number
  readonly of: number
  readonly onPrevious: () => void
  readonly onNext: () => void
}

const TONE = { settled: 'stateSettled', due: 'stateDue', quiet: 'stateQuiet' } as const

export function ClaimSheet({
  open,
  onClose,
  path,
  title,
  ring,
  state,
  tone,
  whose,
  facts,
  place,
  filed,
  trail,
  foot,
  claimId,
  rises = false,
}: {
  open: boolean
  onClose: () => void
  /** the groups its question stands in and the question, outermost first */
  path: string
  title: ReactNode
  ring: ReactNode
  /** how it stands, in a few words */
  state: string
  tone: keyof typeof TONE
  /** whose it is, for a reader it is not */
  whose?: ReactNode
  facts: readonly SheetFact[]
  place: SheetPlace | null
  filed: ReactNode
  trail: ReactNode
  foot?: ReactNode
  /** which claim it is, for the halves to start from the top at the next one */
  claimId: string
  /** on a phone it comes from below over the list it belongs to, instead of taking the whole screen */
  rises?: boolean
}) {
  const phone = useIsMobile()
  const risen = rises && phone
  const [half, setHalf] = useState<'filed' | 'trail'>('filed')
  const filedAt = useRef<HTMLDivElement | null>(null)
  const trailAt = useRef<HTMLElement | null>(null)
  useEffect(() => {
    setHalf('filed')
    filedAt.current?.scrollTo?.({ top: 0 })
    trailAt.current?.scrollTo?.({ top: 0 })
  }, [claimId])
  const filedHalf = (
    <div ref={filedAt} tabIndex={-1} data-half="filed" {...stylex.props(styles.filed)}>
      {filed}
    </div>
  )
  const trailHalf = (
    <aside
      ref={trailAt}
      aria-label={m.claims_trail()}
      data-half="trail"
      {...stylex.props(styles.trail)}
    >
      {trail}
    </aside>
  )
  return (
    <Sheet open={open} onOpenChange={(next) => !next && onClose()}>
      <SheetContent
        side={risen ? 'bottom' : 'right'}
        showCloseButton={false}
        restfulFocus={risen}
        data-testid="claim-sheet"
        data-claim={claimId}
        xstyle={[styles.panel, risen && styles.risen]}
      >
        <header
          {...(risen ? { 'data-sheet-grab': '' } : {})}
          {...stylex.props(styles.head, risen && styles.grab)}
        >
          {risen && (
            <span aria-hidden {...stylex.props(styles.grabBar)}>
              <span {...stylex.props(styles.handle)} />
            </span>
          )}
          <div {...stylex.props(styles.bar)}>
            <span title={path} {...stylex.props(styles.path)}>
              {path}
            </span>
            <span {...stylex.props(styles.place)}>
              {place === null || place.of < 2
                ? null
                : m.claims_place({ at: place.at, of: place.of })}
            </span>
            {place !== null && place.of > 1 && (
              <>
                <Button
                  variant="ghost"
                  size="icon-sm"
                  aria-label={m.claims_previous()}
                  onClick={place.onPrevious}
                  className={stylex.props(styles.key).className}
                >
                  <ChevronUpIcon aria-hidden {...stylex.props(styles.glyph)} />
                </Button>
                <Button
                  variant="ghost"
                  size="icon-sm"
                  aria-label={m.claims_next()}
                  onClick={place.onNext}
                  className={stylex.props(styles.key).className}
                >
                  <ChevronDownIcon aria-hidden {...stylex.props(styles.glyph)} />
                </Button>
              </>
            )}
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label={commonMessages.action_close()}
              onClick={onClose}
              className={stylex.props(styles.key).className}
            >
              <XIcon aria-hidden {...stylex.props(styles.glyph)} />
            </Button>
          </div>
          <div {...stylex.props(styles.names)}>
            {ring}
            <div {...stylex.props(styles.titleSeat)}>
              <SheetTitle className={stylex.props(styles.title).className}>{title}</SheetTitle>
              <div {...stylex.props(styles.standing)}>
                <span data-testid="claim-state" {...stylex.props(styles.state, styles[TONE[tone]])}>
                  {state}
                </span>
                {whose}
              </div>
            </div>
            {facts.length > 0 && (
              <dl {...stylex.props(styles.facts)}>
                {facts.map((fact) => (
                  <div key={fact.name}>
                    <dt {...stylex.props(styles.factName)}>{fact.name}</dt>
                    <dd
                      {...stylex.props(
                        styles.factValue,
                        fact.tone === 'due' && styles.factDue,
                        fact.tone === 'less' && styles.factLess,
                      )}
                    >
                      {fact.value}
                    </dd>
                  </div>
                ))}
              </dl>
            )}
          </div>
          <AtWidth below={768}>
            <div role="tablist" aria-label={m.claims_sheet()} {...stylex.props(styles.tabs)}>
              {(['filed', 'trail'] as const).map((one) => (
                <button
                  key={one}
                  type="button"
                  role="tab"
                  aria-selected={half === one}
                  onClick={() => setHalf(one)}
                  {...stylex.props(styles.tab, half === one && styles.tabOpen)}
                >
                  {(one === 'filed' ? m.claims_filed : m.claims_trail)()}
                </button>
              ))}
            </div>
          </AtWidth>
        </header>
        <AtWidth from={768}>
          <div {...stylex.props(styles.halves)}>
            {filedHalf}
            {trailHalf}
          </div>
        </AtWidth>
        <AtWidth below={768}>
          <div {...stylex.props(styles.halves)}>{half === 'filed' ? filedHalf : trailHalf}</div>
        </AtWidth>
        {foot !== undefined && foot !== null && foot !== false && (
          <footer data-testid="claim-acts" {...stylex.props(styles.foot)}>
            {foot}
          </footer>
        )}
      </SheetContent>
    </Sheet>
  )
}
