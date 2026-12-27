import * as stylex from '@stylexjs/stylex'
import { layoutPreferenceRoot } from '../theme/layout-preference.stylex.ts'

export const layoutPreferenceKey = 'qualy.ui'
export const layoutPreferenceVersion = 1
export const layoutPreferenceSpec = {
  'workspace-rail-folded': { initial: false },
  'users-tree-width': { initial: 300, min: 240, max: 520 },
  // the two columns beside what is read on a page of three; none chosen
  // leaves each the share its page gives it
  'lead-column-width': { initial: null, min: 320, max: 1200 },
  'side-column-width': { initial: null, min: 280, max: 720 },
  // a workbench with a rail of its own: how wide the rail and the column at
  // its other side stand, and how tall the panel at its foot
  'workbench-rail-folded': { initial: false },
  'workbench-rail-width': { initial: null, min: 220, max: 440 },
  'workbench-side-width': { initial: null, min: 280, max: 640 },
  'workbench-foot-height': { initial: null, min: 140, max: 1000 },
  // what a column is about, said beside the cell that is written in
  'workbench-notes-hidden': { initial: false },
  // a timetable told act by act rather than stage by stage
  'timetable-by-act': { initial: false },
} as const

export type LayoutPreference = keyof typeof layoutPreferenceSpec
export type LayoutPreferences = {
  readonly [Key in LayoutPreference]: (typeof layoutPreferenceSpec)[Key]['initial'] extends boolean
    ? boolean
    : (typeof layoutPreferenceSpec)[Key]['initial'] extends null
      ? number | null
      : number
}
/** a width that is always one */
export type LayoutWidth = {
  [Key in LayoutPreference]: LayoutPreferences[Key] extends number ? Key : never
}[LayoutPreference]
/** a size that is the page's to give until the reader chooses one */
export type LayoutShare = {
  [Key in LayoutPreference]: null extends LayoutPreferences[Key] ? Key : never
}[LayoutPreference]

declare global {
  interface Window {
    __QUALY_UI_BOOTSTRAP__?: LayoutPreferences
  }
}

// This function is both called by browser fixtures and inlined in the
// document's parser-blocking script. It must not close over module bindings.
function applyLayoutPreferences(
  root: HTMLElement,
  marker: string,
  spec: typeof layoutPreferenceSpec,
  storageKey: string,
  version: number,
) {
  root.classList.add(marker)
  let stored = null
  try {
    stored = localStorage.getItem(storageKey)
  } catch {}
  let source: Partial<Record<LayoutPreference, unknown>> = {}
  if (stored !== null) {
    try {
      const decoded = JSON.parse(stored)
      if (decoded && decoded.version === version && decoded.values) source = decoded.values
    } catch {}
  }
  const values: Record<string, boolean | number | null> = {}
  const folded: string[] = []
  for (const key of Object.keys(spec) as LayoutPreference[]) {
    const rule = spec[key]
    const value = source[key]
    if (typeof rule.initial === 'boolean') {
      values[key] = typeof value === 'boolean' ? value : rule.initial
      if (values[key]) folded.push(key)
    } else if ('min' in rule) {
      const width =
        typeof value === 'number' && Number.isInteger(value)
          ? Math.min(rule.max, Math.max(rule.min, value))
          : rule.initial
      values[key] = width
      if (width !== null) root.style.setProperty('--q-' + key, width + 'px')
    }
  }
  root.setAttribute('data-ui-folded', folded.join(' '))
  window.__QUALY_UI_BOOTSTRAP__ = values as unknown as LayoutPreferences
}

const marker = stylex.props(layoutPreferenceRoot).className ?? ''
const bootstrapArguments = [
  marker,
  layoutPreferenceSpec,
  layoutPreferenceKey,
  layoutPreferenceVersion,
] as const

export function bootLayoutPreferences(root: HTMLElement) {
  applyLayoutPreferences(root, ...bootstrapArguments)
}

// Only application-owned values are emitted, and none can end the HTML
// script element. The document supplies its root as the first argument.
const bootstrapJson = JSON.stringify(bootstrapArguments).replaceAll('<', '\\u003c')
export const earlyLayoutPreferences = `;(${applyLayoutPreferences.toString()})(root, ...${bootstrapJson})`
