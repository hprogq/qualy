import {
  HistoryIcon,
  type LucideIcon,
  RouteIcon,
  ScrollTextIcon,
  Settings2Icon,
  SigmaIcon,
  TextCursorInputIcon,
} from 'lucide-react'
import type { Message } from '@qualy/i18n-contract'
import type { EditorBlock, EditorProblem } from '../editor/draft/problem.ts'
import type { SetupPanel } from '../place.ts'
import * as m from '#messages'

// The pages one question is set up on, and which of them anything about it is
// seen to on.

/** a page something of the question is set on */
export type SetupPart = Exclude<SetupPanel, 'home' | 'versions'>
/** a page of it, whatever is on it */
export type SetupLeaf = Exclude<SetupPanel, 'home'>

export const LEAVES: readonly {
  readonly leaf: SetupLeaf
  readonly icon: LucideIcon
  readonly name: Message
}[] = [
  { leaf: 'basics', icon: Settings2Icon, name: m.setup_basics },
  { leaf: 'scoring', icon: SigmaIcon, name: m.setup_scoring },
  { leaf: 'fields', icon: TextCursorInputIcon, name: m.setup_fields },
  { leaf: 'review', icon: RouteIcon, name: m.setup_review },
  { leaf: 'basis', icon: ScrollTextIcon, name: m.setup_basis },
  { leaf: 'versions', icon: HistoryIcon, name: m.setup_versions },
]

export const leafName = (leaf: SetupLeaf): string =>
  LEAVES.find((one) => one.leaf === leaf)!.name({})

/** where there is room for the names of all of them one is always open: the first, until another is asked for */
export const leafOf = (panel: SetupPanel): SetupLeaf => (panel === 'home' ? 'basics' : panel)

const PART_OF: Readonly<Record<EditorBlock, SetupPart>> = {
  basics: 'basics',
  mode: 'basics',
  channels: 'basics',
  group: 'scoring',
  method: 'scoring',
  table: 'scoring',
  counts: 'scoring',
  parameters: 'fields',
  recognitions: 'fields',
  form: 'fields',
  summary: 'fields',
  review: 'review',
  escalation: 'review',
  basis: 'basis',
}

/** the page a problem is seen to on */
export const partOf = (problem: EditorProblem): SetupPart => PART_OF[problem.block]
