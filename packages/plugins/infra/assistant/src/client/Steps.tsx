import { useState, type RefObject } from 'react'
import * as stylex from '@stylexjs/stylex'
import { ChevronDownIcon, CircleAlertIcon, XIcon } from 'lucide-react'
import { AiStar } from '@qualy/ui/ai-star'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { tokens as t } from '@qualy/ui/theme/tokens.stylex'
import { ObjectLink, uncoverPage } from '@qualy/web-runtime'
import * as m from '#messages'
import type { StepEntry, Thing } from '../view.ts'
import { panel } from './panel.stylex.ts'
import { shared } from './shared.styles.ts'

const drawing = stylex.keyframes({ from: { strokeDashoffset: 24 }, to: { strokeDashoffset: 0 } })
const leaving = stylex.keyframes({
  from: { opacity: 1, filter: 'blur(0)', transform: 'none' },
  to: { opacity: 0, filter: 'blur(3px)', transform: 'rotate(90deg) scale(0.3)' },
})
const folding = stylex.keyframes({
  from: { gridTemplateColumns: '1fr', opacity: 1, marginInlineEnd: 0 },
  to: { gridTemplateColumns: '0fr', opacity: 0 },
})
const settling = stylex.keyframes({ from: { color: t.surfaceMutedForeground } })
const arriving = stylex.keyframes({ from: { opacity: 0 } })
const s = stylex.create({
  list: { display: 'grid', gap: { default: 5, [breakpoints.phone]: 6 }, margin: 0, padding: 0 },
  line: {
    display: 'flex',
    minWidth: 0,
    minHeight: 22,
    alignItems: 'center',
    gap: 8,
    fontSize: { default: 13.5, [breakpoints.phone]: 14 },
    lineHeight: '22px',
    color: t.mutedForeground,
    listStyleType: 'none',
  },
  glyph: {
    position: 'relative',
    display: 'grid',
    width: 16,
    height: 22,
    flexShrink: 0,
    placeItems: 'center',
  },
  layer: { gridArea: '1 / 1' },
  // a tick that is drawn as the star before it goes out
  tick: { strokeDasharray: 24, strokeDashoffset: 0, color: t.success },
  ticks: {
    animationName: { default: drawing, [panel.still]: 'none' },
    animationDuration: '280ms',
    animationDelay: '80ms',
    animationTimingFunction: 'cubic-bezier(0.4, 0, 0.2, 1)',
    animationFillMode: 'backwards',
  },
  gone: {
    opacity: 0,
    animationName: { default: leaving, [panel.still]: 'none' },
    animationDuration: '240ms',
    animationTimingFunction: 'ease-in',
  },
  words: { flexShrink: 0 },
  // The line that said what was going on becomes the one that says what was
  // done where it stands: the words both have never go out, what only the
  // first had folds away, and what is new comes in beside them.
  settles: {
    animationName: { default: settling, [panel.still]: 'none' },
    animationDuration: '320ms',
  },
  was: {
    display: 'inline-grid',
    overflow: 'hidden',
    verticalAlign: 'bottom',
    gridTemplateColumns: '0fr',
    opacity: 0,
    whiteSpace: 'nowrap',
    animationName: { default: folding, [panel.still]: 'none' },
    animationDuration: '240ms',
    animationTimingFunction: panel.go,
  },
  // drawn and not written: it is no part of the line any more
  wasIn: { minWidth: 0, overflow: 'hidden', '::before': { content: 'attr(data-was)' } },
  arrives: {
    animationName: { default: arriving, [panel.still]: 'none' },
    animationDuration: '260ms',
    animationDelay: '80ms',
    animationFillMode: 'backwards',
  },
  outcome: { flexShrink: 0, marginInlineStart: 'auto', paddingInlineStart: 10 },
  second: { marginInlineStart: 0 },
  name: {
    minWidth: 0,
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
    fontWeight: 500,
    color: t.surfaceMutedForeground,
  },
  link: {
    textDecorationLine: { default: 'none', ':hover': 'underline' },
    textDecorationColor: `color-mix(in oklab, ${t.foreground} 28%, transparent)`,
    textUnderlineOffset: 3,
    cursor: 'pointer',
  },
  folded: {
    display: 'flex',
    minHeight: 22,
    alignItems: 'center',
    gap: 8,
    margin: 0,
    padding: 0,
    borderWidth: 0,
    color: { default: t.mutedForeground, ':hover': t.foreground },
    font: 'inherit',
    fontSize: { default: 13.5, [breakpoints.phone]: 14 },
    lineHeight: '22px',
    textAlign: 'start',
    backgroundColor: 'transparent',
    cursor: 'pointer',
  },
  chevron: { flexShrink: 0 },
  turned: { transform: 'rotate(180deg)' },
})

/**
 * One line of what was done. Its mark says how it stands: done, gone wrong,
 * or not done because somebody said no or stopped it.
 */
export type Line = Omit<StepEntry, 'kind' | 'id'>
const STANDS = {
  done: m.standingDone,
  failed: m.standingFailed,
  refused: m.standingRefused,
  stopped: m.standingRefused,
} as const

