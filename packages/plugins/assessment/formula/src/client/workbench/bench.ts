import type { FormulaDetail } from '../../api.ts'
import type { FormulaPlace } from '../../language/index.ts'
import type { CodeLanguage } from '../code/code-language.ts'
import type { SourceProblem } from '../code/editor-session.ts'
import type { Asker } from '../code/language-help.ts'
import type { Draft } from '../draft/use-draft.ts'
import type { Compilation } from '../language/use-compilation.ts'
import type { Tried } from '../language/use-outcomes.ts'
import type { parameterEditing } from '../parameters/parameter-editing.ts'
import type { Trial } from '../trial/use-trial.ts'
import type { DraftStanding } from './draft-standing.ts'
import type { Place } from './place.ts'
import type { Asking } from './use-asking.ts'

/**
 * A formula as it is worked on: its draft, what is made of it, and what can be
 * done with it. The page holds one of these, and every place of it - the code,
 * the examples, the parameters, on a desk and in the hand - draws from it.
 */
export interface Bench {
  readonly formula: FormulaDetail
  /** it can only be read */
  readonly archived: boolean
  readonly draft: Draft
  readonly language: CodeLanguage
  readonly compilation: Compilation
  /** what the compiler found, in the reader's words */
  readonly problems: readonly SourceProblem[]
  /** where the source reads each parameter; nothing where its language cannot tell */
  readonly uses: Readonly<Record<string, readonly FormulaPlace[]>>
  /** the parameters the source does nothing with */
  readonly unused: ReadonlySet<string>
  readonly tried: ReadonlyMap<string, Tried>
  readonly standing: DraftStanding
  readonly trial: Trial
  /** the ways to the assistant; null where there is none */
  readonly asking: Asking | null
  /** answers a question about the source */
  readonly ask: Asker
  readonly parameters: ReturnType<typeof parameterEditing>
  /** the parameter that is pointed at, wherever that is, for every place that shows it */
  readonly lit: string | null
  readonly onLit: (name: string | null) => void
  /** the page's hold on its editors */
  readonly lease: string
  readonly place: Place
  readonly onGo: (place: Place) => void
  /** takes the caret to a place of the source */
  readonly onPlace: (at: { readonly line: number; readonly column: number }) => void
}
