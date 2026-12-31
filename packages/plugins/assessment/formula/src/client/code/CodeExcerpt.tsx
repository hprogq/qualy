import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import * as stylex from '@stylexjs/stylex'
import { marks } from '@qualy/ui/theme/marks.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { formulaLanguages, type FormulaLanguageClient } from '../language/registry.ts'
import { languageClient, useFormulaLanguage } from '../language/use-language.ts'
import { Inked } from './CodeLines.tsx'
import { linesOf } from './lines.ts'
import { highlightFormulaSource, inkOf, type SourceInk } from './source-highlight.ts'

// A few lines of a source in the middle of something else, such as a card that
// asks whether they may be saved.
//
// It is narrower than a page of code, so a line that is too long goes on under
// itself, and there are no numbers: what counts is whether a line comes, goes
// or stays, which its sign and its ground say.

const comes = stylex.keyframes({ from: { opacity: 0, filter: 'blur(4px)' } })
const styles = stylex.create({
  text: {
    margin: 0,
    paddingBlock: 11,
    fontFamily: 'ui-monospace, SFMono-Regular, "JetBrains Mono", Menlo, Consolas, monospace',
    fontSize: 12.5,
    lineHeight: '21px',
    fontVariantLigatures: 'none',
    tabSize: 2,
    color: 'light-dark(#3b3a38, #d4d2d0)',
  },
  // a stretch from further down stands apart from the one before it
  part: {
    marginBlockStart: { default: 9, ':first-child': 0 },
    paddingBlockStart: { default: 9, ':first-child': 0 },
    borderBlockStartWidth: { default: 1, ':first-child': 0 },
    borderBlockStartStyle: 'solid',
    borderBlockStartColor: tokens.divider,
  },
  line: {
    display: 'block',
    font: 'inherit',
    paddingInlineStart: 60,
    paddingInlineEnd: 15,
    textIndent: -45,
    whiteSpace: 'pre-wrap',
    overflowWrap: 'anywhere',
  },
  sign: {
    display: 'inline-block',
    width: 15,
    textIndent: 0,
    color: tokens.mutedForeground,
    userSelect: 'none',
  },
  added: { backgroundColor: `color-mix(in oklab, ${marks.settled} 12%, transparent)` },
  removed: { backgroundColor: `color-mix(in oklab, ${tokens.danger} 8%, transparent)` },
  // while it is written, only its end is in sight
  tail: { maxHeight: 222, overflow: 'hidden' },
  comes: {
    animationName: { default: comes, '@media (prefers-reduced-motion: reduce)': 'none' },
    animationDuration: '280ms',
    animationTimingFunction: 'ease-out',
  },
})

export interface ExcerptLine {
  readonly kind: 'same' | 'added' | 'removed'
  readonly text: string
}
const SIGNS = { same: ' ', added: '+', removed: '-' } as const

/**
 * The colours of a text that may still grow. A line keeps those it had until
 * it has them all, so nothing that was read already changes on the way.
 */
const useInk = (text: string, client: FormulaLanguageClient | null): SourceInk => {
  const [ink, keep] = useState<SourceInk>(() => (client && inkOf(text, client)) ?? [])
  const wanted = useRef(text)
  wanted.current = text
  const alive = useRef(true)
  useEffect(() => {
    alive.current = true
    return () => {
      alive.current = false
    }
  }, [])
  const busy = useRef(false)
  useEffect(() => {
    if (client === null || busy.current) return
    busy.current = true
    const colour = async () => {
      // what has come meanwhile is coloured next, and not beside it
      for (let asked: string | undefined; alive.current && asked !== wanted.current;) {
        asked = wanted.current
        const made = asked === '' ? null : await highlightFormulaSource(asked, client)
        if (alive.current && made !== null) keep(made)
      }
      busy.current = false
    }
    void colour()
  }, [text, client])
  return useMemo(
    () =>
      linesOf(text).map((line, at) => {
        const had = ink[at] ?? []
        const said = had.map((token) => token.text).join('')
        return line.startsWith(said)
          ? [...had, { text: line.slice(said.length) }]
          : [{ text: line }]
      }),
    [text, ink],
  )
}

/** the language a source is in; one that is not known is the one formulas are begun in here */
const useClient = (language: string | undefined) =>
  languageClient(useFormulaLanguage(language ?? formulaLanguages()[0]?.id ?? ''))

function Part({
  lines,
  client,
}: {
  readonly lines: readonly ExcerptLine[]
  readonly client: FormulaLanguageClient | null
}) {
  const ink = useInk(lines.map(({ text }) => text).join('\n'), client)
  return (
    <span {...stylex.props(styles.part)}>
      {lines.map(({ kind }, at) => (
        <code
          key={at}
          data-kind={kind === 'same' ? undefined : kind}
          {...stylex.props(
            styles.line,
            kind === 'added' && styles.added,
            kind === 'removed' && styles.removed,
          )}
        >
          <span aria-hidden {...stylex.props(styles.sign)}>
            {SIGNS[kind]}
          </span>
          <Inked ink={ink[at] ?? []} />
        </code>
      ))}
    </span>
  )
}

export function CodeExcerpt({
  language,
  parts,
  label,
}: {
  /** the id of what it is written in */
  readonly language: string
  /** each stretch of lines apart from the next */
  readonly parts: readonly (readonly ExcerptLine[])[]
  readonly label: string
}) {
  const client = useClient(language)
  return (
    <pre aria-label={label} data-testid="code-excerpt" {...stylex.props(styles.text)}>
      {parts.map((lines, at) => (
        <Part key={at} lines={lines} client={client} />
      ))}
    </pre>
  )
}

/** a source while somebody writes it, the last lines of it in sight */
export function CodeWritten({ text, label }: { readonly text: string; readonly label: string }) {
  const ink = useInk(text, useClient(undefined))
  const seat = useRef<HTMLPreElement>(null)
  useLayoutEffect(() => {
    if (seat.current) seat.current.scrollTop = seat.current.scrollHeight
  })
  return (
    <pre
      ref={seat}
      aria-label={label}
      data-testid="code-written"
      {...stylex.props(styles.text, styles.tail)}
    >
      {ink.map((line, at) => (
        <code key={at} {...stylex.props(styles.line, styles.comes)}>
          <span aria-hidden {...stylex.props(styles.sign)} />
          <Inked ink={line} />
        </code>
      ))}
    </pre>
  )
}
