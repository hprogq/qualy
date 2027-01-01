import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
  type RefObject,
  useMemo,
} from 'react'
import * as stylex from '@stylexjs/stylex'
import {
  ArrowDownIcon,
  CircleAlertIcon,
  CircleDashedIcon,
  CircleStopIcon,
  MessageCircleQuestionIcon,
} from 'lucide-react'
import { downloadText, fileNameOf } from '@qualy/ui/download'
import { Button } from '@qualy/ui/button'
import { NamedIcon } from '@qualy/ui/named-icon'
import { Skeleton } from '@qualy/ui/skeleton'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { tokens as t } from '@qualy/ui/theme/tokens.stylex'
import { useHydrating } from '@qualy/ui/use-hydrating'
import { useApi, useApiMutation } from '@qualy/web-runtime'
import * as m from '#messages'
import type { Broken, Offer } from '../view.ts'
import { client } from './api.ts'
import { Card } from './Card.tsx'
import { fail } from './acts.ts'
import type { Going } from './hearing.ts'
import { Forming, LiveLine } from './Live.tsx'
import { Permission } from './Permission.tsx'
import { Reply } from './Reply.tsx'
import { Asked, Sent } from './Said.tsx'
import { panel } from './panel.stylex.ts'
import { shared } from './shared.styles.ts'
import { useTalk } from './talk.ts'
import { Results, resultsIn } from './results.ts'
import { Timeline } from './Timeline.tsx'
import { useGoing } from './use-hearing.ts'
import { waitingIn } from './use-thread.ts'

/** how far under the head of the panel the reader's own words come to stand */
const UNDER_HEAD = 8

