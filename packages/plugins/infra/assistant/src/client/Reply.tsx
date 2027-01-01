import { memo, useCallback, useMemo, type ReactNode } from 'react'
import * as stylex from '@stylexjs/stylex'
import { AiStar } from '@qualy/ui/ai-star'
import { Markdown } from '@qualy/ui/markdown'
import { Popover, PopoverContent, PopoverTrigger } from '@qualy/ui/popover'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { tokens as t } from '@qualy/ui/theme/tokens.stylex'
import { readableBlocks } from '@qualy/ui/unfinished-markdown'
import { PageLink, uncoverPage, useManifest } from '@qualy/web-runtime'
import type { NamespacedId } from '@qualy/ui-contract'
import type { Cited, Linked } from '../view.ts'
import * as m from '#messages'
import { mayLead } from './leads.ts'
import { panel } from './panel.stylex.ts'
import { Result } from './Result.tsx'
import { cardIn, isCardBegun, piecesOf, useResult } from './results.ts'
import { ObjectName } from './Steps.tsx'
import { useWhere } from './use-here.ts'
import { useLetters } from './use-letters.ts'

const resting = stylex.keyframes({ '50%': { opacity: 0.35, transform: 'scale(0.82)' } })
const s = stylex.create({
  says: { fontSize: 15, lineHeight: '26px' },
  blocks: { display: 'grid', gridTemplateColumns: 'minmax(0, 1fr)', gap: 10 },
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
  link: {
    fontWeight: 500,
    color: t.foreground,
    textDecorationLine: 'underline',
    textDecorationThickness: 1,
    textDecorationColor: {
      default: `color-mix(in oklab, ${t.foreground} 30%, transparent)`,
      ':hover': 'currentColor',
    },
    textUnderlineOffset: 4,
    borderRadius: 3,
    outline: 'none',
    boxShadow: { default: 'none', ':focus-visible': `0 0 0 2px ${t.focusRing}` },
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

/** the words that lead to a page; a page the reader may no longer open leaves the words */
function Leads({ to, children }: { to: Linked; children: ReactNode }) {
  const page = useManifest().pages.find(({ id }) => id === to.page)
  if (!page) return children
  return (
    <PageLink
      page={page.id as NamespacedId}
      params={to.params}
      {...(page.object?.in === 'query' && to.object
        ? { search: { [page.object.param]: to.object.id } }
        : {})}
      data-testid="assistant-link"
      onClick={uncoverPage}
      {...stylex.props(s.link)}
    >
      {children}
    </PageLink>
  )
}
/** while it is written it cannot be followed yet, and looks as it will once it can */
const useUnfollowed = () => {
  const { pages } = useManifest()
  const where = useWhere()
  return useCallback(
    (address: string, words: ReactNode) =>
      mayLead(pages, where?.params, address) ? (
        <span {...stylex.props(s.link)}>{words}</span>
      ) : (
        words
      ),
    [pages, where?.params],
  )
}

const Whole = memo(function Whole({
  text,
  cites,
  links,
}: {
  text: string
  cites: readonly Cited[]
  /** none while it is written */
  links: readonly Linked[] | undefined
}) {
  const unfollowed = useUnfollowed()
  const leads = useCallback(
    (address: string, words: ReactNode) => {
      const to = links?.find((one) => one.address === address)
      return to ? <Leads to={to}>{words}</Leads> : words
    },
    [links],
  )
  return (
    <Markdown
      links={links ? leads : unfollowed}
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

/** what a step found, where the reply puts it; nothing where there is no such thing */
function Put({ card }: { card: number }) {
  const found = useResult(card)
  return found ? <Result card={found} /> : null
}

const NONE: readonly Cited[] = []
const NOWHERE: readonly Linked[] = []

/**
 * What the assistant says, with the sources it names to be looked at. One
 * that is being written goes on where it was left once it is whole, and only
 * its last block is ever drawn again on the way.
 */
export function Reply({
  text,
  cites = NONE,
  links,
  writing = false,
  from,
  onShown,
}: {
  text: string
  cites?: readonly Cited[]
  links?: readonly Linked[]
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
  const unfollowed = useUnfollowed()
  const over = !writing && (dry || from === undefined)
  const blocks = useMemo(
    () => (over ? [] : readableBlocks(text.slice(0, shown))),
    [over, text, shown],
  )
  const pieces = useMemo(() => (over ? piecesOf(text) : []), [over, text])
  if (over)
    return (
      <div {...stylex.props(s.says, pieces.length > 1 && s.blocks)}>
        {pieces.map((piece, at) =>
          typeof piece === 'number' ? (
            <Put key={at} card={piece} />
          ) : (
            <Whole key={at} text={piece} cites={cites} links={links ?? NOWHERE} />
          ),
        )}
      </div>
    )
  return (
    <div
      data-testid={writing ? 'assistant-writing' : undefined}
      aria-live="off"
      {...stylex.props(s.says, s.blocks)}
    >
      {blocks.map((block, at) => {
        const card = cardIn(block)
        if (card !== undefined) return <Put key={at} card={card} />
        // a card on its way is no words
        if (at === blocks.length - 1 && isCardBegun(block)) return null
        return at < blocks.length - 1 ? (
          <Whole key={at} text={block} cites={cites} links={links} />
        ) : (
          <Markdown key={at} wet={beyond} links={unfollowed}>
            {block}
          </Markdown>
        )
      })}
      {paused && (
        <span aria-hidden {...stylex.props(s.pen)}>
          <AiStar size={13} />
        </span>
      )}
    </div>
  )
}
