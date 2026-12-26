'use client'

import * as stylex from '@stylexjs/stylex'

import { breakpoints } from '../../theme/breakpoints.stylex.ts'
import { layout } from '../../theme/layout.stylex.ts'
import { marks } from '../../theme/marks.stylex.ts'
import { tokens } from '../../theme/tokens.stylex.ts'
import { Bone, Wave } from './bone.tsx'

// Lists on their way: the lines beside a sheet, a table with its columns, and
// the rows of a list in the hand. Each as tall as the row it stands for.

const FADE = 'linear-gradient(to bottom, #000 38%, transparent 96%)'

const styles = stylex.create({
  fade: { overflow: 'hidden', maskImage: FADE },
  // ---- the lines beside a sheet ----
  lines: { display: 'flex', flexDirection: 'column', paddingInlineStart: 8, paddingBlockStart: 1 },
  linesHand: { paddingInline: layout.pageGutter, paddingBlockStart: 6 },
  line: {
    display: 'flex',
    boxSizing: 'border-box',
    minHeight: { default: 34, [breakpoints.phone]: 48 },
    alignItems: 'center',
    gap: 10,
    paddingInlineStart: { default: 12, [breakpoints.phone]: 0 },
    paddingInlineEnd: { default: 14, [breakpoints.phone]: 0 },
  },
  lineTall: { minHeight: { default: 40, [breakpoints.phone]: 48 } },
  lineHead: { marginBlockStart: 14 },
  deeper: { paddingInlineStart: { default: 30, [breakpoints.phone]: 18 } },
  // ---- a table ----
  table: { display: 'flex', minWidth: 0, flexDirection: 'column' },
  head: {
    display: 'grid',
    boxSizing: 'border-box',
    alignItems: 'start',
    borderBlockEndWidth: 1,
    borderBlockEndStyle: 'solid',
    borderBlockEndColor: tokens.border,
    backgroundColor: tokens.surfaceInset,
  },
  headFacts: { paddingBlockStart: 9, paddingBlockEnd: 8 },
  headPlain: { minHeight: 38, alignItems: 'center', backgroundColor: 'transparent' },
  tracks: (tracks: string) => ({ gridTemplateColumns: tracks }),
  row: {
    display: 'grid',
    boxSizing: 'border-box',
    alignItems: 'center',
    borderBlockEndWidth: 1,
    borderBlockEndStyle: 'solid',
    borderBlockEndColor: tokens.divider,
  },
  tall: (height: number) => ({ height }),
  cell: { display: 'flex', minWidth: 0, alignItems: 'center', gap: 10, paddingInline: 12 },
  first: { paddingInlineStart: 28 },
  last: { paddingInlineEnd: 28 },
  edgeless: { paddingInlineStart: 0, paddingInlineEnd: 0 },
  headCell: { display: 'flex', minWidth: 0, flexDirection: 'column', gap: 7, paddingInline: 12 },
  name: {
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
    fontSize: 13,
    lineHeight: '20px',
    color: tokens.surfaceMutedForeground,
  },
  nameEnd: { textAlign: 'end' },
  nameFacts: { display: 'flex', height: 24, alignItems: 'center', gap: 12, lineHeight: '24px' },
  bits: { display: 'flex', height: 10, gap: 2 },
  bit: { flexGrow: 1, flexBasis: '0%', borderRadius: 1.5, backgroundColor: marks.ahead },
  small: { height: 18, display: 'flex', alignItems: 'center' },
  // ---- rows in the hand ----
  rows: { display: 'flex', flexDirection: 'column' },
  handRow: {
    display: 'flex',
    boxSizing: 'border-box',
    alignItems: 'center',
    gap: 14,
    paddingInline: { default: 28, [breakpoints.phone]: layout.pageGutter },
    borderBlockEndWidth: 1,
    borderBlockEndStyle: 'solid',
    borderBlockEndColor: tokens.divider,
  },
  words: { display: 'flex', minWidth: 0, flexGrow: 1, flexDirection: 'column', gap: 9 },
  handFlush: { paddingInline: 0, borderBlockEndWidth: 0 },
  logged: { minHeight: 60 },
  // ---- a form ----
  form: { display: 'flex', flexDirection: 'column', gap: 22 },
  field: { display: 'flex', flexDirection: 'column', gap: 10 },
  fieldName: { fontSize: 14, lineHeight: '20px', fontWeight: 500 },
  // the box is there whatever goes into it: its edge, and nothing grey
  box: {
    boxSizing: 'border-box',
    height: { default: 36, [breakpoints.phone]: 44 },
    borderWidth: 1,
    borderStyle: 'solid',
    borderColor: tokens.border,
    borderRadius: tokens.radiusMd,
  },
  ends: { display: 'flex', flexShrink: 0, flexDirection: 'column', alignItems: 'end', gap: 9 },
  choices: {
    display: 'flex',
    flexDirection: 'column',
    borderWidth: 1,
    borderStyle: 'solid',
    borderColor: tokens.border,
    borderRadius: tokens.radiusLg,
  },
  choice: {
    display: 'flex',
    minHeight: { default: 42, [breakpoints.phone]: 48 },
    alignItems: 'center',
    gap: 11,
    paddingInline: 13,
    borderBlockEndWidth: { default: 1, ':last-child': 0 },
    borderBlockEndStyle: 'solid',
    borderBlockEndColor: tokens.divider,
  },
})

