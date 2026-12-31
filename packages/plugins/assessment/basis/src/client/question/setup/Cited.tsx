import { useState } from 'react'
import * as stylex from '@stylexjs/stylex'
import { ChevronDownIcon, ChevronRightIcon, XIcon } from 'lucide-react'
import { IconKey } from '@qualy/ui/icon-key'
import { MoreMenu } from '@qualy/ui/more-menu'
import { Popover, PopoverContent, PopoverTrigger } from '@qualy/ui/popover'
import { marks } from '@qualy/ui/theme/marks.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import * as commonMessages from '@qualy/web-i18n/messages'
import { clauseName } from '../../charter/clause-names.ts'
import { labelled } from '../../kit/edition-name.ts'
import type { CitedCharter } from '../cited.ts'
import type { BoundClause } from '../use-bound.ts'
import { basisPage } from './page.stylex.ts'
import { briefOf, firstOf } from './first-clauses.ts'
import * as m from '#messages'

// A charter a question goes by, and the clauses of it: their numbers in a
// column of their own, what each is about, and the first lines of what it
// says. All of it is read in a window of its own.

const RING = { default: 'none', ':focus-visible': `0 0 0 2px ${tokens.focusRing}` }

const styles = stylex.create({
  cite: { marginBlockStart: { default: 26, ':first-child': 0 } },
  head: {
    display: 'flex',
    minHeight: 28,
    flexWrap: { default: 'nowrap', [basisPage.close]: 'wrap' },
    alignItems: 'center',
    columnGap: 10,
  },
  name: {
    minWidth: 0,
    flexGrow: { default: 0, [basisPage.close]: 1 },
    flexShrink: 1,
    flexBasis: {
      default: 'auto',
      [basisPage.close]: 'calc(100% - 44px)',
    },
    // the mark the name of a regulation begins with hangs outside the column
    marginInlineStart: -7,
    padding: 0,
    borderWidth: 0,
    borderRadius: 4,
    overflow: 'hidden',
    fontFamily: 'inherit',
    fontSize: 15,
    lineHeight: '26px',
    fontWeight: 600,
    textAlign: 'start',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
    color: 'inherit',
    backgroundColor: 'transparent',
    textDecorationLine: { default: 'none', ':hover': 'underline' },
    textDecorationColor: `color-mix(in oklab, ${tokens.foreground} 30%, transparent)`,
    textUnderlineOffset: 4,
    outline: 'none',
    boxShadow: RING,
    cursor: 'pointer',
  },
  edition: {
    flexShrink: 0,
    order: { default: 0, [basisPage.close]: 2 },
    fontSize: 13,
    color: tokens.mutedForeground,
  },
  news: {
    display: 'inline-flex',
    height: 26,
    flexShrink: 0,
    order: { default: 0, [basisPage.close]: 2 },
    alignItems: 'center',
    gap: 3,
    paddingBlock: 0,
    paddingInline: '10px 6px',
    borderWidth: 0,
    borderRadius: 8,
    fontFamily: 'inherit',
    fontSize: 13,
    lineHeight: 1,
    fontWeight: 500,
    whiteSpace: 'nowrap',
    color: tokens.warningForeground,
    backgroundColor: {
      default: `color-mix(in oklab, ${marks.due} 16%, transparent)`,
      ':hover': `color-mix(in oklab, ${marks.due} 26%, transparent)`,
    },
    outline: 'none',
    boxShadow: RING,
    transitionProperty: 'background-color',
    transitionDuration: '150ms',
    cursor: 'pointer',
  },
  newsSign: { width: 13, height: 13, strokeWidth: 2.4 },
  scope: {
    display: 'flex',
    height: 28,
    flexShrink: 0,
    order: { default: 0, [basisPage.close]: 3 },
    marginInlineStart: 'auto',
    marginInlineEnd: { default: 0, [basisPage.close]: -3 },
    alignItems: 'center',
    gap: 5,
    paddingBlock: 0,
    paddingInline: '9px 6px',
    borderWidth: 0,
    borderRadius: 8,
    fontFamily: 'inherit',
    fontSize: 13,
    whiteSpace: 'nowrap',
    color: {
      default: tokens.mutedForeground,
      ':hover': tokens.foreground,
      ':is([aria-expanded="true"])': tokens.foreground,
    },
    backgroundColor: {
      default: 'transparent',
      ':hover': tokens.hoverSurface,
      ':is([aria-expanded="true"])': tokens.hoverSurface,
    },
    outline: 'none',
    boxShadow: RING,
    cursor: 'pointer',
  },
  said: { cursor: 'default', backgroundColor: 'transparent', color: tokens.mutedForeground },
  scopeSign: { width: 14, height: 14 },
  more: { order: { default: 0, [basisPage.close]: 1 }, flexShrink: 0 },
  scopes: { display: 'block', padding: 6 },
  choice: {
    display: 'flex',
    boxSizing: 'border-box',
    width: '100%',
    gap: 12,
    padding: '11px 12px 12px',
    borderWidth: 0,
    borderRadius: 11,
    fontFamily: 'inherit',
    textAlign: 'start',
    color: 'inherit',
    backgroundColor: { default: 'transparent', ':hover': tokens.hoverSurface },
    outline: 'none',
    boxShadow: { default: 'none', ':focus-visible': `inset 0 0 0 2px ${tokens.focusRing}` },
    cursor: 'pointer',
  },
  dot: {
    width: 18,
    height: 18,
    boxSizing: 'border-box',
    flexShrink: 0,
    marginBlockStart: 2,
    borderRadius: '50%',
    boxShadow: `inset 0 0 0 1.5px color-mix(in oklab, ${tokens.foreground} 22%, transparent)`,
  },
  dotOn: { boxShadow: `inset 0 0 0 5.5px ${tokens.foreground}` },
  choiceName: { display: 'block', fontSize: 14, lineHeight: '22px', fontWeight: 600 },
  choiceSays: {
    display: 'block',
    fontSize: 13,
    lineHeight: '20px',
    color: tokens.mutedForeground,
  },
  // their numbers in one column, as wide as the longest of them wants to be
  clauses: {
    position: 'relative',
    display: 'grid',
    gridTemplateColumns: 'fit-content(132px) minmax(0, 1fr)',
    margin: 0,
    marginBlockStart: 8,
    padding: 0,
    listStyle: 'none',
  },
  clause: {
    position: 'relative',
    display: 'grid',
    gridColumn: '1 / -1',
    gridTemplateColumns: 'subgrid',
  },
  press: {
    position: 'relative',
    display: 'grid',
    boxSizing: 'border-box',
    width: '100%',
    gridColumn: '1 / -1',
    gridTemplateColumns: 'subgrid',
    padding: '9px 40px 10px 0',
    borderWidth: 0,
    fontFamily: 'inherit',
    fontSize: 14,
    textAlign: 'start',
    color: 'inherit',
    backgroundColor: 'transparent',
    outline: 'none',
    cursor: 'pointer',
    '::before': {
      content: '""',
      position: 'absolute',
      insetBlock: 0,
      insetInline: '-14px -4px',
      borderRadius: 12,
      backgroundColor: { default: 'transparent', ':hover': tokens.surfaceInset },
      boxShadow: { default: 'none', ':focus-visible': `inset 0 0 0 2px ${tokens.focusRing}` },
      transitionProperty: 'background-color',
      transitionDuration: '150ms',
    },
  },
  number: {
    position: 'relative',
    boxSizing: 'border-box',
    minWidth: { default: 76, [basisPage.close]: 66 },
    paddingInlineEnd: 12,
    lineHeight: '24px',
    fontWeight: 500,
    color: tokens.mutedForeground,
    overflowWrap: 'anywhere',
  },
  words: { position: 'relative', minWidth: 0 },
  topic: {
    display: 'block',
    fontSize: 14.5,
    lineHeight: '24px',
    fontWeight: 600,
    overflowWrap: 'anywhere',
  },
  body: {
    display: '-webkit-box',
    overflow: 'hidden',
    marginBlockStart: 2,
    lineHeight: '25px',
    color: tokens.surfaceMutedForeground,
    overflowWrap: 'anywhere',
    WebkitBoxOrient: 'vertical',
    WebkitLineClamp: 3,
  },
  leave: {
    position: 'absolute',
    insetInlineEnd: 4,
    insetBlockStart: 7,
    opacity: {
      default: 0,
      [stylex.when.ancestor(':hover')]: 1,
      ':focus-within': 1,
      '@media (hover: none)': 1,
    },
  },
  // what is to be let go of has its way out in sight
  leaveNow: { opacity: 1 },
  refused: {
    display: 'block',
    marginBlockStart: 4,
    fontSize: 13.5,
    lineHeight: '22px',
    color: tokens.danger,
  },
  rest: {
    height: 32,
    gridColumn: 2,
    justifySelf: 'start',
    padding: 0,
    borderWidth: 0,
    borderRadius: 4,
    fontFamily: 'inherit',
    fontSize: 13.5,
    fontWeight: 500,
    color: { default: tokens.surfaceMutedForeground, ':hover': tokens.foreground },
    backgroundColor: 'transparent',
    textDecorationLine: { default: 'none', ':hover': 'underline' },
    textUnderlineOffset: 4,
    outline: 'none',
    boxShadow: RING,
    cursor: 'pointer',
  },
})

