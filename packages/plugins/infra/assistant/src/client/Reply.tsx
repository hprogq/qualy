import { memo, useMemo } from 'react'
import * as stylex from '@stylexjs/stylex'
import { AiStar } from '@qualy/ui/ai-star'
import { Markdown } from '@qualy/ui/markdown'
import { Popover, PopoverContent, PopoverTrigger } from '@qualy/ui/popover'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { tokens as t } from '@qualy/ui/theme/tokens.stylex'
import { readableBlocks } from '@qualy/ui/unfinished-markdown'
import type { Cited } from '../view.ts'
import * as m from '#messages'
import { panel } from './panel.stylex.ts'
import { ObjectName } from './Steps.tsx'
import { useLetters } from './use-letters.ts'

const resting = stylex.keyframes({ '50%': { opacity: 0.35, transform: 'scale(0.82)' } })
const s = stylex.create({
  says: { fontSize: 15, lineHeight: '26px' },
  blocks: { display: 'grid', gap: 10 },
  // where the writing has paused, and only there
  pen: {
    display: 'inline-block',
    width: 13,
    marginBlockStart: 6,
    animationName: { default: resting, [panel.still]: 'none' },
    animationDuration: '1.6s',
    animationTimingFunction: 'ease-in-out',
    animationIterationCount: 'infinite',
  },
  // a source reads on as a part of the sentence, on a ground that says that
  // there is more behind it
  cite: {
    paddingBlock: { default: 1.5, [breakpoints.phone]: 4 },
    paddingInline: { default: 7, [breakpoints.phone]: 10 },
    marginInline: 2,
    borderRadius: 6,
    boxDecorationBreak: 'clone',
    WebkitBoxDecorationBreak: 'clone',
    fontSize: { default: 13, [breakpoints.phone]: 13.5 },
    lineHeight: '21px',
    color: { default: t.surfaceMutedForeground, ':hover': t.foreground },
    backgroundColor: {
      default: t.surfaceMuted,
      ':hover': `color-mix(in oklab, ${t.foreground} 11%, ${t.surface})`,
      ':is([aria-expanded=true])': `color-mix(in oklab, ${t.foreground} 11%, ${t.surface})`,
    },
    outline: 'none',
    boxShadow: { default: 'none', ':focus-visible': `0 0 0 2px ${t.focusRing}` },
    cursor: 'pointer',
  },
  head: { display: 'grid', gap: 4 },
  name: { margin: 0, fontSize: 14, lineHeight: '21px', fontWeight: 600, overflowWrap: 'anywhere' },
  of: { display: 'flex', minWidth: 0, fontSize: 13, lineHeight: '20px' },
  said: {
    maxHeight: 'min(320px, 45dvh)',
    overflowY: 'auto',
    overscrollBehavior: 'contain',
    scrollbarWidth: 'thin',
    fontSize: 14,
    lineHeight: '24px',
    color: t.surfaceMutedForeground,
  },
})

/** a source a reply names: what it says is a press away, where it is named */
function Source({ cite }: { cite: Cited }) {
  return (
    <Popover>
      <PopoverTrigger asChild>
        {/* a long name goes on over the end of a line, which a button never does */}
        <span
          role="button"
          tabIndex={0}
          data-testid="assistant-cite"
          title={m.showSource()}
          onKeyDown={(event) => {
            if (event.key !== 'Enter' && event.key !== ' ') return
            event.preventDefault()
            event.currentTarget.click()
          }}
          {...stylex.props(s.cite)}
        >
          {cite.name}
        </span>
      </PopoverTrigger>
      <PopoverContent align="start" width={344} aria-label={cite.name}>
        <div {...stylex.props(s.head)}>
          <h3 {...stylex.props(s.name)}>{cite.name}</h3>
          {cite.object !== null && (
            <span {...stylex.props(s.of)}>
              <ObjectName object={cite.object} />
            </span>
          )}
        </div>
        <div tabIndex={0} {...stylex.props(s.said)}>
          <Markdown>{cite.text}</Markdown>
        </div>
      </PopoverContent>
    </Popover>
  )
}

const Whole = memo(function Whole({ text, cites }: { text: string; cites: readonly Cited[] }) {
  return (
    <Markdown
      names={{
        all: cites.map(({ name }) => name),
        draw: (index) => {
          const cite = cites[index]
          return cite === undefined ? null : <Source cite={cite} />
        },
      }}
    >
      {text}
    </Markdown>
  )
})

const NONE: readonly Cited[] = []

/**
 * What the assistant says, with the sources it names to be looked at. One
 * that is being written goes on where it was left once it is whole, and only
 * its last block is ever drawn again on the way.
 */
export function Reply({
  text,
  cites = NONE,
  writing = false,
  from,
  onShown,
}: {
  text: string
  cites?: readonly Cited[]
  /** there is more of it to come */
  writing?: boolean
  /** how much of it its reader has seen being written; none has to be written again */
  from?: number | undefined
  onShown?: (letters: number) => void
}) {
  const { shown, beyond, paused, dry } = useLetters(text, {
    whole: !writing,
    from: from ?? text.length + 100,
    ...(onShown === undefined ? {} : { onShown }),
  })
  const over = !writing && (dry || from === undefined)
  const blocks = useMemo(
    () => (over ? [] : readableBlocks(text.slice(0, shown))),
    [over, text, shown],
  )
  if (over)
    return (
      <div {...stylex.props(s.says)}>
        <Whole text={text} cites={cites} />
      </div>
    )
  return (
    <div
      data-testid={writing ? 'assistant-writing' : undefined}
      aria-live="off"
      {...stylex.props(s.says, s.blocks)}
    >
      {blocks.map((block, at) =>
        at < blocks.length - 1 ? (
          <Whole key={at} text={block} cites={cites} />
        ) : (
          <Markdown key={at} wet={beyond}>
            {block}
          </Markdown>
        ),
      )}
      {paused && (
        <span aria-hidden {...stylex.props(s.pen)}>
          <AiStar size={13} />
        </span>
      )}
    </div>
  )
}
