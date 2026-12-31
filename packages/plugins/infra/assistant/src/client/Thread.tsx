import { useEffect, useRef, useState, type ReactNode, type RefObject } from 'react'
import * as stylex from '@stylexjs/stylex'
import { ArrowDownIcon, MessageCircleQuestionIcon } from 'lucide-react'
import { Button } from '@qualy/ui/button'
import { Spinner } from '@qualy/ui/spinner'
import { tokens as t } from '@qualy/ui/theme/tokens.stylex'
import * as m from '#messages'
import type { Broken, ChangeEntry } from '../view.ts'
import { Sent } from './Files.tsx'
import { ObjectName } from './Steps.tsx'
import { Asked, Timeline } from './Timeline.tsx'
import { waitingIn, type Thread as View } from './use-thread.ts'
import { Writing } from './Writing.tsx'
import { shared } from './shared.styles.ts'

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
  // what leads to a place out of sight floats over the foot of the thread
  afloat: {
    position: 'absolute',
    bottom: 12,
    left: '50%',
    transform: 'translateX(-50%)',
    display: 'flex',
    alignItems: 'center',
    gap: 8,
  },
  lead: {
    display: 'grid',
    placeItems: 'center',
    height: 32,
    borderRadius: 999,
    borderWidth: 1,
    borderStyle: 'solid',
    borderColor: t.border,
    backgroundColor: t.surface,
    color: t.foreground,
    font: 'inherit',
    boxShadow: `0 4px 14px -6px color-mix(in oklch, ${t.foreground} 35%, transparent)`,
    cursor: 'pointer',
  },
  latest: { width: 32 },
  toDecide: {
    display: 'flex',
    alignItems: 'center',
    gap: 8,
    paddingInline: 14,
    fontSize: 13,
    whiteSpace: 'nowrap',
  },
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
  readonly files?: readonly string[]
  readonly pairs?: readonly { readonly question: string; readonly answer: string }[]
}

/** what a turn that was broken off leaves its reader with */
export const BROKEN: Record<Broken, () => string> = {
  stopped: m.brokenStopped,
  full: m.full,
  changed: m.brokenChanged,
  unavailable: m.brokenUnavailable,
  failed: m.failed,
}

/** the cards that wait for the reader and are not on the screen, the first one first */
function useOutOfSight(frame: RefObject<HTMLElement | null>, waiting: string) {
  const [out, set] = useState<readonly HTMLElement[]>([])
  useEffect(() => {
    const root = frame.current
    const cards = [
      ...(waiting && root ? root.querySelectorAll<HTMLElement>('[data-status="pending"]') : []),
    ]
    const away = new Set<Element>()
    set([])
    if (!root || !cards.length) return
    const watch = new IntersectionObserver(
      (changes) => {
        for (const { target, isIntersecting } of changes)
          if (isIntersecting) away.delete(target)
          else away.add(target)
        set(cards.filter((card) => away.has(card)))
      },
      // a sliver of one at the edge is no card anybody has read
      { root, rootMargin: '-32px 0px' },
    )
    for (const card of cards) watch.observe(card)
    return () => watch.disconnect()
  }, [frame, waiting])
  return out
}