/** something of it is not as it is in the library any more; everything about that is in a window */
export function NewsKey({ children, onOpen }: { children: string; onOpen: () => void }) {
  return (
    <button
      type="button"
      aria-haspopup="dialog"
      data-testid="basis-news"
      onClick={onOpen}
      {...stylex.props(styles.news)}
    >
      {children}
      <ChevronRightIcon aria-hidden {...stylex.props(styles.newsSign)} />
    </button>
  )
}

/** how much of a charter whoever the question is shown to may read: each choice says what it opens */
export const SCOPES = [
  { open: false, name: m.cite_scopeClauses, says: m.cite_scopeClausesSays },
  { open: true, name: m.cite_scopeWhole, says: m.cite_scopeWholeSays },
] as const

/** which of them it is, and the others to choose from */
function Scope({
  open: whole,
  readOnly,
  onPick,
}: {
  open: boolean
  readOnly: boolean
  onPick: (open: boolean) => void
}) {
  const [opened, setOpened] = useState(false)
  const now = SCOPES.find(({ open }) => open === whole)!
  if (readOnly) return <span {...stylex.props(styles.scope, styles.said)}>{now.name()}</span>
  return (
    <Popover open={opened} onOpenChange={setOpened}>
      <PopoverTrigger asChild>
        <button type="button" data-testid="cite-scope" {...stylex.props(styles.scope)}>
          {now.name()}
          <ChevronDownIcon aria-hidden {...stylex.props(styles.scopeSign)} />
        </button>
      </PopoverTrigger>
      <PopoverContent
        align="end"
        width={336}
        sideOffset={4}
        aria-label={m.cite_scope()}
        xstyle={styles.scopes}
      >
        <div role="radiogroup" aria-label={m.cite_scope()}>
          {SCOPES.map(({ open, name, says }) => (
            <button
              key={String(open)}
              type="button"
              role="radio"
              aria-checked={open === whole}
              onClick={() => {
                onPick(open)
                setOpened(false)
              }}
              {...stylex.props(styles.choice)}
            >
              <span aria-hidden {...stylex.props(styles.dot, open === whole && styles.dotOn)} />
              <span>
                <span {...stylex.props(styles.choiceName)}>{name()}</span>
                <span {...stylex.props(styles.choiceSays)}>{says()}</span>
              </span>
            </button>
          ))}
        </div>
      </PopoverContent>
    </Popover>
  )
}