// a conversation a server drew opens at what was said last, before any script
// has run: for a moment it can rest nowhere else (components/rail/list.ts)
const begins = stylex.keyframes({
  from: { scrollSnapType: 'y mandatory' },
  to: { scrollSnapType: 'y mandatory' },
})
const rising = stylex.keyframes({
  from: { opacity: 0, filter: 'blur(4px)', transform: 'translate(-50%, 8px)' },
})
const spinning = stylex.keyframes({ to: { transform: 'rotate(1turn)' } })
const showing = stylex.keyframes({ from: { opacity: 0 } })
const HAIR = `inset 0 0 0 1px ${t.border}`
const s = stylex.create({
  frame: {
    position: 'relative',
    display: 'flex',
    minHeight: 0,
    flexGrow: 1,
    flexShrink: 1,
    flexBasis: '0%',
    flexDirection: 'column',
  },
  roll: {
    scrollPaddingBlockStart: UNDER_HEAD,
    maskImage: 'linear-gradient(transparent, #000 9px, #000 calc(100% - 15px), transparent)',
    // the place is kept by hand, and the browser would keep another
    overflowAnchor: 'none',
  },
  begins: { animationName: begins, animationDuration: '100ms' },
  said: {
    display: 'flex',
    flexShrink: 0,
    flexDirection: 'column',
    gap: { default: 14, [breakpoints.phone]: 15 },
    paddingBlock: { default: '8px 20px', [breakpoints.phone]: '10px 20px' },
  },
  room: { flexShrink: 0 },
  // one that is there at once is not announced
  bones: {
    display: 'grid',
    gap: 12,
    animationName: showing,
    animationDuration: '160ms',
    animationDelay: '200ms',
    animationFillMode: 'backwards',
  },
  boneSent: { display: 'grid', justifyItems: 'end', marginBlockEnd: 8 },
  // what leads to a place out of sight stands over the foot of the conversation
  lead: {
    position: 'absolute',
    zIndex: 3,
    insetBlockEnd: 10,
    insetInlineStart: '50%',
    display: 'flex',
    height: 34,
    alignItems: 'center',
    gap: 8,
    margin: 0,
    paddingBlock: 0,
    paddingInline: 14,
    borderWidth: 0,
    borderRadius: 18,
    color: t.foreground,
    font: 'inherit',
    fontSize: 13,
    whiteSpace: 'nowrap',
    backgroundColor: t.surface,
    boxShadow: `0 0 0 1px ${t.border}, 0 6px 18px -8px rgb(0 0 0 / 0.35)`,
    transform: 'translateX(-50%)',
    cursor: 'pointer',
    animationName: { default: rising, [panel.still]: 'none' },
    animationDuration: '240ms',
    animationTimingFunction: panel.go,
  },
  round: {
    width: 36,
    height: 36,
    justifyContent: 'center',
    paddingInline: 0,
    borderRadius: '50%',
  },
  // there is more to come under there, for as long as it goes round
  ring: {
    position: 'absolute',
    inset: -1,
    borderRadius: '50%',
    borderWidth: 1.8,
    borderStyle: 'solid',
    borderColor: 'transparent',
    borderBlockStartColor: t.generatedFrom,
    animationName: { default: spinning, [panel.still]: 'none' },
    animationDuration: '1s',
    animationTimingFunction: 'linear',
    animationIterationCount: 'infinite',
  },
  // ---- how it ended, where there is something to say of it
  next: {
    display: 'flex',
    flexWrap: 'wrap',
    gap: 8,
    marginBlockStart: 14,
  },
  nextOne: {
    display: 'inline-flex',
    boxSizing: 'border-box',
    maxWidth: '100%',
    minHeight: { default: 32, [breakpoints.phone]: 40 },
    alignItems: 'center',
    gap: 7,
    margin: 0,
    paddingInline: 12,
    borderWidth: 1,
    borderStyle: 'solid',
    borderColor: t.border,
    borderRadius: 999,
    color: t.foreground,
    font: 'inherit',
    fontSize: 13.5,
    lineHeight: '20px',
    backgroundColor: {
      default: 'transparent',
      ':hover': t.hoverSurface,
      ':active': t.hoverSurface,
    },
    transitionProperty: 'background-color',
    transitionDuration: '120ms',
    cursor: 'pointer',
    outline: 'none',
    boxShadow: { default: 'none', ':focus-visible': `0 0 0 2px ${t.focusRing}` },
  },
  nextIcon: { width: 15, height: 15, flexShrink: 0, color: t.mutedForeground },
  over: {
    display: 'flex',
    alignItems: 'flex-start',
    gap: 9,
    fontSize: 13.5,
    lineHeight: '22px',
    color: t.mutedForeground,
  },
  overIcon: { flexShrink: 0, marginBlockStart: 3 },
  overWords: { margin: 0, flexGrow: 1, textWrap: 'var(--q-tidy-wrap)' },
  halt: {
    padding: 15,
    borderRadius: 14,
    backgroundColor: t.surfaceInset,
    boxShadow: HAIR,
  },
  haltName: { display: 'block', fontWeight: 600 },
  haltWords: {
    margin: '2px 0 12px',
    fontSize: 13.5,
    color: t.surfaceMutedForeground,
  },
})

