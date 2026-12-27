import { useMutation } from '@tanstack/react-query'
import type { Effect } from 'effect'
import { useState } from 'react'
import { toast } from '@qualy/ui/toast'
import { isUseCaseApiFailure } from '@qualy/web-i18n'
import { useApi, useApiMutation, useHandlePlatformFailure, useRunApi } from '@qualy/web-runtime'
import type { ExampleReport } from '../../examples.ts'
import { formulaApi } from '../api.ts'
import { refusalWords } from '../words/refusal-words.ts'
import { contentMark, savedForm, type SavedContent } from './content.ts'
import type { SavedDraft } from './draft-state.ts'
import type { Draft } from './use-draft.ts'
import * as m from '#messages'

// Everything that writes the draft back: saving it, publishing it, and putting
// an earlier state in its place.

/** where a restore reads the state it puts back */
export type RestoreFrom =
  | { readonly kind: 'published-version'; readonly versionNo: number }
  | { readonly kind: 'draft-revision'; readonly revisionNo: number }

/** the part of the page that holds what a publication was refused for */
export type RefusedFor = 'problems' | 'parameters' | 'examples'

/** something this page finds itself and says in its own words */
class Finding extends Error {}

export const useSaving = ({
  functionId,
  draft,
  refresh,
  onRefused,
  onRestored,
}: {
  readonly functionId: string
  readonly draft: Draft
  readonly refresh: () => Promise<unknown>
  readonly onRefused: (at: RefusedFor) => void
  readonly onRestored: () => void
}) => {
  const api = useApi(formulaApi)
  const run = useRunApi()
  const handlePlatformFailure = useHandlePlatformFailure()
  const [failure, setFailure] = useState<string | null>(null)
  const [publishOpen, setPublishOpen] = useState(false)
  const [nameProblem, setNameProblem] = useState<string | null>(null)
  // What a refused publication made of the examples. The server also looks at
  // how long each takes, which no page can say for it.
  const [report, setReport] = useState<{
    readonly mark: string
    readonly examples: readonly ExampleReport[]
  } | null>(null)

  const written = (content: SavedContent) =>
    api.assessmentFormula.updateFormulaDraft({
      params: { functionId },
      payload: { expectedDraftRevision: draft.base.revision, draft: content },
    })

  const save = useApiMutation({
    /** what is on the page, or something else in its place */
    mutationFn: (instead: SavedContent | null) => written(instead ?? savedForm(draft.content)),
    onMutate: () => setFailure(null),
    onSuccess: ({ function: formula }: { function: SavedDraft }, instead) => {
      // this page's own save: the revision it made is already the editor's,
      // so the read below takes nothing over what was typed meanwhile
      if (instead === null) draft.saved(formula)
      else draft.adopt(formula)
      toast.success(m.editor_saved())
    },
    onError: (error) => setFailure(refusalWords(error)),
    // refused or not, the draft may have moved
    onSettled: () => refresh(),
  })

  type Publishing = Effect.Error<
    ReturnType<typeof written> | ReturnType<typeof api.assessmentFormula.publishFormulaVersion>
  >
  const publish = useMutation<
    { readonly version: { readonly releaseName: string } },
    Publishing | Finding,
    { readonly name: string; readonly notes: string }
  >({
    // The server publishes the draft it holds, so what is unsaved is saved
    // first. The dialog says so before it is pressed.
    mutationFn: async ({ name, notes }) => {
      let revision = draft.base.revision
      if (draft.dirty) {
        if (draft.moved) throw new Finding(m.editor_remoteMovedSaveHeld())
        const content = savedForm(draft.content)
        const { function: formula } = await run(written(content))
        // What is published is what this page just saved. An answer holding
        // anything else is not this save's, and publishing on the strength of
        // it would freeze what nobody on this page has seen.
        if (contentMark(formula.draft) !== contentMark(content)) {
          throw new Finding(m.editor_publishSavedOther())
        }
        revision = formula.draftRevision
        draft.saved(formula)
      }
      return run(
        api.assessmentFormula.publishFormulaVersion({
          params: { functionId },
          payload: {
            expectedDraftRevision: revision,
            releaseName: name,
            ...(notes === '' ? {} : { releaseNotes: notes }),
          },
        }),
      )
    },
    onMutate: () => {
      setFailure(null)
      setNameProblem(null)
      setReport(null)
    },
    onSuccess: ({ version }) => {
      setPublishOpen(false)
      toast.success(m.editor_publishedAs({ name: version.releaseName }))
    },
    onError: (error) => {
      const refuse = (words: string) => {
        setPublishOpen(false)
        setFailure(words)
      }
      if (error instanceof Finding) return refuse(error.message)
      if (handlePlatformFailure(error, { notify: refuse })) return
      if (!isUseCaseApiFailure(error)) return
      // a name another publication has is the dialog's to answer: it stays
      // open on the name to change
      if (error._tag === 'ASSESSMENT_FORMULA_RELEASE_NAME_TAKEN') {
        return setNameProblem(refusalWords(error))
      }
      refuse(refusalWords(error))
      if (error._tag === 'ASSESSMENT_FORMULA_SOURCE_FAULTY') onRefused('problems')
      if (error._tag === 'ASSESSMENT_FORMULA_PARAMETERS_INVALID') onRefused('parameters')
      if (error._tag === 'ASSESSMENT_FORMULA_EXAMPLES_FAILED') {
        setReport({ mark: contentMark(savedForm(draft.content)), examples: error.report })
        onRefused('examples')
      }
    },
    // The draft was saved first and may be all that got through: read again
    // whatever happened, or the page goes on calling saved words unsaved.
    onSettled: () => refresh(),
  })

  const restore = useApiMutation({
    mutationFn: (from: RestoreFrom) =>
      api.assessmentFormula.restoreFormulaDraft({
        params: { functionId },
        payload: { expectedDraftRevision: draft.base.revision, from },
      }),
    onMutate: () => setFailure(null),
    onSuccess: ({ function: formula }: { function: SavedDraft }) => {
      draft.adopt(formula)
      toast.success(m.editor_restored())
      onRestored()
    },
    // pressed from a piece of history, which has no line for a notice of its own
    onError: (error) => toast.error(refusalWords(error)),
    onSettled: () => refresh(),
  })

  const busy = save.isPending || publish.isPending || restore.isPending
  return {
    failure,
    setFailure,
    save,
    restore,
    publish,
    /** saves what is on the page; answers with the revision that made, or null when it did not go in */
    saveNow: async (): Promise<number | null> => {
      if (busy) return null
      // the draft moved under these edits: saving waits for the choice the
      // notice offers, rather than writing over it unasked
      if (draft.moved) {
        setFailure(m.editor_remoteMovedSaveHeld())
        return null
      }
      return save.mutateAsync(null).then(
        ({ function: formula }) => formula.draftRevision,
        () => null,
      )
    },
    publishOpen,
    nameProblem,
    openPublish: () => {
      setNameProblem(null)
      setPublishOpen(true)
    },
    closePublish: () => setPublishOpen(false),
    /** what the last refused publication made of the examples, while they are still those */
    refusedReport:
      report !== null && report.mark === contentMark(savedForm(draft.content))
        ? report.examples
        : null,
    busy,
  }
}

export type Saving = ReturnType<typeof useSaving>