/** the library has it no longer as it was chosen, and the question was not saved for it */
export function RefusedLine() {
  return (
    <span data-testid="cite-refused" {...stylex.props(styles.refused)}>
      {m.cite_refused()}
    </span>
  )
}

function Clause({
  clause,
  readOnly,
  refused,
  onRead,
  onLeave,
}: {
  clause: BoundClause
  readOnly: boolean
  refused: boolean
  onRead: () => void
  onLeave: () => void
}) {
  const name = clauseName(clause)
  return (
    <li data-testid="cited-clause" {...stylex.props(stylex.defaultMarker(), styles.clause)}>
      <button
        type="button"
        aria-haspopup="dialog"
        aria-label={m.cite_read({ name })}
        onClick={onRead}
        {...stylex.props(styles.press)}
      >
        <span {...stylex.props(styles.number)}>{name}</span>
        <span {...stylex.props(styles.words)}>
          {clause.topic !== '' && <span {...stylex.props(styles.topic)}>{clause.topic}</span>}
          <span {...stylex.props(styles.body)}>{briefOf(clause.body)}</span>
          {refused && <RefusedLine />}
        </span>
      </button>
      {!readOnly && (
        <span {...stylex.props(styles.leave, refused && styles.leaveNow)}>
          <IconKey label={m.basis_leave({ name })} hint={m.basis_leaveHint()} onClick={onLeave}>
            <XIcon aria-hidden size={15} />
          </IconKey>
        </span>
      )}
    </li>
  )
}