/** never the same length twice in a row, and the same on every drawing */
const varied = (row: number, column: number, from: number, to: number): string =>
  `${String(from + (((row * 7 + column * 11 + row * column) % 6) / 5) * (to - from))}%`

/** a line of the contents: how long its name is, whether it heads others or stands under one */
export interface OutlineLine {
  readonly w: number
  readonly figure?: boolean
  readonly head?: boolean
  readonly deep?: boolean
  readonly tall?: boolean
}

const CONTENTS: readonly OutlineLine[] = [
  { w: 56, figure: true, tall: true },
  { w: 58, figure: true },
  { w: 64, head: true },
  { w: 88, figure: true, deep: true },
  { w: 70, figure: true, deep: true },
  { w: 104, figure: true, deep: true },
  { w: 58, head: true },
  { w: 92, figure: true, deep: true },
  { w: 76, figure: true, deep: true },
  { w: 110, figure: true, deep: true },
  { w: 84, figure: true, deep: true },
  { w: 66, figure: true, deep: true },
]

/** the lines beside a sheet; the page itself in the hand */
export function OutlineLines({
  lines = CONTENTS,
  hand = false,
}: {
  lines?: readonly OutlineLine[]
  hand?: boolean
}) {
  return (
    <div {...stylex.props(styles.lines, hand && styles.linesHand, styles.fade)}>
      {lines.map((line, at) => (
        <Wave
          key={at}
          at={at}
          xstyle={[
            styles.line,
            line.tall === true && styles.lineTall,
            line.head === true && styles.lineHead,
            line.deep === true && styles.deeper,
          ]}
        >
          <Bone w={hand ? line.w * 1.25 : line.w} h={line.head === true ? 11 : 12} />
          {line.figure === true && <Bone w={hand ? 26 : 20} end />}
        </Wave>
      ))}
    </div>
  )
}

/** a column: what it is called where that is known, how wide it is beside the others */
export interface OutlineColumn {
  readonly name?: string
  /** none takes what the others leave, where they are as wide as they say */
  readonly width?: number
  /** a figure at the end of its column */
  readonly figure?: boolean
  /** nothing is written over it, as over the keys of a row */
  readonly unsaid?: boolean
  /** something smaller before the words, or after them */
  readonly lead?: 'box' | 'ring' | 'face'
  readonly beside?: boolean
}

/** a table: its columns where they are going to stand, and as many rows as there is room for */
export function OutlineTable({
  columns,
  rows = 16,
  height = 44,
  facts = false,
  exact = false,
  headHeight,
  flush = false,
}: {
  columns: readonly OutlineColumn[]
  rows?: number
  height?: number
  /** each column says over its cells what all of them hold */
  facts?: boolean
  /** a column is as many pixels wide as it says, rather than that share of the room */
  exact?: boolean
  /** how tall what stands over the columns is, where it is taller than a word */
  headHeight?: number | undefined
  /** within margins of its own already */
  flush?: boolean
}) {
  const tracks = columns
    .map(({ width }) =>
      width === undefined
        ? 'minmax(0, 1fr)'
        : exact
          ? `${String(width)}px`
          : `minmax(0, ${String(width)}fr)`,
    )
    .join(' ')
  const seat = (at: number) => [
    at === 0 && (flush ? styles.edgeless : styles.first),
    at === columns.length - 1 && (flush ? styles.edgeless : styles.last),
  ]
  return (
    <div data-slot="outline-table" {...stylex.props(styles.table, styles.fade)}>
      <div
        {...stylex.props(
          styles.head,
          styles.tracks(tracks),
          facts ? styles.headFacts : styles.headPlain,
          headHeight !== undefined && styles.tall(headHeight),
        )}
      >
        {columns.map(({ name, figure, unsaid, lead }, at) => (
          <div key={at} {...stylex.props(styles.headCell, seat(at))}>
            <span
              {...stylex.props(
                styles.name,
                // where a head says more than its name all of them begin where it does
                facts ? styles.nameFacts : figure === true && styles.nameEnd,
              )}
            >
              {facts && lead === 'box' && <Bone w={16} h={16} />}
              {unsaid === true ? null : (name ?? <Bone w={54} h={10} />)}
            </span>
            {facts && (
              <>
                <span {...stylex.props(styles.bits)}>
                  {Array.from({ length: 12 }, (_, bit) => (
                    <span key={bit} {...stylex.props(styles.bit)} />
                  ))}
                </span>
                <span {...stylex.props(styles.small)}>
                  <Bone w={40} h={9} />
                </span>
              </>
            )}
          </div>
        ))}
      </div>
      {Array.from({ length: rows }, (_, row) => (
        <Wave key={row} at={row} xstyle={[styles.row, styles.tracks(tracks), styles.tall(height)]}>
          {columns.map(({ figure, lead, beside }, at) => (
            <div key={at} {...stylex.props(styles.cell, seat(at))}>
              {lead === 'box' && <Bone w={16} h={16} />}
              {lead === 'ring' && <Bone w={16} h={16} round />}
              {lead === 'face' && <Bone w={26} h={26} round />}
              {figure === true ? (
                <Bone w={34 + ((row * 5) % 3) * 5} end />
              ) : (
                <Bone w={varied(row, at, beside === true ? 26 : 42, beside === true ? 40 : 86)} />
              )}
              {beside === true && <Bone w={varied(row, at + 1, 24, 44)} h={10} />}
            </div>
          ))}
        </Wave>
      ))}
    </div>
  )
}

