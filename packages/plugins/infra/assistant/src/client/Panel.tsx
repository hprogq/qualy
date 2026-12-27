'use client'
import { useEffect, useLayoutEffect, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import * as stylex from '@stylexjs/stylex'
import { SparklesIcon } from 'lucide-react'
import { Button } from '@qualy/ui/button'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { tokens as t } from '@qualy/ui/theme/tokens.stylex'
import { useIsBelow } from '@qualy/ui/use-mobile'
import {
  updateAssistant,
  useApi,
  useApiMutation,
  useAssistant,
  useHydrating,
} from '@qualy/web-runtime'
import * as m from '#messages'
import { useNotice } from './access.ts'
import { client } from './api.ts'
import { fail } from './controls.tsx'
import { Conversation } from './Conversation.tsx'
import { DOCK_KEY, FEATURE, MAX_WIDTH, MIN_WIDTH, widthOf, type Dock } from './dock.ts'
import { dockIn, docked, keep, useDockOpen } from './dock-state.ts'
import { MiniBar } from './MiniBar.tsx'
import { Notice } from './Notice.tsx'
import { shared } from './shared.styles.ts'

const sweeping = stylex.keyframes({
  from: { maskPosition: '100% 0' },
  to: { maskPosition: '0% 0' },
})
// narrower than this, the top bar's key is its mark alone
const NARROW = '@media (max-width: 1023.98px)'
// narrower than this, the panel floats over the page instead of beside it
const OVER = '@media (max-width: 1199.98px)'
const s = stylex.create({
  // Docked beside the page on a wide window, afloat over it on a narrower
  // one, the whole window on a phone: said by the stylesheet, so the html a
  // server draws is already the panel the reader will see.
  panel: {
    position: { default: 'relative', [OVER]: 'fixed' },
    insetBlockStart: { default: null, [OVER]: 'var(--q-seen-top, 0px)' },
    right: { default: null, [OVER]: 0 },
    zIndex: { default: 1, [OVER]: 110 },
    boxShadow: { default: null, [OVER]: t.elevation3 },
    width: { default: 'var(--assistant-width, 400px)', [OVER]: 400, [breakpoints.phone]: '100%' },
    // its words are written at its foot, over the keyboard of a phone
    boxSizing: 'border-box',
    height: 'calc(100dvh - var(--q-seen-top, 0px))',
    paddingBlockEnd: 'var(--q-seen-bottom, 0px)',
    display: 'flex',
    flexDirection: 'column',
    flexShrink: 0,
    borderLeftStyle: 'solid',
    borderLeftWidth: { default: 1, [breakpoints.phone]: 0 },
    borderLeftColor: t.border,
    backgroundColor: t.surface,
    color: t.foreground,
    fontSize: 14,
    lineHeight: 1.7,
    overflowWrap: 'anywhere',
  },
  handle: {
    display: { default: null, [OVER]: 'none' },
    position: 'absolute',
    insetBlock: 0,
    left: -4,
    width: 8,
    touchAction: 'none',
    cursor: 'col-resize',
    zIndex: 1,
    backgroundColor: { default: 'transparent', ':hover': t.selectedBorder },
  },
  status: { position: 'relative', display: 'inline-flex' },
  ping: { position: 'absolute', right: -4, top: -4 },
  face: { display: 'inline-flex', alignItems: 'center', gap: 6 },
  // Light passing over the mark and the name, as one, while the assistant is
  // at work. The band is three keys wide and full in the middle, so it leaves
  // on one side as it comes in on the other.
  sweep: {
    maskImage: 'linear-gradient(90deg, rgb(0 0 0 / 0.4) 36%, #000 50%, rgb(0 0 0 / 0.4) 64%)',
    maskSize: '300% 100%',
    maskRepeat: 'no-repeat',
    maskPosition: '50% 0',
    animationName: { default: sweeping, '@media (prefers-reduced-motion: reduce)': 'none' },
    animationDuration: '2s',
    animationTimingFunction: 'linear',
    animationIterationCount: 'infinite',
  },
  // round, or flat on the side a page's bar joins a menu of its own to
  launcher: {
    borderStartStartRadius: 999,
    borderEndStartRadius: 999,
    borderStartEndRadius: {
      default: 999,
      [stylex.when.ancestor(':is([data-split])')]: 0,
    },
    borderEndEndRadius: {
      default: 999,
      [stylex.when.ancestor(':is([data-split])')]: 0,
    },
    paddingInline: { default: 12, [NARROW]: 8 },
  },
  launcherName: { display: { default: null, [NARROW]: 'none' }, fontSize: 13 },
  contents: { display: 'contents' },
})

// The assistant's key in the top bar: its mark and its name. The panel says
// for itself that it is open, so the key is lit under the pointer only, like
// its neighbours; `aria-pressed` tells whoever cannot see the panel. The name
// gives way to the mark alone where the bar is short of room.
export function OpenAssistant() {
  const notice = useNotice()
  const { open: shown, activity } = useAssistant()
  const working = activity === 'running'
  const open = useDockOpen()
  if (!notice.available) return null
  return (
    <Button
      type="button"
      variant="ghost"
      size="sm"
      aria-label={m.name()}
      aria-pressed={open}
      data-testid="assistant-key"
      data-assistant-key=""
      data-state={activity}
      {...stylex.props(s.launcher)}
      onClick={() => updateAssistant({ open: !shown })}
    >
      <span {...stylex.props(s.face, working && s.sweep)}>
        <span {...stylex.props(s.status)}>
          <SparklesIcon size={16} aria-hidden />
          {activity === 'waiting' && <span {...stylex.props(shared.dot, s.ping)} />}
        </span>
        <span {...stylex.props(s.launcherName)}>{m.name()}</span>
      </span>
    </Button>
  )
}

export default function Panel() {
  const state = useAssistant()
  const notice = useNotice()
  const api = useApi(client)
  const cache = useQueryClient()
  const hydrating = useHydrating()
  const open = useDockOpen()
  const [info, show] = useState(false)
  const phone = useIsBelow(768)
  const [width, setWidth] = useState(() => dockIn(cache).width)
  const resize = (n: number) => setWidth(widthOf(n))
  // before the first paint after taking over, so the open panel never closes
  // for a frame on its way to being the reader's
  useLayoutEffect(() => {
    if (!docked(cache) && cache.getQueryData<Dock>(DOCK_KEY)?.open) updateAssistant({ open: true })
  }, [cache])
  useEffect(() => {
    if (!hydrating) keep(cache, { open: state.open, width })
  }, [hydrating, state.open, width, cache])

  const { available } = notice
  useEffect(() => {
    updateAssistant({ available, ...(available ? {} : { open: false, review: undefined }) })
    return () => updateAssistant({ available: false })
  }, [available])
  const start = useApiMutation({
    mutationFn: (digest: string) => api.llmFeatures.start({ payload: { code: FEATURE, digest } }),
    onSuccess: () => {
      show(false)
      void notice.refetch()
    },
    onError: () => {
      fail()
      void notice.refetch()
    },
  })
  if (!available || !notice.data) return null
  const ready = notice.data.seen
  return (
    <>
      {phone && !open && state.activity && (
        <MiniBar activity={state.activity} progress={state.progress} />
      )}
      <aside
        style={{ ['--assistant-width' as string]: `${String(width)}px` }}
        aria-label={m.name()}
        data-testid="assistant-panel"
        data-in-sight=""
        hidden={!open}
        {...stylex.props(s.panel, !open && shared.file)}
      >
        {
          <div
            role="separator"
            tabIndex={0}
            aria-orientation="vertical"
            aria-label={m.resize()}
            aria-valuenow={width}
            aria-valuemin={MIN_WIDTH}
            aria-valuemax={MAX_WIDTH}
            {...stylex.props(s.handle)}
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
        }
        {ready && (
          <div {...stylex.props(s.contents, info && shared.file)}>
            <Conversation showInfo={() => show(true)} phone={phone} />
          </div>
        )}
        {(!ready || info) && (
          <Notice
            first={!ready}
            tips={notice.data.tips}
            starting={start.isPending}
            onBack={() => show(false)}
            onStart={() => start.mutate(notice.data.digest)}
          />
        )}
      </aside>
    </>
  )
}
