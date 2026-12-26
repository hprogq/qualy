import { type ReactNode, useState } from 'react'
import * as stylex from '@stylexjs/stylex'
import { ChevronDownIcon, ChevronRightIcon } from 'lucide-react'
import { layout } from '@qualy/ui/theme/layout.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { type Branch, pruned, questionsIn, type QuestionTree } from './question-tree.ts'
import type { QuestionItem } from './QuestionLines.tsx'

// The contents of a page in the hand, where they are the page: the lists that
// are of everything side by side on top, and under them the questions, a card
// to each group they count in. A question says how far it has come by a ring
// and in words, instead of by a figure under a heading that is out of sight.

const styles = stylex.create({
  tiles: {
    display: 'grid',
    gridTemplateColumns: 'repeat(2, minmax(0, 1fr))',
    gap: 10,
    paddingInline: layout.pageGutter,
    paddingBlockStart: 8,
  },
  tile: {
    boxSizing: 'border-box',
    display: 'flex',
    minHeight: 72,
    flexDirection: 'column',
    justifyContent: 'center',
    gap: 2,
    paddingBlock: 12,
    paddingInline: 16,
    borderWidth: 1,
    borderStyle: 'solid',
    borderColor: tokens.border,
    borderRadius: 14,
    textAlign: 'start',
    backgroundColor: { default: tokens.surface, ':active': tokens.surfaceInset },
    outline: 'none',
    boxShadow: { default: 'none', ':focus-visible': `0 0 0 2px ${tokens.focusRing}` },
    cursor: 'pointer',
  },
  tileName: { fontSize: 16, lineHeight: '24px', fontWeight: 600 },
  tileSays: {
    fontSize: 13,
    lineHeight: '19px',
    color: tokens.mutedForeground,
    fontVariantNumeric: 'tabular-nums',
  },
  group: { paddingInline: layout.pageGutter, paddingBlockStart: 22 },
  heading: {
    display: 'flex',
    minHeight: 24,
    alignItems: 'center',
    gap: 8,
    margin: 0,
    marginBlockEnd: 8,
    paddingInline: 4,
    fontSize: 14,
    fontWeight: 600,
    color: tokens.surfaceMutedForeground,
  },
  card: {
    margin: 0,
    padding: 0,
    overflow: 'hidden',
    borderWidth: 1,
    borderStyle: 'solid',
    borderColor: tokens.border,
    borderRadius: 14,
    listStyle: 'none',
    backgroundColor: tokens.surface,
  },
  // the group inside a group, over its own questions
  part: {
    paddingBlock: '12px 2px',
    paddingInline: 16,
    fontSize: 13,
    lineHeight: '19px',
    color: tokens.mutedForeground,
  },
  partNext: {
    borderBlockStartWidth: 1,
    borderBlockStartStyle: 'solid',
    borderBlockStartColor: tokens.divider,
  },
  line: {
    position: 'relative',
    boxSizing: 'border-box',
    display: 'flex',
    width: '100%',
    minHeight: 64,
    alignItems: 'center',
    gap: 14,
    paddingBlock: 10,
    paddingInlineStart: 16,
    paddingInlineEnd: 12,
    textAlign: 'start',
    backgroundColor: { default: 'transparent', ':active': tokens.surfaceInset },
    outline: 'none',
    boxShadow: { default: 'none', ':focus-visible': `inset 0 0 0 2px ${tokens.focusRing}` },
    cursor: 'pointer',
  },
  // between two questions, from where their names begin
  ruled: {
    '::before': {
      content: '""',
      position: 'absolute',
      insetBlockStart: 0,
      insetInlineStart: 56,
      insetInlineEnd: 0,
      height: 1,
      backgroundColor: tokens.divider,
    },
  },
  words: { display: 'flex', minWidth: 0, flexGrow: 1, flexDirection: 'column', gap: 1 },
  names: { display: 'flex', minWidth: 0, alignItems: 'center', gap: 8 },
  name: {
    minWidth: 0,
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
    fontSize: 16,
    lineHeight: '24px',
    fontWeight: 500,
  },
  says: {
    display: 'flex',
    flexWrap: 'wrap',
    columnGap: 12,
    fontSize: 14,
    lineHeight: '20px',
    color: tokens.mutedForeground,
    fontVariantNumeric: 'tabular-nums',
  },
  glyph: { width: 18, height: 18, flexShrink: 0, color: tokens.mutedForeground },
  away: { minHeight: 48, color: tokens.surfaceMutedForeground, fontSize: 14 },
  awayGlyph: {
    transitionProperty: 'transform',
    transitionDuration: { default: '160ms', '@media (prefers-reduced-motion: reduce)': '0s' },
  },
  turned: { transform: 'rotate(180deg)' },
  end: { height: 24 },
})