/** rows of a list: two lines to each as in the hand, or one where a name is all there is */
export function OutlineRows({
  rows = 9,
  height,
  lead,
  single = false,
  ends = true,
  flush = false,
}: {
  rows?: number
  height?: number
  lead?: 'ring' | 'face' | 'box'
  /** a name and what goes with it, on one line */
  single?: boolean
  /** something stands at the end of each row */
  ends?: boolean
  /** within margins of its own already, and with no line under a row */
  flush?: boolean
}) {
  const size = lead === 'face' ? 34 : lead === 'box' ? 16 : 20
  return (
    <div data-slot="outline-rows" {...stylex.props(styles.rows, styles.fade)}>
      {Array.from({ length: rows }, (_, row) => (
        <Wave
          key={row}
          at={row}
          xstyle={[
            styles.handRow,
            styles.tall(height ?? (single ? 44 : 68)),
            flush && styles.handFlush,
          ]}
        >
          {lead !== undefined && <Bone w={size} h={size} round={lead !== 'box'} />}
          {single ? (
            <Bone w={varied(row, 1, 22, 48)} />
          ) : (
            <span {...stylex.props(styles.words)}>
              <Bone w={varied(row, 1, 44, 82)} h={13} />
              <Bone w={varied(row, 2, 28, 56)} h={10} />
            </span>
          )}
          {ends &&
            (single ? (
              <Bone w={36 + ((row * 5) % 3) * 6} end />
            ) : (
              <span {...stylex.props(styles.ends)}>
                <Bone w={44} h={13} />
                <Bone w={34} h={10} />
              </span>
            ))}
        </Wave>
      ))}
    </div>
  )
}

/** choices in a frame of their own, each a box and a name, as many as there usually are */
export function OutlineChoices({ rows = 2 }: { rows?: number }) {
  return (
    <div data-slot="outline-choices" {...stylex.props(styles.choices)}>
      {Array.from({ length: rows }, (_, row) => (
        <Wave key={row} at={row} xstyle={styles.choice}>
          <Bone w={16} h={16} />
          <Bone w={varied(row, 1, 22, 40)} />
        </Wave>
      ))}
    </div>
  )
}

/** a history: what was done, the thing it was done to under it, and when */
export function OutlineLog({ rows = 7 }: { rows?: number }) {
  return (
    <div data-slot="outline-log" {...stylex.props(styles.rows, styles.fade)}>
      {Array.from({ length: rows }, (_, row) => (
        <Wave key={row} at={row} xstyle={[styles.handRow, styles.logged]}>
          <Bone w={8} h={8} round />
          <span {...stylex.props(styles.words)}>
            <Bone w={varied(row, 1, 24, 52)} />
            <Bone w={varied(row, 3, 14, 34)} h={10} />
          </span>
          <Bone w={82} h={10} end />
        </Wave>
      ))}
    </div>
  )
}

/** the fields of a form: a name over each where it is known, and room for what is put in */
export function OutlineForm({ rows = 3, names }: { rows?: number; names?: readonly string[] }) {
  return (
    <div data-slot="outline-form" {...stylex.props(styles.form)}>
      {names === undefined
        ? Array.from({ length: rows }, (_, row) => (
            <Wave key={row} at={row} xstyle={styles.field}>
              <Bone w={[56, 84, 70, 98][row % 4]!} />
              <span {...stylex.props(styles.box)} />
            </Wave>
          ))
        : names.map((name) => (
            <div key={name} {...stylex.props(styles.field)}>
              <span {...stylex.props(styles.fieldName)}>{name}</span>
              <span {...stylex.props(styles.box)} />
            </div>
          ))}
    </div>
  )
}
