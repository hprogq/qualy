import * as stylex from '@stylexjs/stylex'
import {
  CheckIcon,
  CircleAlertIcon,
  FileIcon,
  FunctionSquareIcon,
  HourglassIcon,
  XIcon,
} from 'lucide-react'
import { tokens as t } from '@qualy/ui/theme/tokens.stylex'
import { ObjectLink } from '@qualy/web-runtime'
import * as m from '#messages'
import { close } from './controls.tsx'
import { shared } from './shared.styles.ts'

/** narrower than this, the panel floats over the page instead of beside it */
const AFLOAT = '(max-width: 1199.98px)'
const s = stylex.create({
  // how it came out, at the far end of the line
  outcome: { flexShrink: 0, marginInlineStart: 'auto', color: t.mutedForeground },
  outcomeNext: { marginInlineStart: 0 },
  outcomeWarn: { color: t.warningForeground },
  // what a step was on, set apart from the words for what was done to it
  object: {
    display: 'inline-flex',
    minWidth: 0,
    alignItems: 'center',
    gap: 5,
    paddingBlock: 2,
    paddingInline: 7,
    borderRadius: 6,
    fontSize: 13,
    color: t.foreground,
    backgroundColor: t.surfaceMuted,
  },
  objectLink: {
    textDecoration: 'none',
    cursor: 'pointer',
    backgroundColor: { default: t.surfaceMuted, ':hover': t.selectedSurface },
  },
  objectMark: { flexShrink: 0, color: t.mutedForeground },
})

export type Named = {
  readonly type: string
  readonly name: string
  readonly id?: string | undefined
}
/**
 * How a step stands, which is all its mark says: done, waiting on the
 * reader, gone wrong, or not done because someone said no.
 */
type Standing = 'done' | 'waiting' | 'failed' | 'refused'
export type Step = {
  label: string
  /** what it was done to, shown as a thing of its own beside the words */
  object?: Named | null
  outcome: string | null
  state: Standing
}

const MARKS = {
  done: { icon: CheckIcon, name: m.standingDone },
  waiting: { icon: HourglassIcon, name: m.standingWaiting },
  failed: { icon: CircleAlertIcon, name: m.standingFailed },
  refused: { icon: XIcon, name: m.standingRefused },
} as const
/** what a step was on: a formula wears the formula mark, whatever was done to it */
export function ObjectName({ object }: { object: Named }) {
  const Mark = object.type === 'formula' ? FunctionSquareIcon : FileIcon
  const { type, id, name } = object
  const shown = (
    <>
      <Mark size={13} aria-hidden {...stylex.props(s.objectMark)} />
      <span {...stylex.props(shared.clip)}>{name}</span>
    </>
  )
  const plain = (
    <span data-testid="assistant-object" {...stylex.props(s.object)}>
      {shown}
    </span>
  )
  if (id === undefined) return plain
  return (
    <ObjectLink
      object={{ type, id }}
      unavailable={plain}
      data-testid="assistant-object"
      title={m.openObject({ name })}
      {...stylex.props(s.object, s.objectLink)}
      onClick={(e) => {
        // over the page rather than beside it, the panel makes way
        if (!e.metaKey && !e.ctrlKey && !e.shiftKey && window.matchMedia(AFLOAT).matches) close()
      }}
    >
      {shown}
    </ObjectLink>
  )
}
export function StepLine({ step, times = 1 }: { step: Step; times?: number }) {
  const { icon: Mark, name } = MARKS[step.state]
  const attention = step.state === 'waiting' || step.state === 'failed'
  return (
    <div
      data-testid="assistant-step"
      data-state={step.state}
      {...stylex.props(shared.row, shared.step)}
    >
      <Mark
        size={14}
        role="img"
        aria-label={name()}
        {...stylex.props(
          shared.stepIcon,
          attention && shared.stepFailed,
          step.state === 'done' && shared.success,
        )}
      />
      <span {...stylex.props(step.object ? shared.stepWords : shared.clip)}>{step.label}</span>
      {step.object && <ObjectName object={step.object} />}
      {step.outcome && (
        <span {...stylex.props(s.outcome, attention && s.outcomeWarn)}>{step.outcome}</span>
      )}
      {times > 1 && (
        <span {...stylex.props(s.outcome, !!step.outcome && s.outcomeNext)}>
          {m.stepTimes({ count: times })}
        </span>
      )}
    </div>
  )
}