/** a charter a question goes by, and what may be done with it there */
export interface CitedActs {
  readonly charter: CitedCharter
  readonly readOnly: boolean
  /** those the last save could not take, by their ids */
  readonly refused: ReadonlySet<string>
  /** opens it to be read, at one of its clauses or from the first */
  readonly onRead: (clauseId?: string) => void
  /** what is in force instead, or that it is not in force any more */
  readonly onNews: (what: 'later' | 'move') => void
  readonly onScope: (open: boolean) => void
  /** lets go of these clauses, or of all there are */
  readonly onLeave: (ids: readonly string[]) => void
  readonly onMove: () => void
}

export function Cited({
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
  const { title, edition, clauses, withdrawn, later, changed } = charter
  const shown = firstOf(clauses, every, refused)
  return (
    <section aria-label={title} data-testid="cited-charter" {...stylex.props(styles.cite)}>
      <header {...stylex.props(styles.head)}>
        <button
          type="button"
          aria-haspopup="dialog"
          title={title}
          onClick={() => onRead()}
          {...stylex.props(styles.name)}
        >
          {m.titled({ title })}
        </button>
        <span {...stylex.props(styles.edition)}>{labelled(edition)}</span>
        {!readOnly &&
          (withdrawn ? (
            <NewsKey onOpen={() => onNews('move')}>{m.charter_withdrawn()}</NewsKey>
          ) : (
            later !== null &&
            changed > 0 && <NewsKey onOpen={() => onNews('later')}>{m.basis_newer()}</NewsKey>
          ))}
        <Scope open={clauses.some(({ open }) => open)} readOnly={readOnly} onPick={onScope} />
        {!readOnly && (
          <span {...stylex.props(styles.more)}>
            <MoreMenu
              label={commonMessages.action_more()}
              testId="cite-more"
              groups={[
                [{ name: m.move_title(), onAct: onMove }],
                [
                  {
                    name: m.cite_leave(),
                    danger: true,
                    onAct: () => onLeave(clauses.map(({ id }) => id)),
                  },
                ],
              ]}
            />
          </span>
        )}
      </header>
      <ul {...stylex.props(styles.clauses)}>
        {shown.map((clause) => (
          <Clause
            key={clause.key}
            clause={clause}
            readOnly={readOnly}
            refused={refused.has(clause.id)}
            onRead={() => onRead(clause.id)}
            onLeave={() => onLeave([clause.id])}
          />
        ))}
        {shown.length < clauses.length && (
          <li {...stylex.props(styles.clause)}>
            <button type="button" onClick={() => setEvery(true)} {...stylex.props(styles.rest)}>
              {m.cite_rest({ count: clauses.length - shown.length })}
            </button>
          </li>
        )}
      </ul>
    </section>
  )
}
