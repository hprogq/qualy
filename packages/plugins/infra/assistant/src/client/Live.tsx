import { useEffect, useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from 'react'
import * as stylex from '@stylexjs/stylex'
import { CheckIcon } from 'lucide-react'
import { AiStar } from '@qualy/ui/ai-star'
import { NamedIcon } from '@qualy/ui/named-icon'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { tokens as t } from '@qualy/ui/theme/tokens.stylex'
import { assistantCards } from '@qualy/ui-contract'
import { PluginSurface } from '@qualy/web-runtime'
import * as m from '#messages'
import type { Current } from '../view.ts'
import { panel } from './panel.stylex.ts'
import { shared } from './shared.styles.ts'
import { By, ObjectName } from './Steps.tsx'

/** no words are changed for others before they could be read */
const READ_MS = 420
const LEAVES_MS = 180

const leaving = stylex.keyframes({
  to: { opacity: 0, filter: 'blur(5px)', transform: 'translateY(-4px)' },
})
// the new words are there to be read while the old ones are still going: at no
// moment is the line empty
const coming = stylex.keyframes({
  from: { opacity: 0.5, filter: 'blur(3px)', transform: 'translateY(4px)' },
})
const sweeping = stylex.keyframes({
  from: { maskPosition: '100% 0' },
  to: { maskPosition: '0 0' },
})
const s = stylex.create({
  line: {
    display: 'flex',
    minHeight: 22,
    alignItems: 'center',
    gap: 8,
    fontSize: { default: 13.5, [breakpoints.phone]: 14 },
    lineHeight: '22px',
    color: t.surfaceMutedForeground,
  },
  glyph: { display: 'grid', width: 16, height: 22, flexShrink: 0, placeItems: 'center' },
  // the words change where they stand, so nothing under them ever moves
  seat: {
    display: 'grid',
    minWidth: 0,
    flexGrow: 1,
    maskImage: 'linear-gradient(90deg, rgb(0 0 0 / 0.6) 36%, #000 50%, rgb(0 0 0 / 0.6) 64%)',
    maskSize: '300% 100%',
    maskPosition: '50% 0',
    maskRepeat: 'no-repeat',
    animationName: { default: sweeping, [panel.still]: 'none' },
    animationDuration: '1.9s',
    animationTimingFunction: 'linear',
    animationIterationCount: 'infinite',
  },
  words: { display: 'flex', minWidth: 0, gridArea: '1 / 1', gap: 7 },
  lead: { flexShrink: 0 },
  now: {
    animationName: { default: coming, [panel.still]: 'none' },
    animationDuration: '260ms',
    animationTimingFunction: 'cubic-bezier(0.2, 0.7, 0.2, 1)',
  },
  old: {
    opacity: { default: null, [panel.still]: 0 },
    animationName: { default: leaving, [panel.still]: 'none' },
    animationDuration: `${String(LEAVES_MS)}ms`,
    animationTimingFunction: 'ease-in',
    animationFillMode: 'forwards',
  },
  // ---- a card while its call is written: what is there already is listed
  rows: { margin: 0, padding: 0 },
  row: {
    display: 'flex',
    minHeight: 62,
    alignItems: 'center',
    listStyleType: 'none',
    borderBlockStartWidth: 1,
    borderBlockStartStyle: 'solid',
    borderBlockStartColor: t.divider,
  },
  mark: { display: 'grid', width: 42, flexShrink: 0, placeItems: 'center' },
  written: { color: t.mutedForeground },
  name: {
    display: 'block',
    fontSize: { default: 14, [breakpoints.phone]: 15 },
    lineHeight: '22px',
    fontWeight: 600,
    color: t.foreground,
  },
  says: { display: 'block', fontSize: 13, lineHeight: '19px', color: t.mutedForeground },
  act: { display: 'flex', alignItems: 'center', gap: 6 },
  // the source of something, followed at its end as it is written
  source: {
    maxHeight: 210,
    margin: 0,
    paddingBlock: 11,
    paddingInline: 15,
    overflow: 'hidden',
    borderBlockStartWidth: 1,
    borderBlockStartStyle: 'solid',
    borderBlockStartColor: t.divider,
    fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace',
    fontSize: 12.5,
    lineHeight: '21px',
    whiteSpace: 'pre-wrap',
    overflowWrap: 'anywhere',
    color: t.surfaceMutedForeground,
  },
})

/** the last of these, held for as long as it takes to read it: what is over by then is passed by */
function useHeld<A>(value: A, name: string): readonly [A, string] {
  const [held, hold] = useState({ value, name })
  const since = useRef(0)
  useEffect(() => {
    if (held.name === name) return
    const go = () => {
      since.current = performance.now()
      hold({ value, name })
    }
    const wait = READ_MS - (performance.now() - since.current)
    if (wait <= 0) return go()
    const later = window.setTimeout(go, wait)
    return () => window.clearTimeout(later)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [name, held.name])
  return [held.value, held.name]
}

/** words that change into others where they stand: the old go out of focus as the new come into it */
function Changing({ name, children }: { name: string; children: ReactNode }) {
  const [shown, turn] = useState<{
    readonly name: string
    readonly children: ReactNode
    readonly old?: { readonly name: string; readonly children: ReactNode }
  }>({ name, children })
  if (shown.name !== name)
    turn({ name, children, old: { name: shown.name, children: shown.children } })
  const { old } = shown
  useEffect(() => {
    if (old === undefined) return
    const gone = window.setTimeout(() => turn(({ old: _, ...now }) => now), LEAVES_MS)
    return () => window.clearTimeout(gone)
  }, [old])
  return (
    <span {...stylex.props(s.seat)}>
      {old && (
        <span key={`old ${old.name}`} aria-hidden {...stylex.props(s.words, s.old)}>
          {old.children}
        </span>
      )}
      <span key={name} {...stylex.props(s.words, s.now)}>
        {children}
      </span>
    </span>
  )
}

/** the one line that says what is going on, for as long as anything is */
export function LiveLine({
  current,
  doing,
}: {
  current: Current | null
  /** keeps what it says, for the line that comes of it */
  doing: RefObject<string>
}) {
  const label = current?.label ?? m.sending()
  const [{ words, object, by }, name] = useHeld(
    { words: label, object: current?.object ?? null, by: current?.by ?? null },
    `${label} ${current?.object?.name ?? current?.by ?? ''}`,
  )
  useLayoutEffect(() => {
    doing.current = words
  }, [doing, words])
  return (
    <div data-testid="assistant-current" role="status" {...stylex.props(s.line)}>
      <span aria-hidden {...stylex.props(s.glyph)}>
        <AiStar size={16} working />
      </span>
      <Changing name={name}>
        <span {...stylex.props(object || by ? s.lead : shared.clip)}>{words}</span>
        {object ? <ObjectName object={object} /> : by && <By words={by} />}
      </Changing>
    </div>
  )
}

/** a text that is followed at its end, the last lines of it in sight */
function Source({ text }: { text: string }) {
  const el = useRef<HTMLPreElement>(null)
  useLayoutEffect(() => {
    if (el.current) el.current.scrollTop = el.current.scrollHeight
  }, [text])
  return (
    <pre ref={el} {...stylex.props(s.source)}>
      {text}
    </pre>
  )
}

/**
 * What is being drafted, in the place and the shape of the card it will be.
 * There is nothing to decide yet and so no key; what has been written is
 * listed, and is there to stay.
 */
export function Forming({ current }: { current: Current }) {
  const { icon, operation, component, label, object, names, text, written } = current
  return (
    <section
      data-testid="assistant-forming"
      aria-label={label}
      aria-busy
      {...stylex.props(shared.card, shared.sharp)}
    >
      <header {...stylex.props(shared.cardHead)}>
        <NamedIcon name={icon} className={stylex.props(shared.cardIcon).className} />
        <span {...stylex.props(shared.cardName, shared.clip)}>
          {object?.name ?? operation ?? label}
        </span>
        <span role="status" {...stylex.props(shared.cardAct, s.act)}>
          <AiStar size={15} working />
          {written ? m.checking() : m.writingLine()}
        </span>
      </header>
      {names.length > 0 && (
        <ul {...stylex.props(s.rows)}>
          {names.map((name, at) => {
            const now = !written && at === names.length - 1
            return (
              <li key={at} {...stylex.props(s.row, shared.sharp)}>
                <span aria-hidden {...stylex.props(s.mark, s.written)}>
                  {now ? <AiStar size={15} working /> : <CheckIcon size={15} />}
                </span>
                <span {...stylex.props(shared.grow)}>
                  <span {...stylex.props(s.name, shared.clip)}>{name}</span>
                  <span {...stylex.props(s.says)}>{now ? m.writingLine() : m.writtenLine()}</span>
                </span>
              </li>
            )
          })}
        </ul>
      )}
      {text &&
        (component === null ? (
          <Source text={text} />
        ) : (
          <PluginSurface
            surface={{ kind: 'slot', slot: assistantCards.key, id: component }}
            props={{
              context: {
                part: 'forming',
                card: text,
                object: {
                  type: object?.type ?? '',
                  id: object?.id ?? null,
                  name: object?.name ?? '',
                },
                status: 'pending',
                review: null,
                reviewing: false,
              },
            }}
            loading={<Source text={text} />}
            fallback={() => <Source text={text} />}
            missing={<Source text={text} />}
          />
        ))}
    </section>
  )
}