export function Thread({
  id,
  thread,
  failed,
  onRetry,
  welcome,
  open,
  outbox,
  processing,
  answering,
  onAnswer,
  limit,
  onCarry,
  permission,
  change,
  onFile,
}: {
  id: string
  thread: View | undefined
  failed: boolean
  onRetry: () => void
  /** what stands here before anything was said */
  welcome: ReactNode
  open: boolean
  outbox: Outbox | null
  processing: boolean
  /** the questions are on top of the composer */
  answering: boolean
  onAnswer: () => void
  /** nothing more fits in this conversation */
  limit: boolean
  onCarry: (() => void) | undefined
  permission: ReactNode
  change: (entry: ChangeEntry) => ReactNode
  onFile: (message: string, index: number) => void
}) {
  const scroll = useRef<HTMLDivElement>(null)
  // the thread reads from its foot (s.fromFoot): 0 is the newest line, and
  // whoever reads further up is left where they are
  const [away, stray] = useState(false)
  const posting = outbox !== null
  useEffect(() => {
    const el = scroll.current
    if (el) el.scrollTop = 0
  }, [id, open, posting])
  const unseen = useOutOfSight(
    scroll,
    waitingIn(thread)
      .map((entry) => entry.id)
      .join(','),
  )
  const lead = (card: HTMLElement) => {
    const el = scroll.current
    if (!el) return
    const frame = el.getBoundingClientRect()
    const box = card.getBoundingClientRect()
    // in the middle, or from its head where it is taller than the thread
    const above = Math.max(16, (frame.height - box.height) / 2)
    el.scrollBy({ top: box.top - frame.top - above, behavior: 'smooth' })
    card.focus({ preventScroll: true })
  }
  const turn = thread?.turn
  const current = turn?.status === 'running' ? turn.current : null
  // a reply is its own sign that the assistant is at work
  const writing = (turn?.status === 'running' && !posting && turn.writing) || null
  const questions = thread?.waiting?.kind === 'questions' ? thread.waiting.questions.length : 0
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
            welcome
          ) : failed ? (
            <Button variant="outline" onClick={onRetry}>
              {m.retry()}
            </Button>
          ) : (
            thread && (
              <>
                <Timeline
                  entries={thread.entries}
                  permission={permission}
                  change={change}
                  onFile={onFile}
                />
                {/* the questions wait below, so the thread says they were asked */}
                {questions > 0 && !processing && (
                  <div
                    data-testid="assistant-asking"
                    {...stylex.props(shared.row, shared.step, s.asks)}
                  >
                    <MessageCircleQuestionIcon
                      size={14}
                      aria-hidden
                      {...stylex.props(shared.stepIcon, shared.stepFailed)}
                    />
                    <span>{m.asking({ count: questions })}</span>
                    {!answering && (
                      <button type="button" {...stylex.props(s.inlineLink)} onClick={onAnswer}>
                        {m.answerNow()}
                      </button>
                    )}
                  </div>
                )}
                {turn?.broken && !limit && (
                  <div
                    data-testid="assistant-broken"
                    {...stylex.props(
                      turn.broken === 'failed' || turn.broken === 'unavailable' ? s.warn : s.hint,
                    )}
                  >
                    {BROKEN[turn.broken]()}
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
              <Sent text={outbox.text} files={outbox.files ?? []} />
            ))}
          {writing !== null && <Writing text={writing} />}
          {/* words before a call stay where they are while the call is written */}
          {processing && (writing === null || current) && (
            <div data-testid="assistant-current" {...stylex.props(shared.row, s.tool)}>
              <Spinner />
              <span {...stylex.props(current?.object ? shared.stepWords : shared.clip)}>
                {current?.label ?? m.sending()}
              </span>
              {current?.object && <ObjectName object={current.object} />}
            </div>
          )}
        </div>
      </div>
      {(away || unseen[0]) && (
        <div {...stylex.props(s.afloat)}>
          {unseen[0] && (
            <button
              type="button"
              data-testid="assistant-to-decide"
              {...stylex.props(s.lead, s.toDecide)}
              onClick={() => lead(unseen[0]!)}
            >
              <span aria-hidden {...stylex.props(shared.dot)} />
              {m.toDecide({ count: unseen.length })}
            </button>
          )}
          {away && (
            <button
              type="button"
              aria-label={m.toLatest()}
              title={m.toLatest()}
              data-testid="assistant-latest"
              {...stylex.props(s.lead, s.latest)}
              onClick={() => scroll.current?.scrollTo({ top: 0, behavior: 'smooth' })}
            >
              <ArrowDownIcon size={16} aria-hidden />
            </button>
          )}
        </div>
      )}
    </div>
  )
}
