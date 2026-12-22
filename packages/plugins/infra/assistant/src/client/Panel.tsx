'use client'
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { useQueryClient, useInfiniteQuery, type QueryClient } from '@tanstack/react-query'
import { useQuery } from '@qualy/web-runtime/query'
import {
  useApi,
  useApiQuery,
  useRunApi,
  useApiMutation,
  useAssistant,
  updateAssistant,
  cursorPages,
  ObjectLink,
  UiSlot,
  useHydrating,
  type AssistantReference,
} from '@qualy/web-runtime'
import { changeActions } from '@qualy/ui-contract'
import { upload } from '@qualy/plugin-storage/client'
import { ConfirmDialog } from '@qualy/ui/admin'
import { Button } from '@qualy/ui/button'
import { Dialog, DialogBody, DialogContent, DialogHeader, DialogTitle } from '@qualy/ui/dialog'
import { useIsBelow } from '@qualy/ui/use-mobile'
import { Spinner } from '@qualy/ui/spinner'
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuItem,
} from '@qualy/ui/dropdown-menu'
import { downloadText, fileNameOf } from '@qualy/ui/download'
import { Markdown } from '@qualy/ui/markdown'
import { Tooltip, TooltipContent, TooltipTrigger } from '@qualy/ui/tooltip'
import { toast } from '@qualy/ui/toast'
import {
  SparklesIcon,
  ChevronDownIcon,
  ChevronUpIcon,
  ChevronLeftIcon,
  EllipsisIcon,
  XIcon,
  PaperclipIcon,
  ArrowUpIcon,
  ArrowDownIcon,
  SquareIcon,
  FunctionSquareIcon,
  CheckIcon,
  DownloadIcon,
  PencilIcon,
  FilePlusIcon,
  ChevronRightIcon,
  MessageCircleQuestionIcon,
  SquarePenIcon,
  FileIcon,
  FileTextIcon,
  FileTypeIcon,
  FileJsonIcon,
  FileSpreadsheetIcon,
  Trash2Icon,
  HourglassIcon,
  CircleAlertIcon,
} from 'lucide-react'
import * as stylex from '@stylexjs/stylex'
import { tokens as t } from '@qualy/ui/theme/tokens.stylex'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { layout } from '@qualy/ui/theme/layout.stylex'
import type { message, Work, Answer, Capability, CreationPreview } from '../api.ts'
import { client } from './api.ts'
import {
  DEFAULT_DOCK,
  DOCK_KEY,
  FEATURE,
  MAX_WIDTH,
  MIN_WIDTH,
  DOCK_COOKIE,
  dockValue,
  historyKey,
  threadKey,
  widthOf,
  type Dock,
} from './dock.ts'
import { useList, useLocale } from '@qualy/web-i18n'
import * as m from '#messages'

const BAR_BOTTOM = 88

