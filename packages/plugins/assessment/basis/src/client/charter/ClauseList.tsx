import { memo, type ReactNode } from 'react'
import * as stylex from '@stylexjs/stylex'
import { PencilIcon } from 'lucide-react'
import { IconKey } from '@qualy/ui/icon-key'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import type { Clause } from '../api.ts'
import { ClauseText, Lit } from '../kit/ClauseText.tsx'
import { Sparkle } from '../kit/Sparkle.tsx'
import { type Chapter, saysSo, sectionName } from './clause-names.ts'
import { pagesOfClause } from './paper-places.ts'
import * as m from '#messages'

const styles = stylex.create({
  chapter: {
    position: 'sticky',
    insetBlockStart: 0,
    zIndex: 1,
    margin: 0,
    paddingBlock: '14px 6px',
    paddingInline: { default: 24, [breakpoints.phone]: 16 },
    fontSize: 13,
    lineHeight: '20px',
    fontWeight: 600,
    color: tokens.surfaceMutedForeground,
    backgroundColor: { default: tokens.surface, [breakpoints.phone]: tokens.background },
  },
  heading: {
    display: 'flex',
    alignItems: 'center',
    gap: 6,
    '--edit': { default: 0, ':hover': 1, ':focus-within': 1 },
  },
  inner: (depth: number) => ({
    margin: 0,
    paddingBlock: '10px 4px',
    paddingInlineStart: 24 + depth * 14,
    paddingInlineEnd: 24,
    fontSize: 13,
    lineHeight: '20px',
    fontWeight: 600,
    color: tokens.surfaceMutedForeground,
  }),
  // no taller than the line it stands in
  edit: { width: 26, height: 26, marginBlock: -3, opacity: 'var(--edit)' },
  clause: {
    display: 'grid',
    width: { default: 'calc(100% - 20px)', [breakpoints.phone]: '100%' },
    boxSizing: 'border-box',
    gridTemplateColumns: {
      default: 'minmax(72px, max-content) minmax(0, 1fr)',
      [breakpoints.phone]: 'minmax(0, 1fr)',
    },
    columnGap: 6,
    marginInline: { default: 10, [breakpoints.phone]: 0 },
    paddingBlock: 9,
    paddingInline: { default: 14, [breakpoints.phone]: 16 },
    borderWidth: 0,
    borderRadius: 10,
    fontSize: { default: 14, [breakpoints.phone]: 15 },
    lineHeight: '23px',
    textAlign: 'start',
    backgroundColor: { default: 'transparent', ':hover': tokens.hoverSurface },
    cursor: 'pointer',
    // hundreds of them stand under one another, and a few are in sight
    contentVisibility: 'auto',
    containIntrinsicSize: 'auto 84px',
  },
  on: {
    backgroundColor: { default: tokens.surfaceInset, ':hover': tokens.surfaceInset },
    boxShadow: `inset 0 0 0 1px ${tokens.border}`,
  },
  name: {
    padding: 0,
    borderWidth: 0,
    borderRadius: 4,
    font: 'inherit',
    textAlign: 'start',
    color: 'inherit',
    backgroundColor: 'transparent',
    outline: 'none',
    boxShadow: { default: 'none', ':focus-visible': `0 0 0 2px ${tokens.focusRing}` },
    cursor: 'pointer',
  },
  // a column of its own on a desk, and in the hand a line with what it is about
  number: {
    maxWidth: { default: 132, [breakpoints.phone]: 'none' },
    fontWeight: 600,
    overflowWrap: 'anywhere',
  },
  topic: {
    display: { default: 'flex', [breakpoints.phone]: 'none' },
    alignItems: 'center',
    gap: 5,
    fontSize: 13,
    lineHeight: '20px',
    color: tokens.mutedForeground,
  },
  topicHand: {
    display: { default: 'none', [breakpoints.phone]: 'inline' },
    marginInlineStart: 10,
    fontWeight: 400,
    color: tokens.mutedForeground,
  },
  words: { minWidth: 0 },
  foot: {
    display: 'flex',
    flexWrap: 'wrap',
    alignItems: 'center',
    columnGap: 14,
    rowGap: 4,
    marginBlockStart: 7,
    fontSize: 13,
    lineHeight: '20px',
    color: tokens.mutedForeground,
  },
  end: { height: 28 },
})

export interface ClauseSeat {
  readonly clause: Clause
  readonly name: string
}

