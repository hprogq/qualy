import { useState } from 'react'
import * as stylex from '@stylexjs/stylex'
import { ArrowUpRightIcon } from 'lucide-react'
import { AiStar } from '@qualy/ui/ai-star'
import { NamedIcon } from '@qualy/ui/named-icon'
import { Skeleton } from '@qualy/ui/skeleton'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { tokens as t } from '@qualy/ui/theme/tokens.stylex'
import { useDocumentNow, useDocumentZone, useHydrating } from '@qualy/web-runtime'
import * as m from '#messages'
import { panel } from './panel.stylex.ts'
import { shared } from './shared.styles.ts'
import { useTalk } from './talk.ts'

const rising = stylex.keyframes({ from: { opacity: 0, transform: 'translateY(7px)' } })
const s = stylex.create({
  // it stands at the foot of a panel as tall as the window, over what is
  // written; where there is less room it begins at the top
  start: {
    display: 'flex',
    flexGrow: 1,
    flexShrink: 0,
    flexDirection: 'column',
    justifyContent: { default: 'flex-end', [breakpoints.phone]: 'flex-start' },
    paddingBlock: { default: '8px 10px', [breakpoints.phone]: '8px 6px' },
  },
  star: { marginBlockEnd: { default: 15, [breakpoints.phone]: 12 }, marginInlineStart: -2.4 },
  hello: {
    margin: 0,
    fontSize: 22,
    lineHeight: '32px',
    fontWeight: 600,
    letterSpacing: '-0.012em',
  },
  offers: {
    margin: 0,
    marginBlockStart: 3,
    fontSize: 15,
    lineHeight: '25px',
    color: t.surfaceMutedForeground,
    textWrap: 'var(--q-tidy-wrap)',
  },
  asks: {
    marginBlockStart: { default: 16, [breakpoints.phone]: 14 },
    marginInline: { default: -12, [breakpoints.phone]: -10 },
  },
  ask: {
    position: 'relative',
    display: 'flex',
    boxSizing: 'border-box',
    width: '100%',
    minHeight: 62,
    alignItems: 'center',
    gap: 15,
    margin: 0,
    paddingBlock: 9,
    paddingInline: { default: 12, [breakpoints.phone]: 10 },
    borderWidth: 0,
    borderRadius: 12,
    color: t.foreground,
    font: 'inherit',
    textAlign: 'start',
    backgroundColor: {
      default: 'transparent',
      ':hover': t.hoverSurface,
      ':active': t.hoverSurface,
    },
    transitionProperty: 'background-color',
    transitionDuration: '120ms',
    cursor: 'pointer',
    outline: 'none',
    boxShadow: { default: 'none', ':focus-visible': `inset 0 0 0 2px ${t.focusRing}` },
    // a hairline between two of them, and none beside the one that is pointed at
    '::before': {
      content: '""',
      position: 'absolute',
      insetBlockStart: 0,
      insetInline: { default: 12, [breakpoints.phone]: 10 },
      height: 1,
      backgroundColor: t.divider,
      opacity: { default: 1, ':hover': 0 },
    },
  },
  comes: (at: number) => ({
    animationName: { default: rising, [panel.still]: 'none' },
    animationDuration: '300ms',
    animationDelay: `${String(60 + at * 30)}ms`,
    animationTimingFunction: panel.go,
    animationFillMode: 'backwards',
  }),
  icon: {
    width: 19,
    height: 19,
    flexShrink: 0,
    strokeWidth: 1.7,
    color: t.surfaceMutedForeground,
  },
  name: { display: 'block', fontSize: 15, lineHeight: '23px', fontWeight: 600 },
  hint: { display: 'block', fontSize: 13, lineHeight: '19px', color: t.mutedForeground },
  arrow: {
    width: 16,
    height: 16,
    flexShrink: 0,
    color: { default: t.surfaceMutedForeground, [breakpoints.phone]: t.mutedForeground },
    opacity: { default: 0, [stylex.when.ancestor(':hover')]: 1, [breakpoints.phone]: 1 },
    transform: {
      default: 'translate(-4px, 4px)',
      [stylex.when.ancestor(':hover')]: 'none',
      [breakpoints.phone]: 'none',
    },
    transitionProperty: { default: 'opacity, transform', [panel.still]: 'none' },
    transitionDuration: '160ms',
  },
  bones: { display: 'grid', gap: 26, marginBlockStart: 34, paddingBlockEnd: 20 },
})

const hello = (hour: number) =>
  hour < 6
    ? m.helloPlain
    : hour < 12
      ? m.helloMorning
      : hour < 18
        ? m.helloAfternoon
        : m.helloEvening

/**
 * What a new conversation opens on: a word of greeting, what the assistant
 * can do on the page that is open, and something to begin with there.
 */
export function Start() {
  const { here, begin, materials } = useTalk()
  const asks = here?.asks.filter(
    ({ material }) => material === null || materials.some(({ id }) => id === material.from),
  )
  // what the document came with stands there already; what comes later comes in
  const hydrating = useHydrating()
  const [still] = useState(hydrating)
  const now = useDocumentNow()
  const zone = useDocumentZone()
  const hour = Number(
    new Intl.DateTimeFormat('en-GB', {
      hour: '2-digit',
      hourCycle: 'h23',
      ...(zone === undefined ? {} : { timeZone: zone }),
    }).format(now),
  )
  return (
    <div {...stylex.props(shared.body)} data-testid="assistant-start">
      <div {...stylex.props(s.start)}>
        <span {...stylex.props(s.star)}>
          <AiStar size={26} />
        </span>
        {here ? (
          <>
            <h2 {...stylex.props(s.hello)}>
              {here.reader ? hello(hour)({ name: here.reader }) : m.hello()}
            </h2>
            <p {...stylex.props(s.offers)}>{m.offers({ offers: here.offers })}</p>
            {!!asks?.length && (
              <div {...stylex.props(s.asks)}>
                {asks.map((ask, at) => (
                  <button
                    key={`${ask.ability} ${ask.label}`}
                    type="button"
                    data-testid="assistant-starter"
                    data-due={ask.due || undefined}
                    {...stylex.props(s.ask, !still && s.comes(at), stylex.defaultMarker())}
                    onClick={() => begin(ask)}
                  >
                    <NamedIcon name={ask.icon} className={stylex.props(s.icon).className} />
                    <span {...stylex.props(shared.grow)}>
                      <span {...stylex.props(s.name)}>{ask.label}</span>
                      {ask.hint && (
                        <span {...stylex.props(s.hint, ask.due && shared.due)}>{ask.hint}</span>
                      )}
                    </span>
                    <ArrowUpRightIcon aria-hidden {...stylex.props(s.arrow)} />
                  </button>
                ))}
              </div>
            )}
          </>
        ) : (
          <div aria-hidden>
            <Skeleton height={22} width="46%" radius={6} />
            <div {...stylex.props(s.bones)}>
              {[58, 46, 64].map((width) => (
                <Skeleton key={width} height={15} width={`${String(width)}%`} radius={5} />
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  )
}