const sweeping = stylex.keyframes({
  from: { maskPosition: '100% 0' },
  to: { maskPosition: '0% 0' },
})
const waving = stylex.keyframes({
  '0%, 60%, 100%': { transform: 'rotate(0deg)' },
  '10%, 30%': { transform: 'rotate(14deg)' },
  '20%': { transform: 'rotate(-8deg)' },
  '40%': { transform: 'rotate(-4deg)' },
  '50%': { transform: 'rotate(10deg)' },
})
// narrower than this, the top bar's key is its mark alone
const NARROW = '@media (max-width: 1023.98px)'
// narrower than this, the panel floats over the page instead of beside it
const OVER = '@media (max-width: 1199.98px)'
const AFLOAT = '(max-width: 1199.98px)'
const s = stylex.create({
  // Docked beside the page on a wide window, afloat over it on a narrower
  // one, the whole window on a phone: said by the stylesheet, so the html a
  // server draws is already the panel the reader will see.
  panel: {
    position: { default: 'relative', [OVER]: 'fixed' },
    insetBlock: { default: null, [OVER]: 0 },
    right: { default: null, [OVER]: 0 },
    zIndex: { default: 1, [OVER]: 110 },
    boxShadow: { default: null, [OVER]: t.elevation3 },
    width: { default: 'var(--assistant-width, 400px)', [OVER]: 400, [breakpoints.phone]: '100%' },
    height: '100dvh',
    display: 'flex',
    flexDirection: 'column',
    flexShrink: 0,
    borderLeftStyle: 'solid',
    borderLeftWidth: 1,
    borderLeftColor: t.border,
    backgroundColor: t.surface,
    color: t.foreground,
    fontSize: 14,
    lineHeight: 1.7,
    overflowWrap: 'anywhere',
  },
  // As tall as the shell's top bar beside it, so the two rules under them
  // run as one line across the window. The title starts on the column the
  // conversation starts on; the last key's glyph ends where it ends.
  head: {
    height: layout.topBarHeight,
    borderBottomStyle: 'solid',
    borderBottomWidth: 1,
    borderBottomColor: t.border,
    paddingLeft: { default: 16, [breakpoints.phone]: 4 },
    paddingRight: 8,
    gap: 2,
    flexShrink: 0,
  },
  phoneOnly: { display: { default: 'none', [breakpoints.phone]: 'contents' } },
  deskOnly: { display: { default: 'contents', [breakpoints.phone]: 'none' } },
  // a view inside the panel: its way back stands where the title began
  headBack: { paddingLeft: 8 },
  lede: { margin: 0, marginBottom: 18 },
  tips: { display: 'flex', flexDirection: 'column', gap: 18, margin: 0, padding: 0 },
  tip: { display: 'flex', flexDirection: 'column', gap: 3, listStyleType: 'none' },
  tipTitle: { margin: 0, fontSize: 14, fontWeight: 600 },
  tipBody: { margin: 0, lineHeight: 1.7, color: t.surfaceMutedForeground },
  tipLink: {
    display: 'inline',
    padding: 0,
    borderWidth: 0,
    backgroundColor: 'transparent',
    color: t.foreground,
    font: 'inherit',
    textAlign: 'start',
    textDecorationLine: 'underline',
    textUnderlineOffset: 3,
    cursor: 'pointer',
  },
  footKey: { flex: '1 1 0' },
  granted: { display: 'flex', flexDirection: 'column', marginBottom: 24 },
  grantedTitle: { margin: 0, fontSize: 12, fontWeight: 500, color: t.mutedForeground },
  grant: {
    gap: 12,
    paddingBlock: 10,
    borderBottomWidth: 1,
    borderBottomStyle: 'solid',
    borderBottomColor: t.divider,
  },
  grantData: { fontSize: 13, lineHeight: 1.5, color: t.surfaceMutedForeground },
  terms: { display: 'flex', flexDirection: 'column', gap: 18, margin: 0 },
  term: { display: 'flex', flexDirection: 'column', gap: 4 },
  termName: { fontSize: 12, fontWeight: 500, color: t.mutedForeground },
  termValue: { margin: 0, lineHeight: 1.6 },
  foot: {
    flexShrink: 0,
    justifyContent: 'flex-end',
    gap: 8,
    paddingBlock: 12,
    paddingInline: 16,
    borderTopWidth: 1,
    borderTopStyle: 'solid',
    borderTopColor: t.border,
  },
  // The conversation scrolls from its foot: the browser opens it on the
  // newest line before any script runs, and it stays there while what is
  // above it takes its final height.
  threadFrame: {
    position: 'relative',
    display: 'flex',
    flexDirection: 'column',
    flexGrow: 1,
    minHeight: 0,
  },
  fromFoot: { display: 'flex', flexDirection: 'column-reverse' },
  // a short conversation still starts at the top
  thread: { flexGrow: 1, flexShrink: 0 },
  latest: {
    position: 'absolute',
    bottom: 12,
    left: '50%',
    transform: 'translateX(-50%)',
    display: 'grid',
    placeItems: 'center',
    width: 32,
    height: 32,
    borderRadius: 999,
    borderWidth: 1,
    borderStyle: 'solid',
    borderColor: t.border,
    backgroundColor: t.surface,
    color: t.foreground,
    boxShadow: `0 4px 14px -6px color-mix(in oklch, ${t.foreground} 35%, transparent)`,
    cursor: 'pointer',
  },
  hello: {
    display: 'flex',
    flexDirection: 'column',
    justifyContent: 'center',
    gap: 8,
    height: '100%',
    minHeight: 170,
    paddingInline: 4,
  },
  helloLine: { gap: 10, margin: 0, fontSize: 22, fontWeight: 600, lineHeight: 1.3 },
  // a wave on arrival, once; still for a reader who asked for less motion
  wave: {
    display: 'inline-block',
    transformOrigin: '70% 80%',
    animationName: { default: waving, '@media (prefers-reduced-motion: reduce)': 'none' },
    animationDuration: '1.4s',
    animationTimingFunction: 'ease-in-out',
  },
  helloWords: { margin: 0, color: t.surfaceMutedForeground },
  chips: { display: 'flex', flexWrap: 'wrap', gap: 6, padding: 4, paddingBottom: 2 },
  chip: {
    minWidth: 0,
    maxWidth: 'min(100%, 240px)',
    gap: 8,
    paddingBlock: 5,
    paddingLeft: 5,
    paddingRight: 4,
    borderRadius: 10,
    borderWidth: 1,
    borderStyle: 'solid',
    borderColor: t.border,
    backgroundColor: t.surface,
  },
  chipKey: {
    color: 'inherit',
    font: 'inherit',
    textAlign: 'start',
    cursor: 'pointer',
    backgroundColor: { default: t.surface, ':hover': t.hoverSurface },
  },
  chipSave: { flexShrink: 0, marginInlineEnd: 6, color: t.mutedForeground },
  chipMark: {
    width: 30,
    height: 30,
    flexShrink: 0,
    display: 'grid',
    placeItems: 'center',
    borderRadius: 7,
    color: t.surfaceMutedForeground,
    backgroundColor: t.surfaceMuted,
  },
  chipWords: {
    display: 'flex',
    flexDirection: 'column',
    minWidth: 0,
    lineHeight: 1.35,
    paddingRight: 4,
  },
  chipName: { fontSize: 13, fontWeight: 500 },
  chipDetail: { fontSize: 11.5, color: t.mutedForeground },
  sent: {
    display: 'flex',
    flexDirection: 'column',
    alignItems: 'flex-end',
    gap: 6,
    marginBottom: 16,
  },
  sentFiles: { display: 'flex', flexWrap: 'wrap', justifyContent: 'flex-end', gap: 6 },
  sentBubble: { marginBottom: 0 },
  list: { display: 'flex', flexDirection: 'column', gap: 2, marginInline: -8 },
  entry: {
    minWidth: 0,
    gap: 4,
    paddingLeft: 8,
    borderRadius: 8,
    backgroundColor: { default: 'transparent', ':hover': t.hoverSurface },
  },
  entryCurrent: { backgroundColor: t.selectedSurface },
  entryOpen: {
    display: 'flex',
    minWidth: 0,
    flexGrow: 1,
    alignItems: 'center',
    gap: 12,
    paddingBlock: 9,
    borderWidth: 0,
    backgroundColor: 'transparent',
    color: t.foreground,
    textAlign: 'start',
    cursor: 'pointer',
    font: 'inherit',
  },
  entryTime: {
    flexShrink: 0,
    fontSize: 12,
    color: t.mutedForeground,
    fontVariantNumeric: 'tabular-nums',
  },
  quiet: { color: t.mutedForeground, paddingBlock: 24, textAlign: 'center' },
  section: { display: 'flex', flexDirection: 'column', gap: 6 },
  sectionList: {
    display: 'flex',
    flexDirection: 'column',
    gap: 10,
    margin: 0,
    padding: 0,
    listStyle: 'none',
  },
  row: { display: 'flex', alignItems: 'center', gap: 7 },
  grow: { flexGrow: 1, minWidth: 0 },
  title: { fontSize: 14, fontWeight: 600 },
  scroll: {
    overflowY: 'auto',
    flexGrow: 1,
    minHeight: 0,
    padding: 16,
    overscrollBehavior: 'contain',
  },
  center: {
    display: 'flex',
    flexDirection: 'column',
    gap: 9,
    alignItems: 'center',
    justifyContent: 'center',
    height: '100%',
    textAlign: 'center',
    paddingInline: 20,
    minHeight: 170,
  },
  muted: { fontSize: 12, color: t.mutedForeground },
  bubble: {
    backgroundColor: t.surfaceMuted,
    paddingBlock: 9,
    paddingInline: 13,
    borderRadius: 14,
    marginLeft: 'auto',
    width: 'fit-content',
    maxWidth: '85%',
    marginBottom: 16,
    whiteSpace: 'pre-wrap',
    maxHeight: 260,
    overflowY: 'auto',
  },
  text: { marginBlock: 12 },
  hint: { fontSize: 12, color: t.mutedForeground, whiteSpace: 'pre-wrap' },
  box: {
    borderWidth: 1,
    borderStyle: 'solid',
    borderColor: t.border,
    borderRadius: 12,
    padding: 12,
    marginBlock: 10,
  },
  stack: { display: 'flex', flexDirection: 'column', gap: 10 },
  actions: { display: 'flex', justifyContent: 'flex-end', gap: 8, flexWrap: 'wrap' },
  composer: {
    flexShrink: 0,
    paddingInline: 16,
    paddingBottom: 12,
  },
  frame: {
    position: 'relative',
    zIndex: 1,
    borderRadius: 14,
    backgroundColor: t.input,
    boxShadow: {
      default: `inset 0 0 0 1px ${t.border}`,
      ':focus-within': `inset 0 0 0 1px ${t.foreground}`,
    },
    padding: 8,
  },
  input: {
    fontSize: 13,
    lineHeight: 1.6,
    width: '100%',
    display: 'block',
    fontFamily: 'inherit',
    fieldSizing: 'content',
    minHeight: 48,
    maxHeight: 150,
    padding: 6,
    resize: 'none',
    borderWidth: 0,
    outlineStyle: 'none',
    backgroundColor: 'transparent',
    color: t.foreground,
    flexShrink: 0,
  },
  handle: {
    display: { default: null, [OVER]: 'none' },
    position: 'absolute',
    insetBlock: 0,
    left: -4,
    width: 8,
    touchAction: 'none',
    cursor: 'col-resize',
    zIndex: 1,
    backgroundColor: { default: 'transparent', ':hover': t.selectedBorder },
  },
  status: { position: 'relative', display: 'inline-flex' },
  dot: { width: 8, height: 8, borderRadius: 8, backgroundColor: t.warning, flexShrink: 0 },
  ping: { position: 'absolute', right: -4, top: -4 },
  face: { display: 'inline-flex', alignItems: 'center', gap: 6 },
  // Light passing over the mark and the name, as one, while the assistant is
  // at work. The band is three keys wide and full in the middle, so it leaves
  // on one side as it comes in on the other.
  sweep: {
    maskImage: 'linear-gradient(90deg, rgb(0 0 0 / 0.4) 36%, #000 50%, rgb(0 0 0 / 0.4) 64%)',
    maskSize: '300% 100%',
    maskRepeat: 'no-repeat',
    maskPosition: '50% 0',
    animationName: { default: sweeping, '@media (prefers-reduced-motion: reduce)': 'none' },
    animationDuration: '2s',
    animationTimingFunction: 'linear',
    animationIterationCount: 'infinite',
  },
  // It floats over the page, which keeps all its room: high enough to clear
  // the keys a page keeps at its foot, and moved up or down with a drag when
  // it still covers something.
  bar: {
    position: 'fixed',
    bottom: `calc(${BAR_BOTTOM}px + env(safe-area-inset-bottom))`,
    left: '50%',
    width: 'min(420px, calc(100vw - 32px))',
    touchAction: 'none',
    userSelect: 'none',
    zIndex: 109,
    minHeight: 52,
    paddingLeft: 16,
    paddingRight: 8,
    borderRadius: 14,
    boxShadow: t.elevation3,
    backgroundColor: t.surfaceElevated,
    color: t.foreground,
    borderWidth: 1,
    borderColor: t.border,
    borderStyle: 'solid',
    fontSize: 15,
    textAlign: 'start',
    cursor: 'pointer',
  },
  amber: {
    color: t.warningForeground,
    borderColor: t.warning,
    backgroundColor: 'color-mix(in srgb, var(--q-warning) 16%, var(--q-surface))',
  },
  answer: {
    borderRadius: 10,
    color: t.primaryForeground,
    backgroundColor: t.primary,
    paddingInline: 16,
    paddingBlock: 9,
  },
  badge: {
    paddingInline: 8,
    paddingBlock: 3,
    borderRadius: 6,
    fontSize: 12,
    flexShrink: 0,
    backgroundColor: t.surfaceMuted,
  },
  green: {
    color: t.successForeground,
    backgroundColor: 'color-mix(in srgb, var(--q-success) 12%, var(--q-surface))',
  },
  fx: {
    height: 32,
    width: 32,
    display: 'grid',
    placeItems: 'center',
    borderRadius: 8,
    backgroundColor: t.surfaceMuted,
    flexShrink: 0,
  },
  label: { fontWeight: 500, lineHeight: 1.45 },
  pill: { fontSize: 13, color: t.mutedForeground, paddingBlock: 5, marginTop: 12 },
  tool: { fontSize: 13, color: t.surfaceMutedForeground, marginBlock: 14 },
  link: {
    cursor: 'pointer',
    backgroundColor: 'transparent',
    borderWidth: 0,
    textAlign: 'start',
    paddingBlock: 10,
    color: t.foreground,
    fontSize: 13,
    ':hover': { textDecoration: 'underline' },
  },
  // the title is a key to the history: its ground shows on hover, reaching
  // past the text so the text itself stays on the column
  heading: {
    minWidth: 0,
    height: 34,
    paddingInline: 8,
    marginLeft: -8,
    gap: 4,
    borderRadius: 8,
    borderWidth: 0,
    cursor: 'pointer',
    color: t.foreground,
    backgroundColor: { default: 'transparent', ':hover': t.hoverSurface },
  },
  step: {
    minHeight: 26,
    gap: 8,
    fontSize: 13,
    color: t.surfaceMutedForeground,
  },
  stepIcon: { flexShrink: 0, color: t.mutedForeground },
  stepFailed: { color: t.warningForeground },
  // how it came out, at the far end of the line
  outcome: { flexShrink: 0, marginInlineStart: 'auto', color: t.mutedForeground },
  outcomeNext: { marginInlineStart: 0 },
  outcomeWarn: { color: t.warningForeground },
  stepWords: { flexShrink: 0 },
  // what a step was on, set apart from the words for what was done to it
  object: {
    display: 'inline-flex',
    minWidth: 0,
    alignItems: 'center',
    gap: 5,
    paddingBlock: 2,
    paddingInline: 7,
    borderRadius: 6,
    fontSize: 13,
    color: t.foreground,
    backgroundColor: t.surfaceMuted,
  },
  objectLink: {
    textDecoration: 'none',
    cursor: 'pointer',
    backgroundColor: { default: t.surfaceMuted, ':hover': t.selectedSurface },
  },
  objectMark: { flexShrink: 0, color: t.mutedForeground },
  askTitle: { margin: 0, fontSize: 14, fontWeight: 600 },
  askFacts: {
    display: 'grid',
    gridTemplateColumns: 'max-content minmax(0, 1fr)',
    columnGap: 12,
    rowGap: 6,
    marginBlock: 12,
    marginInline: 0,
    fontSize: 13,
    lineHeight: 1.6,
  },
  askName: { color: t.mutedForeground },
  askValue: { margin: 0 },
  askNote: { margin: 0, fontSize: 13, lineHeight: 1.7, color: t.surfaceMutedForeground },
  caution: {
    margin: 0,
    marginTop: 8,
    textAlign: 'center',
    fontSize: 12,
    lineHeight: 1.4,
    color: t.mutedForeground,
  },
  asks: { marginBlock: 10 },
  steps: { display: 'flex', flexDirection: 'column', gap: 6, marginBlock: 10 },
  asked: {
    display: 'flex',
    flexDirection: 'column',
    gap: 12,
    marginBlock: 12,
    paddingBlock: 10,
    paddingInline: 12,
    borderRadius: 12,
    borderWidth: 1,
    borderStyle: 'solid',
    borderColor: t.border,
  },
  pair: { display: 'flex', flexDirection: 'column', gap: 2 },
  question: { fontSize: 13, color: t.mutedForeground, lineHeight: 1.5 },
  reply: { whiteSpace: 'pre-wrap', lineHeight: 1.6 },
  lead: { fontSize: 17, fontWeight: 600, margin: 0 },
  icon: {
    padding: 12,
    display: 'flex',
    borderRadius: 16,
    backgroundColor: t.surfaceMuted,
    marginBottom: 8,
  },
  clip: { whiteSpace: 'nowrap', textOverflow: 'ellipsis', overflow: 'hidden' },
  warn: { color: t.warningForeground, fontSize: 12 },
  stopped: {
    margin: 0,
    paddingBlock: 4,
    paddingInline: 6,
    listStyle: 'none',
    fontSize: 12,
    lineHeight: 1.6,
    color: t.warningForeground,
    overflowWrap: 'anywhere',
  },
  success: { color: t.successForeground },

  // What stands on top of the composer when the assistant needs the reader:
  // a sheet as wide as the composer, rounded above and joined to it below,
  // casting its shade upward over the conversation.
  tray: {
    borderRadius: 16,
    backgroundColor: `color-mix(in oklch, ${t.hoverSurface} 60%, ${t.surface})`,
    boxShadow: `inset 0 0 0 1px ${t.border}, 0 -6px 20px -12px color-mix(in oklch, ${t.foreground} 30%, transparent)`,
  },
  createTitle: { fontSize: 13, fontWeight: 600, lineHeight: 1.5 },
  trayBody: {
    maxHeight: 'min(320px, 42dvh)',
    overflowY: 'auto',
    paddingTop: 6,
    paddingInline: 8,
    paddingBottom: 10,
  },
  ownAnswer: {
    display: 'block',
    width: 'calc(100% - 36px)',
    height: 32,
    marginInlineStart: 36,
    marginTop: 2,
    paddingInline: 10,
    borderRadius: 8,
    borderWidth: 0,
    outlineStyle: 'none',
    boxShadow: {
      default: `inset 0 0 0 1px ${t.border}`,
      ':focus': `inset 0 0 0 1px ${t.foreground}`,
    },
    backgroundColor: t.input,
    color: t.foreground,
    font: 'inherit',
    fontSize: 13,
  },
  holding: { padding: 14 },
  heldHead: { gap: 12 },
  heldMark: { height: 36, width: 36, borderRadius: 10 },
  heldWarn: { color: t.warningForeground },
  cardDetail: { fontSize: 12, lineHeight: 1.5, color: t.mutedForeground },
  cardActions: { display: 'flex', gap: 8, marginTop: 14 },
  cardAction: { flex: '1 1 0', minWidth: 0 },
  held: { display: 'inline-flex', borderRadius: 8 },
  titleEdit: {
    minWidth: 0,
    flexGrow: 1,
    height: 32,
    paddingInline: 8,
    marginLeft: -8,
    borderRadius: 8,
    borderWidth: 0,
    outlineStyle: 'none',
    boxShadow: `inset 0 0 0 1px ${t.foreground}`,
    backgroundColor: t.input,
    color: t.foreground,
    font: 'inherit',
    fontSize: 14,
    fontWeight: 600,
  },
  inlineLink: {
    padding: 0,
    marginInlineStart: 4,
    borderWidth: 0,
    backgroundColor: 'transparent',
    color: t.foreground,
    font: 'inherit',
    textDecoration: 'underline',
    textUnderlineOffset: 3,
    cursor: 'pointer',
  },
  quizHead: { gap: 0, minHeight: 28, marginBottom: 4 },
  quizQuestion: {
    display: 'block',
    paddingInline: 6,
    paddingBottom: 6,
    fontSize: 13,
    fontWeight: 600,
    lineHeight: 1.5,
  },
  skipKey: { color: t.mutedForeground, fontSize: 12.5 },
  count: {
    minWidth: 28,
    textAlign: 'center',
    fontSize: 12,
    color: t.mutedForeground,
    fontVariantNumeric: 'tabular-nums',
  },
  choices: { display: 'flex', flexDirection: 'column', gap: 2 },
  choice: {
    width: '100%',
    alignItems: 'flex-start',
    gap: 10,
    paddingBlock: 6,
    paddingInline: 6,
    borderWidth: 0,
    borderRadius: 8,
    backgroundColor: { default: 'transparent', ':hover': t.hoverSurface },
    color: t.foreground,
    font: 'inherit',
    fontSize: 13,
    lineHeight: 1.55,
    textAlign: 'start',
    cursor: { default: 'pointer', ':disabled': 'default' },
  },
  chosen: { backgroundColor: { default: t.selectedSurface, ':hover': t.selectedSurface } },
  key: {
    display: 'grid',
    placeItems: 'center',
    flexShrink: 0,
    width: 20,
    height: 20,
    borderRadius: 6,
    fontSize: 11,
    fontWeight: 600,
    lineHeight: 1,
    color: t.mutedForeground,
    boxShadow: `inset 0 0 0 1px ${t.border}`,
  },
  keyOn: { color: t.background, backgroundColor: t.foreground, boxShadow: 'none' },
  // round, or flat on the side a page's bar joins a menu of its own to
  launcher: {
    borderStartStartRadius: 999,
    borderEndStartRadius: 999,
    borderStartEndRadius: {
      default: 999,
      [stylex.when.ancestor(':is([data-split])')]: 0,
    },
    borderEndEndRadius: {
      default: 999,
      [stylex.when.ancestor(':is([data-split])')]: 0,
    },
    paddingInline: { default: 12, [NARROW]: 8 },
  },
  launcherName: { display: { default: null, [NARROW]: 'none' }, fontSize: 13 },
  contents: { display: 'contents' },
  file: { display: 'none' },
})
const icon = (label: string, node: ReactNode, click: () => void, disabled = false) => (
  <Button
    type="button"
    size="icon-sm"
    variant="ghost"
    title={label}
    aria-label={label}
    onClick={click}
    disabled={disabled}
  >
    {node}
  </Button>
)
const code = FEATURE
const fail = () => toast.error(m.failed())
type Message = typeof message.Type
type Reply = (typeof Answer.Type)['answers'][number]
// How the reader answers one question: an option or their own words under
// Other, and a note beside either, written in the input below.
type Pick = { readonly option?: number; readonly other?: string; readonly note?: string }
const answerOf = (callId: string, pick: Pick | undefined): Reply => {
  const own = pick?.option === undefined
  const text = [own ? pick?.other?.trim() : '', pick?.note?.trim()].filter(Boolean).join('\n')
  return { callId, ...(own ? {} : { option: pick.option }), ...(text ? { text } : {}) }
}
const answered = (pick: Pick | undefined, allowText: boolean) =>
  pick?.option !== undefined ||
  (allowText && !!(pick?.other?.trim() || (pick?.other === undefined && pick?.note?.trim())))
