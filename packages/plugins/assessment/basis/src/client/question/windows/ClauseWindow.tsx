import { useLayoutEffect, useRef, useState } from 'react'
import * as stylex from '@stylexjs/stylex'
import { ScrollTextIcon } from 'lucide-react'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { layout } from '@qualy/ui/theme/layout.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { ToggleGroup, ToggleGroupItem } from '@qualy/ui/toggle-group'
import { useIsMobile } from '@qualy/ui/use-mobile'
import { WorkWindow } from '@qualy/ui/work-window'
import { clauseName } from '../../charter/clause-names.ts'
import { ClauseText } from '../../kit/ClauseText.tsx'
import { labelled } from '../../kit/edition-name.ts'
import { ClausePaper } from '../../reading/ClausePaper.tsx'
import { type CitedCharter, citedIn } from '../cited.ts'
import type { BoundClause } from '../use-bound.ts'
import * as m from '#messages'

// The clauses a question goes by, however long they are: the charters and
// their clauses at the left, the words of them at the right - and the file
// itself, with the clause marked in it, where the question opens that.

const styles = stylex.create({
  halves: { display: 'flex', minHeight: 0, flexGrow: 1 },
  list: {
    boxSizing: 'border-box',
    width: { default: 300, [breakpoints.phone]: '100%' },
    flexShrink: 0,
    overflowY: 'auto',
    padding: 12,
    borderInlineEndWidth: { default: 1, [breakpoints.phone]: 0 },
    borderInlineEndStyle: 'solid',
    borderInlineEndColor: tokens.border,
    backgroundColor: { default: tokens.background, [breakpoints.phone]: tokens.surface },
  },
  away: { display: 'none' },
  part: { marginBlockStart: { default: 4, ':first-child': 0 } },
  press: {
    boxSizing: 'border-box',
    width: '100%',
    borderWidth: 0,
    borderRadius: 9,
    fontFamily: 'inherit',
    fontSize: { default: 14, [breakpoints.phone]: 16 },
    textAlign: 'start',
    color: 'inherit',
    backgroundColor: { default: 'transparent', ':hover': tokens.hoverSurface },
    outline: 'none',
    boxShadow: { default: 'none', ':focus-visible': `inset 0 0 0 2px ${tokens.focusRing}` },
    cursor: 'pointer',
  },
  charter: { display: 'flex', gap: 11, paddingBlock: 10, paddingInline: 12, lineHeight: '22px' },
  glyph: {
    width: 16,
    height: 16,
    flexShrink: 0,
    marginBlockStart: 3,
    color: tokens.mutedForeground,
  },
  charterSays: { minWidth: 0 },
  charterName: { display: 'block', fontWeight: 500, overflowWrap: 'anywhere' },
  chosenName: { fontWeight: 600 },
  under: {
    display: 'block',
    fontSize: 13,
    lineHeight: '20px',
    color: tokens.surfaceMutedForeground,
  },
  clauses: { margin: 0, marginBlock: '2px 8px', padding: 0, listStyle: 'none' },
  clause: {
    display: 'flex',
    minHeight: { default: 34, [breakpoints.phone]: 46 },
    alignItems: 'center',
    gap: 10,
    paddingInline: '39px 12px',
    lineHeight: '20px',
  },
  chosen: { backgroundColor: { default: tokens.surfaceMuted, ':hover': tokens.surfaceMuted } },
  number: {
    maxWidth: '60%',
    flexShrink: 0,
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
    fontWeight: 500,
  },
  topic: {
    minWidth: 0,
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
    color: tokens.surfaceMutedForeground,
  },
  read: { display: 'flex', minWidth: 0, minHeight: 0, flexGrow: 1, flexDirection: 'column' },
  head: {
    display: 'flex',
    boxSizing: 'border-box',
    minHeight: { default: 74, [breakpoints.phone]: 60 },
    flexShrink: 0,
    flexWrap: 'wrap',
    alignItems: 'center',
    columnGap: 20,
    rowGap: 8,
    paddingBlock: { default: 14, [breakpoints.phone]: 10 },
    paddingInline: { default: 28, [breakpoints.phone]: layout.pageGutter },
    borderBlockEndWidth: 1,
    borderBlockEndStyle: 'solid',
    borderBlockEndColor: tokens.divider,
  },
  titled: { minWidth: 0, flexGrow: 1, flexShrink: 1, flexBasis: 200 },
  title: {
    margin: 0,
    fontSize: 17,
    lineHeight: '26px',
    fontWeight: 600,
    letterSpacing: '-0.01em',
    overflowWrap: 'anywhere',
  },
  words: {
    minHeight: 0,
    flexGrow: 1,
    overflowY: 'auto',
    paddingBlock: '4px 40px',
    paddingInline: { default: 28, [breakpoints.phone]: layout.pageGutter },
  },
  article: { paddingBlockStart: 22 },
  name: {
    margin: 0,
    fontSize: 15.5,
    lineHeight: '26px',
    fontWeight: 600,
    overflowWrap: 'anywhere',
  },
  no: { marginInlineEnd: 14, fontWeight: 500, color: tokens.surfaceMutedForeground },
  body: {
    marginBlockStart: 6,
    fontSize: { default: 15, [breakpoints.phone]: 16 },
    lineHeight: '29px',
    color: tokens.surfaceMutedForeground,
  },
  paper: {
    minHeight: 0,
    flexGrow: 1,
    overflowY: 'auto',
    paddingBlock: { default: 20, [breakpoints.phone]: 14 },
    paddingInline: { default: 28, [breakpoints.phone]: 12 },
    backgroundColor: tokens.desk,
  },
})

