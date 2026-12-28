import { Fragment, useEffect, useMemo, useRef } from 'react'
import * as stylex from '@stylexjs/stylex'
import { useApiQuery } from '@qualy/web-runtime'
import { useQuery } from '@qualy/web-runtime/query'
import { basisApi, type Clause, type Content, type PaperLine } from '../api.ts'
import { Bar, PaperSide } from './Bar.tsx'
import { pagesRead } from './reads.ts'
import * as m from '#messages'

// A file that has no pages, as the flow of words it is: a line to each
// paragraph, the ones that are spoken of beside it marked, and the words
// something was drafted from lit.

const styles = stylex.create({
  // paper is light whatever the reader's scheme is
  sheet: {
    boxSizing: 'border-box',
    minHeight: '100%',
    paddingBlock: '30px 40px',
    paddingInline: '18px 34px',
    borderRadius: 2,
    color: '#201e1a',
    backgroundColor: '#ffffff',
    boxShadow: '0 0 0 1px rgb(0 0 0 / 0.08), 0 8px 22px -10px rgb(0 0 0 / 0.28)',
    fontFamily: `'Songti SC','STSong','Noto Serif SC','Source Han Serif SC','SimSun',serif`,
    fontSize: 14.5,
    lineHeight: '25px',
    colorScheme: 'light',
  },
  stack: { padding: '18px 22px 40px' },
  line: {
    display: 'grid',
    gridTemplateColumns: '26px minmax(0, 1fr)',
    columnGap: 6,
    margin: 0,
    paddingBlock: 4,
    borderRadius: 4,
  },
  on: { backgroundColor: 'rgb(28 27 24 / 0.055)' },
  number: {
    paddingInlineEnd: 6,
    fontFamily: `'Inter Variable',Inter,sans-serif`,
    fontSize: 12,
    textAlign: 'end',
    color: '#76736d',
  },
  words: { overflowWrap: 'anywhere' },
  heading: {
    fontFamily: `'PingFang SC','Noto Sans SC',sans-serif`,
    fontWeight: 600,
  },
  cells: { display: 'grid', gridAutoColumns: 'minmax(0, 1fr)', gridAutoFlow: 'column' },
  cell: { paddingInline: 6, borderInlineStartWidth: 1, borderInlineStartStyle: 'solid' },
  mark: { borderRadius: 2, color: 'inherit', backgroundColor: 'rgb(250 204 21 / 0.36)' },
  odd: { backgroundColor: 'rgb(245 166 35 / 0.32)' },
})

export interface LitWords {
  readonly words: string
  /** they are part of something nobody has settled */
  readonly odd: boolean
}

/** a text cut where the words stand that are lit */
const cutBy = (text: string, lit: readonly LitWords[]): readonly (string | LitWords)[] => {
  for (const [n, one] of lit.entries()) {
    const at = text.indexOf(one.words)
    if (at === -1) continue
    const rest = lit.slice(n + 1)
    return [
      ...cutBy(text.slice(0, at), rest),
      one,
      ...cutBy(text.slice(at + one.words.length), rest),
    ]
  }
  return text === '' ? [] : [text]
}

function Words({ line, lit }: { readonly line: PaperLine; readonly lit: readonly LitWords[] }) {
  if (line.cells !== undefined) {
    return (
      <span {...stylex.props(styles.cells)}>
        {line.cells.map((cell, n) => (
          <span key={n} {...stylex.props(styles.cell)}>
            {cell}
          </span>
        ))}
      </span>
    )
  }
  return (
    <span {...stylex.props(styles.words, line.level !== undefined && styles.heading)}>
      {cutBy(line.text, lit).map((piece, n) =>
        typeof piece === 'string' ? (
          <Fragment key={n}>{piece}</Fragment>
        ) : (
          <mark key={n} {...stylex.props(styles.mark, piece.odd && styles.odd)}>
            {piece.words}
          </mark>
        ),
      )}
    </span>
  )
}

const NONE: readonly LitWords[] = []

export function FlowPaper({
  charterId,
  content,
  chosen,
  numbers,
  lit = NONE,
}: {
  readonly charterId: string
  readonly content: Content
  /** the clause that is open beside it */
  readonly chosen: Clause | undefined
  /** which passage nobody numbered begins at a line, as it is referred to */
  readonly numbers: ReadonlyMap<string, number>
  readonly lit?: readonly LitWords[]
}) {
  const query = useApiQuery(basisApi).assessmentBasis
  const { data } = useQuery({
    ...query.getCharterPages.queryOptions(pagesRead(charterId, content.edition.id)),
    staleTime: Number.POSITIVE_INFINITY,
  })
  const lines = useMemo(() => data?.pages.flatMap((page) => page.lines) ?? [], [data])
  const scroll = useRef<HTMLDivElement | null>(null)
  const first = chosen?.lines[0]
  useEffect(() => {
    if (first === undefined) return
    const line = scroll.current?.querySelector(`[data-line="${CSS.escape(first)}"]`)
    line?.scrollIntoView({ block: 'nearest', behavior: 'smooth' })
  }, [first])
  const own = new Set(chosen?.lines)
  return (
    <PaperSide
      ref={scroll}
      bar={<Bar work={false} title={m.paper_title()} note={content.edition.fileName} />}
    >
      <div {...stylex.props(styles.stack)}>
        <div {...stylex.props(styles.sheet)}>
          {lines.map((line) => (
            <p
              key={line.id}
              data-line={line.id}
              {...stylex.props(styles.line, own.has(line.id) && styles.on)}
            >
              <span {...stylex.props(styles.number)}>{numbers.get(line.id)}</span>
              <Words line={line} lit={lit} />
            </p>
          ))}
        </div>
      </div>
    </PaperSide>
  )
}
