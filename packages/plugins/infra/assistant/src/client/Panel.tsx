'use client'
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import * as stylex from '@stylexjs/stylex'
import { Sheet, SheetContent, SheetTitle } from '@qualy/ui/sheet'
import { AiStar } from '@qualy/ui/ai-star'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { tokens as t } from '@qualy/ui/theme/tokens.stylex'
import { toast } from '@qualy/ui/toast'
import { assistantMaterials } from '@qualy/ui-contract'
import { useIsBelow } from '@qualy/ui/use-mobile'
import {
  updateAssistant,
  useApi,
  useApiMutation,
  useAssistant,
  useHydrating,
  useManifest,
} from '@qualy/web-runtime'
import * as m from '#messages'
import { useAbilities, useNotice } from './access.ts'
import { client } from './api.ts'
import { Composer } from './Composer.tsx'
import { close, fail } from './acts.ts'
import { DOCK_KEY, FEATURE, MAX_WIDTH, MIN_WIDTH, widthOf, type Dock, type Form } from './dock.ts'
import { dockIn, docked, floats, keep, useDockOpen } from './dock-state.ts'
import { Head } from './Head.tsx'
import { History } from './History.tsx'
import { Notice } from './Notice.tsx'
import { Overview } from './Overview.tsx'
import { panel } from './panel.stylex.ts'
import { Start } from './Start.tsx'
import { useTalk } from './talk.ts'
import { TalkProvider } from './TalkProvider.tsx'
import { Thread } from './Thread.tsx'

export { OpenAssistant } from './Key.tsx'

// Where the page would be left with too little beside a panel, it lies over
// the foot of the page instead: always on a window this narrow, and up to the
// second unless the reader has said that it is to stand beside.
const OVER = '@media (max-width: 1199.98px)'
const TIGHT = '@media (max-width: 1427.98px)'
const WIDTH = 'var(--assistant-width, 416px)'
const UNDER_BAR = 'var(--q-dock-top, 56px)'

const beside = {
  top: UNDER_BAR,
  end: '16px',
  foot: '0px',
  radius: '16px 16px 0 0',
  shade: '0 0 0 0 transparent',
  edge: '0px',
  room: `calc(${WIDTH} + 12px)`,
}
const afloat = {
  top: `max(calc(${UNDER_BAR} + 12px), 32dvh)`,
  end: 'calc(var(--assistant-rest, 32px) - var(--assistant-along, 0px))',
  foot: '20px',
  radius: '18px',
  shade: '0 18px 50px -12px rgb(30 24 12 / 0.28)',
  edge: '1px',
}

/** where it comes from, by where it will stand */
const from = { beside: 'translateX(20px)', afloat: 'scale(0.97)' }
/** over the page it is never seen through: two texts on one another are neither */
const takes = (fades: string) => `340ms, 340ms, 340ms, 340ms, 340ms, 200ms, ${fades}`

/** its edge, opaque: where it meets the line of the bar the two are one */
const EDGE = `color-mix(in srgb, ${t.foreground} 11%, ${t.background})`

