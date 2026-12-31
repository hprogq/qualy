import { useState } from 'react'
import * as stylex from '@stylexjs/stylex'
import {
  CheckIcon,
  ChevronRightIcon,
  MoreHorizontalIcon,
  ReplaceIcon,
  ScrollTextIcon,
  Trash2Icon,
} from 'lucide-react'
import { FolioRise } from '@qualy/ui/folio'
import { marks } from '@qualy/ui/theme/marks.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { clauseName } from '../../charter/clause-names.ts'
import { labelled } from '../../kit/edition-name.ts'
import type { BoundDictionary } from '../use-dictionaries.ts'
import { type CitedActs, RefusedLine, SCOPES } from './Cited.tsx'
import { briefOf, firstOf } from './first-clauses.ts'
import * as m from '#messages'

// What a question goes by in the hand: a line to each thing, one edge at the
// left and one at the right, and what may be done with a regulation in a
// sheet from below.

const RING = { default: 'none', ':focus-visible': `inset 0 0 0 2px ${tokens.focusRing}` }

const styles = stylex.create({
  cite: { marginBlockStart: { default: 14, ':first-child': 0 } },
  line: {
    display: 'flex',
    boxSizing: 'border-box',
    width: '100%',
    alignItems: 'center',
    gap: 12,
    paddingInline: 0,
    borderWidth: 0,
    borderBlockEndWidth: 1,
    borderBlockEndStyle: 'solid',
    borderBlockEndColor: tokens.divider,
    fontFamily: 'inherit',
    fontSize: 16,
    lineHeight: '24px',
    textAlign: 'start',
    color: 'inherit',
    backgroundColor: 'transparent',
    outline: 'none',
    boxShadow: RING,
  },
  of: { minHeight: 62, paddingBlock: 9 },
  words: { minWidth: 0, flexGrow: 1 },
  name: { display: 'block', fontWeight: 600, overflowWrap: 'anywhere' },
  under: { display: 'block', fontSize: 14, lineHeight: '20px', color: tokens.mutedForeground },
  sign: { width: 20, height: 20, flexShrink: 0, color: tokens.surfaceMutedForeground },
  goes: { width: 17, height: 17, flexShrink: 0, color: tokens.mutedForeground },
  news: {
    display: 'flex',
    boxSizing: 'border-box',
    width: '100%',
    minHeight: 46,
    alignItems: 'center',
    gap: 3,
    marginBlock: 10,
    paddingBlock: 6,
    paddingInline: '14px 10px',
    borderWidth: 0,
    borderRadius: 12,
    fontFamily: 'inherit',
    fontSize: 15,
    fontWeight: 600,
    textAlign: 'start',
    color: tokens.warningForeground,
    backgroundColor: `color-mix(in oklab, ${marks.due} 16%, transparent)`,
    outline: 'none',
    boxShadow: RING,
  },
  newsWhat: { marginInlineStart: 9, fontWeight: 400 },
  newsSign: { width: 16, height: 16 },
  clause: { paddingBlock: '12px 13px' },
  clauseName: { display: 'block', fontSize: 15.5, fontWeight: 500, overflowWrap: 'anywhere' },
  number: { marginInlineEnd: 9, color: tokens.mutedForeground },
  body: {
    display: '-webkit-box',
    overflow: 'hidden',
    marginBlockStart: 1,
    fontSize: 14,
    lineHeight: '22px',
    color: tokens.mutedForeground,
    WebkitBoxOrient: 'vertical',
    WebkitLineClamp: 2,
  },
  rest: { minHeight: 48, fontSize: 15, fontWeight: 600, borderBlockEndWidth: 0 },
  scopeTitle: {
    margin: 0,
    fontSize: 14,
    lineHeight: '20px',
    fontWeight: 400,
    color: tokens.mutedForeground,
  },
  choice: { minHeight: 55, paddingBlock: 9 },
  chosen: { fontWeight: 600 },
  tick: { width: 18, height: 18, flexShrink: 0, strokeWidth: 2.6 },
  noTick: { width: 18, flexShrink: 0 },
  act: { minHeight: 54, gap: 13 },
  danger: { color: tokens.danger },
  dangerSign: { color: 'inherit' },
})

/** something of it is not as it is in the library any more: a line of its own that can be pressed */
function News({
  name,
  what,
  act,
  onOpen,
}: {
  name: string
  what?: string
  act: string
  onOpen: () => void
}) {
  return (
    <button
      type="button"
      aria-haspopup="dialog"
      data-testid="basis-news"
      onClick={onOpen}
      {...stylex.props(styles.news)}
    >
      <span {...stylex.props(styles.words)}>
        {name}
        {what !== undefined && <span {...stylex.props(styles.newsWhat)}>{what}</span>}
      </span>
      {act}
      <ChevronRightIcon aria-hidden {...stylex.props(styles.newsSign)} />
    </button>
  )
}