const OneClause = memo(function OneClause({
  clause,
  name,
  chosen,
  find,
  paged,
  acts,
  onPick,
}: {
  readonly clause: Clause
  readonly name: string
  readonly chosen: boolean
  readonly find: string
  readonly paged: boolean
  readonly acts: ReactNode
  readonly onPick: (clause: Clause) => void
}) {
  const { topic, topicDrafted, body, uses, id } = clause
  const [page] = pagesOfClause(clause)
  return (
    <div
      data-testid="clause"
      data-clause={id}
      data-chosen={chosen || undefined}
      onClick={(event) => {
        // what stands in it has presses of its own
        if ((event.target as HTMLElement).closest('button, a') === null) onPick(clause)
      }}
      {...stylex.props(styles.clause, chosen && styles.on)}
    >
      <span {...stylex.props(styles.number)}>
        <button
          type="button"
          aria-pressed={chosen}
          onClick={() => onPick(clause)}
          {...stylex.props(styles.name)}
        >
          {name}
        </button>
        {topic !== '' && <span {...stylex.props(styles.topicHand)}>{topic}</span>}
      </span>
      <span {...stylex.props(styles.words)}>
        {topic !== '' && (
          <span {...stylex.props(styles.topic)}>
            {topicDrafted && <Sparkle size={12} />}
            <Lit text={topic} find={find} />
          </span>
        )}
        <ClauseText body={body} find={find} />
        {chosen && (
          <span {...stylex.props(styles.foot)}>
            {paged && page !== undefined && <span>{m.page_name({ page })}</span>}
            <span>{uses === 0 ? m.clause_noUses() : m.clause_uses({ count: uses })}</span>
            {acts}
          </span>
        )}
      </span>
    </div>
  )
})

/** the clauses of a file under the sections they stand in, one of them open */
export function ClauseList({
  chapters,
  names,
  chosen,
  find,
  paged,
  acts,
  instead,
  onPick,
  onEdit,
}: {
  readonly chapters: readonly Chapter[]
  readonly names: ReadonlyMap<string, string>
  readonly chosen: string | null
  readonly find: string
  /** whether the file has pages a clause can be found on */
  readonly paged: boolean
  /** what may be done with the one that is open */
  readonly acts?: (clause: Clause) => ReactNode
  /** what stands in the place of one of them */
  readonly instead?: (clause: Clause) => ReactNode
  readonly onPick: (clause: Clause) => void
  /** changes a heading; missing where nothing may be changed */
  readonly onEdit?: ((section: Clause) => void) | undefined
}) {
  const heading = (section: Clause) => (
    <>
      <Lit text={sectionName(section)} find={find} />
      {onEdit !== undefined && (
        <IconKey
          label={m.clause_editHeading()}
          onClick={() => onEdit(section)}
          xstyle={styles.edit}
        >
          <PencilIcon size={13} aria-hidden />
        </IconKey>
      )}
    </>
  )
  return (
    <>
      {chapters.map(({ section, clauses }, at) => {
        const shown = clauses.filter(
          (clause) =>
            saysSo(clause, find) || (section !== null && find !== '' && saysSo(section, find)),
        )
        if (shown.length === 0 && (find !== '' || section === null)) return null
        return (
          <section key={section?.id ?? `loose-${String(at)}`} data-chapter={section?.id}>
            {section?.kind === 'section' &&
              (instead?.(section) ?? (
                <h3 {...stylex.props(styles.chapter, styles.heading)}>{heading(section)}</h3>
              ))}
            {shown.map((clause) => {
              const other = instead?.(clause)
              if (other) return <div key={clause.id}>{other}</div>
              if (clause.kind === 'section') {
                return (
                  <h4
                    key={clause.id}
                    {...stylex.props(
                      styles.inner(Math.max(0, clause.depth - (section?.depth ?? 0) - 1)),
                      styles.heading,
                    )}
                  >
                    {heading(clause)}
                  </h4>
                )
              }
              return (
                <OneClause
                  key={clause.id}
                  clause={clause}
                  name={names.get(clause.id) ?? clause.label}
                  chosen={chosen === clause.id}
                  find={find}
                  paged={paged}
                  acts={chosen === clause.id ? acts?.(clause) : undefined}
                  onPick={onPick}
                />
              )
            })}
          </section>
        )
      })}
      <div {...stylex.props(styles.end)} />
    </>
  )
}
