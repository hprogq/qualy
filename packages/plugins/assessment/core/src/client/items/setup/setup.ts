import type { ItemOptions } from '../options.ts'
import type { Naming } from '../editor/compare.ts'
import type { Question } from '../editor/use-question.ts'
import type { Ask } from '../paper/asks.ts'
import type { PaperEdits } from '../paper/use-edits.ts'
import type { PaperWork } from '../paper/use-paper.ts'
import type { SetupPanel } from '../place.ts'
import type { PreviewDesk } from '../preview/use-preview.ts'
import type { Placement } from '../paper.ts'
import type { Staffing } from '../question/use-staffing.ts'
import type { SetupPart } from './parts.ts'
import type { Saving } from './use-saving.ts'
import type { VersionRecord } from './versions/use-versions.ts'

/** one question while it is set up, for every page of it */
export interface Setup {
  readonly work: PaperWork
  readonly options: ItemOptions
  readonly question: Question
  /** the name what is changed here is kept under */
  readonly composing: string
  readonly saving: Saving
  readonly edits: PaperEdits
  readonly ask: Ask
  readonly staffing: Staffing
  /** the limits its points pass through on their way to the total */
  readonly placement: Placement
  /** what things are called where two of its versions are told apart */
  readonly naming: Naming
  /** what still keeps it from being saved, by the page that is seen to on */
  readonly owed: Partial<Record<SetupPart, string>>
  /** the round is over, or the question is out of use: it is read here and changed nowhere */
  readonly readOnly: boolean
  /** it was started a moment ago, and what it is called comes first */
  readonly begun: boolean
  /** it was only proposed and is in the round now: its page goes on to something else */
  readonly leaving: boolean
  readonly to: (panel: SetupPanel) => void
  /** puts an earlier version in the place of what is there, with what others kept of it */
  readonly putBack: (version: VersionRecord) => void
  readonly preview: PreviewDesk
}