export function CitedHand({
  charter,
  readOnly,
  refused,
  onRead,
  onNews,
  onScope,
  onLeave,
  onMove,
}: CitedActs) {
  const [every, setEvery] = useState(false)
  const [open, setOpen] = useState(false)
  const { title, edition, clauses, withdrawn, later, changed } = charter
  const whole = clauses.some((clause) => clause.open)
  const shown = firstOf(clauses, every, refused)
  const then = (act: () => void) => () => {
    setOpen(false)
    act()
  }
  return (
    <section aria-label={title} data-testid="cited-charter" {...stylex.props(styles.cite)}>
      <button
        type="button"
        aria-haspopup="dialog"
        onClick={() => (readOnly ? onRead() : setOpen(true))}
        {...stylex.props(styles.line, styles.of)}
      >
        <span {...stylex.props(styles.words)}>
          <span {...stylex.props(styles.name)}>{title}</span>
          <span {...stylex.props(styles.under)}>
            {m.cite_under({
              edition: labelled(edition),
              scope: SCOPES.find((one) => one.open === whole)!.name(),
            })}
          </span>
        </span>
        {readOnly ? (
          <ChevronRightIcon aria-hidden {...stylex.props(styles.goes)} />
        ) : (
          <MoreHorizontalIcon aria-hidden {...stylex.props(styles.sign)} />
        )}
      </button>
      {!readOnly &&
        (withdrawn ? (
          <News name={m.cite_withdrawn()} act={m.cite_replace()} onOpen={() => onNews('move')} />
        ) : (
          later !== null &&
          changed > 0 && (
            <News
              name={m.basis_newer()}
              what={labelled(later)}
              act={m.cite_see()}
              onOpen={() => onNews('later')}
            />
          )
        ))}
      {shown.map((clause) => (
        <button
          key={clause.key}
          type="button"
          aria-haspopup="dialog"
          data-testid="cited-clause"
          onClick={() => onRead(clause.id)}
          {...stylex.props(styles.line, styles.clause)}
        >
          <span {...stylex.props(styles.words)}>
            <span {...stylex.props(styles.clauseName)}>
              <span {...stylex.props(styles.number)}>{clauseName(clause)}</span>
              {clause.topic}
            </span>
            <span {...stylex.props(styles.body)}>{briefOf(clause.body)}</span>
            {refused.has(clause.id) && <RefusedLine />}
          </span>
          <ChevronRightIcon aria-hidden {...stylex.props(styles.goes)} />
        </button>
      ))}
      {shown.length < clauses.length && (
        <button
          type="button"
          onClick={() => setEvery(true)}
          {...stylex.props(styles.line, styles.rest)}
        >
          {m.cite_rest({ count: clauses.length - shown.length })}
        </button>
      )}
      <FolioRise short open={open} title={title} onClose={() => setOpen(false)}>
        <h3 {...stylex.props(styles.scopeTitle)}>{m.cite_scope()}</h3>
        <div role="radiogroup" aria-label={m.cite_scope()}>
          {SCOPES.map(({ open: opens, name, says }) => {
            const on = opens === whole
            return (
              <button
                key={String(opens)}
                type="button"
                role="radio"
                aria-checked={on}
                onClick={() => onScope(opens)}
                {...stylex.props(styles.line, styles.choice)}
              >
                <span {...stylex.props(styles.words)}>
                  <span {...stylex.props(on && styles.chosen)}>{name()}</span>
                  <span {...stylex.props(styles.under)}>{says()}</span>
                </span>
                {on ? (
                  <CheckIcon aria-hidden {...stylex.props(styles.tick)} />
                ) : (
                  <span aria-hidden {...stylex.props(styles.noTick)} />
                )}
              </button>
            )
          })}
        </div>
        <button
          type="button"
          onClick={then(() => onRead())}
          {...stylex.props(styles.line, styles.act)}
        >
          <ScrollTextIcon aria-hidden {...stylex.props(styles.sign)} />
          {m.cite_readAll()}
        </button>
        <button type="button" onClick={then(onMove)} {...stylex.props(styles.line, styles.act)}>
          <ReplaceIcon aria-hidden {...stylex.props(styles.sign)} />
          {m.move_title()}
        </button>
        <button
          type="button"
          onClick={then(() => onLeave(clauses.map(({ id }) => id)))}
          {...stylex.props(styles.line, styles.act, styles.danger)}
        >
          <Trash2Icon aria-hidden {...stylex.props(styles.sign, styles.dangerSign)} />
          {m.cite_leave()}
        </button>
      </FolioRise>
    </section>
  )
}

/** a dictionary it is looked up in; letting go of it is done where it is read */
export function ListedHand({
  dictionary: { name, rows, withdrawn, later, ...edition },
  readOnly,
  refused,
  onRead,
  onNews,
}: {
  dictionary: BoundDictionary
  readOnly: boolean
  refused: boolean
  onRead: () => void
  onNews: () => void
}) {
  return (
    <div data-testid="cited-dictionary" {...stylex.props(styles.cite)}>
      <button
        type="button"
        aria-haspopup="dialog"
        onClick={onRead}
        {...stylex.props(styles.line, styles.of)}
      >
        <span {...stylex.props(styles.words)}>
          <span {...stylex.props(styles.name)}>{name}</span>
          <span {...stylex.props(styles.under)}>
            {withdrawn
              ? m.lists_withdrawn({ count: rows })
              : m.lists_edition({ name: labelled(edition), count: rows })}
          </span>
          {refused && <RefusedLine />}
        </span>
        <ChevronRightIcon aria-hidden {...stylex.props(styles.goes)} />
      </button>
      {!readOnly && later !== null && !withdrawn && (
        <News name={m.basis_newer()} what={labelled(later)} act={m.cite_see()} onOpen={onNews} />
      )}
    </div>
  )
}
