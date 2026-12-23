import { useEffect, useRef, useState } from 'react'
import * as stylex from '@stylexjs/stylex'
import { ArrowDownIcon, MessageCircleQuestionIcon } from 'lucide-react'
import { Button } from '@qualy/ui/button'
import { Spinner } from '@qualy/ui/spinner'
import { tokens as t } from '@qualy/ui/theme/tokens.stylex'
import * as m from '#messages'
import { Creation } from './Creation.tsx'
import { Sent } from './Files.tsx'
import { Permission } from './Permission.tsx'
import { ObjectName, StepLine } from './Steps.tsx'
import { Asked, Timeline, under, type Pair } from './Timeline.tsx'
import type { View } from './use-thread.ts'
import { shared } from './shared.styles.ts'

const waving = stylex.keyframes({
  '0%, 60%, 100%': { transform: 'rotate(0deg)' },
  '10%, 30%': { transform: 'rotate(14deg)' },
  '20%': { transform: 'rotate(-8deg)' },
  '40%': { transform: 'rotate(-4deg)' },
  '50%': { transform: 'rotate(10deg)' },
})
const s = stylex.create({
  // The conversation scrolls from its foot: the browser opens it on the
  // newest line before any script runs, and it stays there while what is
  // above it takes its final height.
  threadFrame: {
    position: 'relative',
    display: 'flex',
    flexDirection: 'column',
    flexGrow: 1,
    minHeight: 0,
  },
  fromFoot: { display: 'flex', flexDirection: 'column-reverse' },
  // a short conversation still starts at the top
  thread: { flexGrow: 1, flexShrink: 0 },
  latest: {
    position: 'absolute',
    bottom: 12,
    left: '50%',
    transform: 'translateX(-50%)',
    display: 'grid',
    placeItems: 'center',
    width: 32,
    height: 32,
    borderRadius: 999,
    borderWidth: 1,
    borderStyle: 'solid',
    borderColor: t.border,
    backgroundColor: t.surface,
    color: t.foreground,
    boxShadow: `0 4px 14px -6px color-mix(in oklch, ${t.foreground} 35%, transparent)`,
    cursor: 'pointer',
  },
  hello: {
    display: 'flex',
    flexDirection: 'column',
    justifyContent: 'center',
    gap: 8,
    height: '100%',
    minHeight: 170,
    paddingInline: 4,
  },
  helloLine: { gap: 10, margin: 0, fontSize: 22, fontWeight: 600, lineHeight: 1.3 },
  // a wave on arrival, once; still for a reader who asked for less motion
  wave: {
    display: 'inline-block',
    transformOrigin: '70% 80%',
    animationName: { default: waving, '@media (prefers-reduced-motion: reduce)': 'none' },
    animationDuration: '1.4s',
    animationTimingFunction: 'ease-in-out',
  },
  helloWords: { margin: 0, color: t.surfaceMutedForeground },
  hint: { fontSize: 12, color: t.mutedForeground, whiteSpace: 'pre-wrap' },
  tool: { fontSize: 13, color: t.surfaceMutedForeground, marginBlock: 14 },
  asks: { marginBlock: 10 },
  warn: { color: t.warningForeground, fontSize: 12 },
  inlineLink: {
    padding: 0,
    marginInlineStart: 4,
    borderWidth: 0,
    backgroundColor: 'transparent',
    color: t.foreground,
    font: 'inherit',
    textDecoration: 'underline',
    textUnderlineOffset: 3,
    cursor: 'pointer',
  },
})

/** what was sent and has not been seen to arrive yet */
export interface Outbox {
  readonly revision: number
  readonly text: string
  readonly attachments?: readonly string[]
  readonly pairs?: Pair[]
}

