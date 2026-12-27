import * as stylex from '@stylexjs/stylex'
import { useMemo, useState } from 'react'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { ChevronsUpDownIcon } from 'lucide-react'
import { lineDiff } from '../../line-diff.ts'
import { languageClient, useFormulaLanguage } from '../language/use-language.ts'
import { CodeLines, Line, type CodeLine } from './CodeLines.tsx'
import { linesOf } from './lines.ts'
import { useSourceInk } from './use-source-ink.ts'
import * as m from '#messages'

// What one source changes in another, marked in the lines themselves: what is
// new stands on green and what went is struck through, in the place it had. A
// long stretch neither touched is folded to one line that opens it.

const SANS = 'inherit'

const styles = stylex.create({
  fold: {
    display: 'flex',
    boxSizing: 'border-box',
    width: '100%',
    height: 30,
    alignItems: 'center',
    gap: 8,
    marginBlock: 3,
    paddingBlock: 0,
    paddingInline: '60px 20px',
    borderWidth: '1px 0',
    borderStyle: 'solid',
    borderColor: tokens.divider,
    backgroundColor: { default: tokens.surfaceInset, ':hover': tokens.hoverSurface },
    fontFamily: SANS,
    fontSize: 13,
    lineHeight: '20px',
    color: { default: tokens.mutedForeground, ':hover': tokens.foreground },
    outline: 'none',
    boxShadow: { default: 'none', ':focus-visible': `inset 0 0 0 2px ${tokens.focusRing}` },
    cursor: 'pointer',
  },
  // the words of the line stay where they are seen, however far the code goes
  foldWords: {
    position: 'sticky',
    insetInlineStart: 60,
    display: 'inline-flex',
    alignItems: 'center',
    gap: 8,
  },
})

/** lines on either side of a change that are always shown */
const AROUND = 1
/** a stretch is folded when at least this many lines go out of sight with it */
const FOLDED_FROM = 8

type Piece =
  | { readonly kind: 'lines'; readonly at: number; readonly lines: readonly CodeLine[] }
  | { readonly kind: 'fold'; readonly at: number; readonly lines: readonly CodeLine[] }

/** stretches of lines to show, and those between them nobody touched */
const piecesOf = (lines: readonly CodeLine[]): readonly Piece[] => {
  const pieces: Piece[] = []
  let at = 0
  while (at < lines.length) {
    const changed = lines[at]!.kind !== 'same'
    let end = at
    while (end < lines.length && (lines[end]!.kind !== 'same') === changed) end += 1
    if (changed) pieces.push({ kind: 'lines', at, lines: lines.slice(at, end) })
    else {
      const from = at === 0 ? at : at + AROUND
      const until = end === lines.length ? end : end - AROUND
      if (until - from < FOLDED_FROM) {
        pieces.push({ kind: 'lines', at, lines: lines.slice(at, end) })
      } else {
        if (from > at) pieces.push({ kind: 'lines', at, lines: lines.slice(at, from) })
        pieces.push({ kind: 'fold', at: from, lines: lines.slice(from, until) })
        if (end > until) pieces.push({ kind: 'lines', at: until, lines: lines.slice(until, end) })
      }
    }
    at = end
  }
  return pieces
}

export function CodeDiff({
  before,
  after,
  language,
  label,
  xstyle,
}: {
  readonly before: string
  readonly after: string
  /** the id of what both are written in */
  readonly language: string
  readonly label: string
  readonly xstyle?: stylex.StyleXStyles
}) {
  const ink = useSourceInk(after, languageClient(useFormulaLanguage(language)))
  const compared = useMemo(() => lineDiff(before, after), [before, after])
  const pieces = useMemo(() => {
    let number = 0
    const lines = (compared ?? linesOf(after).map((text) => ({ kind: 'same' as const, text }))).map(
      ({ kind, text }): CodeLine => ({
        kind,
        text,
        number: kind === 'removed' ? null : ++number,
      }),
    )
    // too long to be compared line by line: it is shown as it is
    return compared === null ? [{ kind: 'lines' as const, at: 0, lines }] : piecesOf(lines)
  }, [compared, after])
  const [opened, setOpened] = useState<{ readonly of: unknown; readonly at: ReadonlySet<number> }>({
    of: pieces,
    at: new Set(),
  })
  const open = opened.of === pieces ? opened.at : new Set<number>()
  return (
    <CodeLines
      aria-label={label}
      data-testid="formula-diff"
      data-state={compared === null ? 'whole' : 'compared'}
      {...(xstyle === undefined ? {} : { xstyle })}
    >
      {pieces.map(({ kind, at, lines }) =>
        kind === 'fold' && !open.has(at) ? (
          <button
            key={at}
            type="button"
            data-testid="formula-diff-fold"
            onClick={() => setOpened({ of: pieces, at: new Set([...open, at]) })}
            {...stylex.props(styles.fold)}
          >
            <span {...stylex.props(styles.foldWords)}>
              <ChevronsUpDownIcon size={14} aria-hidden />
              {m.diff_unchanged({ count: lines.length })}
            </span>
          </button>
        ) : (
          lines.map((line, index) => (
            <Line
              key={`${String(at)}/${String(index)}`}
              {...line}
              ink={line.number === null ? undefined : ink?.[line.number - 1]}
            />
          ))
        ),
      )}
    </CodeLines>
  )
}