/** the name of a thing, which leads to its page where the reader has one */
export function ThingLink({
  object: { type, id, name, within },
  xstyle,
  children,
}: {
  object: Thing
  /** how it looks, and what a link adds to that */
  xstyle: readonly [plain: stylex.StyleXStyles, link: stylex.StyleXStyles]
  children: React.ReactNode
}) {
  const [look, link] = xstyle
  const plain = (
    <span data-testid="assistant-object" title={name} {...stylex.props(look)}>
      {children}
    </span>
  )
  if (id === null) return plain
  return (
    <ObjectLink
      object={{ type, id, ...(within ? { within } : {}) }}
      unavailable={plain}
      data-testid="assistant-object"
      title={m.openObject({ name })}
      {...stylex.props(look, link)}
      onClick={(e) => {
        if (!e.metaKey && !e.ctrlKey && !e.shiftKey) uncoverPage()
      }}
    >
      {children}
    </ObjectLink>
  )
}
export const ObjectName = ({ object }: { object: Thing }) => (
  <ThingLink object={object} xstyle={[s.name, s.link]}>
    {object.name}
  </ThingLink>
)

/** the words something went by, such as those that were searched for */
export const By = ({ words }: { words: string }) => (
  <span title={words} {...stylex.props(s.name)}>
    {words}
  </span>
)

/** the tick, drawn by hand so that it can be seen to be drawn */
function Tick({ comes }: { comes: boolean }) {
  return (
    <svg
      width="14"
      height="14"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
      {...stylex.props(s.layer)}
    >
      <path d="M20 6 9 17l-5-5" {...stylex.props(s.tick, comes && s.ticks)} />
    </svg>
  )
}

export function StepLine({
  step,
  times = 1,
  fresh = false,
  doing,
}: {
  step: Line
  times?: number
  /** it has just come to its end before the reader's eyes, in the line that said it was going on */
  fresh?: boolean
  doing?: RefObject<string>
}) {
  const { state, label, object, by, outcome } = step
  // as it was called until now, where that is the same with something before it
  const [was] = useState(() => {
    const last = fresh ? (doing?.current ?? '') : ''
    return last !== label && last.endsWith(label) ? last.slice(0, -label.length) : ''
  })
  const failed = state === 'failed'
  return (
    <li data-testid="assistant-step" data-state={state} {...stylex.props(s.line)}>
      <span role="img" aria-label={STANDS[state]()} {...stylex.props(s.glyph)}>
        {state === 'done' ? (
          <>
            {fresh && (
              <span {...stylex.props(s.layer, s.gone)}>
                <AiStar size={16} />
              </span>
            )}
            <Tick comes={fresh} />
          </>
        ) : failed ? (
          <CircleAlertIcon size={14} {...stylex.props(shared.due)} />
        ) : (
          <XIcon size={14} />
        )}
      </span>
      <span {...stylex.props(object || by ? s.words : shared.clip, fresh && s.settles)}>
        {was !== '' && (
          <span aria-hidden {...stylex.props(s.was)}>
            <span data-was={was} {...stylex.props(s.wasIn)} />
          </span>
        )}
        {label}
      </span>
      {object ? <ObjectName object={object} /> : by && <By words={by} />}
      {outcome && (
        <span {...stylex.props(s.outcome, failed && shared.due, fresh && s.arrives)}>
          {outcome}
        </span>
      )}
      {times > 1 && (
        <span {...stylex.props(s.outcome, !!outcome && s.second)}>
          {m.stepTimes({ count: times })}
        </span>
      )}
    </li>
  )
}

/** as many as are read at a glance; more of them are one line until somebody asks */
const SHOWN = 5

/** a run of steps: each on a line, and a long one folded once it is over */
export function StepList({
  lines,
  going,
  fresh,
  doing,
}: {
  lines: readonly { readonly step: Line; readonly times: number }[]
  /** there may be more of them in a moment */
  going: boolean
  fresh: (at: number) => boolean
  doing?: RefObject<string>
}) {
  const [whole, unfold] = useState(false)
  const folds = !going && lines.length > SHOWN && lines.every(({ step }) => step.state === 'done')
  const [first] = lines
  return (
    <ul {...stylex.props(s.list)}>
      {folds && (
        <li {...stylex.props(s.line)}>
          <button
            type="button"
            aria-expanded={whole}
            title={whole ? m.foldSteps() : m.unfoldSteps()}
            {...stylex.props(s.folded)}
            onClick={() => unfold(!whole)}
          >
            <span aria-hidden {...stylex.props(s.glyph)}>
              <Tick comes={false} />
            </span>
            {m.stepsMore({ label: first!.step.label, count: lines.length })}
            <ChevronDownIcon
              size={15}
              aria-hidden
              {...stylex.props(s.chevron, whole && s.turned)}
            />
          </button>
        </li>
      )}
      {(!folds || whole) &&
        lines.map(({ step, times }, at) => (
          <StepLine
            key={at}
            step={step}
            times={times}
            fresh={fresh(at)}
            {...(doing ? { doing } : {})}
          />
        ))}
    </ul>
  )
}
