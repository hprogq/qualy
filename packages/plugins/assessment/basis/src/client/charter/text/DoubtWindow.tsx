import { type ReactNode, useEffect, useRef, useState } from 'react'
import * as stylex from '@stylexjs/stylex'
import { Button } from '@qualy/ui/button'
import { Kbd } from '@qualy/ui/kbd'
import { Popover, PopoverContent, PopoverTrigger } from '@qualy/ui/popover'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import type { Content, Doubt, PageOfPaper } from '../../api.ts'
import { type Box, boxOf, boxOfWords, ratioOf } from '../paper-places.ts'
import { PaperPart } from '../PaperPage.tsx'
import { readsNow } from './doubts.ts'
import * as m from '#messages'

// One place that could not be read for sure, asked about where it stands:
// the place itself out of the file, and what each of the two who read it saw.

const styles = stylex.create({
  window: { gap: 0, padding: 16 },
  ways: {
    display: 'grid',
    gridTemplateColumns: 'repeat(auto-fit, minmax(120px, 1fr))',
    gap: 8,
    marginBlockStart: 12,
  },
  way: {
    display: 'flex',
    minHeight: 40,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingBlock: 6,
    paddingInline: 10,
    borderWidth: 0,
    borderRadius: tokens.radiusLg,
    fontSize: 15,
    lineHeight: '22px',
    overflowWrap: 'anywhere',
    color: tokens.foreground,
    backgroundColor: { default: tokens.surface, ':hover': tokens.hoverSurface },
    outline: 'none',
    boxShadow: {
      default: `inset 0 0 0 1px ${tokens.border}`,
      ':focus-visible': `inset 0 0 0 2px ${tokens.focusRing}`,
    },
    cursor: 'pointer',
  },
  wayOn: { fontWeight: 600, boxShadow: `inset 0 0 0 1.5px ${tokens.foreground}` },
  none: { color: tokens.mutedForeground },
  foot: {
    display: 'flex',
    alignItems: 'center',
    gap: 8,
    marginBlock: '12px -4px',
    marginInline: -4,
  },
  spring: { flexGrow: 1 },
  desk: { display: { default: 'inline-flex', [breakpoints.phone]: 'none' } },
})

/** the place as large as it takes to be read, with a little of what stands around it */
const cropOf = (
  page: PageOfPaper | undefined,
  doubt: Doubt,
): { at: Box; words: Box | null } | null => {
  const line = boxOf(page, [doubt.line])
  if (line === null) return null
  const words = boxOfWords(page, {
    line: doubt.line,
    before: doubt.before,
    reading: readsNow(doubt),
  })
  const high = line[3] - line[1]
  const middle = words === null ? (line[0] + line[2]) / 2 : (words[0] + words[2]) / 2
  // about ten letters of it, however long the line is
  const half = Math.max(high * 6, words === null ? 0 : (words[2] - words[0]) * 0.75)
  const from = Math.max(0, Math.min(1000 - half * 2, middle - half))
  return {
    at: [
      from,
      Math.max(0, line[1] - high * 0.55),
      Math.min(1000, from + half * 2),
      Math.min(1000, line[3] + high * 0.55),
    ],
    words,
  }
}

/** what the place looks like, what each of the two saw, and the keys that settle it */
export function DoubtAsk({
  doubt,
  page,
  of,
  picture,
  busy,
  onSettle,
  onWrite,
}: {
  readonly doubt: Doubt
  readonly page: PageOfPaper | undefined
  readonly of: Content['pages'][number] | undefined
  /** where the page is to be had as it looks; null until it was drawn */
  readonly picture: string | null
  readonly busy: boolean
  readonly onSettle: (says: string) => void
  /** neither of them is right, and somebody writes what is; missing where nobody can */
  readonly onWrite?: (() => void) | undefined
}) {
  const ways = [...new Set(doubt.readings)]
  const [chosen, setChosen] = useState(readsNow(doubt))
  const crop = cropOf(page, doubt)
  const go = useRef<HTMLButtonElement | null>(null)
  useEffect(() => go.current?.focus({ preventScroll: true }), [])
  return (
    <div
      data-testid="doubt"
      onKeyDown={(event) => {
        const way = ways[Number(event.key) - 1]
        if (way !== undefined && !event.metaKey && !event.ctrlKey) setChosen(way)
      }}
    >
      {crop !== null && picture !== null && of !== undefined && (
        <PaperPart
          src={picture}
          at={crop.at}
          ratio={ratioOf(of)}
          marks={crop.words === null ? [] : [{ at: crop.words, tone: 'later' }]}
        />
      )}
      <div role="radiogroup" aria-label={m.proof_ask()} {...stylex.props(styles.ways)}>
        {ways.map((way) => (
          <button
            key={way}
            type="button"
            role="radio"
            aria-checked={chosen === way}
            onClick={() => setChosen(way)}
            {...stylex.props(styles.way, chosen === way && styles.wayOn, way === '' && styles.none)}
          >
            {way === '' ? m.proof_nothing() : way}
          </button>
        ))}
      </div>
      <div {...stylex.props(styles.foot)}>
        {onWrite !== undefined && (
          <Button variant="ghost" size="sm" onClick={onWrite} data-testid="doubt-write">
            {m.proof_write()}
          </Button>
        )}
        <span {...stylex.props(styles.spring)} />
        <Button
          ref={go}
          size="sm"
          disabled={busy}
          onClick={() => onSettle(chosen)}
          data-testid="doubt-confirm"
        >
          {m.proof_confirm()}
          <span {...stylex.props(styles.desk)}>
            <Kbd>↵</Kbd>
          </span>
        </Button>
      </div>
    </div>
  )
}

/** the same hung from where the place stands in the text */
export function DoubtWindow({
  children,
  onClose,
  ...ask
}: Parameters<typeof DoubtAsk>[0] & {
  /** the place it hangs from */
  readonly children: ReactNode
  readonly onClose: () => void
}) {
  return (
    <Popover open onOpenChange={(opened) => !opened && onClose()}>
      <PopoverTrigger asChild>{children}</PopoverTrigger>
      <PopoverContent align="center" width={316} fitViewport xstyle={styles.window}>
        <DoubtAsk {...ask} />
      </PopoverContent>
    </Popover>
  )
}
