import * as stylex from '@stylexjs/stylex'
import { layoutPreferenceRoot } from '@qualy/ui/theme/layout-preference.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { layout } from '@qualy/ui/theme/layout.stylex'
import { shell, shellRoot } from './shell.stylex.ts'

const FOOT_ROOM = `calc(${shell.bottomBarHeight} + env(safe-area-inset-bottom))`

// The rail with every name under its icon: when the reader folds it (the folded
// ancestor, spelled out in each rule because the compiler reads it only there),
// and of itself on a window too narrow to give a working column 236px. A phone
// has no rail to fold, and every rule that would reach one says so again.
const SLIM = '@media (min-width: 768px) and (max-width: 1279.98px)'
/** wherever there is a rail beside the page at all */
const RAILED = '@media (min-width: 768px)'
const REDUCE = '@media (prefers-reduced-motion: reduce)'
/** the edge of the paper, opaque: where two pieces of it meet they are one line, and not a darker one */
const EDGE = `color-mix(in srgb, ${tokens.foreground} 11%, ${tokens.background})`

export const styles = stylex.create({
  root: {
    display: 'flex',
    height: '100dvh',
    width: '100%',
    flexDirection: 'column',
    overflow: 'hidden',
  },
  topFold: {
    flexShrink: 0,
    backgroundColor: tokens.background,
    overflow: 'hidden',
    height: { default: layout.topBarHeight, [breakpoints.phone]: shell.phoneTopBarHeight },
    transitionProperty: 'height',
    transitionDuration: '200ms',
    transitionTimingFunction: 'linear',
  },
  // a screen that takes the whole window says so in its html (ScreenFill
  // `cover`): the bars and the rail stand down, still mounted, so leaving
  // it finds them as they were
  workspaceTop: {
    display: {
      default: 'block',
      [breakpoints.phone]: 'none',
      [stylex.when.ancestor(':has([data-screen-cover])', shellRoot)]: {
        default: 'none',
        [breakpoints.phone]: 'none',
      },
    },
  },
  // the corner of the window's head in a hand; with nothing in it there is none
  headActions: {
    display: { default: 'none', [breakpoints.phone]: { default: 'flex', ':empty': 'none' } },
    alignItems: 'center',
    gap: 8,
    paddingInlineEnd: 12,
  },
  body: {
    display: 'flex',
    flexDirection: { default: 'row', [breakpoints.phone]: 'column' },
    minHeight: 0,
    flexGrow: 1,
    flexShrink: 1,
    flexBasis: '0%',
  },
  // Beside the page, from a tablet up; across the head of the window in a
  // hand. Over the paper, by one pixel: that is where the piece of paper under
  // the open entry takes its edge away.
  // it comes with the round that is gone into, and is there with a document that opens on it
  asideComes: {
    animationName: {
      default: 'q-come-in',
      [breakpoints.phone]: 'none',
      '@media (prefers-reduced-motion: reduce)': 'none',
    },
    animationDuration: '280ms',
    animationTimingFunction: 'ease-out',
    animationFillMode: 'backwards',
  },
  aside: {
    // A screen that stands something of its own beside its work - all there
    // is of one question - draws that column itself, in the rail's place,
    // and the rail stands down while it does: the way back to the sections
    // is that screen's way out. Said in the screen's html, so the column and
    // not the rail is what a server drew.
    display: {
      default: 'flex',
      [breakpoints.phone]: 'grid',
      [stylex.when.ancestor(':has([data-screen-aside])', shellRoot)]: {
        default: null,
        [RAILED]: 'none',
      },
      [stylex.when.ancestor(':has([data-screen-cover])', shellRoot)]: {
        default: 'none',
        [breakpoints.phone]: 'none',
      },
      // a page under another has the way back and its own name there in a hand
      [stylex.when.ancestor(':has([data-screen-under])', shellRoot)]: {
        default: null,
        [breakpoints.phone]: 'none',
      },
    },
    position: 'relative',
    zIndex: 2,
    boxSizing: 'border-box',
    // its own ground across a hand, where the page is drawn right under it on
    // the way to another; beside the page it lies over the sheet's edge, which
    // has to be seen through it
    backgroundColor: { default: null, [breakpoints.phone]: tokens.background },
    flexDirection: 'column',
    gridTemplateColumns: 'minmax(0, 1fr) auto',
    alignItems: { default: 'stretch', [breakpoints.phone]: 'center' },
    flexShrink: 0,
    height: { default: '100%', [breakpoints.phone]: 58 },
    marginInlineEnd: { default: -1, [breakpoints.phone]: 0 },
    overflow: { default: 'hidden', [breakpoints.phone]: 'visible' },
    width: {
      default: 236,
      [SLIM]: 88,
      [breakpoints.phone]: '100%',
      [stylex.when.ancestor('[data-ui-folded~="workspace-rail-folded"]', layoutPreferenceRoot)]: {
        default: 88,
        [breakpoints.phone]: '100%',
      },
    },
    borderBlockEndWidth: { default: 0, [breakpoints.phone]: 1 },
    borderBlockEndStyle: 'solid',
    borderBlockEndColor: EDGE,
    transitionProperty: { default: 'width', [breakpoints.phone]: 'none' },
    transitionDuration: { default: '220ms', [REDUCE]: '0ms' },
    transitionTimingFunction: 'cubic-bezier(0.3, 0.8, 0.2, 1)',
  },
  // what is open, over the entries
  railHead: {
    flexShrink: 0,
    minWidth: 0,
    paddingBlockStart: { default: 2, [breakpoints.phone]: 0 },
  },
  headRail: {
    display: {
      default: 'block',
      [SLIM]: 'none',
      [breakpoints.phone]: 'none',
      [stylex.when.ancestor('[data-ui-folded~="workspace-rail-folded"]', layoutPreferenceRoot)]:
        'none',
    },
    boxSizing: 'border-box',
    width: 236,
    paddingInlineStart: 12,
    paddingInlineEnd: 10,
  },
  headFolded: {
    display: {
      default: 'none',
      [SLIM]: 'block',
      [breakpoints.phone]: 'none',
      [stylex.when.ancestor('[data-ui-folded~="workspace-rail-folded"]', layoutPreferenceRoot)]: {
        default: 'block',
        [breakpoints.phone]: 'none',
      },
    },
    boxSizing: 'border-box',
    width: 88,
    paddingInline: 8,
  },
  headPhone: {
    display: { default: 'none', [breakpoints.phone]: 'block' },
    minWidth: 0,
  },
  // the way out, and what is open under it
  headBonesOut: {
    display: 'flex',
    height: 30,
    alignItems: 'center',
    marginBlockStart: 6,
    paddingInlineStart: 12,
  },
  headBones: { display: 'grid', gap: 9, paddingInline: 12, paddingBlock: '9px 14px' },
  headBonesOutFolded: { display: 'grid', height: 52, placeItems: 'center', marginBlock: '4px 2px' },
  headBonesFolded: { display: 'grid', justifyItems: 'center', gap: 6, paddingBlock: 6 },
  // where the name will be, after the way out
  headBonesPhone: { display: 'grid', gap: 7, paddingInline: '54px 16px' },
  // the entries, which scroll by themselves under what is open
  railNav: {
    position: 'relative',
    isolation: 'isolate',
    display: { default: 'flex', [breakpoints.phone]: 'none' },
    boxSizing: 'border-box',
    minHeight: 0,
    flexGrow: 1,
    flexShrink: 1,
    flexBasis: '0%',
    flexDirection: 'column',
    overflowX: 'hidden',
    overflowY: 'auto',
    overscrollBehaviorY: 'none',
    scrollbarWidth: 'none',
    '::-webkit-scrollbar': { display: 'none' },
    paddingInlineStart: {
      default: 12,
      [SLIM]: 8,
      [stylex.when.ancestor('[data-ui-folded~="workspace-rail-folded"]', layoutPreferenceRoot)]: 8,
    },
    // for the first entry to turn into the paper as any other does
    paddingBlock: 12,
  },
  // At the foot of the rail and not among its entries, which go by over it. Its
  // glyph stands in the icons' column in either shape and goes over with them as
  // the rail is folded, still under the pointer that pressed it.
  toggleSeat: {
    display: { default: 'flex', [SLIM]: 'none', [breakpoints.phone]: 'none' },
    flexShrink: 0,
    paddingBlock: 12,
    paddingInlineStart: {
      default: 14,
      [stylex.when.ancestor('[data-ui-folded~="workspace-rail-folded"]', layoutPreferenceRoot)]: 26,
    },
  },
  toggleButton: {
    display: 'grid',
    width: 36,
    height: 36,
    placeItems: 'center',
    borderRadius: 10,
    color: { default: tokens.mutedForeground, ':hover': tokens.foreground },
    backgroundColor: { default: 'transparent', ':hover': tokens.hoverSurface },
    transitionProperty: 'color, background-color',
    transitionDuration: '150ms',
    transitionTimingFunction: 'cubic-bezier(0.4, 0, 0.2, 1)',
    outline: 'none',
    boxShadow: { default: 'none', ':focus-visible': `0 0 0 2px ${tokens.focusRing}` },
  },
  toggleGlyph: {
    width: {
      default: 16,
      [stylex.when.ancestor('[data-ui-folded~="workspace-rail-folded"]', layoutPreferenceRoot)]: 18,
    },
    height: {
      default: 16,
      [stylex.when.ancestor('[data-ui-folded~="workspace-rail-folded"]', layoutPreferenceRoot)]: 18,
    },
  },
  groups: { display: 'flex', flexDirection: 'column' },
  // A count rides the icon's corner while the names stand under the icons: a
  // number waiting on somebody is the one thing a folded rail must not drop.
  badgeSeat: {
    // nothing to count is nothing drawn, and no gap held for it either
    display: { default: 'inline-flex', ':empty': 'none' },
    position: {
      default: 'static',
      [SLIM]: 'absolute',
      [stylex.when.ancestor('[data-ui-folded~="workspace-rail-folded"]', layoutPreferenceRoot)]:
        'absolute',
    },
    insetBlockStart: 4,
    insetInlineStart: 'calc(50% + 4px)',
    transform: {
      default: null,
      [SLIM]: 'scale(0.82)',
      [stylex.when.ancestor('[data-ui-folded~="workspace-rail-folded"]', layoutPreferenceRoot)]:
        'scale(0.82)',
    },
    transformOrigin: 'left top',
  },
  entryList: { display: 'flex', flexDirection: 'column', gap: 2 },
  // Folded, a group's name becomes the line between it and the group above: the
  // groups must still read as groups rather than as one long column.
  sectionLabel: {
    overflow: 'hidden',
    paddingInline: 12,
    fontSize: '0.75rem',
    fontWeight: 500,
    paddingBlockStart: {
      default: 16,
      [SLIM]: 0,
      [stylex.when.ancestor('[data-ui-folded~="workspace-rail-folded"]', layoutPreferenceRoot)]: 0,
    },
    paddingBlockEnd: {
      default: 5,
      [SLIM]: 0,
      [stylex.when.ancestor('[data-ui-folded~="workspace-rail-folded"]', layoutPreferenceRoot)]: 0,
    },
    lineHeight: {
      default: '16px',
      [SLIM]: '1px',
      [stylex.when.ancestor('[data-ui-folded~="workspace-rail-folded"]', layoutPreferenceRoot)]:
        '1px',
    },
    marginBlock: {
      default: 0,
      [SLIM]: 10,
      [stylex.when.ancestor('[data-ui-folded~="workspace-rail-folded"]', layoutPreferenceRoot)]: 10,
    },
    marginInlineStart: {
      default: 0,
      [SLIM]: 10,
      [stylex.when.ancestor('[data-ui-folded~="workspace-rail-folded"]', layoutPreferenceRoot)]: 10,
    },
    marginInlineEnd: {
      default: 0,
      [SLIM]: 20,
      [stylex.when.ancestor('[data-ui-folded~="workspace-rail-folded"]', layoutPreferenceRoot)]: 20,
    },
    color: {
      default: tokens.mutedForeground,
      [SLIM]: 'transparent',
      [stylex.when.ancestor('[data-ui-folded~="workspace-rail-folded"]', layoutPreferenceRoot)]:
        'transparent',
    },
    backgroundColor: {
      default: 'transparent',
      [SLIM]: EDGE,
      [stylex.when.ancestor('[data-ui-folded~="workspace-rail-folded"]', layoutPreferenceRoot)]:
        EDGE,
    },
  },
  entry: {
    position: 'relative',
    zIndex: 0,
    display: 'flex',
    boxSizing: 'border-box',
    // it ends short of the paper: only the piece under the open one reaches it
    width: {
      default: 'calc(100% - 10px)',
      [SLIM]: 'calc(100% - 8px)',
      [stylex.when.ancestor('[data-ui-folded~="workspace-rail-folded"]', layoutPreferenceRoot)]:
        'calc(100% - 8px)',
    },
    height: {
      default: 36,
      [SLIM]: 52,
      [stylex.when.ancestor('[data-ui-folded~="workspace-rail-folded"]', layoutPreferenceRoot)]: 52,
    },
    flexDirection: {
      default: 'row',
      [SLIM]: 'column',
      [stylex.when.ancestor('[data-ui-folded~="workspace-rail-folded"]', layoutPreferenceRoot)]:
        'column',
    },
    justifyContent: {
      default: 'flex-start',
      [SLIM]: 'center',
      [stylex.when.ancestor('[data-ui-folded~="workspace-rail-folded"]', layoutPreferenceRoot)]:
        'center',
    },
    alignItems: 'center',
    gap: {
      default: 10,
      [SLIM]: 5,
      [stylex.when.ancestor('[data-ui-folded~="workspace-rail-folded"]', layoutPreferenceRoot)]: 5,
    },
    paddingInline: {
      default: 12,
      [SLIM]: 0,
      [stylex.when.ancestor('[data-ui-folded~="workspace-rail-folded"]', layoutPreferenceRoot)]: 0,
    },
    borderRadius: 10,
    fontWeight: 400,
    fontSize: {
      default: 14,
      [SLIM]: 11.5,
      [stylex.when.ancestor('[data-ui-folded~="workspace-rail-folded"]', layoutPreferenceRoot)]:
        11.5,
    },
    lineHeight: {
      default: '20px',
      [SLIM]: '14px',
      [stylex.when.ancestor('[data-ui-folded~="workspace-rail-folded"]', layoutPreferenceRoot)]:
        '14px',
    },
    outline: 'none',
    boxShadow: { default: 'none', ':focus-visible': `inset 0 0 0 2px ${tokens.focusRing}` },
    transitionProperty: 'color',
    transitionDuration: { default: '150ms', [REDUCE]: '0ms' },
  },
  // over the entries beside it, whose ground its turns lie on
  entryActive: { zIndex: 2, color: tokens.foreground },
  // One shape with the paper: a single line round three sides of it, over the
  // paper's own edge at the fourth, and above and below the curve by which the
  // two go over into one another (folio/contents.tsx draws the same).
  entryMark: {
    '--on': {
      default: tokens.surface,
      // a page with contents beside it begins with them, set back from its sheet
      [stylex.when.ancestor(':has([data-slot="folio-contents"])', shellRoot)]: {
        default: null,
        [breakpoints.desktop]: tokens.surfaceInset,
      },
    },
    position: 'absolute',
    zIndex: -1,
    boxSizing: 'border-box',
    insetBlock: 0,
    insetInlineStart: 0,
    insetInlineEnd: {
      default: -10,
      [SLIM]: -8,
      [stylex.when.ancestor('[data-ui-folded~="workspace-rail-folded"]', layoutPreferenceRoot)]: -8,
    },
    borderWidth: 1,
    borderInlineEndWidth: 0,
    borderStyle: 'solid',
    borderColor: EDGE,
    borderStartStartRadius: 11,
    borderEndStartRadius: 11,
    pointerEvents: 'none',
    backgroundColor: 'var(--on)',
    '::before': {
      content: '""',
      position: 'absolute',
      insetInlineEnd: 0,
      insetBlockEnd: '100%',
      width: 11,
      height: 11,
      backgroundImage: `radial-gradient(circle at 0 0, transparent 9.7px, ${EDGE} 10.2px, ${EDGE} 10.8px, var(--on) 11.3px)`,
    },
    '::after': {
      content: '""',
      position: 'absolute',
      insetInlineEnd: 0,
      insetBlockStart: '100%',
      width: 11,
      height: 11,
      backgroundImage: `radial-gradient(circle at 0 100%, transparent 9.7px, ${EDGE} 10.2px, ${EDGE} 10.8px, var(--on) 11.3px)`,
    },
  },
  entryIdle: {
    transitionDuration: '0ms',
    color: { default: tokens.surfaceMutedForeground, ':hover': tokens.foreground },
    backgroundColor: { default: 'transparent', ':hover': tokens.hoverSurface },
  },
  // the seat of the icon, which takes the size of it
  entryGlyph: { width: '100%', height: '100%' },
  entryIcon: {
    display: 'grid',
    width: {
      default: 16,
      [SLIM]: 18,
      [stylex.when.ancestor('[data-ui-folded~="workspace-rail-folded"]', layoutPreferenceRoot)]: 18,
    },
    height: {
      default: 16,
      [SLIM]: 18,
      [stylex.when.ancestor('[data-ui-folded~="workspace-rail-folded"]', layoutPreferenceRoot)]: 18,
    },
    flexShrink: 0,
  },
  entryLabel: {
    minWidth: 0,
    maxWidth: '100%',
    flexGrow: {
      default: 1,
      [SLIM]: 0,
      [stylex.when.ancestor('[data-ui-folded~="workspace-rail-folded"]', layoutPreferenceRoot)]: 0,
    },
    flexShrink: 1,
    flexBasis: {
      default: '0%',
      [SLIM]: 'auto',
      [stylex.when.ancestor('[data-ui-folded~="workspace-rail-folded"]', layoutPreferenceRoot)]:
        'auto',
    },
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
  },
  // The paper a page of the workspace stands on: an edge round the top of it,
  // running off the foot of the window. A screen that takes the whole window,
  // stands a column of its own in the rail's place or lays its paper itself
  // (`Sheets`) has its own edges.
  main: {
    position: 'relative',
    zIndex: 1,
    boxSizing: 'border-box',
    marginInlineEnd: {
      default: 16,
      [breakpoints.phone]: 0,
      [stylex.when.ancestor(':has([data-screen-aside])', shellRoot)]: {
        default: null,
        [RAILED]: 0,
      },
      [stylex.when.ancestor(':has([data-screen-sheets])', shellRoot)]: 0,
      [stylex.when.ancestor(':has([data-screen-cover])', shellRoot)]: 0,
    },
    borderWidth: {
      default: '1px 1px 0',
      [breakpoints.phone]: 0,
      [stylex.when.ancestor(':has([data-screen-aside])', shellRoot)]: {
        default: null,
        [RAILED]: 0,
      },
      [stylex.when.ancestor(':has([data-screen-sheets])', shellRoot)]: 0,
      [stylex.when.ancestor(':has([data-screen-cover])', shellRoot)]: 0,
    },
    borderStyle: 'solid',
    borderColor: EDGE,
    borderRadius: {
      default: '16px 16px 0 0',
      [breakpoints.phone]: 0,
      [stylex.when.ancestor(':has([data-screen-aside])', shellRoot)]: {
        default: null,
        [RAILED]: 0,
      },
      [stylex.when.ancestor(':has([data-screen-sheets])', shellRoot)]: 0,
      [stylex.when.ancestor(':has([data-screen-cover])', shellRoot)]: 0,
    },
    backgroundColor: {
      default: tokens.surface,
      [breakpoints.phone]: 'transparent',
      [stylex.when.ancestor(':has([data-screen-aside])', shellRoot)]: {
        default: null,
        [RAILED]: 'transparent',
      },
      [stylex.when.ancestor(':has([data-screen-sheets])', shellRoot)]: 'transparent',
      [stylex.when.ancestor(':has([data-screen-cover])', shellRoot)]: 'transparent',
    },
    display: 'flex',
    minHeight: 0,
    minWidth: 0,
    flexGrow: 1,
    flexShrink: 1,
    flexBasis: '0%',
    flexDirection: 'column',
    // the page's room, for what a page sizes to it in its html, before any
    // script could measure it
    containerType: 'size',
    // a screen that fills the room says so in its html (ScreenFill)
    overflowY: {
      default: 'auto',
      [stylex.when.ancestor(':has([data-screen-fill])', shellRoot)]: 'hidden',
    },
    // it gives way at its ends by itself, and takes no bar along
    overscrollBehaviorY: 'contain',
    scrollbarWidth: { default: 'auto', [breakpoints.phone]: 'thin' },
    scrollbarColor: { default: 'auto', [breakpoints.phone]: `${tokens.border} transparent` },
    // The scrollbar's room is held whether or not the page needs it: a page
    // long enough to scroll lost a scrollbar's width, and the centred
    // measure moved left by that much from one page to the next. Where the
    // scrollbar floats over the page - every phone - it holds nothing.
    scrollbarGutter: {
      default: 'stable',
      [stylex.when.ancestor(':has([data-screen-fill])', shellRoot)]: 'auto',
      // beside a column of its own a screen runs to the window's edge;
      // only the gutter goes - a long account beside it still scrolls. In the
      // hand there is no such column, and the rules above decide: a screen
      // may be both, and fills the room there as well
      [stylex.when.ancestor(':has([data-screen-aside])', shellRoot)]: {
        default: null,
        [RAILED]: 'auto',
      },
    },
  },
  // what stands in place of a page that is not there is no page of paper
  mainBare: { marginInlineEnd: 0, borderWidth: 0, borderRadius: 0, backgroundColor: 'transparent' },
  // it ends above the applications' bar at the foot of a phone
  mainApps: { marginBlockEnd: { default: null, [breakpoints.phone]: FOOT_ROOM } },
  // Folded away, never unmounted: the band holds whoever said the record is
  // absent, and taking them off the screen would take back what they said.
  folded: {
    display: 'none',
  },
  // where the record's pages would have been, for what its owner shows
  // instead: the whole of the room under the product's own bar
  absence: {
    display: 'flex',
    minHeight: 0,
    minWidth: 0,
    flexGrow: 1,
    flexShrink: 1,
    flexBasis: 'auto',
    flexDirection: 'column',
  },
  // The page ends where the bar at the foot begins, and with it whatever
  // scrolls: the bar is no part of it, and a scrollbar ran on under it. There is
  // none where the open screen has taken the foot for a bar of its own, which it
  // says in its html (ScreenFoot).
  mainFoot: {
    marginBlockEnd: 'var(--q-shell-foot-room, 0px)',
    // Match only widths where the shell really draws a bottom bar. In
    // particular there is no unconditional custom-property rule to win
    // over the media rule in the generated stylesheet.
    '--q-shell-foot-room': {
      default: null,
      [stylex.when.ancestor(':not(:has([data-screen-foot]))', shellRoot)]: {
        default: null,
        [breakpoints.phone]: FOOT_ROOM,
      },
    },
  },
  railBones: {
    display: 'flex',
    flexDirection: 'column',
    gap: 18,
    paddingInline: 12,
    paddingBlock: 14,
  },
  drawerPanel: {
    maxHeight: '82dvh',
    gap: 0,
    overflow: 'hidden',
    borderStartStartRadius: 20,
    borderStartEndRadius: 20,
    padding: 0,
  },
  drawerHead: {
    display: 'flex',
    flexShrink: 0,
    flexDirection: 'column',
    gap: 4,
    backgroundColor: `color-mix(in oklab, ${tokens.surfaceMuted} 50%, transparent)`,
    paddingInline: 14,
    paddingTop: 10,
    paddingBottom: 8,
  },
  grabber: {
    marginInline: 'auto',
    height: 4,
    width: 36,
    flexShrink: 0,
    borderRadius: '9999px',
    backgroundColor: `color-mix(in oklab, ${tokens.mutedForeground} 30%, transparent)`,
  },
  headSkeleton: {
    marginInline: 4,
    marginTop: 4,
    marginBottom: 2,
    height: 44,
    borderRadius: tokens.radiusLg,
  },
  drawerNav: {
    display: 'flex',
    minHeight: 0,
    flexGrow: 1,
    flexShrink: 1,
    flexBasis: '0%',
    flexDirection: 'column',
    gap: 16,
    overflowY: 'auto',
    borderTopWidth: 1,
    borderTopStyle: 'solid',
    borderTopColor: tokens.border,
    paddingInline: 14,
    paddingTop: 14,
    paddingBottom: 16,
  },
  drawerGrid: {
    display: 'grid',
    gridTemplateColumns: 'repeat(2, minmax(0, 1fr))',
    gap: 8,
  },
  drawerSection: {
    display: 'flex',
    flexDirection: 'column',
    gap: 6,
  },
  drawerSectionLabel: {
    fontSize: '0.75rem',
    lineHeight: '1rem',
    color: tokens.mutedForeground,
  },
  drawerEntry: {
    display: 'flex',
    height: 46,
    alignItems: 'center',
    gap: 8,
    borderRadius: 11,
    borderWidth: 1,
    borderStyle: 'solid',
    borderColor: tokens.border,
    paddingInline: 12,
    fontSize: '0.875rem',
    lineHeight: '1.25rem',
    transitionProperty: 'color, background-color, border-color',
    transitionDuration: { default: '150ms', '@media (prefers-reduced-motion: reduce)': '0ms' },
    transitionTimingFunction: 'cubic-bezier(0.4, 0, 0.2, 1)',
    backgroundColor: tokens.background,
    color: tokens.foreground,
  },
  drawerEntryActive: {
    borderColor: tokens.surfaceMuted,
    backgroundColor: tokens.surfaceMuted,
    fontWeight: 500,
  },
  drawerFoot: {
    display: 'flex',
    flexShrink: 0,
    flexDirection: 'column',
    gap: 10,
    borderTopWidth: 1,
    borderTopStyle: 'solid',
    borderTopColor: tokens.border,
    backgroundColor: `color-mix(in oklab, ${tokens.surfaceMuted} 40%, transparent)`,
    paddingInline: 16,
    paddingTop: 10,
    paddingBottom: 'max(1.375rem, env(safe-area-inset-bottom))',
  },
  footSkeleton: {
    height: 28,
    width: '100%',
  },
  modulesRow: {
    display: 'flex',
    alignItems: 'center',
    gap: 16,
    borderTopWidth: 1,
    borderTopStyle: 'solid',
    borderTopColor: tokens.border,
    paddingTop: 10,
  },
  modulesLabel: {
    flexShrink: 0,
    fontSize: 11,
    fontWeight: 500,
    whiteSpace: 'nowrap',
    color: tokens.mutedForeground,
  },
  modulesWrap: {
    display: 'flex',
    minWidth: 0,
    flexWrap: 'wrap',
    alignItems: 'center',
    columnGap: 16,
    rowGap: 6,
  },
  moduleLink: {
    display: 'flex',
    minWidth: 0,
    alignItems: 'center',
    gap: 6,
    fontSize: 13,
    color: tokens.foreground,
  },
  moduleIcon: {
    width: 14,
    height: 14,
    flexShrink: 0,
    color: tokens.mutedForeground,
  },
  moduleWord: {
    minWidth: 0,
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
  },
  spacer: {
    flexGrow: 1,
    flexShrink: 1,
    flexBasis: '0%',
  },
})
