'use client'

import type { ReactNode } from 'react'
import * as stylex from '@stylexjs/stylex'
import { ChevronRightIcon } from 'lucide-react'

import { layout } from '../../theme/layout.stylex.ts'
import { tokens } from '../../theme/tokens.stylex.ts'
import { Words } from '../outline/bone.tsx'
import { waveAt } from '../outline/wave.ts'

// What a page in the hand is made of where it leads on to others.
//
// What is of all of it stands side by side on top; under that a card to each part,
// below the name of what its rows have in common, and every row a way on. So what
// belongs to what is said by the card it stands in, never by how far it is set in.

const styles = stylex.create({
  page: {
    display: 'flex',
    flexDirection: 'column',
    gap: 12,
    paddingBlock: '14px 28px',
    paddingInline: layout.pageGutter,
  },
  title: {
    margin: 0,
    paddingBlock: '2px 2px',
    fontSize: 24,
    lineHeight: '32px',
    fontWeight: 600,
    letterSpacing: '-0.02em',
  },
  // ---- side by side ----
  tiles: { display: 'grid', gap: 10 },
  two: { gridTemplateColumns: 'repeat(2, minmax(0, 1fr))' },
  three: { gridTemplateColumns: 'repeat(3, minmax(0, 1fr))' },
  tile: {
    boxSizing: 'border-box',
    display: 'flex',
    minHeight: 72,
    // names begin at one height, whatever goes on to a second line beside them
    flexDirection: 'column',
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
  tileThird: { paddingInline: 13 },
  tileName: { fontSize: 16, lineHeight: '24px', fontWeight: 600 },
  tileThirdName: { fontSize: 15 },
  tileSays: {
    minHeight: 19,
    fontSize: 13,
    lineHeight: '19px',
    color: tokens.mutedForeground,
    fontVariantNumeric: 'tabular-nums',
  },
  // ---- one part ----
  part: { display: 'flex', flexDirection: 'column', gap: 8 },
  // a word over it belongs to it, and not to the card before
  partNamed: { paddingBlockStart: 6 },
  // a word for what they are
  heading: {
    margin: 0,
    paddingInline: 4,
    fontSize: 13,
    lineHeight: '20px',
    fontWeight: 500,
    color: tokens.mutedForeground,
  },
  // or the thing itself they belong to, which can be opened as they can
  owner: {
    display: 'flex',
    boxSizing: 'border-box',
    width: '100%',
    minHeight: 44,
    marginBlockEnd: -8,
    alignItems: 'center',
    gap: 8,
    paddingInlineStart: 4,
    paddingInlineEnd: 12,
    borderRadius: 10,
    fontSize: 16,
    lineHeight: '24px',
    fontWeight: 600,
    textAlign: 'start',
    outline: 'none',
    opacity: { default: 1, ':active': 0.6 },
    boxShadow: { default: 'none', ':focus-visible': `0 0 0 2px ${tokens.focusRing}` },
    cursor: 'pointer',
  },
  card: {
    overflow: 'hidden',
    borderWidth: 1,
    borderStyle: 'solid',
    borderColor: tokens.border,
    borderRadius: 14,
    backgroundColor: tokens.surface,
  },
  rest: {
    margin: 0,
    paddingBlock: 11,
    paddingInline: 16,
    borderBlockStartWidth: 1,
    borderBlockStartStyle: 'solid',
    borderBlockStartColor: tokens.divider,
    fontSize: 13,
    lineHeight: '19px',
    color: tokens.mutedForeground,
  },
  // ---- a way on ----
  row: {
    display: 'flex',
    boxSizing: 'border-box',
    width: '100%',
    minHeight: 54,
    alignItems: 'center',
    gap: 12,
    paddingBlock: 8,
    paddingInlineStart: 16,
    paddingInlineEnd: 13,
    borderWidth: 0,
    borderBlockEndWidth: { default: 1, ':last-child': 0 },
    borderBlockEndStyle: 'solid',
    borderBlockEndColor: tokens.divider,
    fontFamily: 'inherit',
    fontSize: 15,
    lineHeight: '22px',
    textAlign: 'start',
    textDecoration: 'none',
    color: 'inherit',
    backgroundColor: { default: 'transparent', ':active': tokens.hoverSurface },
    outline: 'none',
    boxShadow: { default: 'none', ':focus-visible': `inset 0 0 0 2px ${tokens.focusRing}` },
    cursor: 'pointer',
  },
  tall: { minHeight: 60 },
  words: { display: 'flex', minWidth: 0, flexGrow: 1, flexDirection: 'column' },
  name: { minWidth: 0, overflowWrap: 'anywhere' },
  strong: { fontSize: 16, lineHeight: '24px', fontWeight: 500 },
  quiet: { color: tokens.mutedForeground },
  says: {
    fontSize: 13,
    lineHeight: '19px',
    color: tokens.mutedForeground,
    fontVariantNumeric: 'tabular-nums',
    textWrap: 'var(--q-tidy-wrap)',
  },
  figure: {
    marginInlineStart: 'auto',
    flexShrink: 0,
    fontSize: 14,
    lineHeight: '20px',
    fontWeight: 400,
    fontVariantNumeric: 'tabular-nums',
    color: tokens.mutedForeground,
  },
  due: {
    display: 'inline-flex',
    alignItems: 'center',
    gap: 7,
    color: tokens.warningForeground,
    '::before': {
      content: '""',
      width: 6,
      height: 6,
      flexShrink: 0,
      borderRadius: 3,
      backgroundColor: 'currentColor',
    },
  },
  still: { cursor: 'default', backgroundColor: 'transparent' },
  stillName: { height: 24, display: 'flex', alignItems: 'center', gap: 8, paddingInline: 4 },
  fades: { maskImage: 'linear-gradient(to bottom, #000 40%, transparent 98%)' },
  glyph: { width: 18, height: 18, flexShrink: 0 },
  onward: { width: 17, height: 17, flexShrink: 0, color: tokens.mutedForeground },
})

/** the glyph before the name of a row */
export const handGlyph = styles.glyph

/** the page itself, with its name where nothing over it says that */
export function HandPage({
  title,
  children,
  ...marks
}: {
  title?: string
  children: ReactNode
  [mark: `data-${string}`]: string | undefined
}) {
  return (
    <div {...marks} {...stylex.props(styles.page)}>
      {title !== undefined && <h1 {...stylex.props(styles.title)}>{title}</h1>}
      {children}
    </div>
  )
}

export interface HandTile {
  readonly id: string
  readonly name: string
  readonly says: ReactNode
  readonly onPick: () => void
}

/** what is of all of it: two or three to a line */
export function HandTiles({ tiles }: { tiles: readonly HandTile[] }) {
  const three = tiles.length % 3 === 0
  return (
    <div {...stylex.props(styles.tiles, three ? styles.three : styles.two)}>
      {tiles.map(({ id, name, says, onPick }) => (
        <button
          key={id}
          type="button"
          data-line={id}
          onClick={onPick}
          {...stylex.props(styles.tile, three && styles.tileThird)}
        >
          <span {...stylex.props(styles.tileName, three && styles.tileThirdName)}>{name}</span>
          <span {...stylex.props(styles.tileSays)}>{says}</span>
        </button>
      ))}
    </div>
  )
}

/**
 * Rows that have something in common, on a card. What that is stands over them: a
 * word (`name`), or the thing they are parts of, which is opened as they are
 * (`onPick`).
 */
export function HandCard({
  name,
  figure,
  label,
  id,
  rest,
  leads = false,
  onPick,
  children,
}: {
  name?: string | undefined
  figure?: ReactNode
  /** what there is of them that is not listed */
  rest?: string
  /** what they are, where nothing stands over them */
  label?: string
  id?: string
  /** its rows are pages: it is a navigation, for whoever goes by those */
  leads?: boolean
  onPick?: (() => void) | undefined
  children: ReactNode
}) {
  const Part = leads ? 'nav' : 'section'
  return (
    <Part
      aria-label={name ?? label}
      {...stylex.props(styles.part, name !== undefined && styles.partNamed)}
    >
      {name !== undefined &&
        (onPick === undefined ? (
          <h2 {...stylex.props(styles.heading)}>{name}</h2>
        ) : (
          <h2>
            <button type="button" data-line={id} onClick={onPick} {...stylex.props(styles.owner)}>
              {name}
              {figure !== undefined && <span {...stylex.props(styles.figure)}>{figure}</span>}
              <ChevronRightIcon aria-hidden {...stylex.props(styles.onward)} />
            </button>
          </h2>
        ))}
      <div {...stylex.props(styles.card)}>
        {children}
        {rest !== undefined && <p {...stylex.props(styles.rest)}>{rest}</p>}
      </div>
    </Part>
  )
}

export function HandRow({
  id,
  lead,
  name,
  says,
  figure,
  strong = false,
  quiet = false,
  stays = false,
  onPick,
  link,
}: {
  id?: string
  /** before its name: a glyph, a ring */
  lead?: ReactNode
  name: ReactNode
  /** a few words under the name */
  says?: ReactNode
  /** at the end of it: how many, or how it stands (`HandDue`) */
  figure?: ReactNode
  /** its name is what the row is about, and not one of a few fixed words */
  strong?: boolean
  /** there is nothing to be found there at the moment */
  quiet?: boolean
  /** it does something where it stands, and leads nowhere */
  stays?: boolean
  onPick?: () => void
  /** or it is a link: that, handed what is written on it */
  link?: (key: { readonly className: string; readonly children: ReactNode }) => ReactNode
}) {
  const said = (
    <>
      {lead}
      <span {...stylex.props(styles.words)}>
        <span {...stylex.props(styles.name, strong && styles.strong, quiet && styles.quiet)}>
          {name}
        </span>
        {says !== undefined && says !== null && says !== '' && (
          <span {...stylex.props(styles.says)}>{says}</span>
        )}
      </span>
      {figure !== undefined && figure !== null && (
        <span {...stylex.props(styles.figure)}>{figure}</span>
      )}
      {!stays && <ChevronRightIcon aria-hidden {...stylex.props(styles.onward)} />}
    </>
  )
  const looks = stylex.props(styles.row, strong && styles.tall)
  if (link !== undefined) return link({ className: looks.className ?? '', children: said })
  return (
    <button type="button" data-line={id} onClick={onPick} {...looks}>
      {said}
    </button>
  )
}

/** cards whose rows nobody knows yet, as many to each as `rows` says; the last fades out */
export function HandCardWaits({ rows = [2, 4] }: { rows?: readonly number[] }) {
  return rows.map((many, at) => (
    <div
      key={at}
      aria-hidden
      data-slot="hand-card-waits"
      {...stylex.props(styles.part, styles.partNamed, at === rows.length - 1 && styles.fades)}
    >
      <span {...stylex.props(styles.stillName)}>
        <Words w={[72, 96, 84][at % 3]!} h={13} />
      </span>
      <div {...stylex.props(styles.card)}>
        {Array.from({ length: many }, (_, row) => (
          <div key={row} {...stylex.props(styles.row, styles.tall, styles.still, waveAt(at + row))}>
            <span {...stylex.props(styles.words)}>
              <Words w={[88, 132, 104, 120][(at + row) % 4]!} h={12} />
              <Words w={[76, 60, 92][(at + row) % 3]!} h={9} />
            </span>
            <span {...stylex.props(styles.figure)}>
              <Words w={[30, 24, 34][(at + row) % 3]!} h={10} end />
            </span>
          </div>
        ))}
      </div>
    </div>
  ))
}

/** at the end of a row: something there waits for somebody */
export function HandDue({ children }: { children: ReactNode }) {
  return <span {...stylex.props(styles.due)}>{children}</span>
}
