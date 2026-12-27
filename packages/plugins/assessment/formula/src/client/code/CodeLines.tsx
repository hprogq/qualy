import * as stylex from '@stylexjs/stylex'
import type { ReactNode } from 'react'
import { marks } from '@qualy/ui/theme/marks.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import type { SourceToken } from './source-highlight.ts'

// Lines of a source to be read, numbered. They stand where the editor puts
// them and are as tall as it makes them (`./editor-view.ts`), so an editor that
// arrives later takes the place of the same words.

const MONO = 'ui-monospace, SFMono-Regular, "JetBrains Mono", Menlo, Consolas, monospace'
const ADDED = `color-mix(in oklab, ${marks.settled} 9%, transparent)`
const REMOVED = `color-mix(in oklab, ${tokens.foreground} 3.5%, transparent)`

const styles = stylex.create({
  // as wide as its longest line, for a ground to reach to the end of it
  lines: {
    boxSizing: 'border-box',
    minWidth: '100%',
    width: 'max-content',
    margin: 0,
    paddingBlock: '12px 20px',
    fontFamily: MONO,
    fontSize: 13,
    lineHeight: '22px',
    fontVariantLigatures: 'none',
    tabSize: 2,
    color: 'light-dark(#3b3a38, #d4d2d0)',
  },
  line: { position: 'relative', display: 'grid', gridTemplateColumns: '62px 1fr' },
  number: {
    paddingInlineEnd: 23,
    textAlign: 'end',
    fontVariantNumeric: 'tabular-nums',
    color: `color-mix(in oklab, ${tokens.mutedForeground} 58%, transparent)`,
    userSelect: 'none',
  },
  code: { paddingInlineEnd: 28, whiteSpace: 'pre', font: 'inherit' },
  added: {
    backgroundColor: ADDED,
    '::before': {
      content: '""',
      position: 'absolute',
      insetBlock: 0,
      insetInlineStart: 0,
      width: 3,
      backgroundColor: marks.settled,
    },
  },
  removed: {
    backgroundColor: REMOVED,
    color: tokens.mutedForeground,
    '::before': {
      content: '""',
      position: 'absolute',
      insetBlock: 0,
      insetInlineStart: 0,
      width: 3,
      backgroundColor: marks.past,
    },
  },
  struck: { textDecorationLine: 'line-through', textDecorationColor: marks.past },
})

export interface CodeLine {
  /** as the text counts it; null for a line that is in it no more */
  readonly number: number | null
  readonly text: string
  /** the same in colour, once that is known */
  readonly ink?: readonly SourceToken[] | undefined
  readonly kind?: 'same' | 'added' | 'removed'
}

// the colour rides an inline style: it is the tokenizer's answer rather than
// this file's decision
const Inked = ({ ink }: { readonly ink: readonly SourceToken[] }) =>
  ink.map(({ text, color }, index) =>
    color === undefined ? (
      text
    ) : (
      <span key={index} style={{ color }}>
        {text}
      </span>
    ),
  )

export const Line = ({ number, text, ink, kind = 'same' }: CodeLine) => (
  <div
    data-line={number ?? undefined}
    data-kind={kind === 'same' ? undefined : kind}
    {...stylex.props(
      styles.line,
      kind === 'added' && styles.added,
      kind === 'removed' && styles.removed,
    )}
  >
    <span aria-hidden {...stylex.props(styles.number)}>
      {number}
    </span>
    <code {...stylex.props(styles.code, kind === 'removed' && styles.struck)}>
      {ink === undefined || kind === 'removed' ? text : <Inked ink={ink} />}
    </code>
  </div>
)

export function CodeLines({
  xstyle,
  children,
  ...rest
}: {
  readonly xstyle?: stylex.StyleXStyles
  readonly children: ReactNode
  readonly 'aria-label'?: string | undefined
  readonly 'aria-hidden'?: true
  readonly 'data-testid'?: string | undefined
  readonly 'data-state'?: string | undefined
}) {
  return (
    <pre {...rest} {...stylex.props(styles.lines, xstyle)}>
      {children}
    </pre>
  )
}

/** one trailing newline ends a text rather than starting a line of it */
export const linesOf = (source: string): readonly string[] => source.replace(/\n$/, '').split('\n')