const s = stylex.create({
  // the room the page gives up for a panel that stands beside it
  room: {
    flexShrink: 0,
    marginBlockStart: UNDER_BAR,
    pointerEvents: 'none',
  },
  roomAuto: { width: { default: beside.room, [TIGHT]: 0 } },
  roomDock: { width: { default: beside.room, [OVER]: 0 } },
  none: { width: 0 },
  panel: {
    position: 'fixed',
    zIndex: 60,
    display: { default: 'flex', [breakpoints.phone]: 'none' },
    boxSizing: 'border-box',
    width: WIDTH,
    maxWidth: 'calc(100vw - 32px)',
    flexDirection: 'column',
    overflow: 'clip',
    borderWidth: 1,
    borderStyle: 'solid',
    borderColor: EDGE,
    backgroundColor: t.surface,
    color: t.foreground,
    fontSize: 14,
    lineHeight: '22px',
    overflowWrap: 'anywhere',
    paddingBlockEnd: 'var(--q-seen-bottom, 0px)',
    transitionProperty: {
      default:
        'inset-block-start, inset-block-end, inset-inline-end, border-radius, box-shadow, transform, opacity',
      [panel.still]: 'none',
    },
    transitionTimingFunction: panel.go,
    transformOrigin: '100% 100%',
  },
  auto: {
    insetBlockStart: { default: beside.top, [TIGHT]: afloat.top },
    insetInlineEnd: { default: beside.end, [TIGHT]: afloat.end },
    insetBlockEnd: { default: beside.foot, [TIGHT]: afloat.foot },
    borderBlockEndWidth: { default: beside.edge, [TIGHT]: afloat.edge },
    borderRadius: { default: beside.radius, [TIGHT]: afloat.radius },
    boxShadow: { default: beside.shade, [TIGHT]: afloat.shade },
    transitionDuration: { default: takes('160ms'), [TIGHT]: takes('0ms') },
  },
  dock: {
    insetBlockStart: { default: beside.top, [OVER]: afloat.top },
    insetInlineEnd: { default: beside.end, [OVER]: afloat.end },
    insetBlockEnd: { default: beside.foot, [OVER]: afloat.foot },
    borderBlockEndWidth: { default: beside.edge, [OVER]: afloat.edge },
    borderRadius: { default: beside.radius, [OVER]: afloat.radius },
    boxShadow: { default: beside.shade, [OVER]: afloat.shade },
    transitionDuration: { default: takes('160ms'), [OVER]: takes('0ms') },
  },
  half: {
    insetBlockStart: afloat.top,
    insetInlineEnd: afloat.end,
    insetBlockEnd: afloat.foot,
    borderBlockEndWidth: afloat.edge,
    borderRadius: afloat.radius,
    boxShadow: afloat.shade,
    transitionDuration: takes('0ms'),
  },
  // Put away, it is gone in one frame: the one in which the page takes its
  // room back. On its way out it would lie over what is already there.
  away: { opacity: 0, visibility: 'hidden', transitionProperty: 'none' },
  awayAuto: { transform: { default: from.beside, [TIGHT]: from.afloat } },
  awayDock: { transform: { default: from.beside, [OVER]: from.afloat } },
  awayHalf: { transform: from.afloat },
  // under the hand that leads it, it goes where the hand goes
  led: { transitionProperty: 'none' },
  // the edge it is made wider by
  grip: {
    position: 'absolute',
    zIndex: 3,
    insetBlock: '16px 0',
    insetInlineStart: -1,
    width: 9,
    touchAction: 'none',
    cursor: 'col-resize',
    outline: 'none',
    '::before': {
      content: '""',
      position: 'absolute',
      insetInlineStart: 0,
      insetBlockStart: 'calc(50% - 22px)',
      width: 5,
      height: 44,
      borderRadius: '0 4px 4px 0',
      backgroundColor: t.foreground,
      opacity: { default: 0, ':hover': 0.8, ':focus-visible': 0.8 },
      transitionProperty: 'opacity',
      transitionDuration: '150ms',
    },
  },
  gripAuto: { display: { default: 'block', [TIGHT]: 'none' } },
  gripDock: { display: { default: 'block', [OVER]: 'none' } },
  gripHalf: { display: 'none' },
  hidden: { display: 'none' },
  // ---- in a hand: as tall as it needs to be before anything is said, and
  // nearly all of the window after
  sheet: {
    height: { default: 'auto', ':has([data-tall])': 'calc(100dvh - 50px)' },
    maxHeight: 'calc(100dvh - 50px)',
    overflow: 'hidden',
    backgroundColor: t.surface,
    fontSize: 14,
    lineHeight: '22px',
    overflowWrap: 'anywhere',
  },
  grab: { display: 'grid', height: 17, flexShrink: 0, placeItems: 'center' },
  handle: {
    width: 36,
    height: 4,
    marginBlockStart: 5,
    borderRadius: 2,
    backgroundColor: `color-mix(in oklab, ${t.foreground} 20%, transparent)`,
  },
})