/** what a turn that was broken off leaves its reader with */
const BROKEN: Record<Exclude<Broken, 'full'>, () => string> = {
  stopped: m.brokenStopped,
  changed: m.brokenChanged,
  unavailable: m.brokenUnavailable,
  spent: m.brokenSpent,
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

/**
 * Keeps to what the reader is at.
 *
 * A model writes ten times faster than anybody reads, so the view does not run
 * after it. What was sent comes to stand at the head, what is answered grows
 * under it, and the view stays where it is; whether there is more below is
 * said. Somebody who goes to the end is kept there until they turn away from it.
 */
function usePlace({
  id,
  open,
  ready,
  sent,
  going,
}: {
  id: string
  open: boolean
  /** what was said in it is here */
  ready: boolean
  /** counts what was sent from here: each comes to stand at the head */
  sent: number
  going: boolean
}) {
  const roll = useRef<HTMLDivElement>(null)
  const said = useRef<HTMLDivElement>(null)
  const room = useRef<HTMLDivElement>(null)
  const [under, tell] = useState(false)
  const follows = useRef(false)
  /** something was sent from here, and what stands under it has the room to grow in */
  const holds = useRef(false)

  const look = useCallback(() => {
    const [view, words, free] = [roll.current, said.current, room.current]
    if (!view || !words || !free) return
    const last = [...words.querySelectorAll<HTMLElement>('[data-said]')].at(-1)
    // as much room as the last of it needs to be able to stand at the head
    const wants =
      holds.current && last
        ? view.clientHeight - UNDER_HEAD - (words.offsetHeight - (last.offsetTop - words.offsetTop))
        : 0
    const given = `${String(Math.max(0, Math.round(wants)))}px`
    if (free.style.height !== given) free.style.height = given
    const end = words.offsetTop + words.offsetHeight - view.clientHeight
    if (follows.current && view.scrollTop < end) view.scrollTop = end
    tell(end - view.scrollTop > 36)
  }, [])
  const toLast = useCallback((behavior: ScrollBehavior) => {
    const [view, words] = [roll.current, said.current]
    const last = words && [...words.querySelectorAll<HTMLElement>('[data-said]')].at(-1)
    if (!view || !last) return
    view.scrollTo({ top: last.offsetTop - view.offsetTop - UNDER_HEAD, behavior })
  }, [])

  // another conversation, or the panel come up again: at what was said last
  useLayoutEffect(() => {
    holds.current = false
    follows.current = false
    look()
    toLast('instant')
    look()
  }, [id, open, ready, look, toLast])
  const before = useRef(sent)
  useLayoutEffect(() => {
    if (before.current === sent) return
    before.current = sent
    holds.current = true
    follows.current = false
    look()
    toLast(window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth')
  }, [sent, look, toLast])
  useLayoutEffect(look)
  useEffect(() => {
    const [view, words] = [roll.current, said.current]
    if (!view || !words) return
    const sizes = new ResizeObserver(look)
    sizes.observe(view)
    sizes.observe(words)
    const turns = (event: Event) => {
      if (event instanceof WheelEvent && event.deltaY > 0) return
      follows.current = false
    }
    view.addEventListener('scroll', look, { passive: true })
    view.addEventListener('wheel', turns, { passive: true })
    view.addEventListener('touchmove', turns, { passive: true })
    return () => {
      sizes.disconnect()
      view.removeEventListener('scroll', look)
      view.removeEventListener('wheel', turns)
      view.removeEventListener('touchmove', turns)
    }
  }, [look])
  return {
    roll,
    said,
    room,
    under,
    toEnd: () => {
      const [view, words] = [roll.current, said.current]
      if (!view || !words) return
      follows.current = going
      view.scrollTo({
        top: words.offsetTop + words.offsetHeight - view.clientHeight,
        behavior: 'smooth',
      })
    },
  }
}

interface Seen {
  text: string
  shown: number
}

/**
 * What the assistant is at: the words it is writing, and what it does. Drawn
 * apart from the conversation, for it changes many times a second.
 */
function Underway({ seen, doing }: { seen: RefObject<Seen>; doing: RefObject<string> }) {
  const { thread, hearing, outbox } = useTalk()
  const turn = thread?.turn
  // of what was only just sent there is nothing yet
  const going = turn?.status === 'running' && outbox === null
  const now = useGoing(hearing, {
    writing: turn?.writing || null,
    current: turn?.current ?? null,
  })
  const { writing, current } = going ? now : NOTHING_YET
  if (writing !== null) seen.current.text = writing
  const forming = !!current && (current.names.length > 0 || !!current.text)
  return (
    <>
      {writing !== null && (
        <Reply
          text={writing}
          writing
          from={0}
          onShown={(shown) => {
            seen.current.shown = shown
          }}
        />
      )}
      {/* words before a call stay where they are while the call is written */}
      {forming ? (
        <Forming current={current} />
      ) : (
        (writing === null || current) && <LiveLine current={current} doing={doing} />
      )}
    </>
  )
}
const NOTHING_YET: Going = { writing: null, current: null }

export function Thread() {
  const talk = useTalk()
  const { id, thread, outbox, processing, questions, changes, full, open } = talk
  const api = useApi(client).assistant
  const hydrating = useHydrating()
  const [drawn] = useState(hydrating)
  const [sent, count] = useState(0)
  const was = useRef(outbox)
  if (outbox !== was.current) {
    was.current = outbox
    if (outbox) count(sent + 1)
  }
  const { roll, said, room, under, toEnd } = usePlace({
    id,
    open,
    ready: thread !== undefined,
    sent,
    going: processing,
  })

  // What was here when the reader came stands there; what comes after that
  // comes into view. Known by the conversation, for each is come to anew.
  const known = useRef<{ id: string; ids: Set<string> } | null>(null)
  const entries = thread?.entries
  const isFresh = (one: string) => {
    if (hydrating || known.current?.id !== id) return false
    return !known.current.ids.has(one)
  }
  useEffect(() => {
    if (!entries) return
    if (known.current?.id === id) return
    known.current = { id, ids: new Set(entries.map((entry) => entry.id)) }
  }, [entries, id])

  const turn = thread?.turn
  // how much of the reply that was written last its reader has seen
  const read = useRef<Seen>({ text: '', shown: 0 })
  const doing = useRef('')
  const seenOf = (text: string) => {
    const { text: had, shown } = read.current
    return had !== '' && text.startsWith(had.slice(0, 24)) ? Math.min(shown, text.length) : 0
  }

  const unseen = useOutOfSight(
    roll,
    waitingIn(thread)
      .map((entry) => entry.id)
      .join(','),
  )
  const lead = (card: HTMLElement) => {
    const view = roll.current
    if (!view) return
    const frame = view.getBoundingClientRect()
    const box = card.getBoundingClientRect()
    // in the middle, or from its head where it is taller than what it stands in
    const above = Math.max(16, (frame.height - box.height) / 2)
    view.scrollBy({ top: box.top - frame.top - above, behavior: 'smooth' })
    card.focus({ preventScroll: true })
  }
  const save = useApiMutation({
    mutationFn: ({ message, index }: { message: string; index: number }) =>
      api.getFile({ params: { id, message, file: String(index + 1) } }),
    onSuccess: ({ name, text }) => downloadText({ filename: fileNameOf([name], ''), text }),
    onError: fail,
  })
  const broken = turn?.broken
  const results = useMemo(() => resultsIn(entries ?? []), [entries])
  return (
    <div {...stylex.props(s.frame)}>
      <div
        ref={roll}
        data-testid="assistant-thread"
        {...stylex.props(shared.body, s.roll, drawn && s.begins)}
      >
        <div ref={said} {...stylex.props(s.said)}>
          <Results value={results}>
            {talk.lost ? (
              <Over icon="bad" words={m.notLoaded()} act={m.retry()} onAct={talk.reload} />
            ) : (
              thread && (
                <Timeline
                  entries={thread.entries}
                  going={processing}
                  isFresh={isFresh}
                  seen={seenOf}
                  doing={doing}
                  permission={thread.waiting?.kind === 'permission' && <Permission />}
                  change={(entry) => <Card entry={entry} {...changes.of(entry)} />}
                  onFile={(message, index) => {
                    if (!save.isPending) save.mutate({ message, index })
                  }}
                />
              )
            )}
            {!thread && !talk.lost && !outbox && (
              <div aria-hidden data-testid="assistant-coming" {...stylex.props(s.bones)}>
                <div {...stylex.props(s.boneSent)}>
                  <Skeleton height={42} width="58%" radius={16} />
                </div>
                {[88, 94, 61].map((width) => (
                  <Skeleton key={width} height={14} width={`${String(width)}%`} radius={5} />
                ))}
              </div>
            )}
            {outbox &&
              (outbox.pairs ? (
                <Asked pairs={outbox.pairs} />
              ) : (
                <Sent text={outbox.text} files={outbox.files ?? []} on={outbox.on ?? []} />
              ))}
            {processing && <Underway key={`${id} ${turn?.id ?? ''}`} seen={read} doing={doing} />}
            {!processing && questions > 0 && !talk.asking && (
              <div data-testid="assistant-asking" {...stylex.props(s.over)}>
                <MessageCircleQuestionIcon size={16} aria-hidden {...stylex.props(s.overIcon)} />
                <p {...stylex.props(s.overWords)}>{m.asking({ count: questions })}</p>
                <button type="button" {...stylex.props(shared.link)} onClick={talk.answerNow}>
                  {m.answerNow()}
                </button>
              </div>
            )}
            {!processing && broken && broken !== 'full' && (
              <Over
                icon={broken === 'stopped' ? 'stop' : 'bad'}
                words={BROKEN[broken]()}
                {...(broken === 'failed' && talk.again
                  ? { act: m.again(), onAct: talk.again }
                  : {})}
              />
            )}
            {!processing && !!thread?.next.length && (
              <Next
                offers={thread.next.filter(
                  ({ material }) =>
                    material === null || talk.materials.some(({ id }) => id === material.from),
                )}
                onTake={talk.begin}
              />
            )}
            {full && (
              <div data-testid="assistant-full" {...stylex.props(s.halt)}>
                <b {...stylex.props(s.haltName)}>{m.full()}</b>
                <p {...stylex.props(s.haltWords)}>{m.fullHint()}</p>
                <Button size="sm" disabled={!talk.carry} onClick={talk.carry}>
                  {m.carry()}
                </Button>
              </div>
            )}
          </Results>
        </div>
        <div ref={room} aria-hidden {...stylex.props(s.room)} />
      </div>
      {unseen[0] ? (
        <button
          type="button"
          data-testid="assistant-to-decide"
          {...stylex.props(s.lead)}
          onClick={() => lead(unseen[0]!)}
        >
          <span aria-hidden {...stylex.props(shared.dot)} />
          {m.toDecide({ count: unseen.length })}
        </button>
      ) : (
        under && (
          <button
            type="button"
            aria-label={m.toLatest()}
            title={m.toLatest()}
            data-testid="assistant-latest"
            data-going={processing || undefined}
            {...stylex.props(s.lead, s.round)}
            onClick={toEnd}
          >
            {processing && <span aria-hidden {...stylex.props(s.ring)} />}
            <ArrowDownIcon size={16} aria-hidden />
          </button>
        )
      )}
    </div>
  )
}

/** what is worth doing after what was just done, for whoever wants to go on */
function Next({ offers, onTake }: { offers: readonly Offer[]; onTake: (offer: Offer) => void }) {
  return (
    <div data-testid="assistant-next" {...stylex.props(s.next)}>
      {offers.map((offer) => (
        <button
          key={offer.label}
          type="button"
          title={offer.hint ?? undefined}
          {...stylex.props(s.nextOne)}
          onClick={() => onTake(offer)}
        >
          <NamedIcon name={offer.icon} className={stylex.props(s.nextIcon).className} />
          <span {...stylex.props(shared.clip)}>{offer.label}</span>
        </button>
      ))}
    </div>
  )
}

const OVER = { bad: CircleAlertIcon, stop: CircleStopIcon, open: CircleDashedIcon } as const
/** what happened, and what can be done about it */
export function Over({
  icon,
  words,
  act,
  onAct,
}: {
  icon: keyof typeof OVER
  words: ReactNode
  act?: string
  onAct?: () => void
}) {
  const Mark = OVER[icon]
  return (
    <div
      data-testid="assistant-broken"
      role="status"
      {...stylex.props(s.over, icon === 'bad' && shared.due)}
    >
      <Mark size={16} aria-hidden {...stylex.props(s.overIcon)} />
      <p {...stylex.props(s.overWords)}>{words}</p>
      {act !== undefined && (
        <button type="button" {...stylex.props(shared.link)} onClick={onAct}>
          {act}
        </button>
      )}
    </div>
  )
}