export function Thread({
  id,
  view,
  failed,
  onRetry,
  displayName,
  open,
  phone,
  outbox,
  processing,
  progress,
  answering,
  onAnswer,
  limit,
  onCarry,
  permit,
  create,
  review,
  onReport,
}: {
  id: string
  view: View | undefined
  failed: boolean
  onRetry: () => void
  displayName: string | undefined
  open: boolean
  phone: boolean
  outbox: Outbox | null
  processing: boolean
  progress: string
  /** the questions are on top of the composer */
  answering: boolean
  onAnswer: () => void
  /** nothing more fits in this conversation */
  limit: boolean
  onCarry: (() => void) | undefined
  permit: { readonly pending: boolean; readonly decide: (as: 'allow' | 'decline') => void }
  create: { readonly pending: boolean; readonly decide: (as: 'create' | 'decline') => void }
  review: (id: string) => void
  /** tells the assistant again what came of a review, when that did not arrive */
  onReport: { readonly pending: boolean; readonly retry: () => void } | null
}) {
  const scroll = useRef<HTMLDivElement>(null)
  // the thread reads from its foot (s.fromFoot): 0 is the newest line
  const [away, stray] = useState(false)
  const revision = view?.conversation.revision ?? 0
  const posting = outbox !== null
  useEffect(() => {
    const el = scroll.current
    if (el) el.scrollTop = 0
  }, [revision, id, open, processing, progress, posting])
  const pending = view?.work.pending ?? []
  const creating = view?.work.pendingCreation ?? null
  const permitting = view?.work.pendingCapability ?? null
  const current = under(view?.turn?.status === 'running' ? view.turn.current : null, false)
  return (
    <div {...stylex.props(s.threadFrame)}>
      <div
        ref={scroll}
        data-testid="assistant-thread"
        {...stylex.props(shared.scroll, s.fromFoot)}
        onScroll={(e) => {
          // the newest line is at the foot; scrolled above it, offer the way back
          const above = e.currentTarget.scrollTop < -120
          if (above !== away) stray(above)
        }}
      >
        <div {...stylex.props(s.thread)}>
          {!id && !posting ? (
            <div {...stylex.props(s.hello)}>
              <h2 {...stylex.props(shared.row, s.helloLine)}>
                <span aria-hidden {...stylex.props(s.wave)}>
                  👋
                </span>
                {displayName ? m.blankNamed({ name: displayName }) : m.blank()}
              </h2>
              <p {...stylex.props(s.helloWords)}>{m.intro()}</p>
            </div>
          ) : failed ? (
            <Button variant="outline" onClick={onRetry}>
              {m.retry()}
            </Button>
          ) : (
            view && (
              <>
                <Timeline
                  messages={view.messages}
                  work={view.work}
                  awaited={permitting?.messageId ?? creating?.messageId}
                  review={review}
                />
                {permitting && !processing && (
                  <Permission
                    ability={permitting}
                    phone={phone}
                    pending={permit.pending}
                    decide={permit.decide}
                  />
                )}
                {creating && !processing && (
                  <Creation
                    preview={creating}
                    phone={phone}
                    pending={create.pending}
                    decide={create.decide}
                  />
                )}
                {/* the questions wait below, so the thread says they were asked */}
                {pending.length > 0 && !processing && (
                  <div
                    data-testid="assistant-asking"
                    {...stylex.props(shared.row, shared.step, s.asks)}
                  >
                    <MessageCircleQuestionIcon
                      size={14}
                      aria-hidden
                      {...stylex.props(shared.stepIcon, shared.stepFailed)}
                    />
                    <span>{m.asking({ count: pending.length })}</span>
                    {!answering && (
                      <button type="button" {...stylex.props(s.inlineLink)} onClick={onAnswer}>
                        {m.answerNow()}
                      </button>
                    )}
                  </div>
                )}

                {view.turn?.stepLimit && <div {...stylex.props(s.hint)}>{m.steps()}</div>}
                {view.turn?.status === 'interrupted' && view.turn.current && (
                  <div {...stylex.props(shared.steps)}>
                    <StepLine step={under(view.turn.current, true)} />
                  </div>
                )}
                {view.turn?.status === 'interrupted' && !limit && (
                  <div
                    {...stylex.props(
                      view.turn.errorCode === 'capability-unavailable' ? s.hint : s.warn,
                    )}
                  >
                    {view.turn.errorCode === 'run-budget'
                      ? m.budget()
                      : view.turn.errorCode === 'capability-unavailable'
                        ? m.closedMeanwhile()
                        : m.interrupted()}
                  </div>
                )}
                {limit && (
                  <>
                    <p>{m.full()}</p>
                    <Button onClick={onCarry} disabled={!onCarry}>
                      {m.carry()}
                    </Button>
                  </>
                )}
              </>
            )
          )}
          {posting &&
            (outbox.pairs ? (
              <Asked pairs={outbox.pairs} />
            ) : (
              <Sent
                text={outbox.text}
                attachments={(outbox.attachments ?? []).map((name) => ({ name }))}
              />
            ))}
          {onReport && (
            <Button
              size="sm"
              variant="outline"
              disabled={onReport.pending}
              onClick={onReport.retry}
            >
              {m.retryReport()}
            </Button>
          )}
          {processing && (
            <div data-testid="assistant-current" {...stylex.props(shared.row, s.tool)}>
              <Spinner />
              <span {...stylex.props(current.object ? shared.stepWords : shared.clip)}>
                {current.label}
              </span>
              {current.object && <ObjectName object={current.object} />}
            </div>
          )}
        </div>
      </div>
      {away && (
        <button
          type="button"
          aria-label={m.toLatest()}
          title={m.toLatest()}
          data-testid="assistant-latest"
          {...stylex.props(s.latest)}
          onClick={() => scroll.current?.scrollTo({ top: 0, behavior: 'smooth' })}
        >
          <ArrowDownIcon size={16} aria-hidden />
        </button>
      )}
    </div>
  )
}
