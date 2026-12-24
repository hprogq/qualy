import * as stylex from '@stylexjs/stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { reviewLayout } from '../queue-layout.stylex.ts'

// The styles more than one part of the queue is drawn with.

/** the room the index needs beside a list of rows worth reading */
const BOARD_WIDE = reviewLayout.wide
const TOOLBAR_CLEARANCE = `calc(${reviewLayout.controlHeight} + ${reviewLayout.toolbarStickyTop} + ${reviewLayout.toolbarFadeEdge})`
const RESULTS_CLEARANCE = `calc(${TOOLBAR_CLEARANCE} + ${reviewLayout.pinnedResultsFadeExtra})`
/** the room a row needs to lay its answers out as columns */
const ROWS_WIDE = '@container review-rows (min-width: 680px)'

export const queueStyles = stylex.create({
  board: {
    display: 'flex',
    flexDirection: 'column',
    gap: 12,
    containerType: 'inline-size',
    containerName: 'review-board',
  },
  body: {
    display: { default: 'block', [BOARD_WIDE]: 'grid' },
    gridTemplateColumns: `minmax(0, ${reviewLayout.indexWidth}) minmax(0, 1fr)`,
    columnGap: reviewLayout.indexGap,
    alignItems: 'start',
  },
  // ---- the index ----
  index: {
    display: { default: 'none', [BOARD_WIDE]: 'flex' },
    position: 'sticky',
    top: TOOLBAR_CLEARANCE,
    // A long index must still offer its last groups and pager, even when
    // the index itself is pinned above a much longer result list.
    maxHeight: `calc(100cqh - ${TOOLBAR_CLEARANCE})`,
    overflowY: 'auto',
    minWidth: 0,
    flexDirection: 'column',
    gap: 2,
  },
  indexHead: {
    display: 'flex',
    alignItems: 'baseline',
    gap: 6,
    paddingInline: 10,
    paddingTop: 4,
    paddingBottom: 8,
    fontSize: 12,
    color: tokens.mutedForeground,
    fontVariantNumeric: 'tabular-nums',
  },
  indexList: { margin: 0, padding: 0, listStyleType: 'none' },
  indexRow: {
    display: 'flex',
    width: '100%',
    alignItems: 'center',
    gap: 10,
    borderWidth: 0,
    borderRadius: 8,
    paddingInline: 10,
    paddingBlock: 8,
    backgroundColor: {
      default: 'transparent',
      ':hover': `color-mix(in oklab, ${tokens.surfaceMuted} 70%, transparent)`,
    },
    color: 'inherit',
    fontFamily: 'inherit',
    fontSize: 13.5,
    textAlign: 'start',
    cursor: 'pointer',
  },
  indexRowOn: {
    backgroundColor: { default: tokens.surfaceMuted, ':hover': tokens.surfaceMuted },
  },
  indexWords: { display: 'flex', minWidth: 0, flexGrow: 1, flexDirection: 'column' },
  indexName: {
    display: '-webkit-box',
    overflow: 'hidden',
    WebkitBoxOrient: 'vertical',
    WebkitLineClamp: 2,
    overflowWrap: 'anywhere',
    lineHeight: 1.4,
  },
  indexNote: { fontSize: 11.5, color: tokens.mutedForeground, fontVariantNumeric: 'tabular-nums' },
  // ---- the list ----
  list: {
    display: 'flex',
    minWidth: 0,
    flexDirection: 'column',
    gap: 12,
    containerType: 'inline-size',
    containerName: 'review-rows',
  },
  clearToolbar: { scrollMarginBlockStart: { default: null, [BOARD_WIDE]: RESULTS_CLEARANCE } },
  groupHead: {
    display: 'flex',
    justifyContent: 'space-between',
    flexWrap: 'wrap',
    alignItems: 'center',
    columnGap: 16,
    rowGap: 8,
    paddingInline: 20,
    paddingBlock: 8,
    borderBottomWidth: 1,
    borderBottomStyle: 'solid',
    borderBottomColor: tokens.divider,
  },
  groupTitle: {
    display: 'flex',
    minWidth: 0,
    flexGrow: 1,
    flexShrink: 1,
    flexBasis: 0,
    flexWrap: 'wrap',
    alignItems: 'baseline',
    columnGap: 10,
    rowGap: 2,
    margin: 0,
    overflowWrap: 'anywhere',
    fontSize: 14,
    lineHeight: 1.4,
    fontWeight: 600,
  },
  // One set of tracks per card. The status track needs only its widest badge,
  // not a fixed reservation in every row. Subgrids keep the list semantic.
  table: (tracks: string) => ({
    display: { default: 'block', [ROWS_WIDE]: 'grid' },
    gridTemplateColumns: tracks,
    columnGap: 16,
  }),
  subgrid: {
    display: { default: 'block', [ROWS_WIDE]: 'grid' },
    gridColumn: { default: 'auto', [ROWS_WIDE]: '1 / -1' },
    gridTemplateColumns: { default: 'none', [ROWS_WIDE]: 'subgrid' },
  },
  rows: { margin: 0, padding: 0, listStyleType: 'none' },
  rowItem: {
    borderTopWidth: { default: 1, ':first-child': 0 },
    borderTopStyle: 'solid',
    borderTopColor: tokens.divider,
  },
  // narrow, the status rides beside the time, above the answers;
  // wide, every part is a column of the tracks
  row: {
    display: 'grid',
    width: '100%',
    gridTemplateColumns: { default: 'minmax(0, 1fr) fit-content(58%)', [ROWS_WIDE]: 'subgrid' },
    columnGap: { default: 10, [ROWS_WIDE]: 16 },
    rowGap: { default: 8, [ROWS_WIDE]: 0 },
    // wide, every part of a row stands on its middle line, whether its
    // answers are one line under a head or two with their own labels
    alignItems: { default: 'start', [ROWS_WIDE]: 'center' },
    borderWidth: 0,
    paddingInline: { default: 16, [ROWS_WIDE]: 20 },
    paddingBlock: { default: 14, [ROWS_WIDE]: 12 },
    backgroundColor: {
      default: 'transparent',
      ':hover': `color-mix(in oklab, ${tokens.surfaceMuted} 55%, transparent)`,
    },
    color: 'inherit',
    fontFamily: 'inherit',
    textAlign: 'start',
    cursor: 'pointer',
    transitionProperty: 'background-color',
    transitionDuration: '120ms',
  },
  rowAreas: (areas: string) => ({
    gridTemplateAreas: { default: areas, [ROWS_WIDE]: 'none' },
  }),
  lead: {
    display: 'flex',
    minWidth: 0,
    gridArea: { default: 'lead', [ROWS_WIDE]: 'auto' },
    flexDirection: 'column',
    gap: 1,
  },
  leadLine: {
    display: 'flex',
    minWidth: 0,
    flexWrap: 'wrap',
    alignItems: 'baseline',
    columnGap: 8,
  },
  leadName: {
    minWidth: 0,
    maxWidth: '100%',
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
    fontSize: 14,
    fontWeight: 500,
  },
  leadNote: { fontSize: 12, color: tokens.mutedForeground, fontVariantNumeric: 'tabular-nums' },
  leadSub: {
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
    fontSize: 12,
    color: tokens.mutedForeground,
  },
  answers: {
    display: { default: 'grid', [ROWS_WIDE]: 'contents' },
    gridArea: 'answers',
    gridAutoFlow: 'column',
    gridAutoColumns: 'minmax(0, 1fr)',
    columnGap: 12,
    rowGap: 8,
  },
  answer: { display: 'flex', minWidth: 0, flexDirection: 'column', gap: 1 },
  answerLabel: {
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
    fontSize: 11.5,
    color: tokens.mutedForeground,
  },
  // a label a head over the rows already says
  answerLabelHeaded: { display: { default: 'block', [ROWS_WIDE]: 'none' } },
  answerValue: {
    display: '-webkit-box',
    WebkitBoxOrient: 'vertical',
    WebkitLineClamp: 2,
    overflow: 'hidden',
    overflowWrap: 'anywhere',
    fontSize: 13.5,
    lineHeight: 1.4,
  },
  mark: {
    display: 'flex',
    minWidth: 0,
    flexWrap: 'wrap',
    alignSelf: 'center',
    gap: 4,
  },
  metadata: {
    display: { default: 'flex', [ROWS_WIDE]: 'contents' },
    gridArea: { default: 'when', [ROWS_WIDE]: 'auto' },
    flexWrap: 'wrap',
    justifyContent: 'flex-end',
    alignItems: 'center',
    gap: 4,
  },
  when: {
    alignSelf: { default: 'baseline', [ROWS_WIDE]: 'center' },
    whiteSpace: 'nowrap',
    fontSize: 12.5,
    color: tokens.mutedForeground,
    textAlign: 'end',
    fontVariantNumeric: 'tabular-nums',
  },
  chevron: {
    display: { default: 'none', [ROWS_WIDE]: 'block' },
    alignSelf: 'center',
    justifySelf: 'end',
    width: 14,
    height: 14,
    color: tokens.mutedForeground,
  },
  // ---- bones ----
  boneText: {
    display: 'flex',
    minHeight: '1lh',
    minWidth: 0,
    maxWidth: '100%',
    alignItems: 'center',
  },
})

/** a row that has answers to show gives them a line of their own */
export const ANSWER_AREAS = '"lead when" "answers answers"'