const close = () => updateAssistant({ open: false })
// What the assistant can do for this reader here. With nothing open to them
// there is no assistant at all: no key, no panel (§32.111).
function useCapabilities() {
  const query = useApiQuery(client)
  return useQuery({
    ...query.assistant.listCapabilities.queryOptions(),
    retry: false,
    refetchInterval: 60000,
  })
}
function useNotice() {
  const query = useApiQuery(client)
  const capabilities = useCapabilities()
  const visible = capabilities.data?.visible === true && !capabilities.isError
  const notice = useQuery({
    ...query.llmFeatures.notice.queryOptions({ params: { code } }),
    enabled: visible,
    retry: false,
    refetchInterval: 60000,
  })
  return { ...notice, available: visible && !!notice.data && !notice.isError }
}
// The assistant's key in the top bar: its mark and its name. The panel says
// for itself that it is open, so the key is lit under the pointer only, like
// its neighbours; `aria-pressed` tells whoever cannot see the panel. The name gives way to the mark alone where the bar is
// short of room.
export function OpenAssistant() {
  const notice = useNotice()
  const { open: shown, activity } = useAssistant()
  const working = activity === 'running'
  const open = useDockOpen()
  if (!notice.available) return null
  return (
    <Button
      type="button"
      variant="ghost"
      size="sm"
      aria-label={m.name()}
      aria-pressed={open}
      data-testid="assistant-key"
      data-assistant-key=""
      data-state={activity}
      {...stylex.props(s.launcher)}
      onClick={() => updateAssistant({ open: !shown })}
    >
      <span {...stylex.props(s.face, working && s.sweep)}>
        <span {...stylex.props(s.status)}>
          <SparklesIcon size={16} aria-hidden />
          {(activity === 'questions' || activity === 'review') && (
            <span {...stylex.props(s.dot, s.ping)} />
          )}
        </span>
        <span {...stylex.props(s.launcherName)}>{m.name()}</span>
      </span>
    </Button>
  )
}
// The dock as this document last had it. The first panel of a document takes
// the server's reading of the cookie; a panel mounted again by a move to a
// page in another shell takes this, so it stays as it was.
// The words, files and references not yet sent, by the document's query
// cache like the dock below: a move between shells draws a new panel.
const drafts = new WeakMap<
  QueryClient,
  {
    readonly text: string
    readonly refs: readonly AssistantReference[]
    readonly files: readonly File[]
  }
>()
// The dock as this document last left it, by the document's query cache:
// the panel drawn again under another shell picks up where it was.
const docks = new WeakMap<QueryClient, Kept>()
/** `resume`: whether the next document should come up on the conversation too */
interface Kept extends Dock {
  readonly resume?: boolean
}
const cookieOf = (dock: Kept) =>
  dockValue(dock.resume ? dock : { open: dock.open, width: dock.width })
const dockIn = (cache: QueryClient): Kept =>
  docks.get(cache) ?? cache.getQueryData<Dock>(DOCK_KEY) ?? DEFAULT_DOCK
/** a change to the dock, kept for this document and for the next one's server */
function keep(cache: QueryClient, change: Partial<Kept>) {
  const kept = docks.get(cache)
  const next = { ...dockIn(cache), ...change }
  docks.set(cache, next)
  if (kept && cookieOf(next) === cookieOf(kept)) return
  const secure = location.protocol === 'https:' ? '; Secure' : ''
  document.cookie = `${DOCK_COOKIE}=${cookieOf(next)}; Path=/; SameSite=Lax; Max-Age=31536000${secure}`
}
/** whether the panel is open in this render: the server's word while the page takes over */
function useDockOpen() {
  const state = useAssistant()
  const hydrating = useHydrating()
  const cache = useQueryClient()
  return hydrating ? (cache.getQueryData<Dock>(DOCK_KEY)?.open ?? false) : state.open
}
export default function Panel() {
  const state = useAssistant()
  const notice = useNotice()
  const api = useApi(client)
  const cache = useQueryClient()
  const hydrating = useHydrating()
  const open = useDockOpen()
  const [info, show] = useState(false)
  const phone = useIsBelow(768)
  const [width, setWidth] = useState(() => dockIn(cache).width)
  const resize = (n: number) => setWidth(widthOf(n))
  // before the first paint after taking over, so the open panel never closes
  // for a frame on its way to being the reader's
  useLayoutEffect(() => {
    if (!docks.has(cache) && cache.getQueryData<Dock>(DOCK_KEY)?.open)
      updateAssistant({ open: true })
  }, [cache])
  useEffect(() => {
    if (!hydrating) keep(cache, { open: state.open, width })
  }, [hydrating, state.open, width, cache])
  const waiting = state.activity === 'questions' || state.activity === 'review'

  const { available } = notice
  useEffect(() => {
    updateAssistant({ available, ...(available ? {} : { open: false, review: undefined }) })
    return () => updateAssistant({ available: false })
  }, [available])
  const start = useApiMutation({
    mutationFn: (digest: string) => api.llmFeatures.start({ payload: { code, digest } }),
    onSuccess: () => {
      show(false)
      void notice.refetch()
    },
    onError: () => {
      fail()
      void notice.refetch()
    },
  })
  if (!available || !notice.data) return null
  const ready = notice.data.seen
  return (
    <>
      {phone && !open && state.activity && (
        <MiniBar activity={state.activity} progress={state.progress} waiting={waiting} />
      )}
      <aside
        style={{ ['--assistant-width' as string]: `${String(width)}px` }}
        aria-label={m.name()}
        data-testid="assistant-panel"
        hidden={!open}
        {...stylex.props(s.panel, !open && s.file)}
      >
        {
          <div
            role="separator"
            tabIndex={0}
            aria-orientation="vertical"
            aria-label={m.resize()}
            aria-valuenow={width}
            aria-valuemin={MIN_WIDTH}
            aria-valuemax={MAX_WIDTH}
            {...stylex.props(s.handle)}
            onPointerDown={(e) => e.currentTarget.setPointerCapture(e.pointerId)}
            onPointerMove={(e) => {
              if (e.currentTarget.hasPointerCapture(e.pointerId))
                resize(e.currentTarget.parentElement!.getBoundingClientRect().right - e.clientX)
            }}
            onKeyDown={(e) => {
              if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
                e.preventDefault()
                resize(width + (e.key === 'ArrowLeft' ? 16 : -16))
              }
            }}
          />
        }
        {ready && (
          <div {...stylex.props(s.contents, info && s.file)}>
            <Conversation showInfo={() => show(true)} phone={phone} />
          </div>
        )}
        {(!ready || info) && (
          <Notice
            first={!ready}
            tips={notice.data.tips}
            starting={start.isPending}
            onBack={() => show(false)}
            onStart={() => start.mutate(notice.data.digest)}
          />
        )}
      </aside>
    </>
  )
}

const MAX_FILES = 5
// what one send carries, taken from the composer when it is sent
type Draft = {
  readonly text: string
  readonly files: readonly File[]
  readonly refs: readonly AssistantReference[]
  readonly answers?: (typeof Answer.Type)['answers']
}
type Failure =
  | import('../errors.ts').AssistantRefused
  | import('../errors.ts').ConversationFull
  | import('../errors.ts').SensitiveInput
/** what a message says, to tell whether it has been touched since */
const contentOf = (text: string, files: readonly File[]) =>
  JSON.stringify([text, files.map((f) => [f.name, f.size, f.lastModified])])
const unsendable = ({
  kind,
  file,
  excerpt,
}: import('../errors.ts').SensitiveInput['found'][number]) =>
  m.unsendable({ kind, place: file === null ? 'message' : 'file', file: file ?? '', excerpt })
// What a reader should know before the first use, and again from the menu,
// where the abilities they have allowed can also be taken back.
function Notice({
  first,
  tips,
  starting,
  onBack,
  onStart,
}: {
  first: boolean
  tips: readonly { title: string; body: string; link: string | null }[]
  starting: boolean
  onBack: () => void
  onStart: () => void
}) {
  return (
    <>
      <div {...stylex.props(s.row, s.head, !first && s.headBack)}>
        {!first && icon(m.backChat(), <ChevronLeftIcon size={20} />, onBack)}
        <strong {...stylex.props(s.grow, s.title)}>{first ? m.notice() : m.info()}</strong>
        {first && icon(m.close(), <XIcon size={18} />, close)}
      </div>
      <div {...stylex.props(s.scroll)} data-testid="assistant-notice">
        {first ? <p {...stylex.props(s.lede)}>{m.noticeIntro()}</p> : <Granted />}
        <ul {...stylex.props(s.tips)}>
          {tips.map((tip) => (
            <li key={tip.title} {...stylex.props(s.tip)}>
              <h2 {...stylex.props(s.tipTitle)}>{tip.title}</h2>
              <p {...stylex.props(s.tipBody)}>
                {tip.link === null ? tip.body : <Linked body={tip.body} words={tip.link} />}
              </p>
            </li>
          ))}
        </ul>
      </div>
      {first && (
        <div {...stylex.props(s.row, s.foot)}>
          <Button variant="outline" {...stylex.props(s.footKey)} onClick={close}>
            {m.later()}
          </Button>
          <Button disabled={starting} {...stylex.props(s.footKey)} onClick={onStart}>
            {m.start()}
          </Button>
        </div>
      )}
    </>
  )
}

/** a tip whose own words open what they name: who runs this and where data goes */
function Linked({ body, words }: { body: string; words: string }) {
  const query = useApiQuery(client)
  const [open, show] = useState(false)
  // read before the dialog is opened, so it comes up at the height it keeps
  const read = useQuery({
    ...query.llmFeatures.deployment.queryOptions({ params: { code } }),
    enabled: false,
    retry: false,
  })
  const at = body.indexOf(words)
  if (at < 0) return body
  return (
    <>
      {body.slice(0, at)}
      <button
        type="button"
        disabled={read.isFetching}
        {...stylex.props(s.tipLink)}
        onClick={() => void read.refetch().then((x) => (x.isSuccess ? show(true) : fail()))}
      >
        {words}
      </button>
      {body.slice(at + words.length)}
      <Dialog open={open} onOpenChange={show}>
        <DialogContent size="42rem" restfulFocus>
          <DialogHeader>
            <DialogTitle>{read.data?.title}</DialogTitle>
          </DialogHeader>
          <DialogBody data-testid="assistant-deployment">
            <Markdown variant="document">{read.data?.body ?? ''}</Markdown>
          </DialogBody>
        </DialogContent>
      </Dialog>
    </>
  )
}

