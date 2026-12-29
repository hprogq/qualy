import { Fragment, type ReactNode, useEffect, useMemo, useRef } from 'react'
import * as stylex from '@stylexjs/stylex'
import { useApiQuery } from '@qualy/web-runtime'
import { useQuery } from '@qualy/web-runtime/query'
import { basisApi, type Content } from '../api.ts'
import { PaperLines } from '../reading/PaperLines.tsx'
import { PaperSide } from './Bar.tsx'
import { SubBar, SubName } from './text/TextBar.tsx'
import { pagesRead } from './reads.ts'
import * as m from '#messages'

// A file that has no pages beside its clauses: the paragraphs that are spoken
// of there marked, and the words something was drafted from lit.

const styles = stylex.create({
  stack: { boxSizing: 'border-box', minHeight: '100%', padding: '18px 22px 40px' },
  file: { minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' },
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

const litIn = (text: string, lit: readonly LitWords[]): ReactNode =>
  cutBy(text, lit).map((piece, n) =>
    typeof piece === 'string' ? (
      <Fragment key={n}>{piece}</Fragment>
    ) : (
      <mark key={n} {...stylex.props(styles.mark, piece.odd && styles.odd)}>
        {piece.words}
      </mark>
    ),
  )

const NONE: readonly LitWords[] = []

export function FlowPaper({
  charterId,
  content,
  chosen,
  left,
  lit = NONE,
}: {
  readonly charterId: string
  readonly content: Content
  /** the lines of the clause that is looked at beside it */
  readonly chosen: readonly string[] | null
  /** those that are in none of the clauses */
  readonly left?: ReadonlySet<string>
  readonly lit?: readonly LitWords[]
}) {
  const query = useApiQuery(basisApi).assessmentBasis
  const { data } = useQuery({
    ...query.getCharterPages.queryOptions(pagesRead(charterId, content.edition.id)),
    staleTime: Number.POSITIVE_INFINITY,
    // an edition that begins with what is saved beside it came as the same file
    placeholderData: (before) => before,
  })
  const lines = useMemo(() => data?.pages.flatMap((page) => page.lines) ?? [], [data])
  const scroll = useRef<HTMLDivElement | null>(null)
  const first = chosen?.[0]
  useEffect(() => {
    if (first === undefined) return
    const line = scroll.current?.querySelector(`[data-line="${CSS.escape(first)}"]`)
    line?.scrollIntoView({ block: 'nearest', behavior: 'smooth' })
  }, [first])
  const own = new Set(chosen)
  return (
    <PaperSide
      ref={scroll}
      bar={
        <SubBar>
          <SubName>{m.paper_title()}</SubName>
          <span {...stylex.props(styles.file)}>{content.edition.fileName}</span>
        </SubBar>
      }
    >
      <div {...stylex.props(styles.stack)}>
        <PaperLines
          lines={lines.map(({ id, text, level, cells }) => ({
            key: id,
            text,
            level,
            cells,
            on: own.has(id),
            off: left?.has(id) ?? false,
          }))}
          draw={(text) => litIn(text, lit)}
        />
      </div>
    </PaperSide>
  )
}