const NONE: readonly never[] = []

export default function Panel() {
  const state = useAssistant()
  const notice = useNotice()
  const { available, gone } = notice
  const abilities = useAbilities()
  // what goes along is chosen in a window, which not every reader has
  const windows = useManifest().slots[assistantMaterials.key]
  const all = abilities.data?.materials
  const materials = useMemo(
    () => (all ?? NONE).filter(({ id }) => windows?.some((one) => one.id === id)),
    [all, windows],
  )
  const api = useApi(client)
  const cache = useQueryClient()
  const hydrating = useHydrating()
  const open = useDockOpen()
  const hand = useIsBelow(768)
  const [form, setForm] = useState(() => dockIn(cache).form)
  const [side, rest] = useState(() => dockIn(cache).side)
  const [width, setWidth] = useState(() => dockIn(cache).width)
  const sheet = useRef<HTMLElement>(null)
  /** how far it is from where it rests while somebody leads it, to the right */
  const [along, lead] = useState(0)
  const [led, take] = useState(false)
  // before the first paint after taking over, so the open panel never closes
  // for a frame on its way to being the reader's
  useLayoutEffect(() => {
    if (hand || docked(cache)) return
    if (cache.getQueryData<Dock>(DOCK_KEY)?.open) updateAssistant({ open: true })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cache])
  useEffect(() => {
    // in a hand it is gone with the document: nobody finds a page covered
    if (!hydrating && available) keep(cache, { open: state.open && !hand, width, form, side })
  }, [hydrating, available, state.open, hand, width, form, side, cache])
  useEffect(() => {
    updateAssistant({ available, ...(gone ? { open: false, review: undefined } : {}) })
    return () => updateAssistant({ available: false })
  }, [available, gone])
  const start = useApiMutation({
    mutationFn: (digest: string) => api.llmFeatures.start({ payload: { code: FEATURE, digest } }),
    onSettled: () => notice.refetch(),
    onError: fail,
  })
  if (!available || !notice.data) return null
  const { seen, tips, digest } = notice.data
  const resize = (n: number) => setWidth(widthOf(n))
  const inside = seen ? (
    <Inside
      form={form}
      onForm={() => {
        lead(0)
        setForm(floats(form) ? 'dock' : 'half')
      }}
      left={side === 'left'}
      onSide={() => rest(side === 'left' ? undefined : 'left')}
      onLead={(by, done) => {
        take(!done)
        if (!floats(form)) return
        if (done) {
          // Let go, it comes to rest in the corner it is nearer to: there is
          // nowhere it could be left where it would have to be fetched from.
          const { left = 0, right = 0 } = sheet.current?.getBoundingClientRect() ?? {}
          rest(left + right < window.innerWidth ? 'left' : undefined)
          lead(0)
          return
        }
        // it stays in the window with all of its head
        const room = window.innerWidth - width
        const from = side === 'left' ? room - 32 : 32
        lead((was) => Math.max(from - (room - 16), Math.min(from - 16, was + by)))
      }}
      tips={tips}
    />
  ) : (
    <Notice first tips={tips} starting={start.isPending} onStart={() => start.mutate(digest)} />
  )
  const drawn = hand ? (
    <Rising open={open}>{inside}</Rising>
  ) : (
    <>
      <div
        aria-hidden
        style={{ ['--assistant-width' as string]: `${String(width)}px` }}
        {...stylex.props(
          s.room,
          !open || form === 'half' ? s.none : form === 'dock' ? s.roomDock : s.roomAuto,
        )}
      />
      <aside
        ref={sheet}
        style={{
          ['--assistant-width' as string]: `${String(width)}px`,
          ['--assistant-along' as string]: `${String(along)}px`,
          ...(side === 'left'
            ? { ['--assistant-rest' as string]: `calc(100% - ${String(width)}px - 32px)` }
            : {}),
        }}
        aria-label={m.name()}
        data-testid="assistant-panel"
        data-form={form}
        data-in-sight=""
        inert={!open}
        {...stylex.props(
          s.panel,
          form === undefined ? s.auto : form === 'dock' ? s.dock : s.half,
          !open && s.away,
          !open && (form === undefined ? s.awayAuto : form === 'dock' ? s.awayDock : s.awayHalf),
          led && s.led,
        )}
      >
        <div
          role="separator"
          tabIndex={0}
          aria-orientation="vertical"
          aria-label={m.resize()}
          aria-valuenow={width}
          aria-valuemin={MIN_WIDTH}
          aria-valuemax={MAX_WIDTH}
          {...stylex.props(
            s.grip,
            form === undefined ? s.gripAuto : form === 'dock' ? s.gripDock : s.gripHalf,
          )}
          onPointerDown={(e) => e.currentTarget.setPointerCapture(e.pointerId)}
          onPointerMove={(e) => {
            if (e.currentTarget.hasPointerCapture(e.pointerId))
              resize(e.currentTarget.parentElement!.getBoundingClientRect().right - e.clientX)
          }}
          onKeyDown={(e) => {
            if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
              e.preventDefault()
              resize(width + (e.key === 'ArrowLeft' ? 16 : -16))
            }
          }}
        />
        {inside}
      </aside>
    </>
  )
  return seen ? (
    <TalkProvider phone={hand} kinds={abilities.data?.kinds ?? NONE} materials={materials}>
      {drawn}
      {hand && <Told />}
    </TalkProvider>
  ) : (
    drawn
  )
}