/** the abilities this reader has allowed; taking one back makes the assistant ask again */
function Granted() {
  const capabilities = useCapabilities()
  const api = useApi(client).assistant
  const list = useList()
  const revoke = useApiMutation({
    mutationFn: (code: string) => api.revokeCapability({ params: { code } }),
    onError: fail,
    onSettled: () => capabilities.refetch(),
  })
  const allowed = capabilities.data?.allowed ?? []
  if (allowed.length === 0) return null
  return (
    <section {...stylex.props(s.granted)} data-testid="assistant-allowed">
      <h2 {...stylex.props(s.grantedTitle)}>{m.allowedTitle()}</h2>
      {allowed.map((x) => (
        <div key={x.code} {...stylex.props(s.row, s.grant)}>
          <span {...stylex.props(s.chipWords, s.grow)}>
            <span {...stylex.props(s.label)}>{x.name}</span>
            <span {...stylex.props(s.grantData)}>{m.allowedReads({ data: list(x.data) })}</span>
          </span>
          <Button
            size="sm"
            variant="outline"
            aria-label={m.revokeName({ name: x.name })}
            disabled={revoke.isPending}
            onClick={() => revoke.mutate(x.code)}
          >
            {m.revoke()}
          </Button>
        </div>
      ))}
    </section>
  )
}

// A file the reader attached, by its kind: the mark of its type, its name,
// and its size while it is still on this side.
const fileMark = (name: string) => {
  const ext = name.slice(name.lastIndexOf('.') + 1).toLowerCase()
  return ext === 'md' || ext === 'markdown'
    ? FileTypeIcon
    : ext === 'csv'
      ? FileSpreadsheetIcon
      : ext === 'json'
        ? FileJsonIcon
        : ext === 'txt'
          ? FileTextIcon
          : FileIcon
}
const sizeOf = (bytes: number) =>
  bytes < 1024 ? `${bytes} B` : `${(bytes / 1024).toFixed(bytes < 10240 ? 1 : 0)} KB`
function Chip({
  name,
  detail,
  mark: Mark,
  onRemove,
  onDownload,
}: {
  name: string
  detail?: string | undefined
  mark: typeof FileIcon
  onRemove?: (() => void) | undefined
  onDownload?: (() => void) | undefined
}) {
  const said = (
    <>
      <span {...stylex.props(s.chipMark)}>
        <Mark size={16} aria-hidden />
      </span>
      <span {...stylex.props(s.chipWords)}>
        <span {...stylex.props(s.clip, s.chipName)}>{name}</span>
        {detail && <span {...stylex.props(s.chipDetail)}>{detail}</span>}
      </span>
      {onRemove && icon(m.remove(), <XIcon size={14} />, onRemove)}
      {onDownload && <DownloadIcon size={14} aria-hidden {...stylex.props(s.chipSave)} />}
    </>
  )
  return onDownload ? (
    <button
      type="button"
      data-testid="assistant-chip"
      title={m.downloadFile({ name })}
      {...stylex.props(s.row, s.chip, s.chipKey)}
      onClick={onDownload}
    >
      {said}
    </button>
  ) : (
    <div data-testid="assistant-chip" {...stylex.props(s.row, s.chip)}>
      {said}
    </div>
  )
}

// A file sent with a message, and the text it held. The message keeps that
// text whole, one line for each file after the reader's own words, so what
// is saved is what the assistant was given.
type Attached = { readonly name: string; readonly content?: string | undefined }
function attachedTo(names: readonly string[], sent: string): Attached[] {
  const lines = names.length > 0 ? sent.split('\n').slice(-names.length) : []
  return names.map((name, i) => {
    try {
      const { attachmentId, text } = JSON.parse(lines[i] ?? '') as Record<string, unknown>
      return { name, content: attachmentId && typeof text === 'string' ? text : undefined }
    } catch {
      return { name }
    }
  })
}

// What the reader sent: the files it carried stand above the words, as the
// same chips they were in the composer, so a file reads as a file
function Sent({ text, attachments }: { text: string; attachments: readonly Attached[] }) {
  if (!attachments.length) return <div {...stylex.props(s.bubble)}>{text}</div>
  return (
    <div {...stylex.props(s.sent)}>
      <div {...stylex.props(s.sentFiles)}>
        {attachments.map(({ name, content }, i) => (
          <Chip
            key={i}
            name={name}
            mark={fileMark(name)}
            onDownload={
              content === undefined
                ? undefined
                : () => downloadText({ filename: fileNameOf([name], ''), text: content })
            }
          />
        ))}
      </div>
      {text && <div {...stylex.props(s.bubble, s.sentBubble)}>{text}</div>}
    </div>
  )
}

// A key that cannot be pressed yet, with the reason on hover: a disabled
// button takes no pointer, so the reason hangs on a host around it.
function Held({ hint, children }: { hint: string | null; children: ReactNode }) {
  if (hint === null) return <>{children}</>
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <span tabIndex={0} {...stylex.props(s.held)}>
          {children}
        </span>
      </TooltipTrigger>
      <TooltipContent>{hint}</TooltipContent>
    </Tooltip>
  )
}

// A conversation's title, edited where it stands: Enter or leaving keeps
// the words, Escape puts them back.
function TitleEdit({ title, onDone }: { title: string; onDone: (title: string) => void }) {
  const [value, set] = useState(title)
  const done = useRef(false)
  const finish = (keep: boolean) => {
    if (done.current) return
    done.current = true
    onDone(keep ? value.trim() : '')
  }
  return (
    <input
      autoFocus
      aria-label={m.rename()}
      maxLength={100}
      value={value}
      onFocus={(e) => e.currentTarget.select()}
      onChange={(e) => set(e.currentTarget.value)}
      onBlur={() => finish(true)}
      onKeyDown={(e) => {
        if (e.key === 'Enter' && !e.nativeEvent.isComposing) finish(true)
        if (e.key === 'Escape') finish(false)
      }}
      {...stylex.props(s.titleEdit)}
    />
  )
}

// When a conversation was last active, as near as the reader needs it:
// the time today, "yesterday", then the date.
function lastActive(iso: string, lang: string) {
  const at = new Date(iso)
  const now = new Date()
  const day = (d: Date) => d.toDateString()
  if (day(at) === day(now))
    return at.toLocaleTimeString(lang, { hour: '2-digit', minute: '2-digit' })
  const before = new Date(now)
  before.setDate(now.getDate() - 1)
  if (day(at) === day(before)) return m.yesterday()
  return at.toLocaleDateString(
    lang,
    at.getFullYear() === now.getFullYear()
      ? { month: 'short', day: 'numeric' }
      : { year: 'numeric', month: 'short', day: 'numeric' },
  )
}

// What the conversation is doing, afloat over whatever page the reader went
// to. A tap opens the conversation; a drag moves the bar up or down, for a
// page whose own keys sit where it floats, and the place is kept for the visit.
function MiniBar({
  activity,
  progress,
  waiting,
}: {
  activity: string
  progress: string | undefined
  waiting: boolean
}) {
  const place = 'assistant-bar-offset'
  const [offset, setOffset] = useState(() => {
    try {
      return Number(sessionStorage.getItem(place)) || 0
    } catch {
      return 0
    }
  })
  const drag = useRef<{ y: number; from: number; moved: boolean } | null>(null)
  const within = (n: number) =>
    Math.round(Math.max(-(window.innerHeight - BAR_BOTTOM - 52 - 16), Math.min(BAR_BOTTOM - 12, n)))
  return (
    <button
      data-testid="assistant-bar"
      data-state={activity}
      type="button"
      style={{ transform: `translate(-50%, ${offset}px)` }}
      {...stylex.props(s.row, s.bar, waiting && s.amber)}
      onPointerDown={(e) => {
        drag.current = { y: e.clientY, from: offset, moved: false }
        e.currentTarget.setPointerCapture(e.pointerId)
      }}
      onPointerMove={(e) => {
        const d = drag.current
        if (!d || !e.currentTarget.hasPointerCapture(e.pointerId)) return
        if (Math.abs(e.clientY - d.y) > 6) d.moved = true
        if (d.moved) setOffset(within(d.from + e.clientY - d.y))
      }}
      onPointerUp={() => {
        try {
          sessionStorage.setItem(place, String(offset))
        } catch {}
      }}
      onClick={() => {
        const moved = drag.current?.moved
        drag.current = null
        if (!moved) updateAssistant({ open: true })
      }}
    >
      {waiting ? (
        <span {...stylex.props(s.dot)} />
      ) : activity === 'running' ? (
        <Spinner />
      ) : (
        <CheckIcon size={17} {...stylex.props(s.success)} />
      )}
      <span {...stylex.props(s.grow, s.clip)}>{progress}</span>
      {waiting ? (
        <span {...stylex.props(s.answer)}>
          {activity === 'questions' ? m.answerNow() : m.reviewNow()}
        </span>
      ) : (
        <ChevronUpIcon size={18} />
      )}
    </button>
  )
}

function stepText(step?: { tool: string; subject: string; count: number } | null) {
  if (!step) return m.sending()
  const { subject, count } = step
  switch (step.tool) {
    case 'search_formulas':
      return subject ? m.searchFor({ subject }) : m.search()
    case 'read_formula':
      return subject ? m.readName({ subject }) : m.read()
    case 'trial_formula':
      return count ? m.tryCount({ count }) : m.trial()
    case 'create_formula_draft':
      return subject ? m.createName({ subject }) : m.create()
    case 'propose_formula_change':
      return subject ? m.changeName({ subject }) : m.propose()
    default:
      return m.sending()
  }
}
type Part = {
  type: string
  id?: string
  text?: string
  name?: string
  params?: unknown
  result?: unknown
  isFailure?: boolean
}
// A message's parts, whichever way the prompt encoding wrote them: what the
// reader typed is stored as one string, everything else as a list of parts.
const partsOf = (item: Message): Part[] =>
  (item.parts as { content: { content: string | Part[] }[] }).content.flatMap((x) =>
    typeof x.content === 'string' ? [{ type: 'text', text: x.content }] : x.content,
  )
const record = (v: unknown) =>
  v !== null && typeof v === 'object' ? (v as Record<string, unknown>) : {}
const words = (v: unknown) => (typeof v === 'string' ? v.trim() : '')
// the assistant's notes to itself, which the work record already keeps
const unseen = new Set(['set_goal', 'record_decision'])

type Named = { readonly type: string; readonly name: string; readonly id?: string | undefined }
/**
 * How a step stands, which is all its mark says: done, waiting on the
 * reader, gone wrong, or not done because someone said no.
 */
type Standing = 'done' | 'waiting' | 'failed' | 'refused'
type Step = {
  label: string
  /** what it was done to, shown as a thing of its own beside the words */
  object?: Named | null
  outcome: string | null
  state: Standing
}
function failure(value: Record<string, unknown>, ran: boolean) {
  if (value.error === 'tests-failed' && Array.isArray(value.details))
    return m.stepFailing({
      count: value.details.filter((r) => record(r).passed !== true).length,
    })
  if (value.error === 'stale') return m.stale()
  return ran ? m.stepNotRun() : m.stepFailed()
}
const named = (type: string, name: string, id?: string): Named | null =>
  name ? { type, name, id } : null