type Face = 'words' | 'paper'
export interface ReadAt {
  readonly charterId: string
  /** the clause that was asked for; from the first of them where none was */
  readonly clauseId?: string | undefined
}

export function ClauseWindow({
  open,
  batchId,
  clauses,
  first,
  onClose,
}: {
  /** false while it goes away */
  readonly open: boolean
  readonly batchId: string
  readonly clauses: readonly BoundClause[]
  readonly first: ReadAt
  readonly onClose: () => void
}) {
  const hand = useIsMobile()
  const [at, setAt] = useState(first)
  /** in the hand the clauses are chosen from by themselves, and one that was asked for is there at once */
  const [listed, setListed] = useState(false)
  const [face, setFace] = useState<Face>('words')
  const charters = citedIn(clauses)
  const charter = charters.find(({ id }) => id === at.charterId) ?? charters[0]
  if (charter === undefined) return null
  const go = (next: ReadAt) => {
    setAt(next)
    setListed(false)
  }
  const whole = charter.clauses.some((clause) => clause.open)
  return (
    <WorkWindow
      open={open}
      testId="clause-window"
      width="64rem"
      title={m.basis_clauses()}
      onBack={hand && clauses.length > 1 && !listed ? () => setListed(true) : undefined}
      onClose={onClose}
    >
      <div {...stylex.props(styles.halves)}>
        <nav
          aria-label={m.basis_clauses()}
          {...stylex.props(styles.list, hand && !listed && styles.away)}
        >
          {charters.map((one) => (
            <Charter key={one.id} charter={one} at={at} chosen={one.id === charter.id} onGo={go} />
          ))}
        </nav>
        <section
          aria-label={charter.title}
          {...stylex.props(styles.read, hand && listed && styles.away)}
        >
          <header {...stylex.props(styles.head)}>
            <div {...stylex.props(styles.titled)}>
              <h3 {...stylex.props(styles.title)}>{charter.title}</h3>
              <span {...stylex.props(styles.under)}>
                {[charter.code, labelled(charter.edition)].filter(Boolean).join(m.reading_and())}
              </span>
            </div>
            {whole && (
              <ToggleGroup
                aria-label={m.reading_face()}
                size="line"
                shape="field"
                value={face}
                onValueChange={(next) => next !== '' && setFace(next as Face)}
              >
                <ToggleGroupItem value="words">{m.reading_words()}</ToggleGroupItem>
                <ToggleGroupItem value="paper">{m.paper_title()}</ToggleGroupItem>
              </ToggleGroup>
            )}
          </header>
          {whole && face === 'paper' ? (
            <div key={at.clauseId} {...stylex.props(styles.paper)}>
              <ClausePaper
                by={{ batchId }}
                clauseId={
                  charter.clauses.find(({ id }) => id === at.clauseId)?.id ?? charter.clauses[0]!.id
                }
              />
            </div>
          ) : (
            <Words key={charter.id} charter={charter} at={at.clauseId} />
          )}
        </section>
      </div>
    </WorkWindow>
  )
}

function Charter({
  charter: { id, title, edition, clauses },
  at,
  chosen,
  onGo,
}: {
  readonly charter: CitedCharter
  readonly at: ReadAt
  readonly chosen: boolean
  readonly onGo: (at: ReadAt) => void
}) {
  return (
    <section {...stylex.props(styles.part)}>
      <button
        type="button"
        aria-expanded={chosen}
        onClick={() => onGo({ charterId: id })}
        {...stylex.props(styles.press, styles.charter)}
      >
        <ScrollTextIcon aria-hidden {...stylex.props(styles.glyph)} />
        <span {...stylex.props(styles.charterSays)}>
          <span {...stylex.props(styles.charterName, chosen && styles.chosenName)}>{title}</span>
          <span {...stylex.props(styles.under)}>
            {m.basis_quotes({ edition: labelled(edition), count: clauses.length })}
          </span>
        </span>
      </button>
      {chosen && (
        <ul {...stylex.props(styles.clauses)}>
          {clauses.map((clause) => {
            const here = clause.id === at.clauseId
            return (
              <li key={clause.id}>
                <button
                  type="button"
                  aria-current={here || undefined}
                  onClick={() => onGo({ charterId: id, clauseId: clause.id })}
                  {...stylex.props(styles.press, styles.clause, here && styles.chosen)}
                >
                  <span {...stylex.props(styles.number)}>{clauseName(clause)}</span>
                  <span {...stylex.props(styles.topic)}>{clause.topic || clause.body}</span>
                </button>
              </li>
            )
          })}
        </ul>
      )}
    </section>
  )
}

/** all of a charter that is gone by, with what was asked for at the head */
function Words({
  charter: { clauses },
  at,
}: {
  readonly charter: CitedCharter
  readonly at: string | undefined
}) {
  const room = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const box = room.current
    const one = at === undefined ? null : box?.querySelector<HTMLElement>(`[data-clause="${at}"]`)
    if (box === null || box === undefined) return
    box.scrollTop = one == null ? 0 : one.offsetTop - box.offsetTop - 8
  }, [at])
  return (
    <div ref={room} tabIndex={0} {...stylex.props(styles.words)}>
      {clauses.map((clause) => (
        <article key={clause.id} data-clause={clause.id} {...stylex.props(styles.article)}>
          <h4 {...stylex.props(styles.name)}>
            <span {...stylex.props(styles.no)}>{clauseName(clause)}</span>
            {clause.topic}
          </h4>
          <div {...stylex.props(styles.body)}>
            <ClauseText body={clause.body} />
          </div>
        </article>
      ))}
    </div>
  )
}