/** in a hand: up, or gone. One pull at its head, a tap beside it or its key closes it */
function Rising({ open, children }: { open: boolean; children: ReactNode }) {
  return (
    <Sheet open={open} onOpenChange={(next) => !next && close()}>
      <SheetContent
        side="bottom"
        showCloseButton={false}
        restfulFocus
        data-testid="assistant-panel"
        aria-label={m.name()}
        xstyle={s.sheet}
      >
        <span aria-hidden data-sheet-grab="" {...stylex.props(s.grab)}>
          <span {...stylex.props(s.handle)} />
        </span>
        <SheetTitle className={stylex.props(s.hidden).className}>{m.name()}</SheetTitle>
        {children}
      </SheetContent>
    </Sheet>
  )
}

/** what came of it while the panel was away, said once and for a moment */
function Told() {
  const { open, activity, waits = 0 } = useAssistant()
  const { questions } = useTalk()
  /** something ran, and what came of it has not been seen or said yet */
  const ran = useRef(false)
  useEffect(() => {
    if (activity === 'running') ran.current = true
    else if (open) ran.current = false
    // for a moment nothing is known of it but that it runs no more
    if (open || !activity || activity === 'running' || !ran.current) return
    ran.current = false
    toast.message(
      activity === 'waiting'
        ? questions
          ? m.toldAsks()
          : m.toldWaits({ count: waits })
        : activity === 'done'
          ? m.toldDone()
          : m.toldFailed(),
      {
        id: 'assistant-told',
        duration: 5000,
        icon: <AiStar size={18} />,
        action: { label: m.look(), onClick: () => updateAssistant({ open: true }) },
      },
    )
  }, [open, activity, waits, questions])
  return null
}

function Inside({
  tips,
  form,
  onForm,
  left,
  onSide,
  onLead,
}: {
  tips: readonly { title: string; body: string; link: string | null }[]
  form: Form | undefined
  onForm: () => void
  left: boolean
  onSide: () => void
  onLead: (by: number, done: boolean) => void
}) {
  const { look, id, outbox, thread } = useTalk()
  return (
    <>
      <Head form={form} onForm={onForm} left={left} onSide={onSide} onLead={onLead} />
      {look === 'history' ? (
        <History />
      ) : look === 'info' ? (
        <Notice tips={tips} />
      ) : look === 'work' && thread ? (
        <Overview />
      ) : (
        <>
          {!id && !outbox ? <Start /> : <Thread />}
          <Composer />
        </>
      )}
    </>
  )
}