// One line for one call, in the reader's words: what was done to what, and
// how it came out. A call this panel has no words for is still a step.
function describe(
  call: Part,
  result: Part,
  object: Named | null,
  awaited: boolean,
  about?: string,
): Step | null {
  const params = record(call.params)
  const value = record(result.result)
  const failed = !!result.isFailure
  // the reader's own refusal of the ability, which has a line already
  if (value.error === 'user-declined-capability') return null
  const closed = value.error === 'capability-unavailable'
  const tests = Array.isArray(params.tests) ? params.tests.length : 0
  const came = (outcome: string | null, wrong = m.stepFailed()) => ({
    outcome: closed ? m.stepUnavailable() : failed ? wrong : outcome,
    state: closed ? ('refused' as const) : failed ? ('failed' as const) : ('done' as const),
  })
  switch (call.name) {
    case 'search_formulas': {
      const query = words(params.query)
      const total =
        typeof value.total === 'number'
          ? value.total
          : Array.isArray(value.items)
            ? value.items.length
            : 0
      return {
        label: query ? m.stepSearch({ subject: query }) : m.stepBrowse(),
        ...came(total ? m.stepFound({ count: total }) : m.stepNone()),
      }
    }
    case 'read_formula': {
      const read = object ?? named('formula', words(value.name), about)
      return { label: read ? m.stepRead() : m.stepReadAny(), object: read, ...came(null) }
    }
    case 'trial_formula':
      return {
        label: m.stepTrial({ count: tests }),
        ...came(m.stepPassed(), failure(value, true)),
      }
    case 'create_formula_draft': {
      const made = object ?? named('formula', words(params.name))
      // held until the reader says yes or no; a request that lapsed made nothing
      if (value.error === 'creation-not-authorized')
        return {
          label: m.stepCreate(),
          object: made,
          outcome: awaited ? m.stepAwaiting() : m.stepNotCreated(),
          state: awaited ? 'waiting' : 'refused',
        }
      // a second draft asked for in the same breath, refused before it ran
      if (value.error === 'one-proposal-at-a-time') return null
      // the reader said no: what they chose, not a failure
      if (value.error === 'user-declined-creation')
        return {
          label: m.stepCreate(),
          object: made,
          outcome: m.stepDeclined(),
          state: 'refused',
        }
      return { label: m.stepCreate(), object: made, ...came(null, failure(value, true)) }
    }
    case 'propose_formula_change':
      return { label: m.stepPropose(), object, ...came(null, failure(value, true)) }
    default:
      return { label: m.stepOther(), object, ...came(null) }
  }
}

// The step under way, or the one that was when the reader stopped it.
type Current = { tool: string; subject: string; count: number; object?: Named | null | undefined }
function under(step: Current | null | undefined, stopped: boolean): Step {
  const { object = null, subject = '', count = 0 } = step ?? {}
  const label = (() => {
    switch (step?.tool) {
      case 'search_formulas':
        return stopped ? (subject ? m.stepSearch({ subject }) : m.stepBrowse()) : stepText(step)
      case 'read_formula':
        return object
          ? stopped
            ? m.stepRead()
            : m.reading()
          : stopped
            ? m.stepReadAny()
            : m.read()
      case 'trial_formula':
        return stopped ? m.stepTrial({ count }) : stepText(step)
      case 'create_formula_draft':
        return stopped ? m.stepCreate() : m.create()
      case 'propose_formula_change':
        return stopped ? m.stepPropose() : m.propose()
      default:
        return stopped ? m.stepOther() : m.sending()
    }
  })()
  return { label, object, outcome: stopped ? m.stepStopped() : null, state: 'refused' }
}

const MARKS = {
  done: { icon: CheckIcon, name: m.standingDone },
  waiting: { icon: HourglassIcon, name: m.standingWaiting },
  failed: { icon: CircleAlertIcon, name: m.standingFailed },
  refused: { icon: XIcon, name: m.standingRefused },
} as const
/** what a step was on: a formula wears the formula mark, whatever was done to it */
function ObjectName({ object }: { object: Named }) {
  const Mark = object.type === 'formula' ? FunctionSquareIcon : FileIcon
  const { type, id, name } = object
  const shown = (
    <>
      <Mark size={13} aria-hidden {...stylex.props(s.objectMark)} />
      <span {...stylex.props(s.clip)}>{name}</span>
    </>
  )
  const plain = (
    <span data-testid="assistant-object" {...stylex.props(s.object)}>
      {shown}
    </span>
  )
  if (id === undefined) return plain
  return (
    <ObjectLink
      object={{ type, id }}
      unavailable={plain}
      data-testid="assistant-object"
      title={m.openObject({ name })}
      {...stylex.props(s.object, s.objectLink)}
      onClick={(e) => {
        // over the page rather than beside it, the panel makes way
        if (!e.metaKey && !e.ctrlKey && !e.shiftKey && window.matchMedia(AFLOAT).matches) close()
      }}
    >
      {shown}
    </ObjectLink>
  )
}
function StepLine({ step, times = 1 }: { step: Step; times?: number }) {
  const { icon: Mark, name } = MARKS[step.state]
  const attention = step.state === 'waiting' || step.state === 'failed'
  return (
    <div data-testid="assistant-step" data-state={step.state} {...stylex.props(s.row, s.step)}>
      <Mark
        size={14}
        role="img"
        aria-label={name()}
        {...stylex.props(s.stepIcon, attention && s.stepFailed, step.state === 'done' && s.success)}
      />
      <span {...stylex.props(step.object ? s.stepWords : s.clip)}>{step.label}</span>
      {step.object && <ObjectName object={step.object} />}
      {step.outcome && (
        <span {...stylex.props(s.outcome, attention && s.outcomeWarn)}>{step.outcome}</span>
      )}
      {times > 1 && (
        <span {...stylex.props(s.outcome, !!step.outcome && s.outcomeNext)}>
          {m.stepTimes({ count: times })}
        </span>
      )}
    </div>
  )
}

/** the reader's word on an ability, kept in the conversation where it was given */
const Gate = (artifact: unknown): { name: string; decision: unknown } | null => {
  const value = record(artifact)
  return typeof value.capability === 'string' && 'decision' in value
    ? { name: words(value.name), decision: value.decision }
    : null
}

type Pair = { question: string; answer: string }
type Entry =
  | { kind: 'user'; key: string; text: string; attachments: readonly Attached[] }
  | { kind: 'text'; key: string; text: string }
  | { kind: 'steps'; key: string; steps: (Step & { times: number })[] }
  | { kind: 'asked'; key: string; pairs: Pair[] }
  | { kind: 'card'; key: string; item: Message }

// The conversation as the reader follows it. A question and the answer it
// got are one entry, since the answer alone reads as something the reader
// never wrote; a run of calls is one block, and the same call coming out
// the same way again is counted rather than repeated.
function entries(messages: readonly Message[], work: Work, awaited?: string): Entry[] {
  const results = new Map<string, Part>()
  const holder = new Map<string, Message>()
  for (const item of messages)
    for (const part of partsOf(item))
      if (part.type === 'tool-result' && part.id) {
        results.set(part.id, part)
        holder.set(part.id, item)
      }
  const out: Entry[] = []
  // the same step coming out the same way again is counted, not repeated
  const took = (key: string, step: Step) => {
    const last = out.at(-1)
    if (last?.kind !== 'steps') {
      out.push({ kind: 'steps', key, steps: [{ ...step, times: 1 }] })
      return
    }
    const before = last.steps.at(-1)!
    if (
      before.label === step.label &&
      before.object?.name === step.object?.name &&
      before.outcome === step.outcome &&
      before.state === step.state
    )
      before.times++
    else last.steps.push({ ...step, times: 1 })
  }
  for (const item of messages) {
    const gate = Gate(item.artifact)
    if (gate) {
      // still asked: the card below asks it
      if (item.id === awaited) continue
      const { name, decision } = gate
      took(item.id, {
        label:
          decision === 'allow'
            ? m.gateAllowed({ name })
            : decision === 'decline'
              ? m.gateDeclined({ name })
              : m.gateUnavailable({ name }),
        outcome: null,
        state: decision === 'allow' ? 'done' : 'refused',
      })
      continue
    }
    if (item.role === 'user') {
      const display = item.artifact as { text: string; attachments?: readonly string[] } | null
      const typed = partsOf(item)
        .map((p) => (p.type === 'text' ? (p.text ?? '') : ''))
        .join('')
      out.push({
        kind: 'user',
        key: item.id,
        text: display?.text ?? typed,
        attachments: attachedTo(display?.attachments ?? [], typed),
      })
      continue
    }
    partsOf(item).forEach((part, i) => {
      const key = `${item.id}:${i}`
      const last = out.at(-1)
      if (part.type === 'text' && part.text?.trim()) {
        out.push({ kind: 'text', key, text: part.text })
        return
      }
      if (part.type !== 'tool-call' || !part.id || unseen.has(part.name ?? '')) return
      const result = results.get(part.id)
      if (!result) return
      if (part.name === 'ask_user') {
        if (result.isFailure) return
        const value = record(result.result)
        // set aside for a message of the reader's own, which says the rest
        if (value.skipped === true) return
        const pair = {
          question: words(record(part.params).question),
          answer: [words(value.choice), words(value.note)].filter(Boolean).join('\n'),
        }
        if (last?.kind === 'asked') last.pairs.push(pair)
        else out.push({ kind: 'asked', key, pairs: [pair] })
        return
      }
      const held = holder.get(part.id)!
      // which one it was: what the step made or changed, or what it was given
      const made = work.progress.find((p) => p.messageId === held.id)?.object?.id
      const given = record(part.params).functionId
      const about = made ?? (typeof given === 'string' ? given : undefined)
      const step = describe(
        part,
        result,
        held.object ? { ...held.object, id: about } : null,
        held.id === awaited,
        about,
      )
      if (step) took(key, step)
    })
    if (work.progress.some((p) => p.messageId === item.id))
      out.push({ kind: 'card', key: `${item.id}:card`, item })
  }
  return out
}

function Asked({ pairs }: { pairs: readonly Pair[] }) {
  return (
    <div
      data-testid="assistant-asked"
      role="group"
      aria-label={m.asked()}
      {...stylex.props(s.asked)}
    >
      {pairs.map((p, i) => (
        <div key={i} {...stylex.props(s.pair)}>
          <span {...stylex.props(s.question)}>{p.question}</span>
          <span {...stylex.props(s.reply)}>{p.answer}</span>
        </div>
      ))}
    </div>
  )
}

function Timeline({
  messages,
  work,
  awaited,
  review,
}: {
  messages: readonly Message[]
  work: Work
  /** the message holding a draft until the reader says yes or no */
  awaited?: string | undefined
  review: (id: string) => void
}) {
  return entries(messages, work, awaited).map((entry) => {
    switch (entry.kind) {
      case 'user':
        return <Sent key={entry.key} text={entry.text} attachments={entry.attachments} />
      case 'text':
        return (
          <Markdown key={entry.key} xstyle={s.text}>
            {entry.text}
          </Markdown>
        )
      case 'asked':
        return <Asked key={entry.key} pairs={entry.pairs} />
      case 'steps':
        return (
          <div key={entry.key} {...stylex.props(s.steps)}>
            {entry.steps.map((step, i) => (
              <StepLine key={i} step={step} times={step.times} />
            ))}
          </div>
        )
      case 'card':
        return <Card key={entry.key} item={entry.item} work={work} review={review} />
    }
  })
}

// An ability the assistant would use for the first time, held until the
// reader says yes or no (§32.111): what it reads and who that is sent to.
function Permission({
  ability,
  phone,
  pending,
  decide,
}: {
  ability: typeof Capability.Type
  phone: boolean
  pending: boolean
  decide: (decision: 'allow' | 'decline') => void
}) {
  const list = useList()
  const size = phone ? 'lg' : 'sm'
  return (
    <section
      aria-labelledby="assistant-permission"
      data-testid="assistant-permission"
      {...stylex.props(s.box, s.holding)}
    >
      <h2 id="assistant-permission" {...stylex.props(s.askTitle)}>
        {m.permitTitle({ name: ability.name })}
      </h2>
      <dl {...stylex.props(s.askFacts)}>
        <dt {...stylex.props(s.askName)}>{m.permitReads()}</dt>
        <dd {...stylex.props(s.askValue)}>{list(ability.data)}</dd>
        <dt {...stylex.props(s.askName)}>{m.permitSent()}</dt>
        <dd {...stylex.props(s.askValue)}>
          {list([...new Set(ability.providers.map((x) => x.name))])}
        </dd>
      </dl>
      <p {...stylex.props(s.askNote)}>{m.permitNote()}</p>
      <div {...stylex.props(s.cardActions)}>
        <Button
          size={size}
          variant="outline"
          disabled={pending}
          {...stylex.props(s.cardAction)}
          onClick={() => decide('decline')}
        >
          {m.permitDecline()}
        </Button>
        <Button
          size={size}
          disabled={pending}
          {...stylex.props(s.cardAction)}
          onClick={() => decide('allow')}
        >
          {m.permitAllow()}
        </Button>
      </div>
    </section>
  )
}

