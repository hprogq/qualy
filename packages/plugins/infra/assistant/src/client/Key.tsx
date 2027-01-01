import * as stylex from '@stylexjs/stylex'
import { CircleAlertIcon, CircleCheckIcon } from 'lucide-react'
import { AiStar } from '@qualy/ui/ai-star'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { tokens as t } from '@qualy/ui/theme/tokens.stylex'
import { updateAssistant, useAssistant } from '@qualy/web-runtime'
import * as m from '#messages'
import { useNotice } from './access.ts'
import { useDockOpen } from './dock-state.ts'
import { panel } from './panel.stylex.ts'
import { shared } from './shared.styles.ts'
import { useHereAhead } from './use-here.ts'

// narrower than this, the bar has room for the star alone
const NARROW = '@media (max-width: 1023.98px)'
const sweeping = stylex.keyframes({
  from: { maskPosition: '100% 0' },
  to: { maskPosition: '0% 0' },
})
const spinning = stylex.keyframes({ to: { transform: 'rotate(1turn)' } })
const s = stylex.create({
  key: {
    position: 'relative',
    display: { default: 'flex', [NARROW]: 'grid' },
    boxSizing: 'border-box',
    width: { default: null, [NARROW]: 40, [breakpoints.phone]: 44 },
    height: { default: 34, [NARROW]: 36, [breakpoints.phone]: 44 },
    flexShrink: 0,
    alignItems: 'center',
    placeItems: 'center',
    gap: 7,
    margin: 0,
    marginInlineEnd: { default: null, [breakpoints.phone]: -8 },
    paddingBlock: 0,
    paddingInline: { default: 13, [NARROW]: 0 },
    borderWidth: 0,
    borderRadius: { default: 17, [NARROW]: 12 },
    color: t.foreground,
    font: 'inherit',
    fontSize: 13.5,
    lineHeight: '20px',
    fontWeight: 500,
    whiteSpace: 'nowrap',
    backgroundColor: { default: 'transparent', ':hover': t.hoverSurface },
    transitionProperty: 'background-color, color',
    transitionDuration: '150ms',
    cursor: 'pointer',
    outline: 'none',
    boxShadow: { default: 'none', ':focus-visible': `0 0 0 2px ${t.focusRing}` },
  },
  on: { backgroundColor: { default: t.hoverSurface, [NARROW]: 'transparent' } },
  // the ground says that somebody is waited for; on the star alone the number does
  waits: {
    color: t.warningForeground,
    backgroundColor: {
      default: `color-mix(in oklab, ${t.warning} 18%, transparent)`,
      [NARROW]: 'transparent',
    },
  },
  // light passing over the star and the words, as one, while it is at work
  sweep: {
    maskImage: {
      default: 'linear-gradient(90deg, rgb(0 0 0 / 0.38) 36%, #000 50%, rgb(0 0 0 / 0.38) 64%)',
      [NARROW]: 'none',
    },
    maskSize: '300% 100%',
    maskRepeat: 'no-repeat',
    maskPosition: '50% 0',
    animationName: { default: sweeping, [NARROW]: 'none', [panel.still]: 'none' },
    animationDuration: '1.9s',
    animationTimingFunction: 'linear',
    animationIterationCount: 'infinite',
  },
  face: { display: 'flex', alignItems: 'center', gap: 7 },
  words: { display: { default: null, [NARROW]: 'none' } },
  wide: { display: { default: 'inline-flex', [NARROW]: 'none' } },
  narrow: { display: { default: 'none', [NARROW]: 'inline-flex' } },
  small: { transform: 'scale(0.66)' },
  // round the star of a narrow bar, for as long as it is at work
  ring: {
    position: 'absolute',
    display: { default: 'none', [NARROW]: 'block' },
    boxSizing: 'border-box',
    width: 30,
    height: 30,
    borderRadius: '50%',
    borderWidth: 1.8,
    borderStyle: 'solid',
    borderColor: `color-mix(in oklab, ${t.generatedFrom} 16%, transparent)`,
    borderBlockStartColor: t.generatedFrom,
    animationName: { default: spinning, [panel.still]: 'none' },
    animationDuration: '1s',
    animationTimingFunction: 'linear',
    animationIterationCount: 'infinite',
  },
  count: {
    position: 'absolute',
    display: { default: 'none', [NARROW]: 'block' },
    insetBlockStart: 1,
    insetInlineStart: 'calc(50% + 3px)',
    boxSizing: 'border-box',
    minWidth: 18,
    paddingInline: 5,
    borderRadius: 9,
    fontSize: 12,
    lineHeight: '18px',
    fontWeight: 600,
    fontVariantNumeric: 'tabular-nums',
    textAlign: 'center',
    color: t.warningForeground,
    backgroundColor: `color-mix(in oklab, ${t.warning} 30%, ${t.background})`,
  },
  over: {
    position: 'absolute',
    display: { default: 'none', [NARROW]: 'block' },
    insetBlockStart: { default: 5, [breakpoints.phone]: 9 },
    insetInlineEnd: { default: 6, [breakpoints.phone]: 8 },
    width: 9,
    height: 9,
    borderRadius: '50%',
    backgroundColor: t.success,
    boxShadow: `0 0 0 2px ${t.background}`,
  },
  bad: { backgroundColor: t.warning },
})

