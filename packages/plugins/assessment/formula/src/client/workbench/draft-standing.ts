import { parameterWordIssues } from '../../parameter-words.ts'
import { exampleName, type DraftContent } from '../draft/content.ts'
import { amountOf, settled, type Tried } from '../language/use-outcomes.ts'
import type { Compilation } from '../language/use-compilation.ts'
import { compileStateOf, compileTone, compileWords, type CompileState } from './compile-state.ts'
import type { PublishCheck } from './PublishDialog.tsx'
import type { Tone } from './workbench-parts.tsx'
import * as m from '#messages'

// Where the draft stands on its way to a publication, read once for the tabs,
// for the line at the foot and for the dialog that publishes it.

interface Standing {
  readonly tone: Tone
  readonly words: string
  /** as it is, it cannot be published */
  readonly blocks: boolean
}

export interface DraftStanding {
  readonly compile: Standing & { readonly state: CompileState }
  readonly parameters: Standing
  readonly examples: Standing & {
    /** the amount an example came to, where taking it for the expected one would settle it */
    readonly adopt: { readonly key: string; readonly amount: string } | null
  }
}

const examplesStanding = (
  { examples }: DraftContent,
  tried: ReadonlyMap<string, Tried>,
): DraftStanding['examples'] => {
  const rows = examples.map((example, index) => ({
    key: example.key,
    name: exampleName(example, index),
    tried: tried.get(example.key),
  }))
  const first = (verdict: Tried['verdict']) => rows.find((row) => row.tried?.verdict === verdict)
  const stand = (tone: Tone, words: string, adopt: DraftStanding['examples']['adopt'] = null) => ({
    tone,
    words,
    adopt,
    blocks: tone !== 'good',
  })
  const adoptable = ({ key, tried: one }: (typeof rows)[number]) => {
    const amount = amountOf(one?.outcome ?? null)
    return amount === undefined ? null : { key, amount }
  }

  if (rows.length === 0) return stand('quiet', m.examples_empty())
  const fix = first('fix')
  if (fix !== undefined) return stand('bad', m.examples_needsFixing({ name: fix.name }))
  if (!settled(tried)) return stand('working', m.examples_working())
  const failed = first('failed')
  if (failed !== undefined) {
    const adopt = adoptable(failed)
    return stand(
      'bad',
      adopt === null
        ? m.examples_failed({ name: failed.name })
        : m.examples_failedActual({ name: failed.name, actual: adopt.amount }),
      adopt,
    )
  }
  const open = first('unexpected')
  if (open !== undefined) {
    return stand('warn', m.examples_noExpectationSummary({ name: open.name }), adoptable(open))
  }
  return first('not-run') === undefined
    ? stand('good', m.examples_allPassed())
    : stand('quiet', m.examples_notRunAll())
}

export const standingOf = (
  content: DraftContent,
  compilation: Compilation,
  tried: ReadonlyMap<string, Tried>,
): DraftStanding => {
  const state = compileStateOf(compilation)
  const unworded = parameterWordIssues(content.parameters).length
  return {
    compile: {
      state,
      tone: compileTone(state),
      words: compileWords(compilation),
      // a compiler that did not arrive says nothing about the source, and the
      // server has one of its own
      blocks: state === 'blank' || state === 'failed',
    },
    parameters: {
      tone: unworded > 0 ? 'warn' : 'good',
      words: unworded > 0 ? m.publish_checkUnworded({ count: unworded }) : m.publish_checkWorded(),
      blocks: unworded > 0,
    },
    examples: examplesStanding(content, tried),
  }
}

export const publishChecks = (
  { compile, parameters, examples }: DraftStanding,
  dirty: boolean,
): readonly PublishCheck[] => {
  // without a compiler here nothing is known of the examples, and the server
  // tries them before it publishes anything
  const unknown = compile.state === 'unavailable'
  return [
    {
      key: 'saved',
      tone: dirty ? 'quiet' : 'good',
      words: (dirty ? m.publish_checkUnsaved : m.editor_draftClean)(),
      blocks: false,
    },
    { key: 'compile', ...compile },
    { key: 'parameters', ...parameters },
    { key: 'examples', ...examples, blocks: examples.blocks && !unknown },
  ]
}