// A draft the assistant would create, held in the conversation until the
// reader says yes or no (ruling 32.110).
function Creation({
  preview,
  phone,
  pending,
  decide,
}: {
  preview: typeof CreationPreview.Type
  phone: boolean
  pending: boolean
  decide: (decision: 'create' | 'decline') => void
}) {
  const size = phone ? 'lg' : 'sm'
  return (
    <div {...stylex.props(s.box, s.holding)} data-testid="assistant-creation">
      <div {...stylex.props(s.row, s.heldHead)}>
        <span {...stylex.props(s.fx, s.heldMark)}>
          <FilePlusIcon size={18} />
        </span>
        <span {...stylex.props(s.chipWords, s.grow)}>
          <span {...stylex.props(s.clip, s.label)}>{preview.name}</span>
          <span {...stylex.props(s.cardDetail, preview.failed > 0 && s.heldWarn)}>
            {preview.failed > 0
              ? m.createTrialMixed({ passed: preview.passed, failed: preview.failed })
              : m.createTrialPassed({ count: preview.passed })}
          </span>
        </span>
      </div>
      <div {...stylex.props(s.cardActions)}>
        <Button
          size={size}
          variant="outline"
          disabled={pending}
          {...stylex.props(s.cardAction)}
          onClick={() => decide('decline')}
        >
          {m.createDecline()}
        </Button>
        <Button
          size={size}
          disabled={pending}
          {...stylex.props(s.cardAction)}
          onClick={() => decide('create')}
        >
          {m.createConfirm()}
        </Button>
      </div>
    </div>
  )
}

