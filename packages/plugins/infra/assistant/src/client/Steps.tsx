import * as stylex from '@stylexjs/stylex'
import { CheckIcon, CircleAlertIcon, XIcon } from 'lucide-react'
import { NamedIcon } from '@qualy/ui/named-icon'
import { tokens as t } from '@qualy/ui/theme/tokens.stylex'
import { ObjectLink, uncoverPage } from '@qualy/web-runtime'
import * as m from '#messages'
import type { StepEntry, Thing } from '../view.ts'
import { shared } from './shared.styles.ts'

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
  objectMark: { flexShrink: 0, width: 13, height: 13, color: t.mutedForeground },
})

/**
 * One line of what was done. Its mark says how it stands: done, gone wrong,
 * or not done because somebody said no or stopped it.
 */
export type Line = Omit<StepEntry, 'kind' | 'id'>
const MARKS = {
  done: { icon: CheckIcon, name: m.standingDone },
  failed: { icon: CircleAlertIcon, name: m.standingFailed },
  refused: { icon: XIcon, name: m.standingRefused },
  stopped: { icon: XIcon, name: m.standingRefused },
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
  <ThingLink object={object} xstyle={[s.object, s.objectLink]}>
    <NamedIcon name={object.icon} className={stylex.props(s.objectMark).className} />
    <span {...stylex.props(shared.clip)}>{object.name}</span>
  </ThingLink>
)

export function StepLine({ step, times = 1 }: { step: Line; times?: number }) {
  const { icon: Mark, name } = MARKS[step.state]
  const failed = step.state === 'failed'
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
          failed && shared.stepFailed,
          step.state === 'done' && shared.success,
        )}
      />
      <span {...stylex.props(step.object ? shared.stepWords : shared.clip)}>{step.label}</span>
      {step.object && <ObjectName object={step.object} />}
      {step.outcome && (
        <span {...stylex.props(s.outcome, failed && s.outcomeWarn)}>{step.outcome}</span>
      )}
      {times > 1 && (
        <span {...stylex.props(s.outcome, !!step.outcome && s.outcomeNext)}>
          {m.stepTimes({ count: times })}
        </span>
      )}
    </div>
  )
}