export function HandTiles({
  tiles,
}: {
  tiles: readonly {
    readonly id: string
    readonly name: string
    readonly says: ReactNode
    readonly onPick: () => void
  }[]
}) {
  return (
    <div {...stylex.props(styles.tiles)}>
      {tiles.map(({ id, name, says, onPick }) => (
        <button
          key={id}
          type="button"
          data-line={id}
          onClick={onPick}
          {...stylex.props(styles.tile)}
        >
          <span {...stylex.props(styles.tileName)}>{name}</span>
          <span {...stylex.props(styles.tileSays)}>{says}</span>
        </button>
      ))}
    </div>
  )
}

export interface HandQuestionsOf<Item> {
  readonly tree: QuestionTree<Item>
  /** how far it has come, drawn small */
  readonly ringOf: (item: Item) => ReactNode
  /** the same in words */
  readonly saysOf: (item: Item) => ReactNode
  /** a word beside its name */
  readonly markOf?: (item: Item) => ReactNode
  /** the questions nobody comes for, put away at the end of their card under a word */
  readonly away?: { readonly name: string; readonly has: (item: Item) => boolean }
  readonly onOpen: (item: Item) => void
}

export function HandQuestions<Item extends QuestionItem>(of: HandQuestionsOf<Item>) {
  const { tree, away } = of
  const isAway = (item: Item) => away?.has(item) === true
  const loose = tree.loose.filter((item) => !isAway(item))
  return (
    <>
      {tree.loose.length > 0 && (
        <div {...stylex.props(styles.group)}>
          <div {...stylex.props(styles.card)}>
            {loose.map((item, at) => (
              <Line key={item.id} of={of} item={item} ruled={at > 0} />
            ))}
            <Away of={of} items={tree.loose.filter(isAway)} ruled={loose.length > 0} />
          </div>
        </div>
      )}
      {tree.tops.map((top) => {
        const shown = pruned(top, (item) => !isAway(item))
        return (
          <section key={top.id} aria-label={top.name} {...stylex.props(styles.group)}>
            <h2 {...stylex.props(styles.heading)}>{top.name}</h2>
            <div {...stylex.props(styles.card)}>
              <Questions of={of} branch={shown} first />
              <Away
                of={of}
                items={questionsIn(top).filter(isAway)}
                ruled={questionsIn(shown).length > 0}
              />
            </div>
          </section>
        )
      })}
      <div aria-hidden {...stylex.props(styles.end)} />
    </>
  )
}

function Questions<Item extends QuestionItem>({
  of,
  branch,
  first,
}: {
  of: HandQuestionsOf<Item>
  branch: Branch<Item>
  /** nothing stands over it in the card */
  first: boolean
}) {
  return (
    <>
      {branch.items.map((item, at) => (
        <Line key={item.id} of={of} item={item} ruled={at > 0} />
      ))}
      {branch.branches.map((child, at) => (
        <div key={child.id}>
          <div
            {...stylex.props(
              styles.part,
              (!first || at > 0 || branch.items.length > 0) && styles.partNext,
            )}
          >
            {child.name}
          </div>
          <Questions of={of} branch={child} first={child.items.length === 0} />
        </div>
      ))}
    </>
  )
}

function Line<Item extends QuestionItem>({
  of,
  item,
  ruled,
}: {
  of: HandQuestionsOf<Item>
  item: Item
  ruled: boolean
}) {
  return (
    <button
      type="button"
      data-line={item.id}
      onClick={() => of.onOpen(item)}
      {...stylex.props(styles.line, ruled && styles.ruled)}
    >
      {of.ringOf(item)}
      <span {...stylex.props(styles.words)}>
        <span {...stylex.props(styles.names)}>
          <span {...stylex.props(styles.name)}>{item.title}</span>
          {of.markOf?.(item)}
        </span>
        <span {...stylex.props(styles.says)}>{of.saysOf(item)}</span>
      </span>
      <ChevronRightIcon aria-hidden {...stylex.props(styles.glyph)} />
    </button>
  )
}

function Away<Item extends QuestionItem>({
  of,
  items,
  ruled,
}: {
  of: HandQuestionsOf<Item>
  items: readonly Item[]
  ruled: boolean
}) {
  const [open, setOpen] = useState(false)
  if (items.length === 0 || of.away === undefined) return null
  return (
    <>
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
        {...stylex.props(styles.line, styles.away, ruled && styles.partNext)}
      >
        <span {...stylex.props(styles.words)}>
          {of.away.name} {items.length}
        </span>
        <ChevronDownIcon
          aria-hidden
          {...stylex.props(styles.glyph, styles.awayGlyph, open && styles.turned)}
        />
      </button>
      {open && items.map((item) => <Line key={item.id} of={of} item={item} ruled />)}
    </>
  )
}