function Card({ item, work, review }: { item: Message; work: Work; review: (id: string) => void }) {
  const progress = work.progress.find((p) => p.messageId === item.id)
  // the reader's own word on it; a change made on its own was not decided by them
  const decided = item.status === 'applied' || item.status === 'declined' || item.status === 'stale'
  if (!progress?.object) return null
  return (
    <>
      <div {...stylex.props(s.box)} data-testid="assistant-card">
        <div {...stylex.props(s.row)}>
          <span {...stylex.props(s.fx)}>
            <FunctionSquareIcon size={18} />
          </span>
          <span {...stylex.props(s.grow, s.label)}>{progress.object.name}</span>
          <span
            {...stylex.props(
              s.badge,
              (!item.status || item.status === 'applied' || item.status === 'auto-applied') &&
                s.green,
              item.status === 'pending' && s.amber,
            )}
          >
            {item.status === 'auto-applied'
              ? m.updatedTo({ version: progress.object.version })
              : item.status === 'applied'
                ? m.revision({ version: progress.object.version })
                : item.status === 'declined'
                  ? m.declined()
                  : item.status === 'stale'
                    ? m.stale()
                    : item.status === 'expired'
                      ? m.expired()
                      : item.status === 'pending'
                        ? m.pending()
                        : m.created()}
          </span>
        </div>
        <UiSlot
          waitForFirstPaint
          token={changeActions}
          context={{
            object: progress.object,
            artifact: item.artifact,
            status: item.status,
            review: () => review(item.id),
          }}
        />
      </div>
      {decided && (
        <div data-testid="assistant-decision" {...stylex.props(s.row, s.bubble, s.pill)}>
          {item.status === 'applied' && <CheckIcon size={14} {...stylex.props(s.success)} />}
          {item.status === 'applied'
            ? m.applied()
            : item.status === 'stale'
              ? m.askedRedo()
              : m.declined()}
        </div>
      )}
    </>
  )
}
function Conversation({ phone, showInfo }: { phone: boolean; showInfo: () => void }) {
  const state = useAssistant()
  const cache = useQueryClient()
  const hydrating = useHydrating()
  // the conversation the reader left open, which the server has already read
  const [id, select] = useState(() => dockIn(cache).conversation ?? '')
  const api = useApi(client).assistant
  const q = useApiQuery(client).assistant
  const run = useRunApi()
  const [listing, list] = useState(false)
  const [work, showWork] = useState(false)
  const [index, move] = useState(0)
  const locale = useLocale()
  const [outbox, queue] = useState<{
    revision: number
    text: string
    attachments?: readonly string[]
    pairs?: Pair[]
  } | null>(null)

  // what the reader was writing, taken up again when the panel is drawn
  // anew under another shell of the same document
  const written = drafts.get(cache)
  const [text, edit] = useState(written?.text ?? '')
  const [refs, refer] = useState<NonNullable<typeof state.request>['sources']>(written?.refs ?? [])
  const [files, attach] = useState<readonly File[]>(written?.files ?? [])
  useEffect(() => {
    drafts.set(cache, { text, refs, files })
  }, [cache, text, refs, files])
  const [answers, reply] = useState<Record<string, Pick>>({})
  const [removing, remove] = useState<string>()
  const [full, setFull] = useState(false)
  // what the last message was stopped for, and what it said then
  const [stopped, stop] = useState<{
    readonly found: import('../errors.ts').SensitiveInput['found']
    readonly content: string
  }>()
  const fileInput = useRef<HTMLInputElement>(null)
  const input = useRef<HTMLTextAreaElement>(null)
  const scroll = useRef<HTMLDivElement>(null)
  const busy = useRef(false)
  const history = useInfiniteQuery({
    queryKey: historyKey,
    // the first page also says who is asking, for the greeting
    enabled: true,
    queryFn: ({ pageParam }) =>
      run(api.listConversations({ query: pageParam ? { cursor: pageParam } : {} })),
    ...cursorPages,
  })
  const fetchAll = async () => {
    const first = await run(api.getConversation({ params: { id }, query: {} }))
    const messages = [...first.messages]
    let after = first.next
    while (after !== null) {
      const page = await run(
        api.getConversation({ params: { id }, query: { after: String(after) } }),
      )
      messages.push(...page.messages)
      after = page.next
    }
    return { ...first, messages }
  }
  const detail = useQuery({
    queryKey: threadKey(id),
    queryFn: fetchAll,
    enabled: !!id,
    retry: false,
    refetchInterval: (x) => (x.state.data?.turn?.status === 'running' ? 850 : false),
  })
  const view = detail.data
  // Something the assistant made shows on the pages that list it without a
  // reload: what is on screen outside the panel is read again.
  const made = view?.work.progress.length ?? 0
  const seen = useRef<{ id: string; made: number } | null>(null)
  useEffect(() => {
    const was = seen.current
    seen.current = { id, made }
    if (was?.id === id && made > was.made)
      void cache.invalidateQueries({ predicate: (x) => x.queryKey[0] !== 'assistant' })
  }, [id, made, cache])
  const running = view?.turn?.status === 'running'
  const pending = view?.work.pending ?? []
  const revision = view?.conversation.revision ?? 0
  const refresh = () => cache.invalidateQueries({ queryKey: q.key() })
  const clear = () => {
    edit('')
    attach([])
    reply({})
    move(0)
    showWork(false)
    refer([])
    setFull(false)
  }
  // Unsent words are asked about in the panel itself before anything
  // replaces them; nothing else - a page changing beside it - can.
  const [discarding, confirmDiscard] = useState<(() => void) | null>(null)
  const unsent = !!text.trim() || files.length > 0 || Object.keys(answers).length > 0
  const guard = (go: () => void) => (unsent ? confirmDiscard(() => go) : go())
  const switchTo = (next: string) =>
    guard(() => {
      clear()
      key.current = ''
      queue(null)
      select(next)
      list(false)
    })
  // a page's request is taken once, when it arrives, and is the reader's to
  // finish: the input has the focus, with the caret after the words
  const [asked, ask] = useState(0)
  const taken = useRef<typeof state.request>(undefined)
  useEffect(() => {
    const request = state.request
    if (!request || taken.current === request) return
    taken.current = request
    updateAssistant({ request: undefined })
    guard(() => {
      showWork(false)
      attach([])
      list(false)
      edit(request.text)
      refer(request.sources)
      ask((n) => n + 1)
    })
  })
  useEffect(() => {
    if (state.open && !listing) input.current?.focus()
  }, [state.open, listing, id])
  useEffect(() => {
    const el = input.current
    if (!asked || !el) return
    const settle = () => {
      el.focus()
      el.setSelectionRange(el.value.length, el.value.length)
    }
    // behind the question about unsent words the page takes no focus until
    // that dialog has left the screen
    const behind = el.closest('[inert]')
    if (!behind) {
      settle()
      return
    }
    const watch = new MutationObserver(() => {
      if (behind.hasAttribute('inert')) return
      watch.disconnect()
      settle()
    })
    watch.observe(behind, { attributeFilter: ['inert'] })
    return () => watch.disconnect()
  }, [asked])
  // the thread reads from its foot (s.fromFoot): 0 is the newest line
  const [away, stray] = useState(false)
  useEffect(() => {
    const el = scroll.current
    if (el) el.scrollTop = 0
  }, [revision, id, listing, state.open])
  type Decision = { id: string; messageId: string; status: 'applied' | 'declined' | 'stale' }
  const [undelivered, retain] = useState<Decision>()
  const report = useApiMutation({
    mutationFn: (payload: Decision) =>
      api.reportProposal({
        params: { id: payload.id },
        payload: { messageId: payload.messageId, status: payload.status },
      }),
    onError: (_error, data) => {
      retain(data)
      fail()
    },
    onSuccess: () => retain(undefined),
    onSettled: refresh,
  })
  const review = (messageId: string) => {
    const object = view?.work.progress.find((x) => x.messageId === messageId)?.object
    const artifact = view?.messages.find((x) => x.id === messageId)?.artifact
    if (object && artifact)
      updateAssistant({
        review: {
          conversationId: id,
          object,
          artifact,
          report: (status) => report.mutate({ id, messageId, status }),
        },
        open: !window.matchMedia('(max-width: 1199px)').matches,
      })
  }
  const cancel = useApiMutation({
    mutationFn: (turnId: string) => api.cancelTurn({ params: { id }, payload: { turnId } }),
    onError: fail,
    onSettled: refresh,
  })
  const erase = useApiMutation({
    mutationFn: (id: string) => api.removeConversation({ params: { id } }),
    onSuccess: (result) => {
      if (id === result.id) {
        clear()
        select('')
      }
      remove(undefined)
    },
    onError: fail,
    onSettled: refresh,
  })
  const carry = useApiMutation({
    mutationFn: () => api.createConversation({ payload: { carryFrom: id } }),
    onSuccess: (result) => {
      select(result.id)
      setFull(false)
    },
    onError: fail,
    onSettled: refresh,
  })
  const key = useRef('')
  const send = useApiMutation<{ id: string }, Failure, Draft>({
    mutationFn: async (draft: Draft) => {
      let target = id
      if (!target) {
        target = (await run(api.createConversation({ payload: {} }))).id
        select(target)
      }
      const params = { id: target }
      key.current ||= crypto.randomUUID()
      const request = { revision, key: key.current }
      if (draft.answers)
        return run(api.answerQuestions({ params, payload: { ...request, answers: draft.answers } }))
      // each file its own upload, one after another, so a failure names one
      const attachmentIds: string[] = []
      for (const f of draft.files) {
        const ticket = await run(api.prepareText({ payload: { filename: f.name, size: f.size } }))
        await upload(ticket, f, {})
        attachmentIds.push(
          (await run(api.completeText({ params: { id: ticket.reservationId } }))).id,
        )
      }
      return run(
        api.sendMessage({
          params,
          payload: {
            ...request,
            text: draft.text,
            ...(attachmentIds.length ? { attachmentIds } : {}),
            ...(state.location ? { location: state.location } : {}),
            sources: draft.refs,
          },
        }),
      )
    },
    onSuccess: (_, draft) => {
      key.current = ''
      if (draft.answers) {
        reply({})
        move(0)
      }
    },
    onError: (error, draft) => {
      queue(null)
      const refusal = error as Failure
      // what was sent comes back, unless something new was written meanwhile
      if (!draft.answers) {
        edit((now) => now || draft.text)
        attach((now) => (now.length ? now : draft.files))
        refer((now) => (now.length ? now : draft.refs))
      }
      if (refusal._tag === 'ASSISTANT_CONVERSATION_FULL') setFull(true)
      else if (refusal._tag === 'ASSISTANT_SENSITIVE_INPUT') {
        const { found } = refusal
        const content = draft.answers ? JSON.stringify(answers) : contentOf(draft.text, draft.files)
        stop({ found, content })
        // with something new in its place there is nothing left to point at
        if (!draft.answers && (text || files.length) && found[0]) toast.error(unsendable(found[0]))
      } else fail()
    },
    onSettled: () => {
      busy.current = false
      return refresh()
    },
  })
  const posting = !!outbox && revision <= outbox.revision
  const processing = running || posting
  // a draft the assistant would create, waiting for the reader's word
  const creating = view?.work.pendingCreation ?? null
  // an ability it would use, waiting for the same
  const permitting = view?.work.pendingCapability ?? null
  const reviewing = view?.turn?.status === 'review' && !creating
  const locked =
    send.isPending || processing || reviewing || !!creating || !!permitting || (!!id && !view)
  const activity = processing
    ? 'running'
    : pending.length
      ? 'questions'
      : reviewing || creating || permitting
        ? 'review'
        : view?.turn?.status === 'interrupted'
          ? 'interrupted'
          : view?.turn
            ? 'done'
            : undefined
  const progress = processing
    ? stepText(view?.turn?.current)
    : activity === 'questions'
      ? m.waiting()
      : permitting
        ? m.needsPermit({ name: permitting.name })
        : creating
          ? m.needsCreate()
          : reviewing
            ? m.needsReview()
            : activity === 'interrupted'
              ? m.interrupted()
              : m.done()
  useEffect(() => {
    updateAssistant({ activity, progress })
  }, [activity, progress])
  // This document never loses the conversation, whichever shell draws the
  // panel. The next one starts anew after a panel put away, unless there is
  // something to come back to: a turn that has not finished, whose key goes
  // on saying so, or a phone, where the panel is put away to see the page.
  const resume =
    state.open ||
    phone ||
    detail.isLoading ||
    activity === 'running' ||
    activity === 'questions' ||
    activity === 'review'
  useEffect(() => {
    if (!hydrating) keep(cache, { conversation: id || undefined, resume })
  }, [hydrating, resume, id, cache])
  useEffect(() => () => updateAssistant({ activity: undefined, progress: undefined }), [])
  useEffect(() => {
    if (outbox && !posting) queue(null)
  }, [posting, outbox])
  useEffect(() => {
    const el = scroll.current
    if (el) el.scrollTop = 0
  }, [processing, progress, posting])
  const position = Math.min(index, pending.length - 1)
  const question = pending[position]
  const selected = question && answers[question.callId]
  const canAdvance = !!question && answered(selected, question.allowText)
  const last = position === pending.length - 1
  // Questions the reader put aside to write their own message instead; the
  // set is named by its calls, so a new set of questions asks again.
  const pendingKey = pending.map((p) => p.callId).join(',')
  const [skipped, skip] = useState('')
  const answering = pending.length > 0 && skipped !== pendingKey
  const asking = !!question && !processing && answering
  const stoppedFor =
    stopped?.content === (asking ? JSON.stringify(answers) : contentOf(text, files))
      ? stopped.found
      : []
  // what rises from the top of the composer: the draft to confirm, or the questions
  const tray = asking ? pendingKey : null
  const displayName = history.data?.pages[0]?.displayName
  const [renaming, renameAs] = useState<string>()
  const rename = useApiMutation({
    mutationFn: (input: { id: string; revision: number; title: string }) =>
      api.renameConversation({
        params: { id: input.id },
        payload: { revision: input.revision, title: input.title },
      }),
    onError: fail,
    onSettled: refresh,
  })
  const resolve = useApiMutation({
    mutationFn: (decision: 'create' | 'decline') =>
      api.resolveCreation({
        params: { id },
        payload: { messageId: creating!.messageId, decision },
      }),
    onError: fail,
    onSettled: refresh,
  })
  const permit = useApiMutation({
    mutationFn: (decision: 'allow' | 'decline') =>
      api.resolveCapability({
        params: { id },
        payload: { messageId: permitting!.messageId, decision },
      }),
    onError: fail,
    onSettled: refresh,
  })
  // An option or Other, with whatever note was written beside it; the same
  // one again takes it back. An option moves on to the next open question.
  const pick = (change: (was: Pick) => Pick) => {
    if (!question) return
    reply((old) => ({ ...old, [question.callId]: change(old[question.callId] ?? {}) }))
  }
  const choose = (option: number) => {
    if (!question) return
    const taken = selected?.option === option
    pick(({ note }) => ({ ...(taken ? {} : { option }), ...(note ? { note } : {}) }))
    if (taken) return
    const next = pending.findIndex((p, i) => i > position && !answers[p.callId])
    if (next >= 0) move(next)
  }
  const other = selected?.other !== undefined
  const chooseOther = () =>
    pick(({ note, other: was }) => ({
      ...(was === undefined ? { other: '' } : {}),
      ...(note ? { note } : {}),
    }))
  const own = useRef<HTMLInputElement>(null)
  useEffect(() => {
    if (other) own.current?.focus()
  }, [other, position])
  const note = (words: string) =>
    pick(({ note: _, ...rest }) => ({ ...rest, ...(words ? { note: words } : {}) }))
  // Files from the chooser, a paste or a drop. One goes with a message.
  // Files from the chooser, a paste or a drop, added to what is already
  // attached: up to five text files, the same file once.
  const take = (list: FileList) => {
    const fit = [...list].filter(
      (x) => x.size > 0 && x.size <= 131072 && /\.(txt|md|markdown)$/i.test(x.name),
    )
    if (fit.length < list.length) toast.error(m.invalidFile())
    const fresh = fit.filter(
      (x) =>
        !files.some(
          (y) => y.name === x.name && y.size === x.size && y.lastModified === x.lastModified,
        ),
    )
    const room = MAX_FILES - files.length
    if (fresh.length > room) toast.info(m.tooManyFiles({ count: MAX_FILES }))
    if (fresh.length && room > 0) attach([...files, ...fresh.slice(0, room)])
  }
  const heading = view?.conversation.title || m.newChat()

  const valid = answering
    ? pending.every((p) => answered(answers[p.callId], p.allowText))
    : !!text.trim() || files.length > 0
  const submit = () => {
    if (locked || !valid || busy.current) return
    busy.current = true
    queue(
      answering
        ? {
            revision,
            text: '',
            pairs: pending.map((p) => {
              const r = answerOf(p.callId, answers[p.callId])
              const choice = r.option === undefined ? '' : p.options[r.option]
              return {
                question: p.question,
                answer: [choice, r.text].filter(Boolean).join('\n'),
              }
            }),
          }
        : { revision, text, attachments: files.map((f) => f.name) },
    )
    if (answering) {
      send.mutate({
        text: '',
        files: [],
        refs: [],
        answers: pending.map((p) => answerOf(p.callId, answers[p.callId])),
      })
      return
    }
    // the input is free for the next message as soon as this one is on its way
    send.mutate({ text, files, refs })
    edit('')
    attach([])
    refer([])
  }
  const current = under(running ? view?.turn?.current : null, false)
  // why the send key waits, said when the pointer rests on it
  const waitFor = processing
    ? m.busyAnswering()
    : permitting
      ? m.decidePermit()
      : creating
        ? m.decideCreate()
        : reviewing
          ? m.needsReview()
          : null
  const limit = full || view?.turn?.errorCode === 'ASSISTANT_CONVERSATION_FULL'
  return (
    <>
      <ConfirmDialog
        open={discarding !== null}
        title={m.discardTitle()}
        description={m.startOver()}
        confirmLabel={m.discard()}
        cancelLabel={m.keep()}
        tone="destructive"
        onConfirm={() => {
          discarding?.()
          confirmDiscard(null)
        }}
        onCancel={() => confirmDiscard(null)}
      />
      {listing || (work && view) ? (
        <div {...stylex.props(s.row, s.head, s.headBack)}>
          {icon(m.backChat(), <ChevronLeftIcon size={20} />, () => {
            list(false)
            showWork(false)
          })}
          <strong {...stylex.props(s.grow, s.title)}>{listing ? m.history() : m.work()}</strong>
        </div>
      ) : (
        <div {...stylex.props(s.row, s.head)}>
          <span {...stylex.props(s.phoneOnly)}>
            {icon(m.minimize(), <ChevronLeftIcon size={20} />, close)}
          </span>
          {renaming === id && view ? (
            <TitleEdit
              title={view.conversation.title}
              onDone={(title) => {
                renameAs(undefined)
                if (title && title !== view.conversation.title)
                  rename.mutate({ id, revision: view.conversation.revision, title })
              }}
            />
          ) : (
            <button
              type="button"
              aria-label={m.history()}
              title={heading}
              aria-expanded={listing}
              {...stylex.props(s.row, s.heading, s.title)}
              onClick={() => {
                list(!listing)
                showWork(false)
              }}
            >
              <span {...stylex.props(s.clip)}>{heading}</span>
              <ChevronDownIcon size={14} />
            </button>
          )}
          <span {...stylex.props(s.grow)} />
          {icon(m.newChat(), <SquarePenIcon size={17} />, () => switchTo(''), send.isPending)}
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button size="icon-sm" variant="ghost" aria-label={m.menu()}>
                <EllipsisIcon size={18} />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem
                disabled={!view}
                onSelect={() => {
                  showWork(!work)
                  list(false)
                }}
              >
                {m.work()}
              </DropdownMenuItem>
              <DropdownMenuItem disabled={!view} onSelect={() => renameAs(id)}>
                {m.rename()}
              </DropdownMenuItem>
              <DropdownMenuItem onSelect={showInfo}>{m.info()}</DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
          <span {...stylex.props(s.deskOnly)}>{icon(m.close(), <XIcon size={18} />, close)}</span>
        </div>
      )}
      {view && work ? (
        <div {...stylex.props(s.scroll)} data-testid="assistant-work">
          <dl {...stylex.props(s.terms)}>
            {view.work.goal && (
              <div {...stylex.props(s.term)}>
                <dt {...stylex.props(s.termName)}>{m.workGoal()}</dt>
                <dd {...stylex.props(s.termValue)}>{view.work.goal}</dd>
              </div>
            )}
            {view.work.progress.some((x) => x.object) && (
              <div {...stylex.props(s.term)}>
                <dt {...stylex.props(s.termName)}>{m.workResults()}</dt>
                {view.work.progress.map(
                  (x) =>
                    x.object && (
                      <dd key={x.messageId} {...stylex.props(s.row, s.termValue)}>
                        <span {...stylex.props(s.grow, s.clip)}>{x.object.name}</span>
                        <span
                          {...stylex.props(
                            s.badge,
                            (!x.status || x.status === 'applied' || x.status === 'auto-applied') &&
                              s.green,
                            x.status === 'pending' && s.amber,
                          )}
                        >
                          {x.status === 'auto-applied'
                            ? m.updatedTo({ version: x.object.version })
                            : x.status
                              ? {
                                  pending: m.pending,
                                  applied: m.applied,
                                  declined: m.declined,
                                  stale: m.stale,
                                  expired: m.expired,
                                }[x.status]()
                              : m.created()}
                        </span>
                      </dd>
                    ),
                )}
              </div>
            )}
            {view.work.decisions.length > 0 && (
              <div {...stylex.props(s.term)}>
                <dt {...stylex.props(s.termName)}>{m.workDecisions()}</dt>
                <dd {...stylex.props(s.termValue)}>
                  <ul {...stylex.props(s.sectionList)}>
                    {view.work.decisions.map((x, i) => (
                      <li key={i} {...stylex.props(s.pair)}>
                        <span {...stylex.props(s.question)}>{x.statement}</span>
                        <span {...stylex.props(s.reply)}>{x.evidence}</span>
                      </li>
                    ))}
                  </ul>
                </dd>
              </div>
            )}
            {view.work.sources.length > 0 && (
              <div {...stylex.props(s.term)}>
                <dt {...stylex.props(s.termName)}>{m.workSources()}</dt>
                {view.work.sources.map((x, i) => (
                  <dd key={i} {...stylex.props(s.termValue)}>
                    {x.name}
                  </dd>
                ))}
              </div>
            )}
          </dl>
          {!view.work.goal &&
            !view.work.decisions.length &&
            !view.work.sources.length &&
            !view.work.progress.length && <p {...stylex.props(s.quiet)}>{m.workEmpty()}</p>}
        </div>
      ) : listing ? (
        <div {...stylex.props(s.scroll)}>
          <div {...stylex.props(s.list)} data-testid="assistant-history">
            {history.data?.pages
              .flatMap((p) => p.items)
              .map((x) => (
                <div key={x.id} {...stylex.props(s.row, s.entry, x.id === id && s.entryCurrent)}>
                  {renaming === x.id ? (
                    <TitleEdit
                      title={x.title}
                      onDone={(title) => {
                        renameAs(undefined)
                        if (title && title !== x.title)
                          rename.mutate({ id: x.id, revision: x.revision, title })
                      }}
                    />
                  ) : (
                    <button
                      type="button"
                      aria-current={x.id === id ? 'true' : undefined}
                      {...stylex.props(s.entryOpen)}
                      onClick={() => (x.id === id ? list(false) : switchTo(x.id))}
                    >
                      <span {...stylex.props(s.grow, s.clip)}>{x.title || m.newChat()}</span>
                      <span {...stylex.props(s.entryTime)}>
                        {lastActive(x.lastActiveAt, locale)}
                      </span>
                    </button>
                  )}
                  {icon(m.rename(), <PencilIcon size={14} />, () => renameAs(x.id))}
                  {icon(m.erase(), <Trash2Icon size={14} />, () => remove(x.id))}
                </div>
              ))}
          </div>
          {history.data?.pages[0]?.items.length === 0 && (
            <p {...stylex.props(s.quiet)}>{m.emptyHistory()}</p>
          )}
          {history.hasNextPage && (
            <Button variant="ghost" onClick={() => void history.fetchNextPage()}>
              {m.more()}
            </Button>
          )}
          <ConfirmDialog
            open={!!removing}
            title={m.erase()}
            description={m.confirmDelete()}
            confirmLabel={m.erase()}
            cancelLabel={m.cancel()}
            pending={erase.isPending}
            tone="destructive"
            onConfirm={() => erase.mutate(removing!)}
            onCancel={() => remove(undefined)}
          />
        </div>
      ) : (
        <>
          <div {...stylex.props(s.threadFrame)}>
            <div
              ref={scroll}
              data-testid="assistant-thread"
              {...stylex.props(s.scroll, s.fromFoot)}
              onScroll={(e) => {
                // the newest line is at the foot; scrolled above it, offer the way back
                const above = e.currentTarget.scrollTop < -120
                if (above !== away) stray(above)
              }}
            >
              <div {...stylex.props(s.thread)}>
                {!id && !posting ? (
                  <div {...stylex.props(s.hello)}>
                    <h2 {...stylex.props(s.row, s.helloLine)}>
                      <span aria-hidden {...stylex.props(s.wave)}>
                        👋
                      </span>
                      {displayName ? m.blankNamed({ name: displayName }) : m.blank()}
                    </h2>
                    <p {...stylex.props(s.helloWords)}>{m.intro()}</p>
                  </div>
                ) : detail.isError ? (
                  <Button variant="outline" onClick={() => void detail.refetch()}>
                    {m.retry()}
                  </Button>
                ) : (
                  view && (
                    <>
                      <Timeline
                        messages={view.messages}
                        work={view.work}
                        awaited={permitting?.messageId ?? creating?.messageId}
                        review={review}
                      />
                      {permitting && !processing && (
                        <Permission
                          ability={permitting}
                          phone={phone}
                          pending={permit.isPending}
                          decide={(decision) => permit.mutate(decision)}
                        />
                      )}
                      {creating && !processing && (
                        <Creation
                          preview={creating}
                          phone={phone}
                          pending={resolve.isPending}
                          decide={(decision) => resolve.mutate(decision)}
                        />
                      )}
                      {/* the questions wait below, so the thread says they were asked */}
                      {pending.length > 0 && !processing && (
                        <div
                          data-testid="assistant-asking"
                          {...stylex.props(s.row, s.step, s.asks)}
                        >
                          <MessageCircleQuestionIcon
                            size={14}
                            aria-hidden
                            {...stylex.props(s.stepIcon, s.stepFailed)}
                          />
                          <span>{m.asking({ count: pending.length })}</span>
                          {!answering && (
                            <button
                              type="button"
                              {...stylex.props(s.inlineLink)}
                              onClick={() => skip('')}
                            >
                              {m.answerNow()}
                            </button>
                          )}
                        </div>
                      )}

                      {view.turn?.stepLimit && <div {...stylex.props(s.hint)}>{m.steps()}</div>}
                      {view.turn?.status === 'interrupted' && view.turn.current && (
                        <div {...stylex.props(s.steps)}>
                          <StepLine step={under(view.turn.current, true)} />
                        </div>
                      )}
                      {view.turn?.status === 'interrupted' && !limit && (
                        <div
                          {...stylex.props(
                            view.turn.errorCode === 'capability-unavailable' ? s.hint : s.warn,
                          )}
                        >
                          {view.turn.errorCode === 'run-budget'
                            ? m.budget()
                            : view.turn.errorCode === 'capability-unavailable'
                              ? m.closedMeanwhile()
                              : m.interrupted()}
                        </div>
                      )}
                      {limit && (
                        <>
                          <p>{m.full()}</p>
                          <Button onClick={() => carry.mutate()} disabled={carry.isPending}>
                            {m.carry()}
                          </Button>
                        </>
                      )}
                    </>
                  )
                )}
                {posting &&
                  (outbox.pairs ? (
                    <Asked pairs={outbox.pairs} />
                  ) : (
                    <Sent
                      text={outbox.text}
                      attachments={(outbox.attachments ?? []).map((name) => ({ name }))}
                    />
                  ))}
                {undelivered?.id === id && reviewing && (
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={report.isPending}
                    onClick={() => report.mutate(undelivered)}
                  >
                    {m.retryReport()}
                  </Button>
                )}
                {processing && (
                  <div data-testid="assistant-current" {...stylex.props(s.row, s.tool)}>
                    <Spinner />
                    <span {...stylex.props(current.object ? s.stepWords : s.clip)}>
                      {current.label}
                    </span>
                    {current.object && <ObjectName object={current.object} />}
                  </div>
                )}
              </div>
            </div>
            {away && (
              <button
                type="button"
                aria-label={m.toLatest()}
                title={m.toLatest()}
                data-testid="assistant-latest"
                {...stylex.props(s.latest)}
                onClick={() => scroll.current?.scrollTo({ top: 0, behavior: 'smooth' })}
              >
                <ArrowDownIcon size={16} aria-hidden />
              </button>
            )}
          </div>
          <div
            {...stylex.props(s.composer)}
            onDragOver={(e) => {
              if (!asking && e.dataTransfer.types.includes('Files')) e.preventDefault()
            }}
            onDrop={(e) => {
              if (asking || !e.dataTransfer.files.length) return
              e.preventDefault()
              take(e.dataTransfer.files)
            }}
          >
            <div {...stylex.props(!!tray && s.tray)}>
              {tray && (
                <div key={tray} data-testid="assistant-tray" {...stylex.props(s.trayBody)}>
                  {question ? (
                    <div data-testid="assistant-questions">
                      <div {...stylex.props(s.row, s.quizHead)}>
                        {icon(
                          m.previous(),
                          <ChevronLeftIcon size={16} />,
                          () => move(position - 1),
                          position === 0 || locked,
                        )}
                        <span {...stylex.props(s.count)}>
                          {position + 1}/{pending.length}
                        </span>
                        {icon(
                          m.next(),
                          <ChevronRightIcon size={16} />,
                          () => move(position + 1),
                          last || locked,
                        )}
                        <span {...stylex.props(s.grow)} />
                        <Button
                          size="sm"
                          variant="ghost"
                          aria-label={m.skip()}
                          title={m.skip()}
                          disabled={locked}
                          {...stylex.props(s.skipKey)}
                          onClick={() => skip(pendingKey)}
                        >
                          {m.skipShort()}
                        </Button>
                      </div>
                      <strong id={`${question.callId}-q`} {...stylex.props(s.quizQuestion)}>
                        {question.question}
                      </strong>
                      <div
                        role="radiogroup"
                        aria-labelledby={`${question.callId}-q`}
                        {...stylex.props(s.choices)}
                      >
                        {question.options.map((option, i) => {
                          const on = selected?.option === i
                          return (
                            <button
                              key={i}
                              type="button"
                              role="radio"
                              aria-checked={on}
                              disabled={locked}
                              {...stylex.props(s.row, s.choice, on && s.chosen)}
                              onClick={() => choose(i)}
                            >
                              <span aria-hidden {...stylex.props(s.key, on && s.keyOn)}>
                                {i + 1}
                              </span>
                              <span {...stylex.props(s.grow)}>{option}</span>
                            </button>
                          )
                        })}
                        {question.allowText && (
                          <button
                            type="button"
                            role="radio"
                            aria-checked={other}
                            disabled={locked}
                            {...stylex.props(s.row, s.choice, other && s.chosen)}
                            onClick={chooseOther}
                          >
                            <span aria-hidden {...stylex.props(s.key, other && s.keyOn)}>
                              {question.options.length + 1}
                            </span>
                            <span {...stylex.props(s.grow)}>{m.custom()}</span>
                          </button>
                        )}
                        {other && (
                          <input
                            ref={own}
                            aria-label={m.custom()}
                            placeholder={m.answerOwn()}
                            maxLength={2000}
                            disabled={locked}
                            value={selected?.other ?? ''}
                            {...stylex.props(s.ownAnswer)}
                            onChange={(e) => {
                              const words = e.currentTarget.value
                              pick((was) => ({ ...was, other: words }))
                            }}
                            onKeyDown={(e) => {
                              if (e.key !== 'Enter' || e.nativeEvent.isComposing) return
                              e.preventDefault()
                              if (!last) move(position + 1)
                              else input.current?.focus()
                            }}
                          />
                        )}
                      </div>
                    </div>
                  ) : null}
                </div>
              )}
              <div {...stylex.props(s.frame)}>
                {!asking && (refs.length > 0 || files.length > 0) && (
                  <div {...stylex.props(s.chips)}>
                    {refs.map((x) => (
                      <Chip
                        key={x.id}
                        name={x.name}
                        mark={FunctionSquareIcon}
                        onRemove={() => refer(refs.filter((y) => y !== x))}
                      />
                    ))}
                    {files.map((f) => (
                      <Chip
                        key={`${f.name}:${String(f.size)}:${String(f.lastModified)}`}
                        name={f.name}
                        detail={sizeOf(f.size)}
                        mark={fileMark(f.name)}
                        onRemove={() => attach(files.filter((y) => y !== f))}
                      />
                    ))}
                  </div>
                )}
                {stoppedFor.length > 0 && (
                  <ul role="alert" {...stylex.props(s.stopped)} data-testid="assistant-stopped">
                    {stoppedFor.map((x) => (
                      <li key={JSON.stringify(x)}>{unsendable(x)}</li>
                    ))}
                  </ul>
                )}
                <textarea
                  data-testid="assistant-input"
                  ref={input}
                  {...stylex.props(s.input)}
                  rows={2}
                  aria-label={asking ? question.question : m.prompt()}
                  placeholder={asking ? m.answerNote() : id ? m.reply() : m.prompt()}
                  maxLength={asking ? 4000 : 65536}
                  value={asking ? (selected?.note ?? '') : text}
                  onChange={(e) =>
                    asking ? note(e.currentTarget.value) : edit(e.currentTarget.value)
                  }
                  onPaste={(e) => {
                    if (asking || !e.clipboardData.files.length) return
                    e.preventDefault()
                    take(e.clipboardData.files)
                  }}
                  onKeyDown={(e) => {
                    if (
                      e.key === 'Enter' &&
                      !e.shiftKey &&
                      !e.nativeEvent.isComposing &&
                      e.keyCode !== 229
                    ) {
                      e.preventDefault()
                      if (asking && !valid && canAdvance && !last) move(position + 1)
                      else submit()
                    }
                  }}
                />
                <div {...stylex.props(s.row)}>
                  <input
                    ref={fileInput}
                    type="file"
                    accept="text/plain,.txt,.md"
                    multiple
                    {...stylex.props(s.file)}
                    onChange={(e) => {
                      const files = e.target.files
                      if (files) take(files)
                      e.target.value = ''
                    }}
                  />
                  {!asking &&
                    icon(
                      m.upload(),
                      <PaperclipIcon size={16} />,
                      () => fileInput.current?.click(),
                      false,
                    )}
                  <span {...stylex.props(s.grow)} />
                  {processing && (
                    <Button
                      size="icon-sm"
                      variant="ghost"
                      aria-label={m.stop()}
                      title={m.stop()}
                      disabled={!running || cancel.isPending}
                      onClick={() => {
                        if (view?.turn) cancel.mutate(view.turn.id)
                      }}
                    >
                      <SquareIcon size={11} fill="currentColor" />
                    </Button>
                  )}
                  <Held hint={waitFor}>
                    <Button
                      size="icon-sm"
                      aria-label={asking ? m.answers() : m.send()}
                      data-testid="assistant-send"
                      disabled={!!locked || !valid}
                      onClick={submit}
                    >
                      <ArrowUpIcon />
                    </Button>
                  </Held>
                </div>
              </div>
            </div>
            <p {...stylex.props(s.caution)}>{m.caution()}</p>
          </div>
        </>
      )}
    </>
  )
}