/**
 * The assistant's key: its star and its name at the end of the bar, the star
 * alone where there is no room for more. While the panel is away it says how
 * things stand, and that is all that is ever said of it: nothing of the
 * assistant lies over a page.
 */
export function OpenAssistant() {
  const notice = useNotice()
  const { open: shown, available, activity, waits = 0 } = useAssistant()
  const open = useDockOpen()
  const ahead = useHereAhead()
  if (!notice.available) return null
  const stands = open ? undefined : activity
  const words =
    stands === 'running'
      ? m.sending()
      : stands === 'waiting'
        ? m.toDecide({ count: waits })
        : stands === 'done'
          ? m.done()
          : stands === 'failed'
            ? m.undone()
            : null
  // pressed before the panel itself has come, it says that it is on its way
  const coming = shown && !available
  const working = stands === 'running' || coming
  const waiting = stands === 'waiting'
  return (
    <button
      type="button"
      aria-label={words === null ? m.name() : m.standing({ words })}
      aria-pressed={open}
      data-testid="assistant-key"
      data-assistant-key=""
      data-state={stands}
      aria-busy={coming || undefined}
      {...stylex.props(s.key, open && s.on, waiting && s.waits)}
      onPointerEnter={ahead}
      onFocus={ahead}
      onClick={() => updateAssistant({ open: !shown })}
    >
      {working && <span aria-hidden {...stylex.props(s.ring)} />}
      <span {...stylex.props(s.face, working && s.sweep)}>
        <span {...stylex.props(s.wide)}>
          {waiting ? (
            <span aria-hidden {...stylex.props(shared.dot)} />
          ) : stands === 'done' ? (
            <CircleCheckIcon size={16} aria-hidden {...stylex.props(shared.ok)} />
          ) : stands === 'failed' ? (
            <CircleAlertIcon size={16} aria-hidden {...stylex.props(shared.due)} />
          ) : (
            <AiStar size={17} />
          )}
        </span>
        <span {...stylex.props(s.narrow, working && s.small)}>
          <AiStar size={23} />
        </span>
        <span {...stylex.props(s.words)}>{words ?? m.name()}</span>
      </span>
      {waiting && (
        <span aria-hidden {...stylex.props(s.count)}>
          {waits}
        </span>
      )}
      {(stands === 'done' || stands === 'failed') && (
        <span aria-hidden {...stylex.props(s.over, stands === 'failed' && s.bad)} />
      )}
    </button>
  )
}
